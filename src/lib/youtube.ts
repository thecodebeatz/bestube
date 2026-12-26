import { cleanDescription, hasBlockedWord } from './text.ts'
import type { Channel, Video } from './types.ts'

const API = 'https://www.googleapis.com/youtube/v3/'

/** Never recommended, whatever the channel. The parent can add more words in the panel. */
export const DEFAULT_BLOCKED = ['gore', 'porn', 'suicide', 'suicidio', 'onlyfans', 'nsfw', 'casino', 'betting']

export class ApiError extends Error {
  status: number
  reason: string
  constructor(status: number, reason: string, message: string) {
    super(message)
    this.status = status
    this.reason = reason
  }
}

async function api(path: string, params: Record<string, string>, key: string): Promise<any> {
  const url = `${API}${path}?${new URLSearchParams({ ...params, key })}`
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { signal: AbortSignal.timeout(15000) })
    if (res.ok) return res.json()
    if (res.status >= 500 && attempt < 2) {
      await new Promise((r) => setTimeout(r, 500 * 2 ** attempt))
      continue
    }
    const err = (await res.json().catch(() => ({})))?.error
    throw new ApiError(res.status, err?.errors?.[0]?.reason ?? err?.status ?? '', err?.message ?? `HTTP ${res.status}`)
  }
}

export type ChannelRef = { id: string } | { handle: string } | { videoId: string }

/** Accepts a channel id, @handle, channel URL or the URL of any of its videos. */
export function parseChannelInput(raw: string): ChannelRef | null {
  const s = raw.trim()
  if (/^UC[\w-]{22}$/.test(s)) return { id: s }
  if (/^@[\p{L}\p{N}._·-]+$/u.test(s)) return { handle: s.slice(1) }
  let u: URL
  try {
    u = new URL(/^https?:/.test(s) ? s : `https://${s}`)
  } catch {
    return null
  }
  const host = u.hostname.replace(/^(www|m|music)\./, '')
  const okId = (x?: string | null) => (x && /^[\w-]{11}$/.test(x) ? { videoId: x } : null)
  if (host === 'youtu.be') return okId(u.pathname.slice(1))
  if (host !== 'youtube.com') return null
  const [a, b] = u.pathname.split('/').filter(Boolean)
  if (a?.startsWith('@')) return { handle: decodeURIComponent(a.slice(1)) }
  if (a === 'channel' && /^UC[\w-]{22}$/.test(b ?? '')) return { id: b }
  if (a === 'watch') return okId(u.searchParams.get('v'))
  if (a === 'shorts' || a === 'live' || a === 'embed') return okId(b)
  return null
}

export type ChannelInfo = Pick<Channel, 'id' | 'handle' | 'title' | 'avatar' | 'description'>

const toInfo = (c: any): ChannelInfo => ({
  id: c.id,
  handle: String(c.snippet.customUrl ?? '').replace(/^@/, ''),
  title: c.snippet.title,
  avatar: c.snippet.thumbnails?.medium?.url ?? c.snippet.thumbnails?.default?.url ?? '',
  description: String(c.snippet.description ?? '').slice(0, 300),
})

export async function resolveChannel(ref: ChannelRef, key: string): Promise<ChannelInfo | null> {
  if ('videoId' in ref) {
    const r = await api('videos', { part: 'snippet', id: ref.videoId }, key)
    const id = r.items?.[0]?.snippet.channelId
    return id ? resolveChannel({ id }, key) : null
  }
  const r = await api('channels', { part: 'snippet', ...('id' in ref ? { id: ref.id } : { forHandle: ref.handle }) }, key)
  return r.items?.[0] ? toInfo(r.items[0]) : null
}

export async function getChannels(ids: string[], key: string): Promise<Map<string, ChannelInfo>> {
  const out = new Map<string, ChannelInfo>()
  for (let i = 0; i < ids.length; i += 50) {
    const r = await api('channels', { part: 'snippet', id: ids.slice(i, i + 50).join(','), maxResults: '50' }, key)
    for (const c of r.items ?? []) out.set(c.id, toInfo(c))
  }
  return out
}

async function playlistIds(playlistId: string, max: number, key: string): Promise<string[]> {
  const ids: string[] = []
  let pageToken = ''
  while (ids.length < max) {
    const r = await api('playlistItems', { part: 'contentDetails', playlistId, maxResults: '50', ...(pageToken && { pageToken }) }, key)
    for (const it of r.items ?? []) ids.push(it.contentDetails.videoId)
    pageToken = r.nextPageToken ?? ''
    if (!pageToken) break
  }
  return ids.slice(0, max)
}

export function parseDuration(iso: string): number {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(iso ?? '')
  if (!m) return 0
  const [d, h, min, s] = m.slice(1).map((x) => Number(x ?? 0))
  return d * 86400 + h * 3600 + min * 60 + s
}

/** Turns an API video into ours, or null if it must not be shown. */
export function toVideo(raw: any, minSeconds: number): Video | null {
  const { snippet: s, contentDetails: d, status: st, statistics: stats } = raw
  const dur = parseDuration(d?.duration)
  if (!s || dur <= minSeconds) return null
  if (s.liveBroadcastContent && s.liveBroadcastContent !== 'none') return null
  if (d.contentRating?.ytRating === 'ytAgeRestricted') return null
  if (st?.embeddable === false || (st?.privacyStatus && st.privacyStatus !== 'public')) return null
  if (/#shorts?\b/i.test(s.title)) return null
  const desc = cleanDescription(s.description ?? '')
  if (hasBlockedWord(`${s.title} ${desc}`, DEFAULT_BLOCKED)) return null
  return {
    id: raw.id,
    c: s.channelId,
    title: s.title,
    desc,
    pub: s.publishedAt,
    dur,
    views: Number(stats?.viewCount ?? 0),
    ...(st?.madeForKids && { mfk: true }),
    ...((s.thumbnails?.maxres || s.thumbnails?.standard) && { hd: true }),
    tp: [],
  }
}

export async function getChannelVideos(channelId: string, key: string, max = 150): Promise<Video[]> {
  const tail = channelId.slice(2)
  let ids: string[]
  let min = 61
  try {
    // Undocumented playlist with long-form uploads only (no Shorts, no streams).
    ids = await playlistIds(`UULF${tail}`, max, key)
  } catch (e) {
    if (!(e instanceof ApiError) || e.status !== 404) throw e
    // Shorts can last up to three minutes, so without that playlist duration is the only filter.
    ids = await playlistIds(`UU${tail}`, max, key)
    min = 180
  }
  const out: Video[] = []
  for (let i = 0; i < ids.length; i += 50) {
    const r = await api('videos', { part: 'snippet,contentDetails,statistics,status', id: ids.slice(i, i + 50).join(','), maxResults: '50' }, key)
    for (const raw of r.items ?? []) {
      const v = toVideo(raw, min)
      if (v && v.c === channelId) out.push(v)
    }
  }
  return out
}
