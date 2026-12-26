import { readFile } from 'node:fs/promises'
import preact from '@preact/preset-vite'
import type { Connect, Plugin } from 'vite'
import { defineConfig } from 'vitest/config'

/** BESTUBE_DEMO=1 serves the made-up test catalog instead of public/data. It is never part of a build. */
function demoData(): Plugin {
  const serve: Connect.NextHandleFunction = async (req, res, next) => {
    const m = /\/data\/(catalog\.json|vectors\.bin)/.exec(req.url ?? '')
    if (!process.env.BESTUBE_DEMO || !m) return next()
    res.setHeader('Content-Type', m[1].endsWith('json') ? 'application/json' : 'application/octet-stream')
    res.end(await readFile(new URL(`./tests/fixture/${m[1]}`, import.meta.url)))
  }
  return {
    name: 'demo-data',
    configureServer: (s) => void s.middlewares.use(serve),
    configurePreviewServer: (s) => void s.middlewares.use(serve),
  }
}

export default defineConfig({
  base: './',
  plugins: [preact(), demoData()],
  worker: { format: 'es' },
  build: { target: 'es2022' },
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
})
