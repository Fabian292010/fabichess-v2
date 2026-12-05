import { describe, it, expect, vi, beforeEach } from 'vitest'

// Los wrappers de `src/api/tauri.ts` solo se probaban como funciones:
// nada afirmaba el nombre del comando ni las claves del payload que
// recibe Rust. Este test mockea `invoke` y fija el contrato entero.
const llamadas: { cmd: string; args: unknown }[] = []

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn((cmd: string, args: unknown) => {
    llamadas.push({ cmd, args })
    return Promise.resolve(null)
  }),
}))

import {
  accuracy,
  analyzePosition,
  bestMove,
  bookMove,
  checkSolution,
  classifyMove,
  getPlanDay,
  importPgn,
  legalMoves,
  loadProgress,
  makeMove,
  narrate,
  newGame,
  saveProgress,
} from '../../src/api/tauri'
import type { EvalInfo, Progress, Puzzle } from '../../src/api/tauri'

const FEN_INICIAL =
  'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'

const EVAL_VACIA: EvalInfo = {
  scoreCp: null,
  mateIn: null,
  bestMove: '',
  pv: [],
}

describe('payloads IPC', () => {
  beforeEach(() => {
    llamadas.length = 0
  })

  it('new_game y load_progress no llevan argumentos', async () => {
    await newGame()
    await loadProgress()
    expect(llamadas).toEqual([
      { cmd: 'new_game', args: undefined },
      { cmd: 'load_progress', args: undefined },
    ])
  })

  it('legal_moves y make_move llevan gameId y posición/jugada', async () => {
    await legalMoves('game-1', FEN_INICIAL)
    await makeMove('game-1', 'd4')
    expect(llamadas).toEqual([
      { cmd: 'legal_moves', args: { gameId: 'game-1', fen: FEN_INICIAL } },
      { cmd: 'make_move', args: { gameId: 'game-1', san: 'd4' } },
    ])
  })

  it('analyze_position y best_move llevan fen y fuerza', async () => {
    await analyzePosition(FEN_INICIAL, 10, 1)
    await bestMove(FEN_INICIAL, 'stockfish')
    expect(llamadas).toEqual([
      {
        cmd: 'analyze_position',
        args: { fen: FEN_INICIAL, depth: 10, multipv: 1 },
      },
      { cmd: 'best_move', args: { fen: FEN_INICIAL, engine: 'stockfish' } },
    ])
  })

  it('import_pgn, classify_move y accuracy llevan sus datos', async () => {
    await importPgn('1. d4 d5 *')
    await classifyMove(0, 100, 'd4', 'd4', false)
    await accuracy([])
    expect(llamadas).toEqual([
      { cmd: 'import_pgn', args: { pgn: '1. d4 d5 *' } },
      {
        cmd: 'classify_move',
        args: {
          evalBeforeCp: 0,
          evalAfterCp: 100,
          played: 'd4',
          best: 'd4',
          isSacrifice: false,
        },
      },
      { cmd: 'accuracy', args: { moves: [] } },
    ])
  })

  it('narrate, book_move y check_solution llevan fen/eval/signo y puzzle', async () => {
    const puzzle: Puzzle = {
      id: 'mate-trasera',
      fen: FEN_INICIAL,
      solution: ['Qxf7#'],
      themes: ['mate'],
      rating: 1000,
    }
    await narrate(FEN_INICIAL, EVAL_VACIA, null)
    await bookMove(FEN_INICIAL, 'white')
    await checkSolution(puzzle, ['Qxf7#'])
    expect(llamadas).toEqual([
      {
        cmd: 'narrate',
        args: { fen: FEN_INICIAL, eval: EVAL_VACIA, sign: null },
      },
      { cmd: 'book_move', args: { fen: FEN_INICIAL, color: 'white' } },
      {
        cmd: 'check_solution',
        args: { puzzle, moves: ['Qxf7#'] },
      },
    ])
  })

  it('get_plan_day y save_progress llevan día y progreso', async () => {
    const progress: Progress = {
      day: 1,
      xp: 0,
      level: 1,
      streakDays: 0,
      completedDays: [],
    }
    await getPlanDay(1)
    await saveProgress(progress)
    expect(llamadas).toEqual([
      { cmd: 'get_plan_day', args: { day: 1 } },
      { cmd: 'save_progress', args: { progress } },
    ])
  })
})
