import { useEffect, useReducer } from 'preact/hooks'
import type { Lang } from './types.ts'

export interface Watched { first: number; last: number; plays: number; frac: number; pos: number; sec: number }
export interface Weights { similarity: number; channel: number; topic: number; fresh: number; popular: number; explore: number }

export interface ParentState {
  pin?: { salt: string; hash: string }
  /** overrides the default on/off of each channel */
  channels: Record<string, boolean>
  blockedVideos: Record<string, string>
  blockedWords: string[]
  /** 0 hides the topic; 1 is normal; up to 2 */
  topicWeights: Record<string, number>
  channelWeights: Record<string, number>
  weights: Weights
  /** 0 means no limit */
  dailyMinutes: number
  hours: { on: boolean; from: string; to: string }
  bonus: Record<string, number>
  lockPlayer: boolean
  apiKey: string
}

export interface State {
  v: 1
  lang: Lang
  theme: 'auto' | 'light' | 'dark'
  onboarded: boolean
  topics: string[]
  autoplay: boolean
  history: Record<string, Watched>
  likes: Record<string, number>
  nope: Record<string, number>
  later: Record<string, number>
  shown: Record<string, { n: number; last: number }>
  searches: { q: string; t: number }[]
  /** seconds watched per local day */
  usage: Record<string, number>
  parent: ParentState
}

export const DEFAULT_WEIGHTS: Weights = { similarity: 1, channel: 0.5, topic: 0.6, fresh: 0.35, popular: 0.3, explore: 0.15 }

export const initialState = (): State => ({
  v: 1,
  lang: 'en',
  theme: 'auto',
  onboarded: false,
  topics: [],
  autoplay: false,
  history: {},
  likes: {},
  nope: {},
  later: {},
  shown: {},
  searches: [],
  usage: {},
  parent: {
    channels: {}, blockedVideos: {}, blockedWords: [], topicWeights: {}, channelWeights: {},
    weights: { ...DEFAULT_WEIGHTS }, dailyMinutes: 60, hours: { on: false, from: '08:00', to: '20:30' }, bonus: {}, lockPlayer: true, apiKey: '',
  },
})

const isObj = (x: unknown): x is Record<string, any> => typeof x === 'object' && x !== null && !Array.isArray(x)

/** Reads any saved or imported state: unknown keys are dropped, missing or wrong-typed ones get defaults. */
export function migrate(raw: unknown): State {
  const merge = (base: any, x: any): any => {
    if (x === undefined || x === null) return base
    if (Array.isArray(base)) return Array.isArray(x) ? x : base
    if (isObj(base)) {
      if (!isObj(x)) return base
      if (!Object.keys(base).length) return x
      const out: any = {}
      for (const k of Object.keys(base)) out[k] = merge(base[k], x[k])
      return out
    }
    return typeof x === typeof base ? x : base
  }
  const s: State = merge(initialState(), raw)
  s.v = 1
  if (!['en', 'es'].includes(s.lang)) s.lang = 'en'
  if (!['auto', 'light', 'dark'].includes(s.theme)) s.theme = 'auto'
  // A damaged entry must not break the screens that read it.
  const keep = (o: Record<string, any>, ok: (x: any) => boolean) => Object.fromEntries(Object.entries(o).filter(([, x]) => ok(x)))
  const num = (x: any) => typeof x === 'number' && Number.isFinite(x)
  const all = (...ks: string[]) => (x: any) => isObj(x) && ks.every((k) => num(x[k]))
  const str = (x: any) => typeof x === 'string'
  s.history = keep(s.history, all('first', 'last', 'plays', 'frac', 'pos', 'sec'))
  s.shown = keep(s.shown, all('n', 'last'))
  for (const k of ['likes', 'nope', 'later', 'usage'] as const) s[k] = keep(s[k], num)
  for (const k of ['topicWeights', 'channelWeights', 'bonus'] as const) s.parent[k] = keep(s.parent[k], num)
  s.parent.channels = keep(s.parent.channels, (x) => typeof x === 'boolean')
  s.parent.blockedVideos = keep(s.parent.blockedVideos, str)
  s.parent.blockedWords = s.parent.blockedWords.filter(str)
  s.topics = s.topics.filter(str)
  s.searches = s.searches.filter((x) => isObj(x) && str(x.q) && num(x.t))
  const pin = isObj(raw) && isObj(raw.parent) ? raw.parent.pin : undefined
  if (isObj(pin) && typeof pin.salt === 'string' && typeof pin.hash === 'string') s.parent.pin = { salt: pin.salt, hash: pin.hash }
  return s
}

/** localStorage holds about 5 MB; keep the most recent entries only. */
function prune(s: State) {
  const cap = (o: Record<string, any>, max: number, when: (x: any) => number) => {
    const keys = Object.keys(o)
    if (keys.length <= max) return
    keys.sort((a, b) => when(o[a]) - when(o[b]))
    for (const k of keys.slice(0, keys.length - max)) delete o[k]
  }
  cap(s.history, 1500, (x) => x.last)
  cap(s.shown, 3000, (x) => x.last)
  for (const o of [s.usage, s.parent.bonus]) for (const k of Object.keys(o).sort().slice(0, -60)) delete o[k]
  s.searches = s.searches.slice(-50)
}

const KEY = 'bestube'
const listeners = new Set<() => void>()
let timer: ReturnType<typeof setTimeout> | undefined
let state: State = load()

function load(): State {
  try {
    return migrate(JSON.parse(localStorage.getItem(KEY) ?? 'null'))
  } catch {
    return initialState()
  }
}

function flush() {
  if (timer === undefined) return
  clearTimeout(timer)
  timer = undefined
  prune(state)
  try {
    localStorage.setItem(KEY, JSON.stringify(state))
  } catch (e) {
    console.warn('BesTube: no se pudo guardar', e)
  }
}

if (typeof window !== 'undefined') {
  addEventListener('pagehide', flush)
  document.addEventListener('visibilitychange', () => document.hidden && flush())
  addEventListener('storage', (e) => {
    if (e.key !== KEY) return
    state = load()
    listeners.forEach((l) => l())
  })
}

export const getState = () => state

export function update(fn: (s: State) => void) {
  fn(state)
  timer ??= setTimeout(flush, 300)
  listeners.forEach((l) => l())
}

/** Throws, changing nothing, if the browser has no room for it. */
export function replaceState(next: State) {
  prune(next)
  localStorage.setItem(KEY, JSON.stringify(next))
  state = next
  listeners.forEach((l) => l())
}

export function useStore(): State {
  const [, force] = useReducer((n: number) => n + 1, 0)
  useEffect(() => {
    const l = () => force(undefined as never)
    listeners.add(l)
    return () => void listeners.delete(l)
  }, [])
  return state
}
