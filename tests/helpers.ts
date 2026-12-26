import { readFileSync } from 'node:fs'
import { buildLibrary } from '../src/lib/catalog.ts'

const read = (f: string) => readFileSync(new URL(`./fixture/${f}`, import.meta.url))
export const library = () => buildLibrary(JSON.parse(read('catalog.json').toString()), new Int8Array(read('vectors.bin')))
export const NOW = Date.parse('2026-12-23T18:00:00Z')
