import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

// El e2e corre contra `vite preview`, sin el runtime de Tauri: el núcleo
// Rust no está disponible ahí. Este mock sustituye la capa Tauri
// (`window.__TAURI_INTERNALS__.invoke`, la única función que usa
// `@tauri-apps/api` para `invoke`) por sesiones reales de chess.js, así el
// test ejercita el cableado del componente contra el contrato IPC real
// (`new_game` / `legal_moves` / `make_move`). En la app Tauri responde el
// core Rust; el mock solo existe para la vista previa web y no cambia lo
// que el componente hace: pedir jugadas legales al core y solo permitir
// esas.
const require = createRequire(import.meta.url)
const chessJsSrc = readFileSync(
  require.resolve('chess.js/dist/cjs/chess.js'),
  'utf8',
).replace(/\/\/# sourceMappingURL=.*$/, '')

const mockTauriInit =
  'const module = { exports: {} };\n' +
  'const exports = module.exports;\n' +
  chessJsSrc +
  '\n' +
  'const __Chess = module.exports.Chess;\n' +
  'const __sessions = new Map();\n' +
  'let __nextId = 1;\n' +
  'window.__TAURI_INTERNALS__ = {\n' +
  '  invoke: async (cmd, args) => {\n' +
  "    if (cmd === 'new_game') {\n" +
  "      const id = 'game-' + __nextId++;\n" +
  '      __sessions.set(id, new __Chess());\n' +
  '      return id;\n' +
  '    }\n' +
  "    if (cmd === 'legal_moves') {\n" +
  '      return new __Chess(args.fen).moves();\n' +
  '    }\n' +
  "    if (cmd === 'make_move') {\n" +
  '      const game = __sessions.get(args.gameId);\n' +
  "      if (!game) throw new Error('partida no encontrada: ' + args.gameId);\n" +
  '      const move = game.move(args.san);\n' +
  '      return { fen: game.fen(), san: move.san };\n' +
  '    }\n' +
  "    throw new Error('comando no simulado en el mock: ' + cmd);\n" +
  '  },\n' +
  '};\n'

test.beforeEach(async ({ page }) => {
  await page.addInitScript(mockTauriInit)
})

test('arrastrar d2-d4 mueve el peón', async ({ page }) => {
  await page.goto('/')
  // `force: true` porque la cuadrícula `[data-square]` es un gancho de
  // testeo con `pointer-events: none` (nunca intercepta la entrada del
  // tablero): el clic real cae sobre el tablero de chessground, que es
  // quien gestiona el arrastre. La comprobación de Playwright de "qué
  // elemento recibe el puntero" fallaría sin él; el arrastre en sí es el
  // mismo (ratón de d2 a d4).
  await page
    .locator('[data-square="d2"]')
    .dragTo(page.locator('[data-square="d4"]'), { force: true })
  await expect(page.locator('[data-square="d4"] [data-piece="wP"]')).toBeVisible()
})
test('soltar en casilla ilegal rebota', async ({ page }) => {
  await page.goto('/')
  await page
    .locator('[data-square="e2"]')
    .dragTo(page.locator('[data-square="e5"]'), { force: true })
  await expect(page.locator('[data-square="e2"] [data-piece="wP"]')).toBeVisible()
})
