import { getState } from './store.ts'

const en = {
  home: 'Home', channels: 'Channels', library: 'Library', history: 'History', liked: 'Liked', later: 'Watch later', keep: 'Keep watching',
  search: 'Search', parent: 'Parents', all: 'For you', newest: 'New', upNext: 'Up next', why: 'Why this video?', notInterested: 'Not interested',
  save: 'Watch later', saved: 'Saved', like: 'Like', views: 'views', undo: 'Undo', removed: 'Got it. You’ll see less of this.',
  similar: 'Because you watched “{x}”', channel: 'You like this channel', topic: 'You like {x}', fresh: 'It’s new', popular: 'One of this channel’s hits', explore: 'Something different: {x}',
  similarNow: 'Similar to “{x}”',
  emptyFeed: 'Nothing to show yet', emptyFeedHint: 'Ask a parent to turn on some channels.',
  noResults: 'No videos for “{x}”', noResultsHint: 'Try fewer words, or pick a topic on Home.',
  emptyList: 'Nothing here yet', emptyListHint: 'Videos you watch, like or save will show up here.',
  notAvailable: 'This video isn’t available', notAvailableHint: 'It’s not in the approved list.', goHome: 'Go home',
  timeUp: 'That’s all for today', timeUpHint: 'You used up your watching time. It resets tomorrow.', hoursUp: 'BesTube is resting', hoursUpHint: 'Come back between {a} and {b}.',
  left: '{x} min left', watchAgain: 'Watch again', playNext: 'Play next', playError: 'This video can’t play here', playErrorHint: 'The channel may have turned it off. Try another one.',
  pickTopics: 'What are you into?', pickTopicsHint: 'Pick at least 3. You can change them later.', start: 'Start watching', autoplay: 'Autoplay', theme: 'Theme', auto: 'Auto', light: 'Light', dark: 'Dark',
  language: 'Language', settings: 'Settings', editTopics: 'My topics', more: 'Show more', clear: 'Clear history', cleared: 'History cleared', loading: 'Loading…', offline: 'Player didn’t load. Check your connection.', videos: 'videos', menu: 'More options', close: 'Close',
}
const es: typeof en = {
  home: 'Inicio', channels: 'Canales', library: 'Biblioteca', history: 'Historial', liked: 'Me gusta', later: 'Ver más tarde', keep: 'Seguir viendo',
  search: 'Buscar', parent: 'Papás', all: 'Para ti', newest: 'Nuevos', upNext: 'A continuación', why: '¿Por qué este video?', notInterested: 'No me interesa',
  save: 'Ver más tarde', saved: 'Guardado', like: 'Me gusta', views: 'vistas', undo: 'Deshacer', removed: 'Listo. Verás menos de esto.',
  similar: 'Porque viste «{x}»', channel: 'Te gusta este canal', topic: 'Te gusta: {x}', fresh: 'Es nuevo', popular: 'De lo más visto del canal', explore: 'Algo distinto: {x}',
  similarNow: 'Parecido a «{x}»',
  emptyFeed: 'Todavía no hay nada', emptyFeedHint: 'Pídele a tus papás que activen canales.',
  noResults: 'No hay videos de «{x}»', noResultsHint: 'Usa menos palabras o escoge un tema en Inicio.',
  emptyList: 'Todavía no hay nada aquí', emptyListHint: 'Aquí salen los videos que veas, guardes o te gusten.',
  notAvailable: 'Este video no está disponible', notAvailableHint: 'No está en la lista aprobada.', goHome: 'Ir al inicio',
  timeUp: 'Eso es todo por hoy', timeUpHint: 'Ya usaste tu tiempo. Mañana empieza de nuevo.', hoursUp: 'BesTube está descansando', hoursUpHint: 'Vuelve entre las {a} y las {b}.',
  left: 'Quedan {x} min', watchAgain: 'Ver otra vez', playNext: 'Ver el siguiente', playError: 'Este video no se puede ver aquí', playErrorHint: 'Puede que el canal lo haya desactivado. Prueba otro.',
  pickTopics: '¿Qué te gusta?', pickTopicsHint: 'Escoge al menos 3. Luego puedes cambiarlos.', start: 'Empezar', autoplay: 'Autoplay', theme: 'Tema', auto: 'Auto', light: 'Claro', dark: 'Oscuro',
  language: 'Idioma', settings: 'Ajustes', editTopics: 'Mis temas', more: 'Mostrar más', clear: 'Borrar historial', cleared: 'Historial borrado', loading: 'Cargando…', offline: 'El player no cargó. Revisa la conexión.', videos: 'videos', menu: 'Más opciones', close: 'Cerrar',
}

export type Key = keyof typeof en
export const t = (k: Key, vars: Record<string, string | number> = {}) =>
  (getState().lang === 'es' ? es : en)[k].replace(/\{(\w+)\}/g, (_, v) => String(vars[v] ?? ''))

export const fmtDuration = (s: number) => {
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = String(Math.floor(s % 60)).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`
}
export const fmtViews = (n: number) => new Intl.NumberFormat(getState().lang, { notation: 'compact', maximumFractionDigits: 1 }).format(n)
export function fmtAgo(iso: string | number) {
  const d = (Date.now() - new Date(iso).getTime()) / 86400e3
  const f = new Intl.RelativeTimeFormat(getState().lang, { numeric: 'auto' })
  if (d < 1) return f.format(0, 'day')
  if (d < 7) return f.format(-Math.floor(d), 'day')
  if (d < 30) return f.format(-Math.floor(d / 7), 'week')
  if (d < 365) return f.format(-Math.floor(d / 30), 'month')
  return f.format(-Math.floor(d / 365), 'year')
}
