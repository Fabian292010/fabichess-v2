import { describe, it, expect } from 'vitest'
import { Chess } from 'chess.js'
import { SEED_PUZZLES } from '../../src/puzzles/data'

// Cada puzzle semilla debe ser jugable: todas las jugadas de su
// solución (usuario y respuestas del rival) son legales en secuencia
// desde su FEN. Un puzzle semilla con una solución ilegal es un puzzle
// roto: el jugador no podría completarlo jamás.
describe('puzzles semilla', () => {
  it('tiene al menos 6 puzzles con id único, temas y dificultad', () => {
    expect(SEED_PUZZLES.length).toBeGreaterThanOrEqual(6)
    const ids = new Set(SEED_PUZZLES.map((p) => p.id))
    expect(ids.size).toBe(SEED_PUZZLES.length)
    for (const p of SEED_PUZZLES) {
      expect(p.fen).toBeTruthy()
      expect(p.solution.length).toBeGreaterThanOrEqual(1)
      expect(p.themes.length).toBeGreaterThanOrEqual(1)
      expect(p.rating).toBeGreaterThan(0)
    }
  })

  it('toda la solución es legal desde el FEN del puzzle', () => {
    for (const p of SEED_PUZZLES) {
      const partida = new Chess(p.fen)
      for (const san of p.solution) {
        let aplicada
        try {
          aplicada = partida.move(san)
        } catch {
          aplicada = null
        }
        expect(
          aplicada,
          `puzzle ${p.id}: la jugada ${san} no es legal`,
        ).not.toBeNull()
        expect(aplicada?.san).toBe(san)
      }
    }
  })
})
