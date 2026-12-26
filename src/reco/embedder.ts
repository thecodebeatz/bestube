import { quantize, TOPICS } from '../lib/topics.ts'

export const MODEL = 'Xenova/all-MiniLM-L6-v2'
export const DIM = 384

/** Same model and precision in GitHub Actions and in the browser worker, so the vectors are comparable. */
export async function createEmbedder(onProgress?: (p: any) => void) {
  const { pipeline } = await import('@huggingface/transformers')
  const pipe = await pipeline('feature-extraction', MODEL, { dtype: 'q8', progress_callback: onProgress })
  const embed = async (texts: string[]): Promise<Int8Array[]> => {
    const out: Int8Array[] = []
    for (let i = 0; i < texts.length; i += 32) {
      const t = await pipe(texts.slice(i, i + 32), { pooling: 'mean', normalize: true })
      const data = t.data as Float32Array
      for (let j = 0; j * DIM < data.length; j++) out.push(quantize(data.subarray(j * DIM, (j + 1) * DIM)))
    }
    return out
  }
  return { embed, topics: () => embed(TOPICS.map((t) => t.prompt)) }
}
