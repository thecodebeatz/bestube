import type { ComponentChildren } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { buildBackup, parseBackup } from '../lib/backup.ts'
import { addLocal, channelOn, type Library, localChannels, refreshLocal, removeLocal, replaceLocal } from '../lib/catalog.ts'
import { fmtAgo } from '../lib/i18n.ts'
import { dayKey } from '../lib/limits.ts'
import { checkPin, makePin, validPin } from '../lib/pin.ts'
import { DEFAULT_WEIGHTS, getState, replaceState, update, useStore, type Weights } from '../lib/store.ts'
import { fold } from '../lib/text.ts'
import { TOPICS, topicLabel } from '../lib/topics.ts'
import type { ChannelConfig, Lang } from '../lib/types.ts'
import { ApiError, type ChannelInfo, parseChannelInput, resolveChannel } from '../lib/youtube.ts'
import { Icon } from './icons.tsx'
import { Avatar, toast } from './shared.tsx'

/** Unlocked until the page is left, or five minutes in the background. */
let unlocked = false
let fails = 0
let waitUntil = 0

function Lock({ onOpen }: { onOpen: () => void }) {
  const { pin } = useStore().parent
  const [v, set] = useState('')
  const [err, setErr] = useState('')
  const submit = async (e: Event) => {
    e.preventDefault()
    if (Date.now() < waitUntil) return setErr(`Espera ${Math.ceil((waitUntil - Date.now()) / 1000)} segundos.`)
    if (!pin) {
      const saved = await makePin(v)
      update((s) => (s.parent.pin = saved))
    } else if (!(await checkPin(v, pin))) {
      set('')
      if (++fails >= 5) { fails = 0; waitUntil = Date.now() + 60000; return setErr('Muchos intentos. Espera un minuto.') }
      return setErr('Ese no es el PIN.')
    }
    fails = 0
    unlocked = true
    onOpen()
  }
  return (
    <form class="onboard" onSubmit={submit}>
      <Icon name="lock" size={40} />
      <h1>{pin ? 'Módulo de papás' : 'Crea el PIN de papás'}</h1>
      <label>PIN<input type="password" inputMode="numeric" autocomplete="off" maxLength={8} value={v} onInput={(e) => { set(e.currentTarget.value.replace(/\D/g, '')); setErr('') }} autofocus /></label>
      {err && <p class="err" role="alert">{err}</p>}
      <button class="btn sun" disabled={!validPin(v)}>{pin ? 'Entrar' : 'Guardar PIN'}</button>
    </form>
  )
}

const Toggle = ({ on, label, set }: { on: boolean; label: string; set: (v: boolean) => void }) => (
  <label class="switch"><input type="checkbox" checked={on} aria-label={label} onChange={(e) => set(e.currentTarget.checked)} /><i /></label>
)
const Slider = ({ label, value, min = 0, max = 2, step = 0.25, show, set }: { label: string; value: number; min?: number; max?: number; step?: number; show: string; set: (v: number) => void }) => (
  <label class="slider"><span>{label}</span><input type="range" min={min} max={max} step={step} value={value} onInput={(e) => set(Number(e.currentTarget.value))} /><output>{show}</output></label>
)
const Setting = ({ label, hint, children }: { label: string; hint?: string; children: ComponentChildren }) => <div class="setting"><span>{label}{hint && <small>{hint}</small>}</span>{children}</div>
const amount = (v: number) => (v === 0 ? 'Oculto' : v < 1 ? 'Menos' : v === 1 ? 'Normal' : 'Más')

function download(name: string, text: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

async function exportAll() {
  try {
    download('bestube-copia.json', buildBackup(getState(), await localChannels()))
  } catch {
    toast('No se pudieron leer los canales agregados, así que no se hizo la copia.')
  }
}

async function restore(text: string) {
  const before = getState()
  const b = parseBackup(text, before)
  const when = b.exportedAt ? ` del ${new Date(b.exportedAt).toLocaleString('es')}` : ''
  const what = b.channels ? 'Reemplaza todo lo que hay en este dispositivo, incluidos el PIN y los canales agregados.' : 'Es una copia antigua: reemplaza gustos, historial y reglas, y deja el PIN y los canales agregados como están.'
  if (before.onboarded && !confirm(`¿Importar la copia${when}? ${what}`)) return false
  replaceState(b.state)
  try {
    if (b.channels) await replaceLocal(b.channels)
  } catch (e) {
    replaceState(before)
    throw e
  }
  return true
}

/** Also on the first screen, which is where one lands after the site data is erased. */
export function ImportButton({ reload, onDone }: { reload: () => Promise<void>; onDone?: () => void }) {
  const file = useRef<HTMLInputElement>(null)
  const [err, setErr] = useState('')
  const pick = async (e: { currentTarget: HTMLInputElement }) => {
    const input = e.currentTarget
    const f = input.files?.[0]
    if (!f) return
    setErr('')
    try {
      if (await restore(await f.text())) {
        await reload()
        onDone?.()
        toast('Copia importada')
        // Old channel data is refreshed, or dropped after 30 days, as on every start.
        if (await refreshLocal(getState().parent.apiKey)) await reload()
      }
    } catch (x) {
      setErr(`${(x as Error).message || 'No se pudo guardar'}. No se cambió nada.`)
    } finally {
      input.value = ''
    }
  }
  return (
    <>
      <button type="button" class="btn" onClick={() => file.current?.click()}>Importar copia</button>
      <input ref={file} type="file" accept=".json,application/json" hidden aria-label="Archivo de la copia" onChange={pick} />
      {err && <p class="err" role="alert">{err}</p>}
    </>
  )
}

const explain = (e: unknown) => {
  if (e instanceof ApiError) {
    if (/quota|rateLimit/i.test(e.reason)) return 'Se acabó la cuota de hoy de la API. Vuelve a intentar mañana.'
    if (e.status === 400 || e.status === 403) return `YouTube rechazó la clave. Revisa que tenga la YouTube Data API v3 activa y que permita este dominio (${location.origin}).`
  }
  return e instanceof TypeError ? 'No hay conexión con YouTube.' : (e as Error).message
}

function AddChannel({ lib, reload }: { lib: Library; reload: () => Promise<void> }) {
  const s = useStore()
  const [input, setInput] = useState('')
  const [found, setFound] = useState<ChannelInfo | null>(null)
  const [lang, setLang] = useState<Lang>('en')
  const [topics, setTopics] = useState<string[]>([])
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')
  const key = s.parent.apiKey
  const run = async (fn: () => Promise<void>) => { setErr(''); try { await fn() } catch (e) { setErr(explain(e)) } finally { setBusy('') } }
  const look = (e: Event) => {
    e.preventDefault()
    run(async () => {
      const ref = parseChannelInput(input)
      if (!ref) throw new Error('Pega el enlace del canal, su @nombre o el enlace de cualquiera de sus videos.')
      setBusy('Buscando…')
      const c = await resolveChannel(ref, key)
      if (!c) throw new Error('No encontré ese canal.')
      if (lib.channels.some((x) => x.id === c.id)) throw new Error(`${c.title} ya está en la lista de abajo.`)
      setFound(c)
    })
  }
  const approve = () => run(async () => {
    const r = await addLocal(found!, { lang, topics }, key, setBusy)
    await reload()
    toast(`${found!.title}: ${r.count} videos${r.semantic ? '' : '. No se pudo analizar el contenido; se recomendará solo por tema y canal.'}`)
    setFound(null); setInput(''); setTopics([])
  })
  if (!key) return <p class="note">Para agregar canales desde aquí, pon primero la clave de YouTube en la pestaña Ajustes.</p>
  return (
    <div class="panel">
      <form class="inline" onSubmit={look}><input value={input} onInput={(e) => setInput(e.currentTarget.value)} placeholder="@canal, enlace del canal o de un video" aria-label="Canal" /><button class="btn sun" disabled={!!busy || !input.trim()}>Buscar canal</button></form>
      {busy && <p role="status">{busy}</p>}
      {err && <p class="err" role="alert">{err}</p>}
      {found && !busy && (
        <div class="preview">
          <div class="ch-row"><Avatar ch={{ ...found, lang, topics, weight: 1 }} size={56} /><div><b>{found.title}</b><small>{found.description || 'Sin descripción'}</small><a href={`https://www.youtube.com/channel/${found.id}`} target="_blank" rel="noopener">Revisarlo en YouTube</a></div></div>
          <Setting label="Idioma"><div class="seg">{(['en', 'es'] as const).map((l) => <button key={l} aria-pressed={lang === l} onClick={() => setLang(l)}>{l === 'en' ? 'Inglés' : 'Español'}</button>)}</div></Setting>
          <p>Escoge uno o dos temas:</p>
          <div class="topics">{TOPICS.map((x) => <button key={x.id} aria-pressed={topics.includes(x.id)} onClick={() => setTopics(topics.includes(x.id) ? topics.filter((y) => y !== x.id) : [...topics, x.id].slice(-2))}>{x.label.es}</button>)}</div>
          <div class="actions"><button class="btn sun" disabled={!topics.length} onClick={approve}>Aprobar canal</button><button class="btn" onClick={() => setFound(null)}>Descartar</button></div>
        </div>
      )}
    </div>
  )
}

function ChannelsTab({ lib, reload }: { lib: Library; reload: () => Promise<void> }) {
  const s = useStore()
  const count = new Map<string, number>()
  for (const i of lib.items) count.set(i.ch.id, (count.get(i.ch.id) ?? 0) + 1)
  const exportConfig = () => {
    const list: ChannelConfig[] = lib.channels.filter((c) => channelOn(c, s) || !lib.local.has(c.id)).map((c) => ({
      id: c.id, handle: c.handle, title: c.title, lang: c.lang, topics: c.topics, weight: Math.round(c.weight * (s.parent.channelWeights[c.id] ?? 1) * 100) / 100, ...(!channelOn(c, s) && { review: true }),
    }))
    download('channels.json', `[\n${list.map((c) => `  ${JSON.stringify(c)}`).join(',\n')}\n]\n`)
  }
  return (
    <>
      <AddChannel lib={lib} reload={reload} />
      <div class="list">
        {lib.channels.map((c) => {
          const on = channelOn(c, s)
          return (
            <div class="ch-row" key={c.id} data-off={!on || undefined}>
              <Avatar ch={c} size={44} />
              <div><b>{c.title}</b><small>{count.get(c.id) ?? 0} videos · {c.topics.map((x) => topicLabel(x, 'es')).join(', ')}{lib.local.has(c.id) && ' · solo en este dispositivo'}{c.review && s.parent.channels[c.id] === undefined && ' · por revisar'}</small></div>
              {on && <Slider label="Cuánto sale" value={s.parent.channelWeights[c.id] ?? 1} min={0.25} show={amount(s.parent.channelWeights[c.id] ?? 1)} set={(v) => update((x) => (x.parent.channelWeights[c.id] = v))} />}
              {lib.local.has(c.id) && <button class="btn" onClick={async () => { if (confirm(`¿Quitar ${c.title}?`)) { await removeLocal(c.id); await reload() } }}>Quitar</button>}
              <Toggle on={on} label={`Aprobar ${c.title}`} set={(v) => update((x) => (x.parent.channels[c.id] = v))} />
            </div>
          )
        })}
      </div>
      {!lib.channels.length && <p class="note">El catálogo está vacío. Guarda el secreto YT_API_KEY en GitHub y corre el workflow, o agrega canales aquí con tu clave.</p>}
      <p class="fine">Lo que cambies aquí vale solo en este dispositivo. Para llevarlo a todos, descarga la lista y reemplaza <code>config/channels.json</code> en el repositorio.</p>
      <button class="btn" onClick={exportConfig}>Descargar channels.json</button>
    </>
  )
}

function ContentTab({ lib }: { lib: Library }) {
  const s = useStore()
  const [word, setWord] = useState('')
  const [q, setQ] = useState('')
  const w = s.parent.weights
  const names: Record<keyof Weights, string> = { similarity: 'Parecido a lo que ha visto', channel: 'Canales que le gustan', topic: 'Temas que le gustan', fresh: 'Videos recientes', popular: 'Éxitos de cada canal', explore: 'Descubrir cosas nuevas' }
  const matches = q.trim().length > 2 ? lib.items.filter((i) => !(i.v.id in s.parent.blockedVideos) && fold(i.v.title).includes(fold(q.trim()))).slice(0, 8) : []
  return (
    <>
      <h2>Temas</h2>
      {TOPICS.map((x) => <Slider key={x.id} label={x.label.es} value={s.parent.topicWeights[x.id] ?? 1} show={amount(s.parent.topicWeights[x.id] ?? 1)} set={(v) => update((y) => (y.parent.topicWeights[x.id] = v))} />)}
      <h2>Palabras bloqueadas</h2>
      <p class="fine">Se esconde todo video que las tenga en el título o la descripción.</p>
      <form class="inline" onSubmit={(e) => { e.preventDefault(); const x = word.trim(); if (x && !s.parent.blockedWords.includes(x)) update((y) => y.parent.blockedWords.push(x)); setWord('') }}><input value={word} onInput={(e) => setWord(e.currentTarget.value)} aria-label="Palabra" placeholder="fortnite" /><button class="btn">Bloquear</button></form>
      <div class="topics">{s.parent.blockedWords.map((x) => <button key={x} aria-label={`Quitar ${x}`} onClick={() => update((y) => (y.parent.blockedWords = y.parent.blockedWords.filter((z) => z !== x)))}>{x}<Icon name="close" size={16} /></button>)}</div>
      <h2>Videos bloqueados</h2>
      <input class="field" value={q} onInput={(e) => setQ(e.currentTarget.value)} placeholder="Buscar un video por título" aria-label="Buscar video" />
      <div class="list">
        {matches.map((i) => <div class="ch-row" key={i.v.id}><div><b>{i.v.title}</b><small>{i.ch.title}</small></div><button class="btn" onClick={() => update((y) => (y.parent.blockedVideos[i.v.id] = i.v.title))}>Bloquear</button></div>)}
        {Object.entries(s.parent.blockedVideos).map(([id, title]) => <div class="ch-row" key={id} data-off><div><b>{title}</b><small>Bloqueado</small></div><button class="btn" onClick={() => update((y) => { delete y.parent.blockedVideos[id] })}>Permitir</button></div>)}
      </div>
      <h2>Algoritmo</h2>
      {(Object.keys(names) as (keyof Weights)[]).map((k) => <Slider key={k} label={names[k]} value={w[k]} max={k === 'explore' ? 0.5 : 1.5} step={0.05} show={k === 'explore' ? `${Math.round(w[k] * 100)} %` : w[k].toFixed(2)} set={(v) => update((y) => (y.parent.weights[k] = v))} />)}
      <button class="btn" onClick={() => update((y) => (y.parent.weights = { ...DEFAULT_WEIGHTS }))}>Volver a los valores iniciales</button>
    </>
  )
}

function TimeTab() {
  const s = useStore()
  const p = s.parent
  const today = dayKey(new Date())
  const days = Array.from({ length: 7 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() - 6 + i); return { d, m: Math.round((s.usage[dayKey(d)] ?? 0) / 60) } })
  const max = Math.max(1, ...days.map((x) => x.m))
  return (
    <>
      <Slider label="Minutos al día" value={p.dailyMinutes} max={240} step={15} show={p.dailyMinutes ? `${p.dailyMinutes} min` : 'Sin límite'} set={(v) => update((x) => (x.parent.dailyMinutes = v))} />
      <Setting label="Más tiempo hoy" hint={p.bonus[today] ? `Van ${p.bonus[today]} minutos extra` : 'También abre fuera del horario, solo por hoy'}><button class="btn" onClick={() => update((x) => (x.parent.bonus[today] = (x.parent.bonus[today] ?? 0) + 15))}>Dar 15 minutos</button></Setting>
      <Setting label="Horario permitido"><Toggle on={p.hours.on} label="Horario permitido" set={(v) => update((x) => (x.parent.hours.on = v))} /></Setting>
      {p.hours.on && <Setting label="Desde / hasta"><span class="inline">{(['from', 'to'] as const).map((k) => <input key={k} type="time" aria-label={k === 'from' ? 'Desde' : 'Hasta'} value={p.hours[k]} onChange={(e) => { const v = e.currentTarget.value; if (v) update((x) => (x.parent.hours[k] = v)) }} />)}</span></Setting>}
      <h2>Últimos 7 días</h2>
      <div class="bars">{days.map(({ d, m }) => <div key={+d}><b>{m}</b><i style={{ height: `${(m / max) * 90}px` }} /><span>{d.toLocaleDateString('es', { weekday: 'short' })}</span></div>)}</div>
      <p class="fine">Minutos reproducidos en este dispositivo.</p>
    </>
  )
}

function ActivityTab({ lib }: { lib: Library }) {
  const s = useStore()
  const list = Object.entries(s.history).sort((a, b) => b[1].last - a[1].last).slice(0, 60)
  return (
    <>
      {!list.length && <p class="note">Todavía no ha visto nada.</p>}
      <div class="list">{list.map(([id, h]) => { const i = lib.byId.get(id); return i && <div class="ch-row" key={id}><div><b>{i.v.title}</b><small>{i.ch.title} · vio {Math.round(h.frac * 100)} % · {fmtAgo(h.last)}{s.likes[id] ? ' · le gustó' : ''}{s.nope[id] ? ' · no le interesa' : ''}</small></div>{!(id in s.parent.blockedVideos) && <button class="btn" onClick={() => update((x) => (x.parent.blockedVideos[id] = i.v.title))}>Bloquear</button>}</div> })}</div>
      <h2>Búsquedas</h2>
      <p>{s.searches.length ? [...s.searches].reverse().slice(0, 30).map((x) => x.q).join(' · ') : 'Ninguna.'}</p>
      <p class="fine">Los videos «Made for Kids» no aparecen aquí: YouTube pide no registrarlos.</p>
      <button class="btn" onClick={() => { if (confirm('¿Borrar historial y búsquedas? El algoritmo empieza de cero, salvo los «me gusta».')) update((x) => { x.history = {}; x.shown = {}; x.searches = [] }) }}>Borrar historial</button>
    </>
  )
}

function SettingsTab({ lib, reload }: { lib: Library; reload: () => Promise<void> }) {
  const s = useStore()
  const [key, setKey] = useState(s.parent.apiKey)
  const [pin, setPin] = useState('')
  return (
    <>
      <h2>Clave de YouTube</h2>
      <p class="fine">Solo hace falta para agregar canales desde este dispositivo. Queda guardada aquí: restríngela en Google Cloud a este sitio y a la YouTube Data API v3.</p>
      <form class="inline" onSubmit={(e) => { e.preventDefault(); update((x) => (x.parent.apiKey = key.trim())); toast('Clave guardada') }}><input type="password" autocomplete="off" value={key} onInput={(e) => setKey(e.currentTarget.value)} aria-label="Clave de YouTube" /><button class="btn">Guardar</button></form>
      <Setting label="Bloquear salidas a YouTube" hint="Los enlaces dentro del player no abren youtube.com"><Toggle on={s.parent.lockPlayer} label="Bloquear salidas a YouTube" set={(v) => update((x) => (x.parent.lockPlayer = v))} /></Setting>
      <h2>Cambiar PIN</h2>
      <form class="inline" onSubmit={async (e) => { e.preventDefault(); const saved = await makePin(pin); update((x) => (x.parent.pin = saved)); setPin(''); toast('PIN cambiado') }}><input type="password" inputMode="numeric" autocomplete="new-password" maxLength={8} value={pin} onInput={(e) => setPin(e.currentTarget.value.replace(/\D/g, ''))} aria-label="PIN nuevo" /><button class="btn" disabled={!validPin(pin)}>Cambiar</button></form>
      <h2>Copia de seguridad</h2>
      <p class="fine">Guarda todo en un archivo: gustos, historial, reglas, PIN, clave de YouTube y canales agregados. Sirve para recuperarlo si se borran los datos del navegador o para pasarlo a otro dispositivo. La clave va sin cifrar, así que guarda el archivo donde solo tú lo veas y no lo publiques.</p>
      <div class="actions"><button class="btn" onClick={exportAll}>Exportar copia</button><ImportButton reload={reload} /></div>
      <p class="fine">{lib.generatedAt ? `Catálogo actualizado ${new Date(lib.generatedAt).toLocaleString('es')}.` : 'Sin catálogo publicado.'}</p>
    </>
  )
}

const TABS = ['Canales', 'Contenido', 'Tiempo', 'Actividad', 'Ajustes'] as const

export function Parent({ lib, reload }: { lib: Library; reload: () => Promise<void> }) {
  const [open, setOpen] = useState(unlocked)
  const [tab, setTab] = useState<(typeof TABS)[number]>('Canales')
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const close = () => { unlocked = false; setOpen(false) }
    const vis = () => { clearTimeout(timer); if (document.hidden) timer = setTimeout(close, 300000) }
    document.addEventListener('visibilitychange', vis)
    return () => { unlocked = false; clearTimeout(timer); document.removeEventListener('visibilitychange', vis) }
  }, [])
  if (!open) return <Lock onOpen={() => setOpen(true)} />
  return (
    <div class="parent" lang="es">
      <h1>Módulo de papás</h1>
      <div class="chips" role="tablist">{TABS.map((x) => <button key={x} role="tab" class="chip" aria-selected={tab === x} onClick={() => setTab(x)}>{x}</button>)}</div>
      {tab === 'Canales' ? <ChannelsTab lib={lib} reload={reload} /> : tab === 'Contenido' ? <ContentTab lib={lib} /> : tab === 'Tiempo' ? <TimeTab /> : tab === 'Actividad' ? <ActivityTab lib={lib} /> : <SettingsTab lib={lib} reload={reload} />}
    </div>
  )
}
