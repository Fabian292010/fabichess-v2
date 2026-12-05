import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import type { JSX } from 'react'
import Board2D from './ui/Board2D'
import GameView from './ui/GameView'
import { webglDisponible } from './ui/webgl'
import { makeMove, newGame } from './api/tauri'

// Three.js pesa ~600 KB: solo se descarga cuando se elige la vista 3D.
const Board3D = lazy(() => import('./ui/Board3D'))

const FEN_INICIAL =
  'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'

// Clave de la preferencia de vista 3D/2D en localStorage. No hay
// almacén de Ajustes todavía: la preferencia vive aquí de forma mínima
// y una tarea posterior la moverá al almacén de Ajustes.
const VISTA_KEY = 'fabichess.vistaTablero'

type VistaTablero = '2d' | '3d'

function leerVista(): VistaTablero {
  try {
    return window.localStorage.getItem(VISTA_KEY) === '3d' ? '3d' : '2d'
  } catch {
    return '2d'
  }
}

export default function App(): JSX.Element {
  const [fen, setFen] = useState(FEN_INICIAL)
  const [gameId, setGameId] = useState<string | undefined>(undefined)
  const [vista, setVista] = useState<VistaTablero>(leerVista)
  // Navegación mínima por estado (Ruling P10): el tablero libre sigue
  // en `/` y «Jugar contra Stockfish» monta GameView; la Task 8 la
  // extenderá a `/analisis` y `/puzzles`.
  const [pantalla, setPantalla] = useState<'tablero' | 'partida'>('tablero')
  const webgl = useMemo(() => webglDisponible(), [])

  // Sin WebGL, la vista 3D no existe: se muestra 2D con aviso.
  const vistaEfectiva: VistaTablero =
    vista === '3d' && webgl ? '3d' : '2d'

  const cambiarVista = useCallback((nueva: VistaTablero): void => {
    setVista(nueva)
    try {
      window.localStorage.setItem(VISTA_KEY, nueva)
    } catch {
      // Sin almacenamiento (p. ej. modo privado): la preferencia solo
      // dura la sesión; el tablero sigue funcionando.
    }
  }, [])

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
      <div
        className="selector-vista"
        role="group"
        aria-label="Vista del tablero"
      >
        <button
          type="button"
          aria-pressed={vistaEfectiva === '2d'}
          onClick={() => cambiarVista('2d')}
        >
          Vista 2D
        </button>
        <button
          type="button"
          aria-pressed={vistaEfectiva === '3d'}
          onClick={() => cambiarVista('3d')}
        >
          Vista 3D
        </button>
      </div>
      {vista === '3d' && !webgl ? (
        <p className="aviso-webgl" role="status">
          Sin WebGL, el tablero se muestra en 2D.
        </p>
      ) : null}
      {pantalla === 'partida' ? (
        <GameView
          vista={vistaEfectiva}
          onVolver={() => setPantalla('tablero')}
        />
      ) : (
        <>
          {vistaEfectiva === '3d' ? (
            <Suspense
              fallback={
                <p className="aviso-webgl" role="status">
                  Cargando tablero 3D…
                </p>
              }
            >
              <Board3D fen={fen} onMove={handleMove} gameId={gameId} />
            </Suspense>
          ) : (
            <Board2D
              fen={fen}
              onMove={handleMove}
              orientation="white"
              gameId={gameId}
            />
          )}
          <button
            type="button"
            className="btn-primary"
            onClick={() => setPantalla('partida')}
          >
            Jugar contra Stockfish
          </button>
          <button type="button" className="btn-primary">
            Empezar a entrenar
          </button>
        </>
      )}
    </main>
  )
}
