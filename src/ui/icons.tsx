const P = {
  home: 'M4 11 12 4l8 7v9h-5v-6H9v6H4z',
  channels: 'M4 5h16v11H4zM8 20h8M10.5 8.5v4l3.5-2z',
  library: 'M4 7v13h13M8 4h12v12H8zM12.5 7.5v5l4-2.5z',
  history: 'M4.5 9A8 8 0 1 1 4 12M4 5v4h4M12 8v4.5l3 2',
  like: 'M4 11h3v9H4zM7 11l4-7c1.500 0 2.500 1 2.200 2.500L12.600 10H18a2 2 0 0 1 2 2.400l-1.200 6A2 2 0 0 1 16.800 20H7',
  later: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16M12 8v4.500l3 2',
  search: 'M10.500 4a6.500 6.500 0 1 0 0 13 6.500 6.500 0 0 0 0-13M15.500 15.500 20 20',
  lock: 'M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3',
  more: 'M12 5.500v.01M12 12v.01M12 18.500v.01',
  back: 'M19 12H5M11 6l-6 6 6 6',
  no: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16M6.500 6.500l11 11',
  settings: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4',
  close: 'M6 6l12 12M18 6 6 18',
  play: 'M8 5v14l11-7z',
  replay: 'M5 12a7 7 0 1 0 2.500-5.400M8 3v4h4',
  check: 'M5 12.500 10 17l9-10',
}
export type IconName = keyof typeof P
export const Icon = ({ name, size = 24 }: { name: IconName; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill={name === 'play' ? 'currentColor' : 'none'} stroke="currentColor" stroke-width={name === 'more' ? 3 : 1.8} stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={P[name]} /></svg>
)
export const Logo = () => (
  <span class="logo"><svg width="26" height="32" viewBox="14 10 36 44" aria-hidden="true"><path d="M14 16a6 6 0 0 1 6-6h24a6 6 0 0 1 6 6v32a6 6 0 0 1-6 6H20a6 6 0 0 1-6-6z" fill="var(--sun)" /><path d="M27 22.500v19a1.600 1.600 0 0 0 2.500 1.300l13-9.500a1.600 1.600 0 0 0 0-2.600l-13-9.500a1.600 1.600 0 0 0-2.500 1.300z" fill="#14161c" /></svg>BesTube</span>
)
