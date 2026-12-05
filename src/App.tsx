import { useCallback, useEffect, useState } from 'react'
import type { JSX } from 'react'
import Board2D from './ui/Board2D'
import { makeMove, newGame } from './api/tauri'

const FEN_INICIAL =
  'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'

export default function App(): JSX.Element {
  const [fen, setFen] = useState(FEN_INICIAL)
  const [gameId, setGameId] = useState<string | undefined>(undefined)

  useEffect(() => {
    let viva = true
    newGame()
      .then((id) => {
        if (viva) setGameId(id)
      })
      .catch(() => {
        // Sin runtime Tauri (vista previa web): no hay sesión; el tablero
        // se muestra pero no pide jugadas legales.
      })
    return () => {
      viva = false
    }
  }, [])

  const handleMove = useCallback(
    (san: string): void => {
      if (!gameId) return
      makeMove(gameId, san)
        .then((result) => {
          setFen(result.fen)
        })
        .catch(() => {
          // El tablero solo emite jugadas de la lista legal del core, así
          // que un rechazo aquí significa que el core no responde; el FEN
          // no cambia. La Task 7 (GameView) añade el aviso con Reintentar.
        })
    },
    [gameId],
  )

  return (
    <main className="app">
      <h1 className="titulo">FabiChess v2</h1>
      <p className="subtitulo">
        Entrenamiento de ajedrez: 84 días, Gambito de Dama y ataque al rey.
      </p>
      <Board2D
        fen={fen}
        onMove={handleMove}
        orientation="white"
        gameId={gameId}
      />
      <button type="button" className="btn-primary">
        Empezar a entrenar
      </button>
    </main>
  )
}
