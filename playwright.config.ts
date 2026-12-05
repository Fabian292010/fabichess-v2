import { defineConfig } from '@playwright/test'
import { existsSync } from 'node:fs'

// Puerto fijo de la vista previa: `vite preview` sirve el build en 4173.
// Reutiliza el Chromium ya descargado en ~/.cache/ms-playwright
// (chromium-1255) en vez de bajar otro navegador; si no está, Playwright
// usa su búsqueda habitual. La ruta se puede sobreescribir con
// `PLAYWRIGHT_CHROMIUM_PATH` (la fijada aquí es de esta máquina).
const cachedChromium =
  process.env.PLAYWRIGHT_CHROMIUM_PATH ??
  '/home/hatch/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome'

export default defineConfig({
  testDir: './tests/e2e',
  use: {
    baseURL: 'http://127.0.0.1:4173',
    launchOptions: existsSync(cachedChromium)
      ? { executablePath: cachedChromium }
      : {},
  },
  webServer: {
    command: 'npm run build && npm run preview -- --port 4173 --strictPort',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
})
