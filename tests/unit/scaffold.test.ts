import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'

describe('tokens de diseño', () => {
  it('define el botón principal naranja vivo', () => {
    // Vitest vacía los imports de CSS (también con `?raw`), así que el
    // CSS se lee del disco: la aserción es la misma del plan.
    const css = readFileSync(
      fileURLToPath(new URL('../../src/index.css', import.meta.url)),
      'utf8',
    )
    expect(css).toContain('--color-primary')
  })
})
