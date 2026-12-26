import type { State } from '../lib/store.ts'
import { words } from '../lib/text.ts'
import { cos } from '../lib/topics.ts'
import type { Item } from '../lib/types.ts'

const DAY = 86400e3
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x))

export type Reason =
  | { kind: 'similar'; title: string }
  | { kind: 'channel' }
  | { kind: 'topic'; topic: string }
  | { kind: 'fresh' }
  | { kind: 'popular' }
  | { kind: 'explore'; topic: string }

export interface Rec { item: Item; score: number; reason: Reason }

interface Interest { sum: Float32Array; unit: Float32Array; weight: number }

export interface Profile {
  interests: Interest[]
  liked: { item: Item; r: number }[]
  disliked: Item[]
  channel: Map<string, number>
  /** Beta(a, b) belief about each topic: a grows with enjoyment, b with rejection */
  topic: Map<string, { a: number; b: number }>
}

/** What one video says about the child's taste, from about -1.5 to 2.5, before ageing. */
export function signal(id: string, s: State): number {
  let r = 0
  const h = s.history[id]
  if (h) {
    if (h.sec < 30 && h.frac < 0.15) r -= 0.4
    else r += h.frac + (h.frac > 0.85 ? 0.3 : 0) + Math.min(h.plays - 1, 3) * 0.15
  } else {
    const n = s.shown[id]?.n ?? 0
    if (n > 4) r -= 0.05 * Math.min(n - 4, 5)
  }
  if (s.likes[id]) r += 1
  if (s.nope[id]) r -= 1.5
  return r
}

export function buildProfile(items: Item[], s: State, now: number): Profile {
  const byId = new Map(items.map((i) => [i.v.id, i]))
  const taste = new Map<string, number>()
  for (const id of new Set([...Object.keys(s.history), ...Object.keys(s.likes), ...Object.keys(s.nope), ...Object.keys(s.shown)])) {
    // Made for Kids videos are never used to learn.
    if (!byId.has(id) || byId.get(id)!.v.mfk) continue
    const last = Math.max(s.history[id]?.last ?? 0, s.likes[id] ?? 0, s.nope[id] ?? 0, s.shown[id]?.last ?? 0)
    const half = s.nope[id] ? 120 : 30
    const r = signal(id, s) * 0.5 ** (Math.max(0, now - last) / DAY / half)
    if (r) taste.set(id, r)
  }
  for (const { q, t } of s.searches) {
    const w = 0.25 * 0.5 ** (Math.max(0, now - t) / DAY / 14)
    for (const it of search(items, q).slice(0, 4)) if (!it.v.mfk) taste.set(it.v.id, (taste.get(it.v.id) ?? 0) + w)
  }

  const liked: Profile['liked'] = []
  const disliked: Item[] = []
  const chan = new Map<string, { sum: number; abs: number }>()
  const topic: Profile['topic'] = new Map()
  for (const t of new Set(items.flatMap((i) => i.v.tp))) topic.set(t, { a: s.topics.includes(t) ? 4 : 1, b: s.topics.length && !s.topics.includes(t) ? 2 : 1 })

  for (const [id, r] of taste) {
    const item = byId.get(id)!
    if (r > 0.2) liked.push({ item, r })
    if (s.nope[id]) disliked.push(item)
    const c = chan.get(item.ch.id) ?? { sum: 0, abs: 0 }
    chan.set(item.ch.id, { sum: c.sum + r, abs: c.abs + Math.abs(r) })
    item.v.tp.forEach((t, i) => {
      const b = topic.get(t)!
      if (r > 0) b.a += r / (i + 1)
      else b.b -= r / (i + 1)
    })
  }
  liked.sort((a, b) => b.r - a.r)

  // Several interests instead of one average: robots and octopuses do not blend into something in between.
  const interests: Interest[] = []
  for (const { item, r } of liked) {
    if (!item.vec) continue
    let best: Interest | undefined
    let bestSim = 0.42
    for (const c of interests) {
      const sim = cos(c.unit, item.vec)
      if (sim > bestSim) { best = c; bestSim = sim }
    }
    if (!best) {
      if (interests.length >= 10) continue
      best = { sum: new Float32Array(item.vec.length), unit: new Float32Array(item.vec.length), weight: 0 }
      interests.push(best)
    }
    let norm = 0
    for (let i = 0; i < item.vec.length; i++) { best.sum[i] += item.vec[i] * r; norm += best.sum[i] ** 2 }
    norm = Math.sqrt(norm) || 1
    for (let i = 0; i < item.vec.length; i++) best.unit[i] = (best.sum[i] / norm) * 127
    best.weight += r
  }

  return { interests, liked, disliked, topic, channel: new Map([...chan].map(([k, v]) => [k, v.sum / (v.abs + 2)])) }
}

export function scoreItem(it: Item, p: Profile, s: State, now: number): Rec {
  const w = s.parent.weights
  let sim = 0
  if (it.vec) {
    for (const c of p.interests) sim = Math.max(sim, cos(c.unit, it.vec) * (0.6 + 0.4 * (c.weight / (c.weight + 1))))
    for (const d of p.disliked) if (d.vec) sim -= Math.max(0, cos(d.vec, it.vec) - 0.45) * 0.8
  }
  const tps = it.v.tp.map((t) => ({ t, m: p.topic.has(t) ? p.topic.get(t)!.a / (p.topic.get(t)!.a + p.topic.get(t)!.b) : 0.5 }))
  const topicMean = tps.length ? tps.reduce((a, x, i) => a + x.m / (i + 1), 0) / tps.reduce((a, _, i) => a + 1 / (i + 1), 0) : 0.5
  const age = Math.max(0, now - Date.parse(it.v.pub)) / DAY
  const parts = {
    similar: w.similarity * sim,
    channel: w.channel * (p.channel.get(it.ch.id) ?? 0),
    topic: w.topic * (topicMean - 0.5),
    fresh: w.fresh * Math.exp(-age / 30),
    popular: w.popular * (1 / (1 + Math.exp(-it.pop)) - 0.5),
  }
  const parent = it.ch.weight * (s.parent.channelWeights[it.ch.id] ?? 1) * (s.parent.topicWeights[it.v.tp[0]] ?? 1)
  let score = Object.values(parts).reduce((a, b) => a + b, 0) + 0.4 * Math.log(Math.max(parent, 0.05))

  const h = s.history[it.v.id]
  if (h) score -= (h.frac > 0.85 ? 2 : 0.7) * 0.5 ** ((now - h.last) / DAY / 60)
  if (s.nope[it.v.id]) score -= 5
  const sh = s.shown[it.v.id]
  if (sh && !h) score -= Math.min(sh.n, 8) * 0.05 * 0.5 ** ((now - sh.last) / DAY / 5)

  let reason: Reason = { kind: 'popular' }
  const top = (Object.entries(parts) as [keyof typeof parts, number][]).sort((a, b) => b[1] - a[1])[0][0]
  if (top === 'similar') {
    const near = p.liked.filter((l) => l.item.vec && l.item !== it).map((l) => ({ l, c: cos(l.item.vec!, it.vec!) })).sort((a, b) => b.c - a.c)[0]
    reason = near && near.c > 0.3 ? { kind: 'similar', title: near.l.item.v.title } : { kind: 'topic', topic: it.v.tp[0] }
  } else if (top === 'topic') reason = { kind: 'topic', topic: [...tps].sort((a, b) => b.m - a.m)[0].t }
  else reason = { kind: top }
  return { item: it, score, reason }
}

/** Small seeded generator, so a feed can be reproduced. */
export function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Beta(a, b) sample by summing exponentials; whole numbers are precise enough here. */
function betaSample(a: number, b: number, rand: () => number) {
  const g = (k: number) => { let x = 0; for (let i = 0; i < Math.max(1, Math.round(k)); i++) x -= Math.log(1 - rand()); return x }
  const x = g(Math.min(a, 60))
  return x / (x + g(Math.min(b, 60)))
}

/** Picks the final order: best first, but varied (MMR), never 3 in a row from one channel, with some exploring. */
export function compose(recs: Rec[], p: Profile, s: State, n: number, rand: () => number): Rec[] {
  const pool = [...recs].sort((a, b) => b.score - a.score)
  const out: Rec[] = []
  const counts = new Map<string, number>()
  const canFollow = (r: Rec, strict: boolean) => {
    const id = r.item.ch.id
    if (out.length > 1 && out.at(-1)!.item.ch.id === id && out.at(-2)!.item.ch.id === id) return false
    return !strict || out.slice(-11).filter((x) => x.item.ch.id === id).length < 3
  }
  const take = (r: Rec, reason = r.reason) => {
    pool.splice(pool.indexOf(r), 1)
    counts.set(r.item.ch.id, (counts.get(r.item.ch.id) ?? 0) + 1)
    out.push({ ...r, reason })
  }
  while (out.length < n && pool.length) {
    if (out.length > 1 && rand() < s.parent.weights.explore) {
      const topic = [...p.topic].map(([t, b]) => ({ t, x: betaSample(b.a, b.b, rand) })).sort((a, b) => b.x - a.x)
      const fits = (t: string) => pool.filter((r) => r.item.v.tp[0] === t && !s.history[r.item.v.id] && !s.nope[r.item.v.id] && canFollow(r, true))
      const options = topic.length ? fits(topic[0].t) : []
      if (options.length) {
        // The least known channel in that topic, and one of its better videos.
        options.sort((a, b) => (counts.get(a.item.ch.id) ?? 0) - (counts.get(b.item.ch.id) ?? 0) || b.item.pop - a.item.pop)
        take(options[Math.floor(rand() * Math.min(5, options.length))], { kind: 'explore', topic: topic[0].t })
        continue
      }
    }
    let best: Rec | undefined
    let bestVal = -Infinity
    for (const strict of [true, false]) {
      const recent = out.slice(-8)
      let looked = 0
      for (const r of pool) {
        if (!canFollow(r, strict)) continue
        if (++looked > 250) break
        let near = 0
        if (r.item.vec) for (const o of recent) if (o.item.vec) near = Math.max(near, cos(o.item.vec, r.item.vec))
        const val = r.score - 0.45 * near
        if (val > bestVal) { bestVal = val; best = r }
      }
      if (best) break
    }
    take(best ?? pool[0]) // pool[0]: a single approved channel is all that is left
  }
  return out
}

export function recommend(items: Item[], s: State, opts: { n: number; now?: number; seed?: number; topic?: string }): Rec[] {
  const now = opts.now ?? Date.now()
  const p = buildProfile(items, s, now)
  const pool = items.filter((i) => !s.nope[i.v.id] && (!opts.topic || i.v.tp.includes(opts.topic)))
  return compose(pool.map((i) => scoreItem(i, p, s, now)), p, s, opts.n, rng(opts.seed ?? now))
}

/** "Up next": mostly like the current video, partly the child's own taste. */
export function related(items: Item[], cur: Item, s: State, n: number, now = Date.now()): Rec[] {
  const p = buildProfile(items, s, now)
  const recs = items
    .filter((i) => i !== cur && !s.nope[i.v.id])
    .map((i) => {
      const r = scoreItem(i, p, s, now)
      const sim = i.vec && cur.vec ? cos(i.vec, cur.vec) : i.v.tp.filter((t) => cur.v.tp.includes(t)).length * 0.25
      const reason: Reason = sim > 0.3 ? { kind: 'similar', title: cur.v.title } : r.reason
      return { item: i, score: 1.6 * sim + 0.5 * r.score + (i.ch === cur.ch ? 0.05 : 0), reason }
    })
  const still: State = { ...s, parent: { ...s.parent, weights: { ...s.parent.weights, explore: 0 } } }
  return compose(recs, p, still, n, rng(1))
}

const fieldCache = new WeakMap<Item, [string[], number][]>()
function fieldsOf(it: Item) {
  let f = fieldCache.get(it)
  if (!f) fieldCache.set(it, (f = [[words(it.v.title), 3], [words(it.ch.title), 2.5], [it.v.tp, 1.5], [words(it.v.desc), 1]]))
  return f
}

/** Text match first; then videos that mean something close to the best matches. */
export function search(items: Item[], q: string, expand = false): Item[] {
  const terms = words(q)
  if (!terms.length) return []
  const hits: { it: Item; s: number }[] = []
  for (const it of items) {
    const fields = fieldsOf(it)
    let s = 0
    let matched = 0
    for (const t of terms) {
      let best = 0
      for (const [ws, w] of fields) for (const x of ws) if (x === t) best = Math.max(best, w); else if (t.length > 2 && x.startsWith(t)) best = Math.max(best, w * 0.9)
      if (best) matched++
      s += best
    }
    if (matched >= Math.ceil(terms.length * 0.6)) hits.push({ it, s: s * (matched / terms.length) + clamp(it.pop, -2, 2) * 0.1 })
  }
  hits.sort((a, b) => b.s - a.s)
  const out = hits.map((h) => h.it)
  if (expand && out.length && out.length < 24) {
    const seeds = out.slice(0, 3).filter((i) => i.vec)
    const have = new Set(out)
    const near = items
      .filter((i) => i.vec && !have.has(i))
      .map((i) => ({ i, c: Math.max(0, ...seeds.map((x) => cos(x.vec!, i.vec!))) }))
      .filter((x) => x.c > 0.4)
      .sort((a, b) => b.c - a.c)
    out.push(...near.slice(0, 24 - out.length).map((x) => x.i))
  }
  return out
}
