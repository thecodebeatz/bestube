import type { ComponentChildren } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import type { Library } from '../lib/catalog.ts'
import { fmtAgo, fmtDuration, fmtViews, t } from '../lib/i18n.ts'
import { useStore } from '../lib/store.ts'
import { topicLabel } from '../lib/topics.ts'
import { toggle, trackShown } from '../lib/track.ts'
import type { Channel, Item } from '../lib/types.ts'
import type { Reason, Rec } from '../reco/engine.ts'
import { Icon, type IconName } from './icons.tsx'

export interface PageProps { lib: Library; items: Item[] }

export const go = (path: string) => { location.hash = `#/${path}` }

export const reasonText = (r: Reason, now = false) =>
  r.kind === 'similar' ? t(now ? 'similarNow' : 'similar', { x: r.title })
  : r.kind === 'topic' || r.kind === 'explore' ? t(r.kind, { x: topicLabel(r.topic, useLang()) })
  : t(r.kind)
const useLang = () => useStore().lang

let showToast: (m: { text: string; undo?: () => void }) => void = () => {}
export const toast = (text: string, undo?: () => void) => showToast({ text, undo })
export function Toast() {
  const [m, set] = useState<{ text: string; undo?: () => void } | null>(null)
  showToast = set
  useEffect(() => { if (!m) return; const id = setTimeout(() => set(null), 5000); return () => clearTimeout(id) }, [m])
  return <div class="toast-area" role="status">{m && <div class="toast">{m.text}{m.undo && <button onClick={() => { m.undo!(); set(null) }}>{t('undo')}</button>}</div>}</div>
}

const hue = (s: string) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 360, 7)

export function Avatar({ ch, size = 36 }: { ch: Channel; size?: number }) {
  const [bad, setBad] = useState(false)
  const style = { width: `${size}px`, height: `${size}px`, fontSize: `${size * 0.42}px`, background: `oklch(0.45 0.09 ${hue(ch.id)})` }
  return <span class="avatar" style={style}>{ch.avatar && !bad ? <img src={ch.avatar} alt="" loading="lazy" referrerpolicy="no-referrer" onError={() => setBad(true)} /> : [...ch.title][0]}</span>
}

export function Thumb({ item, eager }: { item: Item; eager?: boolean }) {
  const s = useStore()
  const [bad, setBad] = useState(false)
  const { v } = item
  const h = s.history[v.id]
  const u = (n: string) => `https://i.ytimg.com/vi/${v.id}/${n}.jpg`
  return (
    <span class="thumb" style={{ '--h': hue(v.id) }}>
      {bad ? <span class="thumb-text">{v.title}</span> : (
        <img src={u('mqdefault')} srcset={v.hd ? `${u('mqdefault')} 320w, ${u('hq720')} 1280w` : undefined} sizes="(max-width: 700px) 100vw, 360px" alt="" loading={eager ? 'eager' : 'lazy'} decoding="async"
          onError={() => setBad(true)} onLoad={(e) => e.currentTarget.naturalWidth === 120 && setBad(true)} />
      )}
      <span class="dur">{fmtDuration(v.dur)}</span>
      {h && h.frac > 0.01 && <span class="seen"><i style={{ width: `${Math.max(4, (h.frac > 0.95 ? 1 : h.pos / v.dur) * 100)}%` }} /></span>}
    </span>
  )
}

export function Menu({ item, reason, now }: { item: Item; reason?: Reason; now?: boolean }) {
  const s = useStore()
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const off = (e: Event) => { if (e instanceof KeyboardEvent ? e.key === 'Escape' : !box.current?.contains(e.target as Node)) setOpen(false) }
    addEventListener('pointerdown', off); addEventListener('keydown', off)
    return () => { removeEventListener('pointerdown', off); removeEventListener('keydown', off) }
  }, [open])
  const act = (fn: () => void) => () => { setOpen(false); fn() }
  return (
    <div class="menu" ref={box}>
      <button class="icon-btn" aria-label={t('menu')} aria-expanded={open} onClick={() => setOpen(!open)}><Icon name="more" size={20} /></button>
      {open && (
        <div class="menu-pop">
          {reason && <p class="why"><b>{t('why')}</b>{reasonText(reason, now)}</p>}
          <button onClick={act(() => toggle('later', item))}><Icon name={s.later[item.v.id] ? 'check' : 'later'} size={20} />{t(s.later[item.v.id] ? 'saved' : 'save')}</button>
          <button onClick={act(() => { toggle('nope', item); toast(t('removed'), () => toggle('nope', item)) })}><Icon name="no" size={20} />{t('notInterested')}</button>
        </div>
      )}
    </div>
  )
}

export function Card({ item, reason, row, now, eager }: { item: Item; reason?: Reason; row?: boolean; now?: boolean; eager?: boolean }) {
  const ref = useRef<HTMLElement>(null)
  useEffect(() => {
    if (!reason || !ref.current) return
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { trackShown(item); io.disconnect() } }, { threshold: 0.7 })
    io.observe(ref.current)
    return () => io.disconnect()
  }, [item.v.id])
  const { v, ch } = item
  return (
    <article class={row ? 'card row' : 'card'} ref={ref}>
      <a href={`#/watch/${v.id}`} class="thumb-link" tabIndex={-1} aria-hidden="true"><Thumb item={item} eager={eager} /></a>
      <div class="meta">
        {!row && <a href={`#/channel/${ch.id}`} tabIndex={-1} aria-hidden="true"><Avatar ch={ch} /></a>}
        <div class="meta-text">
          <h3><a href={`#/watch/${v.id}`} title={v.title}>{v.title}</a></h3>
          <p><a href={`#/channel/${ch.id}`}>{ch.title}</a></p>
          <p>{fmtViews(v.views)} {t('views')} · {fmtAgo(v.pub)}</p>
        </div>
        <Menu item={item} reason={reason} now={now} />
      </div>
    </article>
  )
}

/** Shows a page at a time, adding more on scroll up to a point; after that it asks. */
export function Grid({ recs, row }: { recs: (Rec | Item)[]; row?: boolean }) {
  const s = useStore()
  const [n, setN] = useState(24)
  const list = recs.map((r) => ('item' in r ? { item: r.item, reason: r.reason } : { item: r, reason: undefined })).filter((r) => !(r.reason && s.nope[r.item.v.id]))
  return (
    <>
      <div class={row ? 'rows' : 'grid'}>{list.slice(0, n).map((r, i) => <Card key={r.item.v.id} item={r.item} reason={r.reason} row={row} eager={i < 6} />)}</div>
      {n < list.length && <button class="btn wide" onClick={() => setN(n + 24)}>{t('more')}</button>}
    </>
  )
}

export const Empty = ({ icon, title, hint, children }: { icon: IconName; title: string; hint?: string; children?: ComponentChildren }) => (
  <div class="empty"><Icon name={icon} size={44} /><h2>{title}</h2>{hint && <p>{hint}</p>}{children}</div>
)
