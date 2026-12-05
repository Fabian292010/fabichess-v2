import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import type { JSX } from 'react'
import Board2D from './ui/Board2D'
import GameView from './ui/GameView'
import AnalysisPanel from './ui/AnalysisPanel'
import PuzzlePlayer from './ui/PuzzlePlayer'
import PlanView from './ui/PlanView'
import Dashboard from './ui/Dashboard'
import Settings from './ui/Settings'
import { webglDisponible } from './ui/webgl'
import { makeMove, newGame, hayRuntimeTauri } from './api/tauri'
import type { Puzzle } from './api/tauri'

// Three.js pesa ~600 KB: solo se descarga cuando se elige la vista 3D.
const Board3D = lazy(() => import('./ui/Board3D'))

const FEN_INICIAL =
  'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'

// Clave de la preferencia de vista 3D/2D en localStorage. No hay
// almacén de Ajustes todavía: la preferencia vive aquí de forma mínima
// y una tarea posterior la moverá al almacén de Ajustes.
const VISTA_KEY = 'fabichess.vistaTablero'

type VistaTablero = '2d' | '3d'

// Rutas por estado (Ruling P4, Task 8): `/` es el tablero libre (y la
// partida contra Stockfish como subestado), `/analisis` es el panel de
// análisis, `/puzzles` es el jugador de puzzles (Task 9), `/plan` es el
// plan de 84 días y `/panel` el panel de progreso (Task 10), y
// `/ajustes` son los Ajustes (Task 12). La ruta inicial se lee de
// `window.location.pathname` para que `page.goto('/analisis')` caiga
// en el análisis; al navegar se actualiza la URL con `pushState` (sin
// recargar) para que un refresco vuelva a la misma vista, y el botón
// atrás del navegador se atiende con un listener de `popstate`.
// No hay react-router: el estado basta.
type Ruta = 'tablero' | 'partida' | 'analisis' | 'puzzles' | 'plan' | 'panel' | 'ajustes'

function rutaInicial(): Ruta {
  if (typeof window === 'undefined') return 'tablero'
  if (window.location.pathname === '/analisis') return 'analisis'
  if (window.location.pathname === '/puzzles') return 'puzzles'
  if (window.location.pathname === '/plan') return 'plan'
  if (window.location.pathname === '/panel') return 'panel'
  if (window.location.pathname === '/ajustes') return 'ajustes'
  return 'tablero'
}

function rutaAPath(ruta: Ruta): string {
  if (ruta === 'analisis') return '/analisis'
  if (ruta === 'puzzles') return '/puzzles'
  if (ruta === 'plan') return '/plan'
  if (ruta === 'panel') return '/panel'
  if (ruta === 'ajustes') return '/ajustes'
  return '/'
}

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
  // Navegación mínima por estado (Ruling P10, extendida por la Task 8):
  // el tablero libre sigue en `/` y «Jugar contra Stockfish» monta
  // GameView; `/analisis` monta AnalysisPanel y `/puzzles` monta el
  // jugador de puzzles (Task 9). Un puzzle convertido desde el análisis
  // viaja aquí por estado (el router es por estado, Ruling P4).
  // Task 10: `/plan` monta PlanView y `/panel` monta Dashboard.
  const [ruta, setRuta] = useState<Ruta>(rutaInicial)
  const [puzzleConvertido, setPuzzleConvertido] = useState<Puzzle | null>(
    null,
  )
  const webgl = useMemo(() => webglDisponible(), [])

  const irA = useCallback((nueva: Ruta): void => {
    setRuta(nueva)
    try {
      window.history.pushState(null, '', rutaAPath(nueva))
    } catch {
      // Sin historial (p. ej. vista previa embebida): la vista cambia
      // igual; solo la URL no se actualiza.
    }
  }, [])

  // El botón atrás del navegador cambia la URL sin cambiar la vista
  // (pushState no dispara popstate; el atrás sí): se lee la ruta de
  // la URL al volver.
  useEffect(() => {
    const alAtras = (): void => setRuta(rutaInicial())
    window.addEventListener('popstate', alAtras)
    return () => window.removeEventListener('popstate', alAtras)
  }, [])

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

  // Estado de error al crear la sesión del tablero libre (Task 12
  // fix 1, I-1): solo se muestra cuando hay runtime Tauri; sin runtime
  // (vista previa web) el fallo de `newGame` es esperado y silencioso.
  const [errorCargaTablero, setErrorCargaTablero] = useState(false)

  // Crea la sesión del tablero libre. Si el IPC falla con runtime
  // Tauri, el tablero quedaría muerto sin salida, así que se marca el
  // error y se ofrece «Reintentar», que repite solo `newGame` (nunca
  // recarga la página). Sin runtime el fallo se traga en silencio.
  const crearPartida = useCallback((): void => {
    setErrorCargaTablero(false)
    newGame()
      .then((id) => {
        setGameId(id)
      })
      .catch(() => {
        if (hayRuntimeTauri()) setErrorCargaTablero(true)
      })
  }, [])

  useEffect(() => {
    crearPartida()
  }, [crearPartida])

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
          disabled={!webgl}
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
      {ruta !== 'partida' ? (
        <nav className="selector-vista" aria-label="Secciones">
          <button
            type="button"
            aria-pressed={ruta === 'tablero'}
            onClick={() => irA('tablero')}
          >
            Tablero
          </button>
          <button
            type="button"
            aria-pressed={ruta === 'analisis'}
            onClick={() => irA('analisis')}
          >
            Análisis
          </button>
          <button
            type="button"
            aria-pressed={ruta === 'puzzles'}
            onClick={() => irA('puzzles')}
          >
            Puzzles
          </button>
          <button
            type="button"
            aria-pressed={ruta === 'plan'}
            onClick={() => irA('plan')}
          >
            Plan
          </button>
          <button
            type="button"
            aria-pressed={ruta === 'panel'}
            onClick={() => irA('panel')}
          >
            Panel
          </button>
          <button
            type="button"
            aria-pressed={ruta === 'ajustes'}
            onClick={() => irA('ajustes')}
          >
            Ajustes
          </button>
        </nav>
      ) : null}
      {ruta === 'partida' ? (
        <GameView
          vista={vistaEfectiva}
          onVolver={() => irA('tablero')}
        />
      ) : ruta === 'analisis' ? (
        <AnalysisPanel
          onConvertirEnPuzzle={(puzzle) => {
            setPuzzleConvertido(puzzle)
            irA('puzzles')
          }}
        />
      ) : ruta === 'puzzles' ? (
        <PuzzlePlayer puzzleConvertido={puzzleConvertido} />
      ) : ruta === 'plan' ? (
        <PlanView />
      ) : ruta === 'panel' ? (
        <Dashboard />
      ) : ruta === 'ajustes' ? (
        <Settings />
      ) : (
        <>
          {errorCargaTablero ? (
            <p className="aviso-webgl" role="alert">
              No se pudo crear la partida: el núcleo no responde.{' '}
              <button
                type="button"
                className="btn-primary"
                onClick={crearPartida}
              >
                Reintentar
              </button>
            </p>
          ) : null}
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
            onClick={() => setRuta('partida')}
          >
            Jugar contra Stockfish
          </button>
          <button type="button" className="btn-primary" onClick={() => irA('plan')}>
            Empezar a entrenar
          </button>
        </>
      )}
    </main>
  )
}
