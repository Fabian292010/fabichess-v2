import { defineConfig } from 'vitest/config'

// Vitest solo corre los tests unitarios. Los e2e de Playwright viven en
// tests/e2e y los corre `npx playwright test` con su propio config; sin
// esta exclusión Vitest intentaría cargarlos y fallaría.
export default defineConfig({
  test: {
    include: ['tests/unit/**/*.test.ts'],
    exclude: ['tests/e2e/**', 'node_modules', 'dist'],
  },
})
