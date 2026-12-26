import { describe, expect, it } from 'vitest'
import { buildProfile, type Rec, recommend, related, search } from '../src/reco/engine.ts'
import { initialState, type State } from '../src/lib/store.ts'
import { library, NOW } from './helpers.ts'

const lib = library()
const DAY = 86400e3
const watch = (s: State, id: string, frac: number, last = NOW) => (s.history[id] = { first: last, last, plays: 1, frac, pos: 0, sec: frac * 400 })
const share = (r: Rec[], t: string) => r.filter((x) => x.item.v.tp.includes(t)).length / r.length
const chan = (n: string) => lib.channels.find((c) => c.title === n)!.id

/**
 * A child who watches what they love and drops the rest, over three sessions.
 * Returns how many of the loved videos still unwatched make the top 10, with what was learned and with a blank profile.
 */
function simulate(love: string, seed: number) {
  const s = initialState()
  let now = NOW - 4 * DAY
  const loved = (r: Rec) => r.item.v.tp.includes(love)
  for (let day = 0; day < 3; day++, now += DAY) {
    const feed = recommend(lib.items, s, { n: 20, now, seed: seed + day })
    for (const r of feed) s.shown[r.item.v.id] = { n: (s.shown[r.item.v.id]?.n ?? 0) + 1, last: now }
    for (const r of feed.filter(loved).slice(0, 2)) watch(s, r.item.v.id, 0.95, now)
    const bad = feed.find((x) => !loved(x))
    if (bad) watch(s, bad.item.v.id, 0.03, now)
  }
  const left = lib.items.filter((i) => !s.history[i.v.id])
  const hits = (st: State) => recommend(left, st, { n: 10, now: NOW, seed: seed + 99 }).filter(loved).length
  // Learning needs the watched videos in the pool, so rank everything and drop them afterwards.
  const ranked = recommend(lib.items, s, { n: 100, now: NOW, seed: seed + 99 }).filter((r) => !s.history[r.item.v.id])
  return { learned: ranked.slice(0, 10).filter(loved).length, blank: hits(initialState()) }
}

describe('recommender', () => {
  it.each([['animals'], ['computers'], ['space']])('learns a taste for %s (average of 12 runs)', (t) => {
    let blank = 0
    let learned = 0
    for (let k = 0; k < 12; k++) {
      const r = simulate(t, k * 100)
      blank += r.blank / 12
      learned += r.learned / 12
    }
    console.log(`${t}: top 10 has ${blank.toFixed(1)} loved videos blank -> ${learned.toFixed(1)} learned`)
    expect(learned).toBeGreaterThan(blank * 1.4)
  })

  it('never puts 3 videos of a channel in a row, nor repeats one', () => {
    for (let seed = 0; seed < 40; seed++) {
      const s = initialState()
      s.parent.channelWeights[chan('Robot Garage')] = 2
      lib.items.filter((i) => i.ch.title === 'Robot Garage').slice(0, 3).forEach((i) => watch(s, i.v.id, 1))
      const r = recommend(lib.items, s, { n: 60, now: NOW, seed })
      expect(new Set(r.map((x) => x.item.v.id)).size).toBe(60)
      for (let i = 2; i < r.length; i++) expect(new Set(r.slice(i - 2, i + 1).map((x) => x.item.ch.id)).size).toBeGreaterThan(1)
    }
  })

  it('returns every video when asked for all of them', () => {
    expect(recommend(lib.items, initialState(), { n: 1000, now: NOW, seed: 3 })).toHaveLength(lib.items.length)
  })

  it('still works with one approved channel', () => {
    const one = lib.items.filter((i) => i.ch.title === 'Orbit Club')
    expect(recommend(one, initialState(), { n: 10, now: NOW, seed: 1 })).toHaveLength(10)
  })

  it('works without vectors', () => {
    const bare = lib.items.map((i) => ({ ...i, vec: undefined }))
    const s = initialState()
    watch(s, bare[0].v.id, 1)
    expect(recommend(bare, s, { n: 20, now: NOW, seed: 1 })).toHaveLength(20)
    expect(related(bare, bare[0], s, 5, NOW)).toHaveLength(5)
  })

  it('starts from the topics the child picked', () => {
    const s = initialState()
    s.topics = ['math', 'history', 'chemistry']
    let picked = 0
    let plain = 0
    for (let seed = 0; seed < 10; seed++) for (const t of s.topics) {
      picked += share(recommend(lib.items, s, { n: 15, now: NOW, seed }), t)
      plain += share(recommend(lib.items, initialState(), { n: 15, now: NOW, seed }), t)
    }
    expect(picked).toBeGreaterThan(plain * 1.3)
  })

  it('hides "not interested" and pushes watched videos down', () => {
    const s = initialState()
    s.nope[lib.items[0].v.id] = NOW
    watch(s, lib.items[1].v.id, 1)
    const r = recommend(lib.items, s, { n: 100, now: NOW, seed: 5 }).map((x) => x.item.v.id)
    expect(r).not.toContain(lib.items[0].v.id)
    expect(r.slice(0, 40)).not.toContain(lib.items[1].v.id)
  })

  it('never learns from Made for Kids videos', () => {
    const mfk = lib.items.find((i) => i.v.mfk)!
    const s = initialState()
    watch(s, mfk.v.id, 1)
    s.likes[mfk.v.id] = NOW
    expect(buildProfile(lib.items, s, NOW).liked).toHaveLength(0)
  })

  it('keeps separate interests apart', () => {
    const s = initialState()
    for (const n of ['Octopus Hour', 'Bits & Chips']) lib.items.filter((i) => i.ch.title === n).slice(0, 3).forEach((i) => watch(s, i.v.id, 1))
    expect(buildProfile(lib.items, s, NOW).interests.length).toBeGreaterThan(1)
  })

  it('up next is about the same thing', () => {
    const cur = lib.items.find((i) => i.v.title.startsWith('What Does RAM'))!
    const r = related(lib.items, cur, initialState(), 5, NOW)
    expect(r.filter((x) => x.item.v.tp.includes('computers')).length).toBeGreaterThanOrEqual(3)
  })

  it('searches without accents, by prefix, and finds nothing for nonsense', () => {
    expect(search(lib.items, 'graved')[0].v.title).toBe('¿Qué es la gravedad?')
    expect(search(lib.items, 'octopus')[0].v.title).toMatch(/Octopus/)
    expect(search(lib.items, 'zzzz qqq', true)).toEqual([])
  })
})
