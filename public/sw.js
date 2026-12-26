// Network first, cache as a fallback: the app opens offline and never gets stuck on an old version.
const CACHE = 'bestube-v1'
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET' || url.origin !== location.origin) return
  const hashed = url.pathname.includes('/assets/')
  e.respondWith((async () => {
    const cache = await caches.open(CACHE)
    // One stored copy per file: vectors.bin?v=... replaces the previous one.
    const key = url.origin + url.pathname + (url.pathname.endsWith('.bin') ? '' : url.search)
    if (hashed) {
      const hit = await cache.match(key)
      if (hit) return hit
    }
    try {
      const res = await fetch(e.request)
      if (res.ok) await cache.put(key, res.clone())
      return res
    } catch (err) {
      const hit = await cache.match(key)
      if (hit) return hit
      throw err
    }
  })())
})
