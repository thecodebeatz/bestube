import type { State } from './store.ts'

export const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

const minutes = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number)
  return h * 60 + m
}

export type LimitStatus = { ok: true; leftSec: number } | { ok: false; why: 'time' | 'hours' }

export function limitStatus(s: State, now = new Date()): LimitStatus {
  const p = s.parent
  const day = dayKey(now)
  const bonus = p.bonus[day] ?? 0
  if (p.hours.on && !bonus) {
    const n = now.getHours() * 60 + now.getMinutes()
    const a = minutes(p.hours.from)
    const b = minutes(p.hours.to)
    const inside = a <= b ? n >= a && n < b : n >= a || n < b
    if (!inside) return { ok: false, why: 'hours' }
  }
  if (!p.dailyMinutes) return { ok: true, leftSec: Infinity }
  const leftSec = (p.dailyMinutes + bonus) * 60 - (s.usage[day] ?? 0)
  return leftSec > 0 ? { ok: true, leftSec } : { ok: false, why: 'time' }
}
