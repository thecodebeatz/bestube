import type { Lang } from './types.ts'

interface Topic { id: string; label: Record<Lang, string>; prompt: string }

/** `prompt` is embedded with the same model as the videos to classify each one. */
export const TOPICS: Topic[] = [
  { id: 'inventions', label: { en: 'Inventions', es: 'Inventos' }, prompt: 'building a crazy invention, robot or gadget in a workshop, DIY maker project' },
  { id: 'engineering', label: { en: 'Engineering', es: 'Ingeniería' }, prompt: 'engineering of bridges, airplanes, engines, rockets and big machines' },
  { id: 'computers', label: { en: 'Computers', es: 'Computadores' }, prompt: 'computer hardware explained: RAM, CPU, graphics cards, FPS, monitors, phones, internet' },
  { id: 'coding', label: { en: 'Coding & AI', es: 'Código e IA' }, prompt: 'programming, coding a simulation, algorithms, artificial intelligence, neural networks' },
  { id: 'space', label: { en: 'Space', es: 'Espacio' }, prompt: 'space, planets, black holes, stars, the universe, astronauts' },
  { id: 'physics', label: { en: 'Physics', es: 'Física' }, prompt: 'physics experiment: light, gravity, magnets, electricity, sound, motion' },
  { id: 'chemistry', label: { en: 'Chemistry', es: 'Química' }, prompt: 'chemistry experiment, chemical reactions, materials, liquids, acids, elements' },
  { id: 'animals', label: { en: 'Animals', es: 'Animales' }, prompt: 'animals, insects, sea creatures, dinosaurs, wildlife, evolution' },
  { id: 'body', label: { en: 'Human body', es: 'Cuerpo humano' }, prompt: 'the human body, brain, health, cells, viruses, sleep, psychology' },
  { id: 'earth', label: { en: 'Planet Earth', es: 'Planeta Tierra' }, prompt: 'planet earth, volcanoes, oceans, weather, climate, plants, geography' },
  { id: 'math', label: { en: 'Math & puzzles', es: 'Mates y acertijos' }, prompt: 'mathematics, numbers, geometry, probability, puzzles and riddles' },
  { id: 'history', label: { en: 'History', es: 'Historia' }, prompt: 'history, ancient civilizations, myths, inventors, curious places and stories' },
]

export const topicLabel = (id: string, lang: Lang) => TOPICS.find((t) => t.id === id)?.label[lang] ?? id

/** Up to two topics per video: closeness to the topic prompt, nudged by what the channel usually covers. */
export function assignTopics(vec: Int8Array | undefined, topicVecs: Int8Array[], channelTopics: string[]): string[] {
  if (!vec) return channelTopics.slice(0, 2)
  const s = TOPICS.map((t, i) => ({ id: t.id, s: cos(vec, topicVecs[i]) + (channelTopics.includes(t.id) ? 0.1 : 0) })).sort((a, b) => b.s - a.s)
  if (s[0].s < 0.18) return channelTopics.slice(0, 2)
  return s.slice(0, 2).filter((x, i) => i === 0 || x.s > Math.max(0.2, s[0].s - 0.12)).map((x) => x.id)
}

/** Vectors are unit length scaled to 127. */
export function cos(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let d = 0
  for (let i = 0; i < a.length; i++) d += a[i] * b[i]
  return d / 16129
}

export function quantize(x: ArrayLike<number>): Int8Array {
  let n = 0
  for (let i = 0; i < x.length; i++) n += x[i] * x[i]
  n = Math.sqrt(n) || 1
  return Int8Array.from(x, (y) => Math.round((y / n) * 127))
}
