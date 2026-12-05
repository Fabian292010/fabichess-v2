// Mock de Tauri para los e2e (vista previa web, sin runtime Rust).
//
// El e2e corre contra `vite preview`, sin el runtime de Tauri: el núcleo
// Rust no está disponible ahí. Este mock sustituye la capa Tauri
// (`window.__TAURI_INTERNALS__.invoke`, la única función que usa
// `@tauri-apps/api` para `invoke`) por sesiones reales de chess.js, así
// los tests ejercitan el cableado de los componentes contra el contrato
// IPC real (`new_game` / `legal_moves` / `make_move` /
// `analyze_position`). En la app Tauri responde el core Rust; el mock
// solo existe para la vista previa web y no cambia lo que el componente
// hace: pedir jugadas legales al core y solo permitir esas.
//
// `analyze_position` es honesto: no inventa evaluación (`scoreCp` y
// `mateIn` son null) y devuelve como mejor jugada la primera jugada
// legal de chess.js para el FEN dado.
//
// Ganchos de solo-test (`window.__MOCK_*`, leídos en cada `invoke`):
// `__MOCK_ANALYZE_DELAY_MS` retrasa `analyze_position`,
// `__MOCK_NEWGAME_DELAY_MS` retrasa `new_game` y
// `__MOCK_NEWGAME_FAIL_ONCE` hace fallar una sola vez `new_game`.
// Solo los activan los specs; sin ellos el mock se comporta igual.
import type { Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const chessJsSrc = readFileSync(
  require.resolve('chess.js/dist/cjs/chess.js'),
  'utf8',
).replace(/\/\/# sourceMappingURL=.*$/, '')

export const mockTauriInit =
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
"      if (window.__MOCK_NEWGAME_FAIL_ONCE) {\n" +
"        window.__MOCK_NEWGAME_FAIL_ONCE = false;\n" +
"        throw new Error('fallo simulado al crear la partida');\n" +
"      }\n" +
"      if (window.__MOCK_NEWGAME_DELAY_MS) {\n" +
"        await new Promise((r) => setTimeout(r, window.__MOCK_NEWGAME_DELAY_MS));\n" +
"      }\n" +
  "      const id = 'game-' + __nextId++;\n" +
  '      __sessions.set(id, new __Chess());\n' +
  '      return id;\n' +
  '    }\n' +
  "    if (cmd === 'legal_moves') {\n" +
  '      return new __Chess(args.fen).moves();\n' +
  '    }\n' +
  "    if (cmd === 'analyze_position') {\n" +
"      if (window.__MOCK_ANALYZE_DELAY_MS) {\n" +
"        await new Promise((r) => setTimeout(r, window.__MOCK_ANALYZE_DELAY_MS));\n" +
"      }\n" +
  '      const game = new __Chess(args.fen);\n' +
  '      const moves = game.moves({ verbose: true });\n' +
  "      if (moves.length === 0) throw new Error('sin jugadas legales');\n" +
  '      const best = moves[0];\n' +
  "      const uci = best.from + best.to + (best.promotion || '');\n" +
  '      return { scoreCp: null, mateIn: null, bestMove: uci, pv: [uci] };\n' +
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

export async function installTauriMock(page: Page): Promise<void> {
  await page.addInitScript(mockTauriInit)
}
