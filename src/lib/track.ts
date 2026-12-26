import { dayKey } from './limits.ts'
import { type State, update } from './store.ts'
import type { Item } from './types.ts'

/** Everything the app remembers about a video goes through here. Made for Kids videos are never recorded. */
const learn = (it: Item, fn: (s: State) => void) => { if (!it.v.mfk) update(fn) }

export const trackOpen = (it: Item) =>
  learn(it, (s) => {
    const h = s.history[it.v.id]
    const now = Date.now()
    s.history[it.v.id] = h ? { ...h, last: now, plays: h.plays + 1 } : { first: now, last: now, plays: 1, frac: 0, pos: 0, sec: 0 }
  })

/** `sec` really watched since the last call, `pos` the current position. Only the daily total is kept for every video. */
export const trackProgress = (it: Item, sec: number, pos: number, dur: number) =>
  update((s) => {
    const day = dayKey(new Date())
    s.usage[day] = (s.usage[day] ?? 0) + sec
    const h = s.history[it.v.id]
    if (it.v.mfk || !h) return
    h.sec += sec
    h.pos = pos
    h.last = Date.now()
    // Share actually watched, so jumping to the end does not count as finishing.
    h.frac = Math.min(1, Math.max(h.frac, Math.min(pos, h.sec * 2) / (dur || it.v.dur)))
  })

let shownQueue: Item[] = []
let shownTimer: ReturnType<typeof setTimeout> | undefined
export function trackShown(it: Item) {
  if (it.v.mfk) return
  shownQueue.push(it)
  shownTimer ??= setTimeout(() => {
    const batch = shownQueue
    shownQueue = []
    shownTimer = undefined
    update((s) => { for (const i of batch) s.shown[i.v.id] = { n: (s.shown[i.v.id]?.n ?? 0) + 1, last: Date.now() } })
  }, 1500)
}

export const trackSearch = (q: string) =>
  update((s) => { if (s.searches.at(-1)?.q !== q) s.searches.push({ q, t: Date.now() }) })

export const toggle = (key: 'likes' | 'later' | 'nope', it: Item) =>
  update((s) => { if (s[key][it.v.id]) delete s[key][it.v.id]; else s[key][it.v.id] = Date.now() })
