// Vista de partida contra Stockfish: solo la vista del juego.
//
// Bucle: jugada del usuario → `make_move` → `analyze_position` del
// motor → `make_move` del motor. Nada de lógica de reglas aquí: la
// legalidad y el estado los decide el core. `chess.js` se usa SOLO como
// traductor UCI→SAN (la jugada del motor solo se juega si su SAN está
// en la lista legal del core para el FEN actual: si no está, no se
// inventa ninguna jugada) y como comprobación de fin de partida solo
// para mostrar el resultado (mate / ahogado / tablas).
//
// Nivel → profundidad: el contrato de Task 4 (`best_move`) no tiene
// parámetro de fuerza, así que el nivel se implementa con
// `analyze_position(fen, depth, 1)` y su `info.bestMove` (UCI).
// Nivel bajo = profundidad baja = respuesta rápida; nivel alto =
// profundidad alta = motor más fuerte y más lento. La profundidad
// máxima es 11: la Task 3 midió que profundidad 13 tarda más de
// 15–20 s en posiciones abiertas en una máquina débil.
//
// Sin recarga automática ante ningún error: cualquier fallo del core o
// del motor muestra un botón «Reintentar» que repite el paso fallido;
// el FEN no cambia, así que el tablero vuelve a la posición actual.
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import type { JSX } from 'react'
import { Chess } from 'chess.js'
import type { Key } from 'chessground/types'
import Board2D from './Board2D'
import type { BoardOrientation } from './Board2D'
import CoachPanel from './CoachPanel'
import {
  analyzePosition,
  legalMoves,
  makeMove,
  newGame,
  FEN_INICIAL,
} from '../api/tauri'
import type { MoveResult } from '../api/tauri'
import './GameView.css'

// Three.js pesa ~600 KB: solo se descarga cuando se elige la vista 3D.
const Board3D = lazy(() => import('./Board3D'))

// Nivel → profundidad de búsqueda de Stockfish.
const NIVELES = [
  { id: 1, nombre: 'Nivel 1 · Principiante', depth: 1 },
  { id: 2, nombre: 'Nivel 2 · Fácil', depth: 3 },
  { id: 3, nombre: 'Nivel 3 · Intermedio', depth: 5 },
  { id: 4, nombre: 'Nivel 4 · Difícil', depth: 8 },
  { id: 5, nombre: 'Nivel 5 · Experto', depth: 11 },
] as const

type PasoFallido = 'nueva' | 'usuario' | 'motor' | null

export type GameViewProps = {
  vista: '2d' | '3d'
  onVolver: () => void
}

// Origen y destino de una jugada SAN aplicada sobre un FEN, para el
// resaltado de última jugada del tablero 2D.
function casillasDeJugada(
  fenAntes: string,
  san: string,
): { from: Key; to: Key } | undefined {
  try {
    const jugada = new Chess(fenAntes).move(san)
    return { from: jugada.from, to: jugada.to }
  } catch {
    return undefined
  }
}

// Resultado final solo para mostrarlo: la legalidad sigue en el core.
function resultadoDeFen(fen: string): string | null {
  try {
    const partida = new Chess(fen)
    if (partida.isCheckmate()) {
      return partida.turn() === 'w'
        ? 'Jaque mate — ganan las negras'
        : 'Jaque mate — ganan las blancas'
    }
    if (partida.isStalemate()) return 'Tablas por ahogado'
    if (partida.isDraw()) return 'Tablas'
    return null
  } catch {
    return null
  }
}

export default function GameView({ vista, onVolver }: GameViewProps): JSX.Element {
  const [gameId, setGameId] = useState<string | undefined>(undefined)
  const [fen, setFen] = useState(FEN_INICIAL)
  const [historial, setHistorial] = useState<string[]>([])
  const [colorUsuario, setColorUsuario] = useState<BoardOrientation>('white')
  const [nivel, setNivel] = useState<number>(3)
  const [pensando, setPensando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pasoFallido, setPasoFallido] = useState<PasoFallido>(null)
  const [resultado, setResultado] = useState<string | null>(null)
  const [mensaje, setMensaje] = useState<string | null>(null)
  const [lastMove, setLastMove] = useState<{ from: Key; to: Key } | undefined>(
    undefined,
  )

  const fenRef = useRef(fen)
  const gameIdRef = useRef<string | undefined>(undefined)
  const nivelRef = useRef(nivel)
  const sanPendienteRef = useRef<string | null>(null)
  const motorInicialRef = useRef<string | null>(null)
  // Fin de partida por rendición: un ref (no estado) para que una
  // jugada del motor en vuelo lo consulte antes de aplicarse — el
  // estado `resultado` no llega a la clausura en vuelo. Se pone en
  // `rendirse` y se limpia en `empezarPartida`.
  const finPartidaRef = useRef(false)

  useEffect(() => {
    fenRef.current = fen
  }, [fen])
  useEffect(() => {
    gameIdRef.current = gameId
  }, [gameId])
  useEffect(() => {
    nivelRef.current = nivel
  }, [nivel])

  // Registra una jugada ya aceptada por el core: actualiza FEN,
  // historial, última jugada y resultado si la partida terminó.
  const registrarJugada = useCallback(
    (fenAntes: string, res: MoveResult): string | null => {
      const fin = resultadoDeFen(res.fen)
      setFen(res.fen)
      setHistorial((h) => [...h, res.san])
      setLastMove(casillasDeJugada(fenAntes, res.san))
      if (fin) setResultado(fin)
      return fin
    },
    [],
  )

  // Pide la jugada del motor para el FEN dado y la juega si el core la
  // acepta. Fail-closed: si la UCI del motor no traduce a una SAN de la
  // lista legal del core, no se juega nada y se muestra Reintentar.
  const pedirJugadaMotor = useCallback(
    async (fenActual: string, id: string): Promise<void> => {
      const depth =
        NIVELES.find((n) => n.id === nivelRef.current)?.depth ?? 5
      setPensando(true)
      setError(null)
      setPasoFallido(null)
      try {
        const info = await analyzePosition(fenActual, depth, 1)
        if (gameIdRef.current !== id || finPartidaRef.current) return
        const partida = new Chess(fenActual)
        const jugada = partida
          .moves({ verbose: true })
          .find(
            (m) => `${m.from}${m.to}${m.promotion ?? ''}` === info.bestMove,
          )
        if (!jugada) {
          throw new Error('la jugada del motor no está en la lista legal')
        }
        const legales = await legalMoves(id, fenActual)
        if (gameIdRef.current !== id || finPartidaRef.current) return
        if (!legales.includes(jugada.san)) {
          throw new Error('la jugada del motor no está en la lista legal')
        }
        const res = await makeMove(id, jugada.san)
        if (gameIdRef.current !== id || finPartidaRef.current) return
        registrarJugada(fenActual, res)
      } catch {
        if (gameIdRef.current !== id || finPartidaRef.current) return
        setError('Stockfish no pudo mover. Puedes reintentarlo.')
        setPasoFallido('motor')
      } finally {
        if (gameIdRef.current === id) setPensando(false)
      }
    },
    [registrarJugada],
  )

  // Crea una partida nueva con el color elegido. Si el usuario juega
  // con negras, el motor (blancas) mueve primero al crear la sesión.
  const empezarPartida = useCallback((color: BoardOrientation): void => {
    motorInicialRef.current = null
    sanPendienteRef.current = null
    finPartidaRef.current = false
    // Invalidar la sesión vieja ANTES de crear la nueva: mientras
    // `newGame()` está en vuelo (o si rechaza) no hay sesión válida y
    // `handleMove` ya retorna sin `gameId`, así que el tablero no acepta
    // jugadas contra la partida abandonada. El ref se limpia a mano
    // porque el efecto que lo sincroniza corre tras el render.
    setGameId(undefined)
    gameIdRef.current = undefined
    setColorUsuario(color)
    setFen(FEN_INICIAL)
    setHistorial([])
    setResultado(null)
    setError(null)
    setPasoFallido(null)
    setMensaje(null)
    setLastMove(undefined)
    setPensando(false)
    newGame()
      .then((id) => {
        setGameId(id)
      })
      .catch(() => {
        setError('No se pudo crear la partida. Puedes reintentarlo.')
        setPasoFallido('nueva')
      })
  }, [])

  // Primera partida al montar la vista (blancas por defecto).
  const iniciadaRef = useRef(false)
  useEffect(() => {
    if (iniciadaRef.current) return
    iniciadaRef.current = true
    empezarPartida('white')
  }, [empezarPartida])

  // Con negras, el motor mueve primero en cuanto hay sesión.
  useEffect(() => {
    if (
      !gameId ||
      colorUsuario !== 'black' ||
      historial.length > 0 ||
      resultado
    ) {
      return
    }
    if (motorInicialRef.current === gameId) return
    motorInicialRef.current = gameId
    void pedirJugadaMotor(FEN_INICIAL, gameId)
  }, [gameId, colorUsuario, historial.length, resultado, pedirJugadaMotor])

  const handleMove = useCallback(
    async (san: string): Promise<void> => {
      if (!gameId || pensando || resultado) return
      sanPendienteRef.current = san
      setPensando(true)
      setError(null)
      setPasoFallido(null)
      // El rechazo de tablas es de la jugada anterior: al mover, el
      // mensaje queda obsoleto.
      setMensaje(null)
      try {
        const fenAntes = fenRef.current
        const res = await makeMove(gameId, san)
        if (gameIdRef.current !== gameId) return
        const fin = registrarJugada(fenAntes, res)
        if (!fin) await pedirJugadaMotor(res.fen, gameId)
      } catch {
        if (gameIdRef.current !== gameId) return
        setError('No se pudo aplicar tu jugada. Puedes reintentarlo.')
        setPasoFallido('usuario')
      } finally {
        if (gameIdRef.current === gameId) setPensando(false)
      }
    },
    [gameId, pensando, resultado, registrarJugada, pedirJugadaMotor],
  )

  // Repite solo el paso que falló; el FEN no cambió.
  const reintentar = useCallback((): void => {
    if (pasoFallido === 'motor' && gameId) {
      setError(null)
      setPasoFallido(null)
      void pedirJugadaMotor(fenRef.current, gameId)
    } else if (
      pasoFallido === 'usuario' &&
      gameId &&
      sanPendienteRef.current
    ) {
      const san = sanPendienteRef.current
      setError(null)
      setPasoFallido(null)
      void handleMove(san)
    } else if (pasoFallido === 'nueva') {
      setError(null)
      setPasoFallido(null)
      empezarPartida(colorUsuario)
    }
  }, [pasoFallido, gameId, pedirJugadaMotor, handleMove, empezarPartida, colorUsuario])

  const rendirse = useCallback((): void => {
    if (resultado) return
    finPartidaRef.current = true
    // Un error o Reintentar anterior queda obsoleto al rendirse: no
    // se muestra la alerta de un paso fallido tras el resultado.
    setError(null)
    setPasoFallido(null)
    setResultado(
      colorUsuario === 'white'
        ? 'Te rendiste — gana Stockfish (0-1)'
        : 'Te rendiste — gana Stockfish (1-0)',
    )
  }, [resultado, colorUsuario])

  // El motor no acepta tablas: rechaza la oferta y la partida continúa.
  // No se finge una aceptación que el motor no dio.
  const ofrecerTablas = useCallback((): void => {
    if (resultado || pensando) return
    setMensaje('Stockfish rechaza las tablas. La partida continúa.')
  }, [resultado, pensando])

  const pares: [string, string | undefined][] = []
  for (let i = 0; i < historial.length; i += 2) {
    pares.push([historial[i], historial[i + 1]])
  }
  const depthActual =
    NIVELES.find((n) => n.id === nivel)?.depth ?? 5

  return (
    <section className="partida" aria-label="Partida contra Stockfish">
      <div className="partida-controles">
        {/* I-2: cambiar de color es destructivo (resetea FEN e
            historial), así que los botones se deshabilitan mientras
            hay partida en curso; «Nueva partida» sigue siendo el
            reinicio explícito. */}
        <div role="group" aria-label="Color">
          <button
            type="button"
            aria-pressed={colorUsuario === 'white'}
            disabled={historial.length > 0 && !resultado}
            title="Termina la partida para cambiar de color"
            onClick={() => empezarPartida('white')}
          >
            Blancas
          </button>
          <button
            type="button"
            aria-pressed={colorUsuario === 'black'}
            disabled={historial.length > 0 && !resultado}
            title="Termina la partida para cambiar de color"
            onClick={() => empezarPartida('black')}
          >
            Negras
          </button>
        </div>
        <label className="partida-nivel">
          Nivel
          <select
            aria-label="Nivel"
            value={nivel}
            onChange={(e) => setNivel(Number(e.target.value))}
          >
            {NIVELES.map((n) => (
              <option key={n.id} value={n.id}>
                {n.nombre}
              </option>
            ))}
          </select>
        </label>
        <span className="partida-profundidad">
          Profundidad de búsqueda: {depthActual}
        </span>
      </div>

      <div className="coach-lado">
        {vista === '3d' ? (
          <Suspense
            fallback={
              <p className="aviso-webgl" role="status">
                Cargando tablero 3D…
              </p>
            }
          >
            <Board3D
              fen={fen}
              onMove={(san) => void handleMove(san)}
              orientation={colorUsuario}
              gameId={gameId}
            />
          </Suspense>
        ) : (
          <Board2D
            fen={fen}
            onMove={(san) => void handleMove(san)}
            orientation={colorUsuario}
            gameId={gameId}
            lastMove={lastMove}
          />
        )}
        <CoachPanel fen={fen} />
      </div>

      {pensando ? (
        <p className="partida-pensando" role="status">
          Stockfish está pensando…
        </p>
      ) : null}
      {mensaje ? (
        <p className="partida-mensaje" role="status">
          {mensaje}
        </p>
      ) : null}
      {error ? (
        <p className="partida-error" role="alert">
          {error}{' '}
          <button type="button" onClick={reintentar}>
            Reintentar
          </button>
        </p>
      ) : null}
      {resultado ? (
        <p className="partida-resultado" data-resultado role="status">
          {resultado}
        </p>
      ) : null}

      <ol className="partida-historial" data-move-list>
        {pares.map(([blanca, negra], i) => (
          <li key={i}>
            {`${i + 1}. ${blanca}${negra ? ` ${negra}` : ''}`}
          </li>
        ))}
      </ol>

      <div className="partida-acciones">
        <button type="button" onClick={() => empezarPartida(colorUsuario)}>
          Nueva partida
        </button>
        <button
          type="button"
          onClick={rendirse}
          disabled={!!resultado || pensando}
        >
          Rendirse
        </button>
        <button
          type="button"
          onClick={ofrecerTablas}
          disabled={!!resultado || pensando}
        >
          Ofrecer tablas
        </button>
        <button type="button" onClick={onVolver}>
          Volver al tablero
        </button>
      </div>
    </section>
  )
}
