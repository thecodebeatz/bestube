/** Builds public/data/{catalog.json,vectors.bin} from config/channels.json. Needs YT_API_KEY. */
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { embeddingText } from '../src/lib/text.ts'
import { assignTopics } from '../src/lib/topics.ts'
import type { Catalog, Channel, ChannelConfig, Video } from '../src/lib/types.ts'
import { getChannels, getChannelVideos } from '../src/lib/youtube.ts'
import { createEmbedder, DIM, MODEL } from '../src/reco/embedder.ts'

const OUT = 'public/data'
const CACHE = '.cache/vectors.json'
/** YouTube's rules: stored API data must be refreshed or dropped after 30 days. */
const MAX_AGE = 29 * 86400e3

const readJson = async <T>(p: string): Promise<T | null> => readFile(p, 'utf8').then(JSON.parse, () => null)

const key = process.env.YT_API_KEY
const config: ChannelConfig[] = (await readJson<ChannelConfig[]>('config/channels.json'))!
const stored = await readJson<Catalog>(`${OUT}/catalog.json`)
const prev = stored && Date.now() - Date.parse(stored.generatedAt) < MAX_AGE ? stored : null

function keepPrevious(why: string): never {
  if (prev) {
    console.warn(`::warning::${why}. Se mantiene el catálogo del ${prev.generatedAt}.`)
    process.exit(0)
  }
  console.error(`::error::${why}, y no hay un catálogo reciente que reutilizar.`)
  process.exit(1)
}

if (!key) keepPrevious('Falta YT_API_KEY')

const info = await getChannels(config.map((c) => c.id), key).catch((e) => keepPrevious(`La API falló: ${e.message}`))

const channels: Channel[] = []
const videos: Video[] = []
let fresh = 0
const queue = [...config]
await Promise.all(
  Array.from({ length: 5 }, async () => {
    for (let c = queue.shift(); c; c = queue.shift()) {
      const i = info.get(c.id)
      const old = prev?.channels.find((x) => x.id === c.id)
      try {
        if (!i) throw new Error('el canal no existe')
        const vs = await getChannelVideos(c.id, key)
        channels.push({ ...c, ...i, handle: i.handle || c.handle })
        videos.push(...vs)
        fresh++
        console.log(`${c.title}: ${vs.length}`)
      } catch (e) {
        console.warn(`::warning::${c.title}: ${(e as Error).message}${old ? ' (se usa lo anterior)' : ''}`)
        if (old) {
          channels.push({ ...old, ...c })
          videos.push(...prev!.videos.filter((v) => v.c === c.id))
        }
      }
    }
  }),
)
if (!fresh || !videos.length) keepPrevious('Ningún canal se pudo actualizar')

const order = new Map(config.map((c, i) => [c.id, i]))
channels.sort((a, b) => order.get(a.id)! - order.get(b.id)!)
videos.sort((a, b) => order.get(a.c)! - order.get(b.c)! || b.pub.localeCompare(a.pub))

const cache = (await readJson<Record<string, string>>(CACHE)) ?? {}
const keyOf = (v: Video) => createHash('sha1').update(MODEL + embeddingText(v)).digest('base64url')
const model = await createEmbedder()
const topicVecs = await model.topics()
const missing = videos.filter((v) => !cache[keyOf(v)])
console.log(`Vectores: ${missing.length} nuevos de ${videos.length}`)
const made = await model.embed(missing.map(embeddingText))
missing.forEach((v, i) => (cache[keyOf(v)] = Buffer.from(made[i]).toString('base64')))

const bin = Buffer.alloc(videos.length * DIM)
const used: Record<string, string> = {}
videos.forEach((v, i) => {
  const k = keyOf(v)
  used[k] = cache[k]
  const b = Buffer.from(cache[k], 'base64')
  b.copy(bin, i * DIM)
  v.tp = assignTopics(new Int8Array(b), topicVecs, channels.find((c) => c.id === v.c)!.topics)
})

await mkdir(OUT, { recursive: true })
await mkdir('.cache', { recursive: true })
await writeFile(`${OUT}/catalog.json`, JSON.stringify({ generatedAt: new Date().toISOString(), dim: DIM, channels, videos } satisfies Catalog))
await writeFile(`${OUT}/vectors.bin`, bin)
await writeFile(CACHE, JSON.stringify(used))
console.log(`Listo: ${channels.length} canales, ${videos.length} videos`)
