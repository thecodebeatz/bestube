import type { LocalChannel } from './catalog.ts'
import { migrate, type State } from './store.ts'
import { TOPICS } from './topics.ts'
import type { Video } from './types.ts'

const isObj = (x: unknown): x is Record<string, any> => typeof x === 'object' && x !== null && !Array.isArray(x)
const DIM = 384

export interface Backup {
  state: State
  /** null in copies made before channels were included: the ones on this device are left alone */
  channels: LocalChannel[] | null
  exportedAt: string | null
}

const toB64 = (v: Int8Array) => btoa(String.fromCharCode(...new Uint8Array(v.buffer, v.byteOffset, v.byteLength)))
const fromB64 = (s: string) => Int8Array.from(atob(s), (c) => c.charCodeAt(0))

/** Everything the app keeps: the whole localStorage state (PIN hash and API key included) and the added channels. */
export function buildBackup(state: State, channels: LocalChannel[], now = new Date()): string {
  return JSON.stringify({ app: 'bestube', format: 2, exportedAt: now.toISOString(), state, channels: channels.map((c) => ({ ...c, vecs: c.vecs.map(toB64) })) })
}

function readChannel(x: any): LocalChannel {
  const bad = () => new Error('La copia tiene un canal dañado')
  const str = (v: unknown, max = 500) => { if (typeof v !== 'string') throw bad(); return v.slice(0, max) }
  const num = (v: unknown) => { if (typeof v !== 'number' || !Number.isFinite(v)) throw bad(); return v }
  const topics = (v: unknown) => { if (!Array.isArray(v)) throw bad(); return v.filter((t) => TOPICS.some((k) => k.id === t)) as string[] }
  const c = x?.channel
  if (!isObj(c) || !/^UC[\w-]{22}$/.test(x.id) || c.id !== x.id || !Array.isArray(x.videos) || !Array.isArray(x.vecs)) throw bad()
  const videos = x.videos.map((v: any): Video => {
    if (!isObj(v) || !/^[\w-]{11}$/.test(v.id) || v.c !== x.id || Number.isNaN(Date.parse(v.pub))) throw bad()
    return { id: v.id, c: v.c, title: str(v.title), desc: str(v.desc), pub: v.pub, dur: num(v.dur), views: num(v.views), ...(v.mfk && { mfk: true }), ...(v.hd && { hd: true }), tp: topics(v.tp) }
  })
  const vecs = x.vecs.map((s: unknown) => { const v = fromB64(str(s, 1000)); if (v.length !== DIM) throw bad(); return v })
  if (vecs.length && vecs.length !== videos.length) throw bad()
  const avatar = str(c.avatar)
  return {
    id: x.id,
    channel: { id: x.id, handle: str(c.handle), title: str(c.title), description: str(c.description), avatar: avatar.startsWith('https://') ? avatar : '', lang: c.lang === 'es' ? 'es' : 'en', topics: topics(c.topics), weight: num(c.weight) },
    videos, vecs, fetchedAt: Math.min(num(x.fetchedAt), Date.now()),
  }
}

/** Checks the whole file before anything is replaced. What the file lacks (PIN, key) is kept from this device. */
export function parseBackup(text: string, current: State): Backup {
  let raw: any
  try { raw = JSON.parse(text) } catch { throw new Error('Ese archivo no es una copia de BesTube') }
  const full = isObj(raw) && raw.app === 'bestube'
  if (full && raw.format !== 2) throw new Error('Esta copia es de otra versión de BesTube')
  const saved = full ? raw.state : raw
  if (!isObj(saved) || saved.v !== 1 || !isObj(saved.parent) || (full && !Array.isArray(raw.channels))) throw new Error('Ese archivo no es una copia de BesTube')
  const state = migrate(saved)
  state.parent.pin ??= current.parent.pin
  state.parent.apiKey ||= current.parent.apiKey
  let channels: LocalChannel[] | null = null
  if (full) {
    try { channels = raw.channels.map(readChannel) } catch { throw new Error('La copia tiene un canal dañado') }
  }
  return { state, channels, exportedAt: full && typeof raw.exportedAt === 'string' ? raw.exportedAt : null }
}
