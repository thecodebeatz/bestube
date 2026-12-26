export type Lang = 'en' | 'es'

export interface ChannelConfig {
  id: string
  handle: string
  title: string
  lang: Lang
  topics: string[]
  weight: number
  /** Listed for the parent to look at, but off until they turn it on. */
  review?: boolean
}

export interface Channel extends ChannelConfig {
  avatar: string
  description: string
}

export interface Video {
  id: string
  c: string
  title: string
  desc: string
  /** ISO publish date */
  pub: string
  /** seconds */
  dur: number
  views: number
  /** Made for Kids: playable, but never tracked. */
  mfk?: boolean
  /** has a high resolution thumbnail */
  hd?: boolean
  /** topic ids, strongest first */
  tp: string[]
}

export interface Catalog {
  generatedAt: string
  dim: number
  channels: Channel[]
  videos: Video[]
}

export interface Item {
  v: Video
  ch: Channel
  vec?: Int8Array
  /** popularity relative to its own channel (z-score of log views) */
  pop: number
}
