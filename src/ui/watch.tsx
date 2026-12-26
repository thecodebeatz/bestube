import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { fmtAgo, fmtViews, t } from '../lib/i18n.ts'
import { limitStatus } from '../lib/limits.ts'
import { getState, update, useStore } from '../lib/store.ts'
import { toggle, trackOpen, trackProgress } from '../lib/track.ts'
import type { Item } from '../lib/types.ts'
import { related } from '../reco/engine.ts'
import { Icon } from './icons.tsx'
import { likeAction } from './pages.tsx'
import { Avatar, Card, Empty, go, type PageProps, Thumb } from './shared.tsx'

declare global { interface Window { YT?: any; onYouTubeIframeAPIReady?: () => void } }

let apiReady: Promise<void> | null = null
function loadApi(): Promise<void> {
  apiReady ??= new Promise<void>((ok, no) => {
    if (window.YT?.Player) return ok()
    window.onYouTubeIframeAPIReady = () => ok()
    const s = document.createElement('script')
    s.src = 'https://www.youtube.com/iframe_api'
    s.onerror = () => no(new Error('iframe_api'))
    document.head.append(s)
    setTimeout(() => no(new Error('timeout')), 12000)
  }).catch((e) => { apiReady = null; throw e })
  return apiReady
}

type Phase = 'play' | 'ended' | 'error' | 'offline'

function Player({ item, onPhase }: { item: Item; onPhase: (p: Phase) => void }) {
  const frame = useRef<HTMLIFrameElement>(null)
  const player = useRef<any>(null)
  // Built once per video: changing the address later would restart it.
  const src = useMemo(() => {
    const h = getState().history[item.v.id]
    const start = h && h.frac < 0.9 && h.pos > 10 ? Math.floor(h.pos) : 0
    const q = new URLSearchParams({ enablejsapi: '1', autoplay: '1', rel: '0', playsinline: '1', hl: getState().lang, origin: location.origin, ...(start && { start: String(start) }) })
    return `https://www.youtube-nocookie.com/embed/${item.v.id}?${q}`
  }, [item.v.id])

  useEffect(() => {
    let dead = false
    let last = 0
    let pending = 0
    const save = () => {
      const p = player.current
      if (!pending || !p?.getCurrentTime) return
      trackProgress(item, pending, p.getCurrentTime(), p.getDuration())
      pending = 0
    }
    trackOpen(item)
    loadApi().then(() => {
      if (dead) return
      player.current = new window.YT.Player(frame.current, {
        events: {
          onStateChange: (e: any) => { if (e.data === 0) { save(); onPhase('ended') } },
          onError: () => onPhase('error'),
        },
      })
    }, () => !dead && onPhase('offline'))
    const tick = setInterval(() => {
      const now = performance.now()
      const playing = player.current?.getPlayerState?.() === 1
      // The cap keeps a sleeping computer from counting as watching.
      if (playing && last) pending += Math.min(3, (now - last) / 1000)
      last = playing ? now : 0
      if (pending >= 5 || (!playing && pending)) save()
    }, 1000)
    const keys = (e: KeyboardEvent) => {
      const p = player.current
      if (!p?.getPlayerState || e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement).closest('input, textarea, select')) return
      const onButton = (e.target as HTMLElement).closest('a, button')
      const k = e.key.toLowerCase()
      const seek = (d: number) => p.seekTo(p.getCurrentTime() + d, true)
      if (k === 'k' || (k === ' ' && !onButton)) p.getPlayerState() === 1 ? p.pauseVideo() : p.playVideo()
      else if (k === 'j') seek(-10)
      else if (k === 'l') seek(10)
      else if (k === 'arrowleft') seek(-5)
      else if (k === 'arrowright') seek(5)
      else if (k === 'm') p.isMuted() ? p.unMute() : p.mute()
      else if (k === 'f') frame.current?.requestFullscreen?.()
      else return
      e.preventDefault()
    }
    addEventListener('keydown', keys)
    return () => { dead = true; save(); clearInterval(tick); removeEventListener('keydown', keys) }
  }, [item.v.id])

  // Without allow-popups, the title and end cards inside the player cannot open youtube.com.
  const sandbox = getState().parent.lockPlayer ? { sandbox: 'allow-scripts allow-same-origin allow-presentation' } : {}
  return <iframe ref={frame} class="player" src={src} title={item.v.title} allow="autoplay; encrypted-media; fullscreen; picture-in-picture" allowFullScreen referrerpolicy="strict-origin-when-cross-origin" {...sandbox} />
}

export function Watch({ items, item }: PageProps & { item: Item }) {
  const s = useStore()
  const [phase, setPhase] = useState<Phase>('play')
  const [round, setRound] = useState(0)
  const [open, setOpen] = useState(false)
  const next = useMemo(() => related(items, item, getState(), 20), [items, item])
  const shown = next.filter((r) => !s.nope[r.item.v.id])
  const { v, ch } = item
  const limit = limitStatus(s)

  useEffect(() => { document.title = `${v.title} – BesTube`; return () => { document.title = 'BesTube' } }, [v.id])
  const onPhase = (p: Phase) => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
    if (p === 'ended' && getState().autoplay && shown[0]) return go(`watch/${shown[0].item.v.id}`)
    setPhase(p)
  }

  return (
    <div class="watch">
      <div class="watch-main">
        <div class="stage">
          {phase === 'play' ? <Player key={round} item={item} onPhase={onPhase} />
            : phase === 'ended' ? (
              <div class="end">
                {shown[0] && <a class="end-next" href={`#/watch/${shown[0].item.v.id}`}><Thumb item={shown[0].item} eager /><span><small>{t('upNext')}</small><b>{shown[0].item.v.title}</b></span></a>}
                <div class="end-actions">
                  {shown[0] && <a class="btn sun" href={`#/watch/${shown[0].item.v.id}`}><Icon name="play" size={20} />{t('playNext')}</a>}
                  <button class="btn" onClick={() => { setRound(round + 1); setPhase('play') }}><Icon name="replay" size={20} />{t('watchAgain')}</button>
                </div>
              </div>
            ) : <Empty icon="no" title={t(phase === 'error' ? 'playError' : 'offline')} hint={phase === 'error' ? t('playErrorHint') : undefined}><button class="btn" onClick={() => { setRound(round + 1); setPhase('play') }}><Icon name="replay" size={20} />{t('watchAgain')}</button></Empty>}
        </div>
        <h1 class="watch-title">{v.title}</h1>
        <div class="watch-bar">
          <a class="ch-link" href={`#/channel/${ch.id}`}><Avatar ch={ch} size={40} /><b>{ch.title}</b></a>
          <div class="actions">
            <button class="btn" aria-pressed={!!s.likes[v.id]} onClick={() => likeAction(item)}><Icon name="like" size={20} />{t('like')}</button>
            <button class="btn" aria-pressed={!!s.later[v.id]} onClick={() => toggle('later', item)}><Icon name={s.later[v.id] ? 'check' : 'later'} size={20} />{t(s.later[v.id] ? 'saved' : 'save')}</button>
          </div>
        </div>
        <button class="desc" aria-expanded={open} onClick={() => setOpen(!open)}><b>{fmtViews(v.views)} {t('views')} · {fmtAgo(v.pub)}</b>{v.desc && <span class={open ? '' : 'clamp'}>{v.desc}</span>}</button>
      </div>
      <aside>
        <div class="aside-head"><h2>{t('upNext')}</h2><label class="switch"><input type="checkbox" checked={s.autoplay} onChange={(e) => update((x) => (x.autoplay = e.currentTarget.checked))} /><i />{t('autoplay')}</label></div>
        {limit.ok && limit.leftSec <= 600 && <p class="left">{t('left', { x: Math.ceil(limit.leftSec / 60) })}</p>}
        <div class="side-list">{shown.map((r) => <Card key={r.item.v.id} item={r.item} reason={r.reason} row now />)}</div>
      </aside>
    </div>
  )
}
