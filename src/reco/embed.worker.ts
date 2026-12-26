import { assignTopics } from '../lib/topics.ts'
import { createEmbedder } from './embedder.ts'

export interface EmbedJob { texts: string[]; channelTopics: string[] }
export type EmbedReply = { vecs: Int8Array[]; topics: string[][] } | { error: string }

self.onmessage = async (e: MessageEvent<EmbedJob>) => {
  try {
    const m = await createEmbedder()
    const topicVecs = await m.topics()
    const vecs = await m.embed(e.data.texts)
    postMessage({ vecs, topics: vecs.map((v) => assignTopics(v, topicVecs, e.data.channelTopics)) } satisfies EmbedReply)
  } catch (err) {
    postMessage({ error: String(err) } satisfies EmbedReply)
  }
}
