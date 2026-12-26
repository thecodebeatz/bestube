import type { Video } from './types.ts'

export const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

export const words = (s: string) => fold(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean)

/** Whole-word (or whole-phrase) match, ignoring accents and case. */
export function hasBlockedWord(text: string, blocked: string[]): boolean {
  if (!blocked.length) return false
  const hay = ` ${words(text).join(' ')} `
  return blocked.some((b) => {
    const w = words(b).join(' ')
    return w !== '' && hay.includes(` ${w} `)
  })
}

/** Descriptions are mostly sponsor links; keep the sentences that say what the video is about. */
export function cleanDescription(d: string): string {
  return d
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !/https?:\/\/|www\.|sponsor|patreon|subscribe|discount|promo code|merch|suscr[ií]b|patrocin/i.test(l))
    .join(' ')
    .slice(0, 280)
}

export const embeddingText = (v: Pick<Video, 'title' | 'desc'>) => `${v.title}. ${v.desc}`.slice(0, 400)
