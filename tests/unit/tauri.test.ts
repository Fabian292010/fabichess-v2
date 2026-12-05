import { describe, it, expect } from 'vitest'

describe('contrato IPC', () => {
  it('los tipos espejo coinciden con el diseño', async () => {
    const api = await import('../../src/api/tauri')
    expect(typeof api.analyzePosition).toBe('function')
    expect(typeof api.makeMove).toBe('function')
  })

  it('expone todos los wrappers del contrato', async () => {
    const api = (await import('../../src/api/tauri')) as Record<string, unknown>
    for (const fn of [
      'newGame',
      'legalMoves',
      'makeMove',
      'analyzePosition',
      'bestMove',
      'importPgn',
      'classifyMove',
      'accuracy',
      'narrate',
      'bookMove',
      'getPlanDay',
      'saveProgress',
      'loadProgress',
    ]) {
      expect(typeof api[fn]).toBe('function')
    }
  })
})
