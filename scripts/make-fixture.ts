/** Made-up channels and videos (with real vectors) for tests and `BESTUBE_DEMO=1`. */
import { writeFile } from 'node:fs/promises'
import { embeddingText } from '../src/lib/text.ts'
import { assignTopics } from '../src/lib/topics.ts'
import type { Catalog, Channel, Video } from '../src/lib/types.ts'
import { createEmbedder, DIM } from '../src/reco/embedder.ts'

const D: [string, string[], string[]][] = [
  ['Robot Garage', ['inventions'], ['I Built a Robot That Climbs Walls', 'Robot Dog vs Robot Cat Race', 'Building a Robot Arm From Junk', 'My Robot Can Finally Walk', 'Giant Remote Control Robot Battle', 'A Robot That Solves a Rubik’s Cube', 'Tiny Robots That Work as a Team', 'I Made a Robot That Draws', 'Why Robots Fall Over', 'Teaching a Robot to Throw']],
  ['Workshop Kid', ['inventions', 'engineering'], ['The World’s Biggest Water Gun', 'Homemade Hovercraft That Works', 'I Built a Marble Machine', 'Catapult vs Trebuchet', 'Building a Secret Door', 'Paper Plane Launcher', 'Turning a Bike Into a Generator', 'Backyard Roller Coaster Build', 'The Perfect Treehouse', 'Automatic Candy Sorter']],
  ['Bits & Chips', ['computers'], ['What Does RAM Actually Do?', 'How Many FPS Can You See?', 'CPU vs GPU Explained', 'Why SSDs Are So Fast', 'How Wi-Fi Goes Through Walls', 'Inside a Graphics Card', '60Hz vs 144Hz vs 240Hz Monitors', 'How a Touchscreen Knows Your Finger', 'What Is Overclocking?', 'How a Keyboard Really Works']],
  ['Loop Lab', ['coding'], ['Coding a Fish Swarm Simulation', 'AI Learns to Drive a Tiny Car', 'How Pathfinding Algorithms Work', 'I Coded a Planet From Scratch', 'Neural Networks for Beginners', 'Programming Fake Evolution', 'Sorting Algorithms Race', 'Making Water With Code', 'Can AI Beat a Maze?', 'Writing My Own Programming Language']],
  ['Octopus Hour', ['animals'], ['Why Octopuses Have Three Hearts', 'The Fastest Punch in the Ocean: Mantis Shrimp', 'How Geckos Stick to Glass', 'Ants Build Bridges With Their Bodies', 'How Owls Fly in Silence', 'The Jellyfish That Never Dies', 'Do Sharks Ever Sleep?', 'Why Cats Always Land on Their Feet', 'The Secret Language of Bees', 'Dinosaurs With Feathers']],
  ['Orbit Club', ['space'], ['What Is Inside a Black Hole?', 'How to Live on Mars', 'Why Pluto Is Not a Planet', 'The Biggest Star in the Universe', 'How Rockets Land Themselves', 'A Day on the Space Station', 'What If the Moon Disappeared?', 'Saturn’s Rings Are Vanishing', 'Hunting for Alien Planets', 'How Astronauts Sleep']],
  ['Beaker Street', ['chemistry', 'physics'], ['Making Elephant Toothpaste', 'Liquid Nitrogen vs Everything', 'Metal That Melts in Your Hand', 'Growing Giant Crystals', 'Why Soap Bubbles Have Colors', 'The Slipperiest Material Ever', 'Turning Copper Into Gold Color', 'What Makes Fireworks Colorful', 'Hot Ice Experiment', 'Water That Will Not Freeze']],
  ['Number Ninja', ['math'], ['The Riddle Nobody Can Solve', 'Why Zero Changed Everything', 'The Birthday Paradox', 'Infinity Is Weirder Than You Think', 'The Math of Winning Board Games', 'Prime Numbers and Cicadas', 'Folding Paper to the Moon', 'The Monty Hall Problem', 'How Pi Was Calculated by Hand', 'Magic Squares Explained']],
  ['Old World Tales', ['history'], ['How the Pyramids Were Built', 'A Day in Ancient Rome', 'The Lost City Under the Sea', 'Vikings Were Great Sailors', 'Who Invented the Toilet?', 'The Real Story of Pompeii', 'Life in a Medieval Castle', 'The Great Library of Alexandria', 'How Samurai Trained', 'Maps That Were Wrong']],
  ['Ciencia al Vuelo', ['physics', 'body'], ['¿Por qué el cielo es azul?', '¿Qué pasa en tu cerebro cuando duermes?', 'Cómo funcionan los imanes', '¿Podemos viajar en el tiempo?', 'Por qué nos da hipo', 'La luz es muy rara', '¿Qué es la gravedad?', 'Cómo se forma un huracán', 'Por qué bostezamos', 'El sonido en el espacio']],
]

const b64 = (s: string, n: number) => Buffer.from(s).toString('base64url').replace(/[-_]/g, 'x').padEnd(n, '0').slice(0, n)
const t0 = Date.parse('2026-12-20T12:00:00Z')
const channels: Channel[] = []
const videos: Video[] = []
D.forEach(([title, topics, titles], c) => {
  const id = `UC${b64(title, 22)}`
  channels.push({ id, handle: title.replace(/\W/g, ''), title, lang: c === 9 ? 'es' : 'en', topics, weight: 1, avatar: '', description: `Demo channel: ${title}` })
  titles.forEach((t, i) =>
    videos.push({
      id: `demo${String(c).padStart(2, '0')}x${String(i).padStart(2, '0')}zz`, c: id, title: t, desc: '',
      pub: new Date(t0 - (i * 9 + c * 2) * 86400e3).toISOString(), dur: 240 + ((c * 7 + i * 13) % 20) * 45, views: 20000 * (((c + 3) * (i + 5) * 37) % 97 + 1), tp: [],
      ...(c === 9 && i === 9 && { mfk: true }),
    }))
})
const m = await createEmbedder()
const tv = await m.topics()
const vecs = await m.embed(videos.map(embeddingText))
videos.forEach((v, i) => (v.tp = assignTopics(vecs[i], tv, channels.find((c) => c.id === v.c)!.topics)))
await writeFile('tests/fixture/catalog.json', JSON.stringify({ generatedAt: new Date(t0).toISOString(), dim: DIM, channels, videos } satisfies Catalog))
await writeFile('tests/fixture/vectors.bin', Buffer.concat(vecs.map((v) => Buffer.from(v))))
for (const v of videos.filter((_, i) => i % 9 === 0)) console.log(v.title, '->', v.tp.join(','))
