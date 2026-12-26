import { describe, expect, it } from 'vitest'
import { channelOn, isAllowed } from '../src/lib/catalog.ts'
import { limitStatus } from '../src/lib/limits.ts'
import { checkPin, makePin, validPin } from '../src/lib/pin.ts'
import { buildBackup, parseBackup } from '../src/lib/backup.ts'
import { initialState, migrate } from '../src/lib/store.ts'
import { cleanDescription, hasBlockedWord } from '../src/lib/text.ts'
import { parseChannelInput, parseDuration, toVideo } from '../src/lib/youtube.ts'
import { library } from './helpers.ts'

const raw = (o: any = {}) => ({
  id: 'abcdefghijk',
  snippet: { title: 'How magnets work', description: 'Magnets!', channelId: 'UCx', publishedAt: '2026-01-01T00:00:00Z', liveBroadcastContent: 'none', ...o.snippet },
  contentDetails: { duration: 'PT5M', ...o.contentDetails },
  status: { embeddable: true, privacyStatus: 'public', ...o.status },
  statistics: { viewCount: '10' },
})

describe('catalog filters', () => {
  it('keeps a normal video', () => expect(toVideo(raw(), 61)).toMatchObject({ dur: 300, views: 10 }))
  it.each([
    ['short', { contentDetails: { duration: 'PT45S' } }],
    ['tagged short', { snippet: { title: 'Wow #shorts' } }],
    ['live', { snippet: { liveBroadcastContent: 'live' } }],
    ['age restricted', { contentDetails: { contentRating: { ytRating: 'ytAgeRestricted' } } }],
    ['not embeddable', { status: { embeddable: false } }],
    ['unlisted', { status: { privacyStatus: 'unlisted' } }],
    ['blocked word', { snippet: { title: 'Casino tricks' } }],
  ])('drops %s', (_n, o) => expect(toVideo(raw(o), 61)).toBeNull())
  it('marks Made for Kids', () => expect(toVideo(raw({ status: { madeForKids: true } }), 61)?.mfk).toBe(true))
  it('parses durations', () => {
    expect(parseDuration('PT1H2M3S')).toBe(3723)
    expect(parseDuration('P1DT1S')).toBe(86401)
    expect(parseDuration('P0D')).toBe(0)
  })
  it('drops sponsor lines', () => expect(cleanDescription('Cool magnets\nGet 20% discount\nhttps://x.co')).toBe('Cool magnets'))
})

describe('channel input', () => {
  const id = 'UCY1kMZp36IQSyNx_9h4mpCg'
  it.each([
    [id, { id }],
    ['@MarkRober', { handle: 'MarkRober' }],
    ['https://www.youtube.com/@MarkRober/videos', { handle: 'MarkRober' }],
    ['m.youtube.com/channel/' + id, { id }],
    ['https://youtu.be/dQw4w9WgXcQ?si=1', { videoId: 'dQw4w9WgXcQ' }],
    ['https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=3', { videoId: 'dQw4w9WgXcQ' }],
    ['https://evil.com/@MarkRober', null],
    ['hola que tal', null],
  ])('%s', (s, want) => expect(parseChannelInput(s)).toEqual(want))
})

describe('parent gate', () => {
  const lib = library()
  const it0 = lib.items[0]
  const on = (f: (s: ReturnType<typeof initialState>) => void) => { const s = initialState(); f(s); return isAllowed(it0, s) }
  it('allows by default', () => expect(on(() => {})).toBe(true))
  it('paused channel', () => expect(on((s) => (s.parent.channels[it0.ch.id] = false))).toBe(false))
  it('blocked video', () => expect(on((s) => (s.parent.blockedVideos[it0.v.id] = 'x'))).toBe(false))
  it('blocked word', () => expect(on((s) => s.parent.blockedWords.push('ROBÓT'))).toBe(false))
  it('hidden topic', () => expect(on((s) => (s.parent.topicWeights[it0.v.tp[0]] = 0))).toBe(false))
  it('review channels start off', () => expect(channelOn({ ...it0.ch, review: true }, initialState())).toBe(false))
  it('matches whole words only', () => {
    expect(hasBlockedWord('Assassin history', ['ass'])).toBe(false)
    expect(hasBlockedWord('Free fire tips', ['free fire'])).toBe(true)
  })
})

describe('storage', () => {
  it('survives junk', () => {
    for (const x of [null, 3, [], {}, { history: 5, parent: 'x', lang: 'fr' }]) expect(migrate(x)).toEqual(initialState())
  })
  it('keeps data, fills gaps, drops unknown keys', () => {
    const s = migrate({ likes: { a: 1 }, junk: 1, parent: { dailyMinutes: 30, pin: { salt: 'a', hash: 'b' } } })
    expect(s.likes).toEqual({ a: 1 })
    expect(s.parent.dailyMinutes).toBe(30)
    expect(s.parent.pin).toEqual({ salt: 'a', hash: 'b' })
    expect(s.parent.weights.similarity).toBe(1)
    expect('junk' in s).toBe(false)
  })
  it('drops damaged entries only', () => {
    const s = migrate({ history: { a: null, b: { first: 1, last: 1, plays: 1, frac: 1, pos: 1, sec: 1 } }, likes: { a: 'x', b: 2 }, parent: { blockedWords: [3, 'ok'] } })
    expect(Object.keys(s.history)).toEqual(['b'])
    expect(s.likes).toEqual({ b: 2 })
    expect(s.parent.blockedWords).toEqual(['ok'])
  })
})

describe('backup', () => {
  const id = 'UCabcdefghijklmnopqrstuv'
  const vec = Int8Array.from({ length: 384 }, (_, i) => (i % 255) - 127)
  const local = () => ({ id, channel: { id, handle: 'p', title: 'Perrito ñ', lang: 'es' as const, topics: ['computers'], weight: 1, avatar: 'https://x/y.jpg', description: '' }, videos: [{ id: 'aaaaaaaaaaa', c: id, title: 'RAM', desc: '', pub: '2026-12-01T00:00:00Z', dur: 300, views: 9, mfk: true, hd: true, tp: ['computers'] }], vecs: [vec], fetchedAt: 1000 })
  const full = () => {
    const s = initialState()
    Object.assign(s, { lang: 'es', theme: 'dark', onboarded: true, autoplay: true, topics: ['space'], history: { a: { first: 1, last: 2, plays: 3, frac: 0.5, pos: 6, sec: 7 } }, likes: { a: 1 }, nope: { b: 2 }, later: { c: 3 }, shown: { d: { n: 1, last: 4 } }, searches: [{ q: 'ram', t: 5 }], usage: { '2026-12-23': 60 } })
    s.parent = { pin: { salt: 'aa', hash: 'bb' }, channels: { x: false }, blockedVideos: { v: 'T' }, blockedWords: ['w'], topicWeights: { math: 0 }, channelWeights: { x: 2 }, weights: { similarity: 0.1, channel: 0.2, topic: 0.3, fresh: 0.4, popular: 0.5, explore: 0.2 }, dailyMinutes: 45, hours: { on: true, from: '09:00', to: '19:00' }, bonus: { '2026-12-23': 15 }, lockPlayer: false, apiKey: 'KEY' }
    return s
  }
  it('brings back every setting and every added channel', () => {
    // Fails if a new setting is added without a non-default value above.
    const d = initialState() as any
    const f = full() as any
    for (const k of Object.keys(d).filter((x) => x !== 'v' && x !== 'parent')) expect(f[k], k).not.toEqual(d[k])
    for (const k of Object.keys(d.parent)) expect(f.parent[k], k).not.toEqual(d.parent[k])
    const b = parseBackup(buildBackup(full(), [local()]), initialState())
    expect(b.state).toEqual(full())
    expect(b.channels).toEqual([local()])
  })
  it('reads older copies, keeping PIN, key and channels of this device', () => {
    const old = full()
    delete old.parent.pin
    old.parent.apiKey = ''
    const cur = initialState()
    cur.parent.pin = { salt: 'cc', hash: 'dd' }
    cur.parent.apiKey = 'MINE'
    const b = parseBackup(JSON.stringify(old), cur)
    expect(b.channels).toBeNull()
    expect(b.state.likes).toEqual({ a: 1 })
    expect(b.state.parent).toMatchObject({ pin: { hash: 'dd' }, apiKey: 'MINE' })
  })
  it.each([
    ['not json', 'hola'], ['other json', '{}'], ['channels.json', '[{"id":"x"}]'], ['newer format', '{"app":"bestube","format":3}'],
    ['bad channel', buildBackup(full(), [{ ...local(), id: 'nope' }])],
    ['short vector', buildBackup(full(), [{ ...local(), vecs: [new Int8Array(3)] }])],
  ])('refuses %s', (_n, txt) => expect(() => parseBackup(txt, initialState())).toThrow())
})

describe('PIN', () => {
  it('checks', async () => {
    const p = await makePin('1234')
    expect(await checkPin('1234', p)).toBe(true)
    expect(await checkPin('1235', p)).toBe(false)
    expect(validPin('12a4')).toBe(false)
  })
})

describe('limits', () => {
  const at = (h: number, m = 0) => new Date(2026, 11, 23, h, m)
  it('daily minutes and bonus', () => {
    const s = initialState()
    s.parent.dailyMinutes = 10
    s.usage['2026-12-23'] = 600
    expect(limitStatus(s, at(10))).toEqual({ ok: false, why: 'time' })
    s.parent.bonus['2026-12-23'] = 15
    expect(limitStatus(s, at(10))).toEqual({ ok: true, leftSec: 900 })
    s.parent.dailyMinutes = 0
    expect(limitStatus(s, at(10)).ok).toBe(true)
  })
  it('hours, including overnight', () => {
    const s = initialState()
    s.parent.hours = { on: true, from: '08:00', to: '20:30' }
    expect(limitStatus(s, at(20, 29)).ok).toBe(true)
    expect(limitStatus(s, at(20, 30))).toEqual({ ok: false, why: 'hours' })
    s.parent.hours = { on: true, from: '22:00', to: '06:00' }
    expect(limitStatus(s, at(23)).ok).toBe(true)
    expect(limitStatus(s, at(12)).ok).toBe(false)
  })
})
