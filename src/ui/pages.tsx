import { useEffect, useMemo, useState } from 'preact/hooks'
import { t } from '../lib/i18n.ts'
import { getState, update, useStore } from '../lib/store.ts'
import { TOPICS, topicLabel } from '../lib/topics.ts'
import { toggle, trackSearch } from '../lib/track.ts'
import type { Item } from '../lib/types.ts'
import { type Rec, recommend, search } from '../reco/engine.ts'
import { Icon } from './icons.tsx'
import { Avatar, Card, Empty, Grid, type PageProps, toast } from './shared.tsx'

/** The feed stays put while moving around and is rebuilt once the child has watched, liked or rejected something. */
let feed: { key: string; recs: Rec[] } | null = null
function feedFor(items: Item[], topic: string): Rec[] {
  const s = getState()
  const key = [topic, items.length, s.topics, JSON.stringify(s.parent.weights), JSON.stringify(s.parent.topicWeights), JSON.stringify(s.parent.channelWeights), Object.keys(s.likes), Object.values(s.history).map((h) => h.plays + (h.frac > 0.5 ? 0.5 : 0))].join('|')
  if (feed?.key !== key) {
    const recs = topic === 'new'
      ? [...items].sort((a, b) => b.v.pub.localeCompare(a.v.pub)).slice(0, 120).map((item) => ({ item, score: 0, reason: { kind: 'fresh' as const } }))
      : recommend(items, s, { n: 120, topic: topic || undefined })
    feed = { key, recs }
  }
  return feed.recs
}

export function Home({ items }: PageProps) {
  const s = useStore()
  const [topic, setTopic] = useState('')
  const present = useMemo(() => new Set(items.flatMap((i) => i.v.tp)), [items])
  const recs = useMemo(() => feedFor(items, topic), [items, topic])
  const keep = items.filter((i) => { const h = s.history[i.v.id]; return h && h.sec > 30 && h.frac < 0.9 }).sort((a, b) => s.history[b.v.id].last - s.history[a.v.id].last).slice(0, 4)
  if (!items.length) return <Empty icon="channels" title={t('emptyFeed')} hint={t('emptyFeedHint')} />
  const chips = [['', t('all')], ['new', t('newest')], ...TOPICS.filter((x) => present.has(x.id)).map((x) => [x.id, x.label[s.lang]])]
  return (
    <>
      <div class="chips" role="group">{chips.map(([id, label]) => <button key={id} class="chip" aria-pressed={topic === id} onClick={() => { setTopic(id); scrollTo(0, 0) }}>{label}</button>)}</div>
      {!topic && keep.length > 0 && <section><h2>{t('keep')}</h2><div class="grid">{keep.map((i) => <Card key={i.v.id} item={i} />)}</div><hr /></section>}
      <Grid key={topic} recs={recs} />
    </>
  )
}

export function ChannelPage({ lib, items, id }: PageProps & { id: string }) {
  const ch = lib.channels.find((c) => c.id === id)
  const mine = items.filter((i) => i.ch.id === id).sort((a, b) => b.v.pub.localeCompare(a.v.pub))
  if (!ch || !mine.length) return <Empty icon="channels" title={t('notAvailable')} hint={t('notAvailableHint')}><a class="btn" href="#/">{t('goHome')}</a></Empty>
  return (
    <>
      <header class="ch-head"><Avatar ch={ch} size={88} /><div><h1>{ch.title}</h1><p>{mine.length} {t('videos')}</p><p class="clamp">{ch.description}</p></div></header>
      <Grid key={id} recs={mine} />
    </>
  )
}

export function Channels({ lib, items }: PageProps) {
  const s = useStore()
  const has = new Set(items.map((i) => i.ch.id))
  return (
    <>
      <h1>{t('channels')}</h1>
      <div class="ch-grid">{lib.channels.filter((c) => has.has(c.id)).map((c) => <a key={c.id} href={`#/channel/${c.id}`}><Avatar ch={c} size={80} /><b>{c.title}</b><span>{c.topics.map((x) => topicLabel(x, s.lang)).join(', ')}</span></a>)}</div>
    </>
  )
}

export function Search({ items, q }: PageProps & { q: string }) {
  useEffect(() => { if (q) trackSearch(q) }, [q])
  const found = useMemo(() => search(items, q, true), [items, q])
  if (!found.length) return <Empty icon="search" title={t('noResults', { x: q })} hint={t('noResultsHint')} />
  return <Grid key={q} recs={found} row />
}

const TABS = ['history', 'likes', 'later'] as const
export function LibraryPage({ lib, items, tab }: PageProps & { tab: string }) {
  const s = useStore()
  const cur = TABS.find((x) => x === tab) ?? 'history'
  const when = (id: string) => (cur === 'history' ? s.history[id]?.last : s[cur][id]) ?? 0
  const ok = new Set(items)
  const list = Object.keys(s[cur]).sort((a, b) => when(b) - when(a)).map((id) => lib.byId.get(id)).filter((i): i is Item => !!i && ok.has(i))
  const label = { history: t('history'), likes: t('liked'), later: t('later') }
  return (
    <>
      <h1>{t('library')}</h1>
      <div class="chips">{TABS.map((x) => <a key={x} class="chip" aria-current={x === cur ? 'page' : undefined} href={`#/library/${x}`}>{label[x]}</a>)}</div>
      {list.length ? <Grid key={cur} recs={list} row /> : <Empty icon={cur === 'likes' ? 'like' : cur} title={t('emptyList')} hint={t('emptyListHint')} />}
    </>
  )
}

const Seg = <T extends string>({ label, value, options, onPick }: { label: string; value: T; options: [T, string][]; onPick: (v: T) => void }) => (
  <div class="setting"><span>{label}</span><div class="seg" role="group" aria-label={label}>{options.map(([v, l]) => <button key={v} aria-pressed={v === value} onClick={() => onPick(v)}>{l}</button>)}</div></div>
)

export function Settings() {
  const s = useStore()
  return (
    <div class="narrow">
      <h1>{t('settings')}</h1>
      <Seg label={t('language')} value={s.lang} options={[['en', 'English'], ['es', 'Español']]} onPick={(v) => update((x) => (x.lang = v))} />
      <Seg label={t('theme')} value={s.theme} options={[['auto', t('auto')], ['light', t('light')], ['dark', t('dark')]]} onPick={(v) => update((x) => (x.theme = v))} />
      <h2>{t('editTopics')}</h2>
      <TopicPicker value={s.topics} onChange={(v) => update((x) => (x.topics = v))} />
      <p class="fine">BesTube uses YouTube’s player and API. <a href="https://www.youtube.com/t/terms" target="_blank" rel="noopener">YouTube Terms</a> · <a href="https://policies.google.com/privacy" target="_blank" rel="noopener">Google Privacy Policy</a>. History and likes stay on this device.</p>
    </div>
  )
}

export function TopicPicker({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const { lang } = useStore()
  return <div class="topics">{TOPICS.map((x) => { const on = value.includes(x.id); return <button key={x.id} aria-pressed={on} onClick={() => onChange(on ? value.filter((y) => y !== x.id) : [...value, x.id])}>{on && <Icon name="check" size={18} />}{x.label[lang]}</button> })}</div>
}

export const likeAction = (it: Item) => { toggle('likes', it); if (getState().likes[it.v.id]) toast(t('liked')) }
