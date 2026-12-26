import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  workers: 4,
  timeout: 20000,
  use: { baseURL: 'http://localhost:4199', serviceWorkers: 'block', trace: 'retain-on-failure' },
  projects: [
    { name: 'computador', use: { viewport: { width: 1440, height: 900 } } },
    { name: 'celular', use: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } },
  ],
  webServer: { command: 'npx vite build && npx vite preview --port 4199 --strictPort', url: 'http://localhost:4199', env: { BESTUBE_DEMO: '1' }, reuseExistingServer: false },
})
