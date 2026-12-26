import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { isAllowed, type Library, loadLibrary, refreshLocal } from '../lib/catalog.ts'
import { t } from '../lib/i18n.ts'
import { limitStatus } from '../lib/limits.ts'
import { makePin, validPin } from '../lib/pin.ts'
import { getState, update, useStore } from '../lib/store.ts'
import { Icon, type IconName, Logo } from './icons.tsx'
import { ChannelPage, Channels, Home, LibraryPage, Search, Settings, TopicPicker } from './pages.tsx'
import { ImportButton, Parent } from './parent.tsx'
import { Empty, go, Toast } from './shared.tsx'
import { Watch } from './watch.tsx'

const parse = () => {
  const [page = '', ...rest] = location.hash.replace(/^#\/?/, '').split('/')
  let arg = rest.join('/')
  try { arg = decodeURIComponent(arg) } catch { /* a half-typed address */ }
  return { page, arg }
}

const scrolls = new Map<string, number>()
function useRoute() {
  const [r, set] = useState(parse)
  useEffect(() => {
    let cur = location.hash
    let back = false
    history.scrollRestoration = 'manual'
    const onScroll = () => scrolls.set(cur, scrollY)
    const onPop = () => (back = true)
    const onHash = () => {
      const y = back ? scrolls.get(location.hash) ?? 0 : 0
      cur = location.hash
      back = false
      set(parse())
      requestAnimationFrame(() => requestAnimationFrame(() => scrollTo(0, y)))
    }
    // Following a link also fires popstate, so tell them apart by the click just before it.
    const onClick = () => setTimeout(() => (back = false))
    addEventListener('scroll', onScroll, { passive: true }); addEventListener('popstate', onPop); addEventListener('hashchange', onHash); addEventListener('click', onClick)
    return () => { removeEventListener('scroll', onScroll); removeEventListener('popstate', onPop); removeEventListener('hashchange', onHash); removeEventListener('click', onClick) }
  }, [])
  return r
}

function SearchBox({ q }: { q: string }) {
  const [v, set] = useState(q)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => set(q), [q])
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === '/' && !(e.target as HTMLElement).closest('input, textarea')) { e.preventDefault(); input.current?.focus() } }
    addEventListener('keydown', k)
    return () => removeEventListener('keydown', k)
  }, [])
  return (
    <form class="search" role="search" onSubmit={(e) => { e.preventDefault(); if (v.trim()) { go(`search/${encodeURIComponent(v.trim())}`); input.current?.blur() } }}>
      <input ref={input} type="search" enterkeyhint="search" value={v} onInput={(e) => set(e.currentTarget.value)} placeholder={t('search')} aria-label={t('search')} />
      <button aria-label={t('search')}><Icon name="search" size={20} /></button>
    </form>
  )
}

function Onboarding({ reload }: { reload: () => Promise<void> }) {
  const s = useStore()
  const [step, setStep] = useState(s.parent.pin ? 1 : 0)
  const [pin, setPin] = useState('')
  if (step === 0) return (
    <main class="onboard">
      <Logo />
      <h1>Primero, los papás</h1>
      <p>Crea un PIN de 4 a 8 números. Con él apruebas canales y pones límites. Que el niño no lo vea.</p>
      <form onSubmit={async (e) => { e.preventDefault(); if (!validPin(pin)) return; const saved = await makePin(pin); update((x) => (x.parent.pin = saved)); setStep(1) }}>
        <label>PIN<input type="password" inputMode="numeric" autocomplete="new-password" maxLength={8} value={pin} onInput={(e) => setPin(e.currentTarget.value.replace(/\D/g, ''))} autofocus /></label>
        <button class="btn sun" disabled={!validPin(pin)}>Guardar PIN</button>
      </form>
      <p>¿Se borraron los datos o cambiaste de dispositivo? Recupera todo con tu copia.</p>
      <ImportButton reload={reload} onDone={() => getState().parent.pin && setStep(1)} />
    </main>
  )
  return (
    <main class="onboard">
      <Logo />
      <h1>{t('pickTopics')}</h1>
      <p>{t('pickTopicsHint')}</p>
      <TopicPicker value={s.topics} onChange={(v) => update((x) => (x.topics = v))} />
      <button class="btn sun" disabled={s.topics.length < 3} onClick={() => update((x) => (x.onboarded = true))}>{t('start')}</button>
    </main>
  )
}

const NAV: [string, 'home' | 'channels' | 'library' | 'settings' | 'parent', IconName][] = [['', 'home', 'home'], ['channels', 'channels', 'channels'], ['library', 'library', 'library'], ['settings', 'settings', 'settings'], ['parent', 'parent', 'lock']]

export function App() {
  const s = useStore()
  const { page, arg } = useRoute()
  const [lib, setLib] = useState<Library | null>(null)
  const [, tick] = useState(0)
  const reload = async () => setLib(await loadLibrary())

  useEffect(() => {
    reload().then(() => refreshLocal(getState().parent.apiKey)).then((changed) => { if (changed) reload() })
    const id = setInterval(() => tick((n) => n + 1), 15000) // so limits by the clock take effect on their own
    return () => clearInterval(id)
  }, [])
  useEffect(() => {
    document.documentElement.dataset.theme = s.theme
    document.documentElement.lang = s.lang
  }, [s.theme, s.lang])

  const p = s.parent
  const gate = JSON.stringify([p.channels, p.blockedVideos, p.blockedWords, p.topicWeights])
  const items = useMemo(() => lib?.items.filter((i) => isAllowed(i, getState())) ?? [], [lib, gate])

  if (!s.onboarded && page !== 'parent') return <Onboarding reload={reload} />
  if (!lib) return <div class="boot"><Logo /></div>

  const props = { lib, items }
  const limit = limitStatus(s)
  const body = () => {
    if (page === 'parent') return <Parent lib={lib} reload={reload} />
    if (page === 'settings') return <Settings />
    if (!limit.ok) return <Empty icon="later" title={t(limit.why === 'time' ? 'timeUp' : 'hoursUp')} hint={limit.why === 'time' ? t('timeUpHint') : t('hoursUpHint', { a: p.hours.from, b: p.hours.to })} />
    if (page === 'watch') {
      const item = items.find((i) => i.v.id === arg)
      return item ? <Watch key={arg} {...props} item={item} /> : <Empty icon="no" title={t('notAvailable')} hint={t('notAvailableHint')}><a class="btn" href="#/">{t('goHome')}</a></Empty>
    }
    if (page === 'channel') return <ChannelPage {...props} id={arg} />
    if (page === 'channels') return <Channels {...props} />
    if (page === 'search') return <Search {...props} q={arg} />
    if (page === 'library') return <LibraryPage {...props} tab={arg} />
    return <Home {...props} />
  }
  return (
    <div class={`shell page-${page || 'home'}`}>
      <header class="top"><a href="#/" aria-label="BesTube"><Logo /></a><SearchBox q={page === 'search' ? arg : ''} /></header>
      <nav class="nav">{NAV.map(([href, label, icon]) => <a key={href} href={`#/${href}`} aria-current={page === href ? 'page' : undefined}><Icon name={icon} /><span>{t(label)}</span></a>)}</nav>
      <main>{body()}</main>
      <Toast />
    </div>
  )
}
