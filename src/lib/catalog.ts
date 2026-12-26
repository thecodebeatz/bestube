import type { EmbedJob, EmbedReply } from '../reco/embed.worker.ts'
import type { State } from './store.ts'
import { embeddingText, hasBlockedWord } from './text.ts'
import type { Catalog, Channel, Item, Video } from './types.ts'
import { type ChannelInfo, getChannels, getChannelVideos } from './youtube.ts'

/** A channel the parent added on this device. */
export interface LocalChannel { id: string; channel: Channel; videos: Video[]; vecs: Int8Array[]; fetchedAt: number }

export interface Library { items: Item[]; byId: Map<string, Item>; channels: Channel[]; local: Set<string>; generatedAt: string }

const db = () =>
  new Promise<IDBDatabase>((ok, no) => {
    const r = indexedDB.open('bestube', 1)
    r.onupgradeneeded = () => r.result.createObjectStore('channels', { keyPath: 'id' })
    r.onsuccess = () => ok(r.result)
    r.onerror = () => no(r.error)
  })

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await db()
  return new Promise<T>((ok, no) => {
    const t = d.transaction('channels', mode)
    const r = fn(t.objectStore('channels'))
    t.oncomplete = () => { d.close(); ok(r.result) }
    t.onerror = t.onabort = () => { d.close(); no(t.error) }
  })
}

export const localChannels = () => tx<LocalChannel[]>('readonly', (s) => s.getAll())
export const removeLocal = (id: string) => tx('readwrite', (s) => s.delete(id))

/** Swaps every added channel in one transaction: all or nothing. */
export async function replaceLocal(list: LocalChannel[]) {
  await tx('readwrite', (s) => {
    const r = s.clear()
    for (const l of list) s.put(l)
    return r
  })
}

export function buildLibrary(cat: Catalog, vectors: Int8Array | null, local: LocalChannel[] = []): Library {
  const channels = new Map(cat.channels.map((c) => [c.id, c]))
  const items: Item[] = []
  const add = (v: Video, ch: Channel | undefined, vec?: Int8Array) => ch && items.push({ v, ch, vec, pop: 0 })
  cat.videos.forEach((v, i) => add(v, channels.get(v.c), vectors?.subarray(i * cat.dim, (i + 1) * cat.dim)))
  const extra = local.filter((l) => !channels.has(l.id))
  for (const l of extra) {
    channels.set(l.id, l.channel)
    l.videos.forEach((v, i) => add(v, l.channel, l.vecs[i]))
  }
  const groups = new Map<string, Item[]>()
  for (const it of items) groups.set(it.ch.id, [...(groups.get(it.ch.id) ?? []), it])
  for (const g of groups.values()) {
    const logs = g.map((i) => Math.log1p(i.v.views))
    const mean = logs.reduce((a, b) => a + b, 0) / g.length
    const sd = Math.sqrt(logs.reduce((a, b) => a + (b - mean) ** 2, 0) / g.length) || 1
    g.forEach((it, i) => (it.pop = (logs[i] - mean) / sd))
  }
  return { items, byId: new Map(items.map((i) => [i.v.id, i])), channels: [...channels.values()], local: new Set(extra.map((l) => l.id)), generatedAt: cat.generatedAt }
}

export async function loadLibrary(): Promise<Library> {
  const local = await localChannels().catch(() => [])
  const res = await fetch('data/catalog.json').catch(() => null)
  const isJson = res?.ok && res.headers.get('content-type')?.includes('json')
  const cat: Catalog = isJson ? await res.json() : { generatedAt: '', dim: 384, channels: [], videos: [] }
  let vectors: Int8Array | null = null
  if (cat.videos.length) {
    // The date ties the vectors to this catalog, so a cached older file is never mixed in.
    const b = await fetch(`data/vectors.bin?v=${encodeURIComponent(cat.generatedAt)}`).then((r) => (r.ok ? r.arrayBuffer() : null), () => null)
    if (b?.byteLength === cat.videos.length * cat.dim) vectors = new Int8Array(b)
  }
  return buildLibrary(cat, vectors, local)
}

export const channelOn = (c: Channel, s: State) => s.parent.channels[c.id] ?? !c.review

/** The only gate between the catalog and the child's screens, direct links included. */
export function isAllowed(it: Item, s: State): boolean {
  return (
    channelOn(it.ch, s) &&
    !(it.v.id in s.parent.blockedVideos) &&
    s.parent.topicWeights[it.v.tp[0]] !== 0 &&
    !hasBlockedWord(`${it.v.title} ${it.v.desc}`, s.parent.blockedWords)
  )
}

function embedInWorker(job: EmbedJob): Promise<EmbedReply> {
  return new Promise((ok) => {
    const w = new Worker(new URL('../reco/embed.worker.ts', import.meta.url), { type: 'module' })
    const done = (r: EmbedReply) => { w.terminate(); ok(r) }
    w.onmessage = (e: MessageEvent<EmbedReply>) => done(e.data)
    w.onerror = (e) => done({ error: e.message || 'worker' })
    w.postMessage(job)
  })
}

/** Downloads, classifies and stores a channel. `semantic` is false when the model could not run. */
export async function addLocal(info: ChannelInfo, opts: Pick<Channel, 'lang' | 'topics'>, key: string, step: (s: string) => void) {
  step('Trayendo los videos…')
  const videos = await getChannelVideos(info.id, key)
  if (!videos.length) throw new Error('Este canal no tiene videos largos que se puedan mostrar aquí.')
  step(`Analizando ${videos.length} videos (la primera vez descarga el modelo, unos 25 MB)…`)
  const r = await embedInWorker({ texts: videos.map(embeddingText), channelTopics: opts.topics })
  const semantic = 'vecs' in r
  videos.forEach((v, i) => (v.tp = semantic ? r.topics[i] : opts.topics.slice(0, 2)))
  const rec: LocalChannel = { id: info.id, channel: { ...info, ...opts, weight: 1 }, videos, vecs: semantic ? r.vecs : [], fetchedAt: Date.now() }
  await tx('readwrite', (s) => s.put(rec))
  return { count: videos.length, semantic }
}

/** Refreshes device-added channels daily. Data older than 30 days is dropped, as YouTube's rules ask. */
export async function refreshLocal(key: string): Promise<boolean> {
  let changed = false
  for (const l of await localChannels().catch(() => [])) {
    const age = Date.now() - l.fetchedAt
    if (age < 86400e3) continue
    try {
      if (!key) throw new Error('sin clave')
      const info = (await getChannels([l.id], key)).get(l.id)
      if (!info) throw new Error('no existe')
      await addLocal(info, l.channel, key, () => {})
      changed = true
    } catch {
      if (age > 30 * 86400e3 && l.videos.length) {
        await tx('readwrite', (s) => s.put({ ...l, videos: [], vecs: [] }))
        changed = true
      }
    }
  }
  return changed
}
