// Espejo TS del contrato IPC (commands.rs). Los nombres de campo están en
// camelCase: Rust serializa con `serde(rename_all = "camelCase")`, así que
// estos tipos coinciden campo a campo con el JSON que devuelven los
// comandos. Los demás módulos consumen estos tipos sin redefinirlos.

import { invoke } from '@tauri-apps/api/core'

// Posición inicial estándar, única copia (M-6): la usan el tablero
// libre (`App.tsx`) y la partida contra Stockfish (`GameView.tsx`).
export const FEN_INICIAL =
  'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'

export type EvalInfo = {
  scoreCp: number | null
  mateIn: number | null
  bestMove: string
  pv: string[]
}

export type Sign =
  | 'brilliant'
  | 'best'
  | 'excellent'
  | 'good'
  | 'book'
  | 'forced'
  | 'inaccuracy'
  | 'mistake'
  | 'blunder'
  | 'missed-win'

export type AnalyzedMove = {
  san: string
  sign: Sign
  evalBeforeCp: number | null
  evalAfterCp: number | null
}

export type Progress = {
  day: number
  xp: number
  level: number
  streakDays: number
  completedDays: number[]
}

export type MoveResult = {
  fen: string
  san: string
}

export type GameSummary = {
  moves: string[]
  result: string | null
}

export type PlanDay = {
  day: number
  month: number
  title: string
  lesson: string
  exercises: string[]
  puzzleIds: string[]
}

// Espejo TS de `Puzzle` (puzzles.rs). `rating` es la dificultad elegida
// por el autor del puzzle (contenido, no una estadística medida).
export type Puzzle = {
  id: string
  fen: string
  solution: string[]
  themes: string[]
  rating: number
}

export type PuzzleVerdict = 'solved' | 'failed' | 'in-progress'

export function newGame(): Promise<string> {
  return invoke<string>('new_game')
}

// ¿Corre la app dentro del runtime Tauri? `invoke` de
// `@tauri-apps/api/core` llama a `window.__TAURI_INTERNALS__.invoke`,
// así que la presencia de ese objeto es la señal de que el IPC puede
// funcionar. `isTauri()` de la misma librería mira otra bandera
// (`window.isTauri`) que el mock e2e no pone y que no es lo que usa
// `invoke`; por eso la detección se hace aquí, sobre
// `__TAURI_INTERNALS__`, y no con `isTauri()`. En la vista previa web
// no existe: ahí `newGame` falla siempre por diseño y el fallo es
// esperado, no un error que mostrar.
export function hayRuntimeTauri(): boolean {
  if (typeof window === 'undefined') return false
  const w = window as unknown as { __TAURI_INTERNALS__?: unknown }
  return w.__TAURI_INTERNALS__ !== undefined && w.__TAURI_INTERNALS__ !== null
}

export function legalMoves(gameId: string, fen: string): Promise<string[]> {
  return invoke<string[]>('legal_moves', { gameId, fen })
}

export function makeMove(gameId: string, san: string): Promise<MoveResult> {
  return invoke<MoveResult>('make_move', { gameId, san })
}

export function analyzePosition(
  fen: string,
  depth: number,
  multipv: number,
): Promise<EvalInfo> {
  return invoke<EvalInfo>('analyze_position', { fen, depth, multipv })
}

export function bestMove(fen: string, engine: string): Promise<string> {
  return invoke<string>('best_move', { fen, engine })
}

export function importPgn(pgn: string): Promise<GameSummary> {
  return invoke<GameSummary>('import_pgn', { pgn })
}

export function classifyMove(
  evalBeforeCp: number | null,
  evalAfterCp: number | null,
  played: string,
  best: string,
  isSacrifice: boolean,
): Promise<Sign> {
  return invoke<Sign>('classify_move', {
    evalBeforeCp,
    evalAfterCp,
    played,
    best,
    isSacrifice,
  })
}

export function accuracy(moves: AnalyzedMove[]): Promise<number> {
  return invoke<number>('accuracy', { moves })
}

// Narración de Aurelio (coach.rs, Task 11): texto por reglas en
// español para la posición `fen`, con la evaluación `evalInfo` (vacía
// si no hay) y el signo `sign` (null si no hay).
export function narrate(
  fen: string,
  evalInfo: EvalInfo,
  sign: Sign | null,
): Promise<string> {
  return invoke<string>('narrate', { fen, eval: evalInfo, sign })
}

// Jugada del libro de Aurelio (coach.rs, Task 11): la línea principal
// (QG con blancas, Eslava con negras) o null fuera del libro.
export function bookMove(
  fen: string,
  color: 'white' | 'black',
): Promise<string | null> {
  return invoke<string | null>('book_move', { fen, color })
}

export function checkSolution(
  puzzle: Puzzle,
  moves: string[],
): Promise<PuzzleVerdict> {
  return invoke<PuzzleVerdict>('check_solution', { puzzle, moves })
}

export function getPlanDay(day: number): Promise<PlanDay> {
  return invoke<PlanDay>('get_plan_day', { day })
}

export function saveProgress(progress: Progress): Promise<void> {
  return invoke<void>('save_progress', { progress })
}

export function loadProgress(): Promise<Progress> {
  return invoke<Progress>('load_progress')
}
