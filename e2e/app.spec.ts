import { readFileSync } from 'node:fs'
import { expect, type Page, test } from '@playwright/test'

/** Stands in for YouTube: plays as soon as it loads and lets the test end the video. */
const FAKE_API = `
window.YT = { Player: class {
  constructor(el, o) { this.t = 0; this.at = Date.now(); this.o = o; window.fake = this }
  getPlayerState() { return this.done ? 0 : 1 }
  getCurrentTime() { return this.done ? 400 : (Date.now() - this.at) / 1000 }
  getDuration() { return 400 }
  finish() { this.done = true; this.o.events.onStateChange({ data: 0 }) }
}}; window.onYouTubeIframeAPIReady()`

async function setup(page: Page, state?: object) {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route('https://www.youtube.com/iframe_api', (r) => r.fulfill({ contentType: 'text/javascript', body: FAKE_API }))
  await page.route('https://www.youtube-nocookie.com/**', (r) => r.fulfill({ contentType: 'text/html', body: '<body style="background:#246">player' }))
  await page.route('https://i.ytimg.com/**', (r) => r.abort())
  if (state) await page.addInitScript((s) => { if (!localStorage.bestube) localStorage.bestube = JSON.stringify(s) }, { v: 1, onboarded: true, topics: ['animals', 'space', 'coding'], ...state })
  return errors
}
const titles = (page: Page) => page.locator('main .grid h3').allTextContents()
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
const makePinAndEnter = async (page: Page) => {
  await page.goto('/#/parent')
  await page.getByLabel('PIN').fill('4321')
  await page.getByRole('button', { name: 'Guardar PIN' }).click()
  await expect(page.getByRole('heading', { name: 'Módulo de papás' })).toBeVisible()
}

test('first run, watch, and the feed changes', async ({ page }) => {
  const errors = await setup(page)
  await page.goto('/')
  await page.getByLabel('PIN').fill('1234')
  await page.getByRole('button', { name: 'Guardar PIN' }).click()
  for (const x of ['Animals', 'Space']) await page.getByRole('button', { name: x }).click()
  await expect(page.getByRole('button', { name: 'Start watching' })).toBeDisabled()
  await page.getByRole('button', { name: 'Computers' }).click()
  await page.getByRole('button', { name: 'Start watching' }).click()
  await expect(page.locator('main .grid h3').first()).toBeVisible()
  const before = await titles(page)
  await page.locator('main .grid h3 a').first().click()
  await expect(page.locator('iframe.player')).toHaveAttribute('src', /youtube-nocookie\.com\/embed\/demo.*rel=0/)
  await expect(page.locator('iframe.player')).toHaveAttribute('sandbox', /^(?!.*allow-popups)/)
  await page.waitForFunction(() => 'fake' in window)
  await page.waitForTimeout(2500)
  await page.evaluate(() => (window as any).fake.finish())
  await expect(page.locator('iframe.player')).toHaveCount(0)
  await expect(page.getByText('Play next')).toBeVisible()
  await page.goto('/#/')
  await expect.poll(() => titles(page)).not.toEqual(before)
  await page.goto('/#/library')
  await expect(page.getByRole('heading', { name: before[0] })).toBeVisible()
  expect(errors).toEqual([])
})

test('feed stays the same when going back', async ({ page }) => {
  await setup(page, {})
  await page.goto('/')
  await expect(page.locator('main .grid h3').first()).toBeVisible()
  const before = await titles(page)
  await page.goto('/#/channels')
  const avatar = await page.locator('.ch-grid .avatar').first().boundingBox()
  expect([avatar?.width, avatar?.height]).toEqual([80, 80])
  await page.goBack()
  expect(await titles(page)).toEqual(before)
})

test('a paused channel disappears from feed, search, channel page and direct link', async ({ page }) => {
  await setup(page, {})
  await makePinAndEnter(page)
  await page.getByLabel('Aprobar Octopus Hour').uncheck({ force: true })
  await page.goto('/#/')
  await expect(page.locator('main .grid h3').first()).toBeVisible()
  await expect(page.locator('main').getByText('Octopus Hour')).toHaveCount(0)
  await page.getByRole('searchbox').fill('octopus')
  await page.getByRole('searchbox').press('Enter')
  await expect(page.getByText('No videos for “octopus”')).toBeVisible()
  await page.goto('/#/watch/demo04x00zz')
  await expect(page.getByText('This video isn’t available')).toBeVisible()
  await expect(page.locator('iframe')).toHaveCount(0)
  await page.reload()
  await expect(page.getByText('This video isn’t available')).toBeVisible()
})

test('time runs out while watching, and a parent gives more', async ({ page }) => {
  await setup(page, { usage: { [today()]: 595 }, parent: { dailyMinutes: 10 } })
  await page.goto('/#/watch/demo05x00zz')
  await expect(page.getByText('1 min left')).toBeVisible()
  await expect(page.getByText('That’s all for today')).toBeVisible({ timeout: 12000 })
  await expect(page.locator('iframe')).toHaveCount(0)
  await makePinAndEnter(page)
  await page.getByRole('tab', { name: 'Tiempo' }).click()
  await page.getByRole('button', { name: 'Dar 15 minutos' }).click()
  await page.goto('/#/watch/demo05x00zz')
  await expect(page.locator('iframe.player')).toBeVisible()
})

test('Made for Kids videos leave no trace', async ({ page }) => {
  await setup(page, {})
  await page.goto('/#/watch/demo09x09zz')
  await page.waitForFunction(() => 'fake' in window)
  await page.waitForTimeout(6500)
  await page.goto('/#/library')
  await expect(page.getByText('Nothing here yet')).toBeVisible()
  await page.waitForTimeout(400)
  const s = await page.evaluate(() => JSON.parse(localStorage.bestube))
  expect(s.history).toEqual({})
  expect(Object.values(s.usage)[0]).toBeGreaterThan(3)
})

test('wrong PIN is refused, and the panel locks again on leaving', async ({ page }) => {
  await setup(page, {})
  await makePinAndEnter(page)
  await page.goto('/#/')
  await expect(page.locator('main .grid h3').first()).toBeVisible()
  await page.goto('/#/parent')
  await page.getByLabel('PIN').fill('1111')
  await page.getByRole('button', { name: 'Entrar' }).click()
  await expect(page.getByText('Ese no es el PIN.')).toBeVisible()
})

test('not interested hides a video, and undo brings it back', async ({ page }) => {
  await setup(page, {})
  await page.goto('/')
  const card = page.locator('main .grid .card').first()
  const title = await card.locator('h3').innerText()
  await card.getByRole('button', { name: 'More options' }).click()
  await expect(page.getByText('Why this video?')).toBeVisible()
  await page.getByRole('button', { name: 'Not interested' }).click()
  await expect(page.locator('main h3', { hasText: title })).toHaveCount(0)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.locator('main h3', { hasText: title }).first()).toBeVisible()
})

const fakeChannel = async (page: Page) => {
  const id = 'UCabcdefghijklmnopqrstuv'
  await page.route('https://www.googleapis.com/youtube/v3/**', (r) => {
    const u = new URL(r.request().url())
    const kind = u.pathname.split('/').pop()
    const items = kind === 'channels' ? [{ id, snippet: { title: 'Perrito Tech', customUrl: '@perrito', description: 'RAM y FPS', thumbnails: {} } }]
      : kind === 'playlistItems' ? [{ contentDetails: { videoId: 'aaaaaaaaaaa' } }]
      : [{ id: 'aaaaaaaaaaa', snippet: { title: 'What is DDR5?', description: '', channelId: id, publishedAt: '2026-12-01T00:00:00Z' }, contentDetails: { duration: 'PT6M' }, status: { embeddable: true, privacyStatus: 'public' }, statistics: { viewCount: '9' } }]
    return r.fulfill({ json: { items } })
  })
  // Without the model the channel must still be added.
  await page.route(/huggingface\.co|jsdelivr/, (r) => r.abort())
}
const addPerrito = async (page: Page) => {
  await page.getByLabel('Canal', { exact: true }).fill('https://www.youtube.com/@perrito')
  await page.getByRole('button', { name: 'Buscar canal' }).click()
  await page.getByRole('button', { name: 'Computadores' }).click()
  await page.getByRole('button', { name: 'Aprobar canal' }).click()
  await expect(page.getByLabel('Aprobar Perrito Tech')).toBeChecked({ timeout: 15000 })
}

test('parent adds a channel with an API key', async ({ page }) => {
  await setup(page, { parent: { apiKey: 'k' } })
  await fakeChannel(page)
  await makePinAndEnter(page)
  await addPerrito(page)
  await page.goto('/#/watch/aaaaaaaaaaa')
  await expect(page.getByRole('heading', { name: 'What is DDR5?' })).toBeVisible()
})

/** Everything saved in this browser, vectors as plain lists. */
const everything = (page: Page) => page.evaluate(() => new Promise<any>((ok) => {
  const r = indexedDB.open('bestube')
  r.onsuccess = () => { r.result.transaction('channels').objectStore('channels').getAll().onsuccess = (e) => { r.result.close(); ok({ keys: Object.keys(localStorage), state: JSON.parse(localStorage.bestube), channels: (e.target as any).result }) } }
}))

test('a copy brings everything back after the site data is erased', async ({ page, browser }, info) => {
  const errors = await setup(page, { theme: 'dark', likes: { demo01x01zz: 1 }, history: { demo05x02zz: { first: 1, last: 2, plays: 1, frac: 0.5, pos: 60, sec: 60 } }, searches: [{ q: 'ram', t: 1 }], parent: { apiKey: 'k', dailyMinutes: 45, blockedWords: ['fortnite'] } })
  await fakeChannel(page)
  await makePinAndEnter(page)
  await addPerrito(page)
  await page.getByLabel('Aprobar Octopus Hour').uncheck({ force: true })
  await page.getByRole('tab', { name: 'Ajustes' }).click()
  const wait = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Exportar copia' }).click()
  const d = await wait
  expect(d.suggestedFilename()).toBe('bestube-copia.json')
  const path = info.outputPath('bestube-copia.json')
  await d.saveAs(path)
  await page.waitForTimeout(500)
  const before = await everything(page)
  expect(before.keys).toEqual(['bestube'])
  expect(before.channels).toHaveLength(1)

  // A browser that has never seen BesTube is the same as one whose data was erased.
  const { viewport, isMobile, hasTouch } = info.project.use
  const clean = await browser.newContext({ viewport, isMobile, hasTouch, serviceWorkers: 'block', baseURL: info.project.use.baseURL })
  const p2 = await clean.newPage()
  errors.push(...(await setup(p2)))
  await fakeChannel(p2)
  await p2.goto('/')
  await expect(p2.getByText('Primero, los papás')).toBeVisible()
  await p2.getByLabel('Archivo de la copia').setInputFiles(path)
  await expect(p2.getByText('Copia importada')).toBeVisible()
  const after = await everything(p2)
  // The restored Home already counts the videos it shows.
  after.state.shown = before.state.shown
  expect(after).toEqual(before)
  await p2.goto('/#/channels')
  await expect(p2.locator('main').getByText('Perrito Tech')).toBeVisible()
  await expect(p2.locator('main').getByText('Octopus Hour')).toHaveCount(0)
  await p2.goto('/#/parent')
  await p2.getByLabel('PIN').fill('4321')
  await p2.getByRole('button', { name: 'Entrar' }).click()
  await expect(p2.getByRole('heading', { name: 'Módulo de papás' })).toBeVisible()
  await clean.close()
  expect(errors).toEqual([])
})

test('importing replaces only after confirming, and a bad file changes nothing', async ({ page }) => {
  await setup(page, { likes: { demo01x01zz: 1 }, parent: { apiKey: 'k' } })
  await fakeChannel(page)
  await makePinAndEnter(page)
  await addPerrito(page)
  await page.getByRole('tab', { name: 'Ajustes' }).click()
  const wait = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Exportar copia' }).click()
  const good = JSON.parse(readFileSync(await (await wait).path(), 'utf8'))
  await page.waitForTimeout(500)
  const before = await everything(page)
  const put = (o: object | string) => page.getByLabel('Archivo de la copia').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)) })

  await put('hola')
  await expect(page.getByRole('alert')).toContainText('No se cambió nada')
  await put({ ...good, channels: [{ id: 'x' }] })
  await expect(page.getByRole('alert')).toContainText('canal dañado')
  const edited = { ...good, state: { ...good.state, likes: { demo02x02zz: 5 } }, channels: [] }
  page.once('dialog', (x) => x.dismiss())
  await put(edited)
  await page.waitForTimeout(400)
  expect(await everything(page)).toEqual(before)
  page.once('dialog', (x) => x.accept())
  await put(edited)
  await expect(page.getByText('Copia importada')).toBeVisible()
  const after = await everything(page)
  expect(after.state.likes).toEqual({ demo02x02zz: 5 })
  expect(after.channels).toEqual([])
})

test('no page scrolls sideways', async ({ page }) => {
  await setup(page, { likes: { demo01x01zz: 1 } })
  await makePinAndEnter(page)
  const fits = async (where: string) => expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), where).toBeLessThanOrEqual(0)
  for (const x of ['Canales', 'Contenido', 'Tiempo', 'Actividad', 'Ajustes']) { await page.getByRole('tab', { name: x }).click(); await fits(x) }
  for (const p of ['', 'watch/demo04x01zz', 'channels', 'library/likes', 'search/robot', 'settings']) { await page.goto(`/#/${p}`); await expect(page.locator('main')).not.toBeEmpty(); await fits(p) }
})
