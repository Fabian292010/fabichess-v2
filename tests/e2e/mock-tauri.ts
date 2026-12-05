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
// `analyze_position` es honesto: no inventa evaluación de motor. Devuelve
// como `scoreCp` el balance material (P=100, C=A=300, T=500, D=900) en
// la perspectiva del bando que mueve, determinista para el FEN dado,
// y como mejor jugada la primera jugada legal de chess.js. Sin ese cp
// el panel no podría clasificar en e2e; es andamiaje de test, no una
// evaluación de cara al usuario — el camino real del motor no cambia.
//
// `classify_move` y `accuracy` replican en JS las reglas de
// `classify.rs` y `accuracy.rs` (mismos umbrales y misma fórmula); si
// las reglas Rust cambian, hay que cambiar aquí también. `import_pgn`
// parsea con chess.js (que valida la legalidad al cargar) y rechaza
// las etiquetas `Variant` y `FEN` igual que el core.
//
// `get_plan_day` devuelve la cáscara estructural (día/mes/título, sin
// lección) y `save_progress`/`load_progress` guardan el progreso en
// memoria (ver el comentario junto a `__getPlanDay`).
//
// `narrate` y `book_move` replican en JS las reglas de `coach.rs`
// (misma detección de la estructura del Gambito de Dama y misma línea
// del libro QG/Eslava, indexada por colocación + turno). La conversión
// UCI→SAN de la mejor jugada no se replica: el mock no la nombra.
//
// Ganchos de solo-test (`window.__MOCK_*`, leídos en cada `invoke`):
// `__MOCK_ANALYZE_DELAY_MS` retrasa `analyze_position`,
// `__MOCK_NEWGAME_DELAY_MS` retrasa `new_game`,
// `__MOCK_NEWGAME_FAIL_ONCE` hace fallar una sola vez `new_game`,
// `__MOCK_SAVE_FAIL_ONCE` hace fallar una sola vez `save_progress`,
// `__MOCK_ANALYZE_FAIL_ONCE` hace fallar una sola vez
// `analyze_position`, `__MOCK_LEGAL_MOVES_DELAY_MS` retrasa
// `legal_moves` y `__MOCK_CLASSIFY_SIGN` fija el signo que devuelve
// `classify_move` (para probar «Convertir en puzzle» sin depender de
// que el análisis simulado produzca un error). Solo los activan los
// specs; sin ellos el mock se comporta igual.
import type { Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const chessJsSrc = readFileSync(
  require.resolve('chess.js/dist/cjs/chess.js'),
  'utf8',
).replace(/\/\/# sourceMappingURL=.*$/, '')


export const mockTauriInit =
  'const __BOOK = {\n' +
  "  'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w': 'd4',\n" +
  "  'rnbqkbnr/pppppppp/8/8/3P4/8/PPP1PPPP/RNBQKBNR b': 'd5',\n" +
  "  'rnbqkbnr/ppp1pppp/8/3p4/3P4/8/PPP1PPPP/RNBQKBNR w': 'c4',\n" +
  "  'rnbqkbnr/ppp1pppp/8/3p4/2PP4/8/PP2PPPP/RNBQKBNR b': 'c6',\n" +
  "  'rnbqkbnr/pp2pppp/2p5/3p4/2PP4/8/PP2PPPP/RNBQKBNR w': 'Nf3',\n" +
  "  'rnbqkbnr/pp2pppp/2p5/3p4/2PP4/5N2/PP2PPPP/RNBQKB1R b': 'Nf6',\n" +
  "  'rnbqkbnr/ppp2ppp/4p3/3p4/2PP4/8/PP2PPPP/RNBQKBNR w': 'Nc3',\n" +
  '};\n' +
  'const __narrate = (fen, evalInfo, sign) => {\n' +
  '  const parts = [];\n' +
  '  const SIGNOS = { brilliant: "¡Brillante! La mejor jugada y un sacrificio que funciona.", best: "Es la mejor jugada según Stockfish.", excellent: "Excelente: casi la mejor jugada.", good: "Buena jugada: mantiene la posición.", book: "Jugada de libro: sigue la teoría de tu apertura.", forced: "Era la mejor jugada en una posición forzada, aunque cede ventaja.", inaccuracy: "Imprecisión: cede un poco de ventaja.", mistake: "Error: cede ventaja.", blunder: "Error grave: pierde material o la partida.", "missed-win": "Se escapó la victoria: había una jugada ganadora." };\n' +
  '  if (sign && SIGNOS[sign]) parts.push(SIGNOS[sign]);\n' +
  '  if (evalInfo) {\n' +
  '    if (evalInfo.mateIn != null) parts.push(evalInfo.mateIn > 0 ? "Stockfish ve mate en " + evalInfo.mateIn + " para el bando que mueve." : "El bando que mueve recibe mate en " + (-evalInfo.mateIn) + ".");\n' +
  '    else if (evalInfo.scoreCp != null) { const p = (Math.abs(evalInfo.scoreCp) / 100).toFixed(1); parts.push(evalInfo.scoreCp >= 0 ? "Stockfish evalúa la posición en +" + p + " peones a favor del bando que mueve." : "Stockfish evalúa la posición en " + p + " peones en contra del bando que mueve."); }\n' +
  '  }\n' +
  '  const coloc = (fen.split(" ")[0] || "");\n' +
  '  const sq = (file, rank) => {\n' +
  '    const row = (coloc.split("/")[8 - rank] || "");\n' +
  '    let i = 0;\n' +
  '    for (const ch of row) { if (/[1-8]/.test(ch)) i += Number(ch); else { if (i === file) return ch; i++; } }\n' +
  '    return null;\n' +
  '  };\n' +
  '  if (coloc === "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR") parts.push("Desde la posición inicial, tu libro abre con 1. d4: ocupas el centro y preparas el Gambito de Dama.");\n' +
  '  else if (__esFinal(coloc)) parts.push("Es un final: activa el rey y avanza los peones pasados; en el final el rey es una pieza más.");\n' +
  '  else if (sq(3, 4) === "P" && sq(2, 4) === "P") {\n' +
  '    if (sq(3, 5) === "p" && sq(2, 6) === "p") parts.push("Gambito de Dama, variante Eslava: las negras apoyan d5 con c6. Si toman en c4, recuperas el peón y te quedas con el centro. Sigue desarrollando: Cf3 y Cc3, y luego ataca al rey en el medio juego.");\n' +
  '    else if (sq(3, 5) === "p") parts.push("Gambito de Dama: ofreces el peón de c4 para desviar el peón de d5 y quedarte con el centro. La idea es desarrollar las piezas y atacar al rey en el medio juego, como a ti te gusta.");\n' +
  '    else parts.push("Tienes la estructura de tu Gambito de Dama con los peones en c4 y d4. Las negras no jugaron d5, así que la idea cambia: mantén el centro, desarrolla las piezas y ataca al rey en el medio juego.");\n' +
  '  }\n' +
  '  else if (sq(3, 4) === "P") parts.push("Juego con 1. d4: ya tienes el centro. La idea de tu libro es seguir con c4, el Gambito de Dama.");\n' +
  '  else parts.push("Busca jugadas que mejoren tus piezas y controlen el centro.");\n' +
  '  return parts.join(" ");\n' +
  '};\n' +
  // Final, espejo JS de `es_final` en `coach.rs`: sin damas y como
  // mucho cuatro piezas menores o torres. El final se evalúa antes que
  // las ramas de apertura, igual que en el Rust.
  'const __esFinal = (coloc) => {\n' +
  '  let damas = 0, piezas = 0;\n' +
  '  for (const c of coloc) {\n' +
  '    if (c === "q" || c === "Q") damas++;\n' +
  '    else if ("nNbBrR".includes(c)) piezas++;\n' +
  '  }\n' +
  '  return damas === 0 && piezas <= 4;\n' +
  '};\n' +
  'const module = { exports: {} };\n' +
  'const exports = module.exports;\n' +
  chessJsSrc +
  '\n' +
  'const __Chess = module.exports.Chess;\n' +
  'const __sessions = new Map();\n' +
  'let __nextId = 1;\n' +
  // Reglas de signos y precisión: espejo JS de classify.rs / accuracy.rs.
  'const __classifyMove = (antes, despues, played, best, isSacrifice) => {\n' +
  '  if (antes == null || despues == null) return played === best ? "best" : "good";\n' +
  '  const perdida = antes - despues;\n' +
  '  if (played === best) {\n' +
  '    if (isSacrifice && perdida <= 0) return "brilliant";\n' +
  '    if (perdida >= 100) return "forced";\n' +
  '    if (perdida === 0 && Math.abs(antes) <= 100 && Math.abs(despues) <= 100) return "book";\n' +
  '    return "best";\n' +
  '  }\n' +
  '  if (perdida > 300 && despues < -100) return "blunder";\n' +
  '  if (antes >= 300 && despues <= 200 && perdida >= 200) return "missed-win";\n' +
  '  if (perdida > 300) return "blunder";\n' +
  '  if (perdida >= 100) return "mistake";\n' +
  '  if (perdida >= 50) return "inaccuracy";\n' +
  '  if (perdida >= 10) return "good";\n' +
  '  return "excellent";\n' +
  '};\n' +
  'const __accuracy = (moves) => {\n' +
  '  let suma = 0, n = 0;\n' +
  '  for (const m of moves) {\n' +
  '    if (m.evalBeforeCp == null || m.evalAfterCp == null) continue;\n' +
  '    const perdida = m.evalBeforeCp - m.evalAfterCp;\n' +
  '    const porJugada = perdida <= 0 ? 100 : Math.min(100, Math.max(0, 103.1668 * Math.exp(-0.004354 * perdida) - 3.1669));\n' +
  '    suma += porJugada; n++;\n' +
  '  }\n' +
  '  return n === 0 ? 0 : suma / n;\n' +
  '};\n' +
  'const __VALOR_PIEZA = { p: 100, n: 300, b: 300, r: 500, q: 900 };\n' +
  // Veredicto de puzzles: espejo JS de `check_solution` en
  // `puzzles.rs` (las jugadas del usuario van en los índices pares de
  // la solución; las impares son respuestas del rival).
  'const __checkSolution = (puzzle, moves) => {\n' +
  '  if (puzzle.solution.length === 0) return "failed";\n' +
  '  const esperadas = Math.ceil(puzzle.solution.length / 2);\n' +
  '  if (moves.length > esperadas) return "failed";\n' +
  '  for (let i = 0; i < moves.length; i++) {\n' +
  '    if (moves[i] !== puzzle.solution[2 * i]) return "failed";\n' +
  '  }\n' +
  '  return moves.length === esperadas ? "solved" : "in-progress";\n' +
  '};\n' +
  'const __material = (fen) => {\n' +
  '  let w = 0, b = 0;\n' +
  '  for (const ch of fen.split(" ")[0]) {\n' +
  '    if (!/[a-zA-Z]/.test(ch)) continue;\n' +
  '    const v = __VALOR_PIEZA[ch.toLowerCase()] || 0;\n' +
  '    if (ch === ch.toUpperCase()) w += v; else b += v;\n' +
  '  }\n' +
  '  return { w, b };\n' +
  '};\n' +
  // Plan de 84 días (Task 10, Ruling P16): el mock devuelve la cáscara
  // estructural (día/mes/título, lección vacía, como el placeholder de
  // la Task 4) y guarda el progreso en memoria. El e2e verifica
  // COMPORTAMIENTO (completar un día sube el XP, el Panel pasa de «sin
  // datos todavía» a números reales), no el texto de las lecciones: la
  // completitud del contenido (84 días con título/lección/ejercicios)
  // la verifican los tests Rust de `crates/fabichess-core/tests/db.rs`.
  // La vista previa web no tiene FS de Tauri, así que la persistencia
  // real en SQLite no se prueba aquí.
  'let __progress = { day: 1, xp: 0, level: 1, streakDays: 0, completedDays: [] };\n' +
  'const __getPlanDay = (day) => {\n' +
  '  if (day < 1 || day > 84) throw new Error("día fuera del plan: " + day + " (1-84)");\n' +
  '  return { day, month: Math.floor((day - 1) / 28) + 1, title: "Día " + day, lesson: "", exercises: [], puzzleIds: [] };\n' +
  '};\n' +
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
  '      if (window.__MOCK_LEGAL_MOVES_DELAY_MS) {\n' +
  '        await new Promise((r) => setTimeout(r, window.__MOCK_LEGAL_MOVES_DELAY_MS));\n' +
  '      }\n' +
  '      return new __Chess(args.fen).moves();\n' +
  '    }\n' +
  "    if (cmd === 'analyze_position') {\n" +
"      if (window.__MOCK_ANALYZE_FAIL_ONCE) {\n" +
"        window.__MOCK_ANALYZE_FAIL_ONCE = false;\n" +
"        throw new Error('Stockfish no pudo analizar la posición');\n" +
"      }\n" +
"      if (window.__MOCK_ANALYZE_DELAY_MS) {\n" +
"        await new Promise((r) => setTimeout(r, window.__MOCK_ANALYZE_DELAY_MS));\n" +
"      }\n" +
  '      const game = new __Chess(args.fen);\n' +
  '      const moves = game.moves({ verbose: true });\n' +
  "      if (moves.length === 0) throw new Error('sin jugadas legales');\n" +
  '      const best = moves[0];\n' +
  "      const uci = best.from + best.to + (best.promotion || '');\n" +
  '      const mat = __material(args.fen);\n' +
  "      const turno = args.fen.split(' ')[1];\n" +
  '      const scoreCp = (mat.w - mat.b) * (turno === "w" ? 1 : -1);\n' +
  '      return { scoreCp, mateIn: null, bestMove: uci, pv: [uci] };\n' +
  '    }\n' +
  "    if (cmd === 'import_pgn') {\n" +
  '      const text = args.pgn;\n' +
  "      if (/\\[Variant\\s/i.test(text)) throw new Error('variante no compatible: Chess960 (solo ajedrez estándar desde la posición inicial)');\n" +
  "      if (/\\[FEN\\s/i.test(text)) throw new Error('variante no compatible: posición inicial personalizada (etiqueta FEN) (solo ajedrez estándar desde la posición inicial)');\n" +
  '      const game = new __Chess();\n' +
  '      try {\n' +
  '        game.loadPgn(text);\n' +
  '      } catch (e) {\n' +
  "        throw new Error('PGN inválido');\n" +
  '      }\n' +
  '      const moves = game.history();\n' +
  "      if (moves.length === 0) throw new Error('PGN inválido');\n" +
  "      const m = text.trim().match(/(1-0|0-1|1\\/2-1\\/2|\\*)\\s*$/);\n" +
  "      return { moves, result: m && m[1] !== '*' ? m[1] : null };\n" +
  '    }\n' +
  "    if (cmd === 'classify_move') {\n" +
  '      if (window.__MOCK_CLASSIFY_SIGN) return window.__MOCK_CLASSIFY_SIGN;\n' +
  '      return __classifyMove(args.evalBeforeCp, args.evalAfterCp, args.played, args.best, args.isSacrifice);\n' +
  '    }\n' +
  "    if (cmd === 'narrate') {\n" +
  "      return __narrate(args.fen, args.eval, args.sign);\n" +
  "    }\n" +
  "    if (cmd === 'book_move') {\n" +
  "      const turno = args.fen.split(' ')[1];\n" +
  "      if ((turno === 'w') !== (args.color === 'white')) return null;\n" +
  "      const clave = args.fen.split(' ').slice(0, 2).join(' ');\n" +
  "      return __BOOK[clave] ?? null;\n" +
  "    }\n" +
  "    if (cmd === 'check_solution') {\n" +
  '      return __checkSolution(args.puzzle, args.moves);\n' +
  '    }\n' +
  "    if (cmd === 'accuracy') {\n" +
  '      return __accuracy(args.moves);\n' +
  '    }\n' +
  "    if (cmd === 'make_move') {\n" +
  '      const game = __sessions.get(args.gameId);\n' +
  "      if (!game) throw new Error('partida no encontrada: ' + args.gameId);\n" +
  '      const move = game.move(args.san);\n' +
  '      return { fen: game.fen(), san: move.san };\n' +
  '    }\n' +
  "    if (cmd === 'get_plan_day') {\n" +
  '      return __getPlanDay(args.day);\n' +
  '    }\n' +
  "    if (cmd === 'save_progress') {\n" +
  "      if (window.__MOCK_SAVE_FAIL_ONCE) {\n" +
  "        window.__MOCK_SAVE_FAIL_ONCE = false;\n" +
  "        throw new Error('fallo simulado al guardar el progreso');\n" +
  "      }\n" +
  '      __progress = args.progress;\n' +
  '      return null;\n' +
  '    }\n' +
  "    if (cmd === 'load_progress') {\n" +
  '      return { ...__progress, completedDays: [...__progress.completedDays] };\n' +
  '    }\n' +
  "    throw new Error('comando no simulado en el mock: ' + cmd);\n" +
  '  },\n' +
  '};\n'

export async function installTauriMock(page: Page): Promise<void> {
  await page.addInitScript(mockTauriInit)
}
