// Jugador de puzzles estilo Lichess.
//
// Flujo: elige un puzzle de la lista (semillas o uno convertido desde
// el análisis) → puerta de listo (el tablero se desbloquea solo cuando
// la posición está cargada y `legal_moves` ha respondido) → el usuario
// juega; cada jugada se verifica con el veredicto de Rust
// (`check_solution`, índices pares = jugadas del usuario) → tras una
// jugada correcta el rival auto-juega la respuesta de la solución
// (2 s después, ventana del premove) → resuelto o fallado.
//
// Reglas de esta tarea, documentadas aquí:
// - REVERSIÓN 300 ms: una jugada legal que no es la solución se ve
//   movida brevemente y vuelve a su casilla a los 300 ms, con un
//   mensaje que explica cuál era la jugada del puzzle (nunca un fallo
//   silencioso: Review Focus 5).
// - RELOJ 3/5/10 min: cuenta atrás visible; al agotarse, el puzzle
//   termina como fallado y se muestra la solución. Cambiar la duración
//   reinicia solo el reloj (la posición y las jugadas se conservan).
// - PREMOVE: mientras la respuesta del rival está pendiente, el usuario
//   puede elegir su próxima jugada (de las legales tras la respuesta)
//   y se ejecuta sola al llegar la respuesta. Se cancela con el botón
//   «Cancelar premove» o con la tecla Escape.
// - PUERTA DE LISTO: mientras está bloqueado no se pasa `gameId` a
//   `<Board2D />`, así que chessground no ofrece destinos y un arrastre
//   no mueve ninguna pieza (el bloqueo es real, no decorativo).
// - PROMOCIÓN: corona dama por defecto (la da `<Board2D />`); el
//   selector de pieza es trabajo futuro.
// - Las jugadas se aplican con chess.js SOLO como traductor SAN→FEN
//   (mismo patrón que AnalysisPanel al caminar un PGN): la legalidad
//   la decide el core (`legal_moves`) y el veredicto `check_solution`.
//   `make_move` no se usa aquí porque es una sesión de partida
//   enraizada en la posición inicial y rechazaría las jugadas de un
//   FEN de puzzle arbitrario; si el controlador quiere `make_move`,
//   haría falta un comando de siembra de sesión (fuera de esta tarea).

import { useCallback, useEffect, useRef, useState } from 'react'
import type { JSX } from 'react'
import { Chess } from 'chess.js'
import Board2D from './Board2D'
import type { BoardOrientation } from './Board2D'
import CoachPanel from './CoachPanel'
import { checkSolution, legalMoves, newGame } from '../api/tauri'
import type { Puzzle } from '../api/tauri'
import { SEED_PUZZLES } from '../puzzles/data'
import './PuzzlePlayer.css'

// Retraso de la respuesta del rival tras una jugada correcta: da
// tiempo a ver la jugada y a poner (o cancelar) un premove.
const RETRASO_RESPUESTA_MS = 2000

// Tiempo que una jugada fallida se ve movida antes de revertir.
const RETRASO_REVERSION_MS = 300

type DuracionMin = 3 | 5 | 10

type Estado =
  | 'cargando'
  | 'jugando'
  | 'esperando-rival'
  | 'resuelto'
  | 'fallado'
  | 'tiempo-agotado'

// Traduce una jugada SAN ya validada por el core a su FEN resultante.
// null si chess.js no puede aplicarla (no debería pasar: fail-closed).
function fenTrasJugada(fen: string, san: string): string | null {
  try {
    const partida = new Chess(fen)
    partida.move(san)
    return partida.fen()
  } catch {
    return null
  }
}

function formatearReloj(segundos: number): string {
  const m = Math.floor(segundos / 60)
  const s = segundos % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

export default function PuzzlePlayer({
  puzzleConvertido,
}: {
  puzzleConvertido?: Puzzle | null
}): JSX.Element {
  // La lista de semillas sigue disponible junto al convertido.
  const lista: Puzzle[] = puzzleConvertido
    ? [puzzleConvertido, ...SEED_PUZZLES]
    : SEED_PUZZLES
  const [actual, setActual] = useState<Puzzle>(lista[0])
  const [intento, setIntento] = useState(0)
  const [gameId, setGameId] = useState<string | undefined>(undefined)
  const [fen, setFen] = useState(actual.fen)
  const [jugadasUsuario, setJugadasUsuario] = useState<string[]>([])
  const [estado, setEstado] = useState<Estado>('cargando')
  const [bloqueado, setBloqueado] = useState(true)
  // Task 12: la carga puede fallar (sin sesión o sin jugadas legales).
  // Mientras `cargaFallida` es true el tablero queda bloqueado con el
  // mensaje y un botón «Reintentar» manual que repite solo la carga;
  // nunca se recarga la página.
  const [cargaFallida, setCargaFallida] = useState(false)
  const [mensaje, setMensaje] = useState<string | null>(null)
  const [duracionMin, setDuracionMin] = useState<DuracionMin>(3)
  const [restanteSeg, setRestanteSeg] = useState(duracionMin * 60)
  const [premove, setPremove] = useState<string | null>(null)
  const [opcionesPremove, setOpcionesPremove] = useState<string[]>([])
  const [opcionPremove, setOpcionPremove] = useState('')
  // Ventana de reversión tras un fallo: el tablero no acepta jugadas
  // mientras la pieza fallida se ve movida.
  const [revirtiendo, setRevirtiendo] = useState(false)

  // El premove se lee desde un temporizador: la ref siempre lleva el
  // valor vigente. `cargaRef` invalida los temporizadores de una
  // carga anterior si el usuario cambia de puzzle en mitad de una
  // espera (respuesta del rival o reversión). `gameIdRef` es el espejo
  // en ref de la sesión: el efecto de carga la crea una sola vez y el
  // tablero la recibe por estado.
  const premoveRef = useRef<string | null>(null)
  const gameIdRef = useRef<string | undefined>(undefined)
  const cargaRef = useRef(0)
  // Sin guarda en vuelo, un segundo arrastre mientras `check_solution`
  // está pendiente se procesa con la clausura vieja y su temporizador
  // de reversión puede pisar la posición. La guarda se pone en
  // `alMover` (síncrono, antes del await) y se limpia al resolverse
  // el veredicto.
  const veredictoPendienteRef = useRef(false)
  const respuestaTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const reversionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const esConvertido = puzzleConvertido?.id === actual.id

  // Si llega un puzzle convertido nuevo (desde el análisis), se carga.
  useEffect(() => {
    if (puzzleConvertido) setActual(puzzleConvertido)
  }, [puzzleConvertido])

  // Carga del puzzle: resetea el estado y abre la puerta de listo solo
  // cuando `legal_moves` responde para la posición.
  useEffect(() => {
    const carga = ++cargaRef.current
    if (respuestaTimerRef.current) clearTimeout(respuestaTimerRef.current)
    if (reversionTimerRef.current) clearTimeout(reversionTimerRef.current)
    setFen(actual.fen)
    setJugadasUsuario([])
    setEstado('cargando')
    setBloqueado(true)
    setCargaFallida(false)
    setMensaje(null)
    setPremove(null)
    premoveRef.current = null
    setOpcionesPremove([])
    setOpcionPremove('')
    setRevirtiendo(false)
    setRestanteSeg(duracionMin * 60)
    let vivo = true
    const desbloquear = async (): Promise<void> => {
      let id = gameIdRef.current
      if (!id) {
        try {
          id = await newGame()
        } catch {
          if (vivo && carga === cargaRef.current) {
            setMensaje('No se pudo crear la sesión del puzzle.')
            setCargaFallida(true)
          }
          return
        }
        gameIdRef.current = id
        if (vivo) setGameId(id)
      }
      try {
        await legalMoves(id, actual.fen)
      } catch {
        if (vivo && carga === cargaRef.current) {
          setMensaje('No se pudo cargar el puzzle.')
          setCargaFallida(true)
        }
        return
      }
      if (vivo && carga === cargaRef.current) {
        setBloqueado(false)
        setEstado('jugando')
      }
    }
    void desbloquear()
    return () => {
      vivo = false
    }
  }, [actual, intento])

  // Cambiar la duración reinicia solo el reloj (no el intento).
  useEffect(() => {
    setRestanteSeg(duracionMin * 60)
  }, [duracionMin])

  // Reloj: cuenta atrás solo mientras el puzzle está en juego.
  const enMarcha = estado === 'jugando' || estado === 'esperando-rival'
  useEffect(() => {
    if (!enMarcha) return
    const t = setInterval(() => {
      setRestanteSeg((r) => Math.max(0, r - 1))
    }, 1000)
    return () => clearInterval(t)
  }, [enMarcha])

  // Tiempo agotado: el puzzle termina como fallado y se muestra la
  // solución (el reloj se para porque `enMarcha` pasa a false).
  useEffect(() => {
    if (restanteSeg === 0 && enMarcha) {
      const esperadas = actual.solution.filter((_, i) => i % 2 === 0)
      setEstado('tiempo-agotado')
      setMensaje(
        `Se acabó el tiempo. La solución era «${esperadas.join(' ')}».`,
      )
    }
  }, [restanteSeg, enMarcha, actual])

  // Escape cancela el premove en cola.
  useEffect(() => {
    if (!premove) return
    const alPulsar = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        setPremove(null)
        premoveRef.current = null
      }
    }
    window.addEventListener('keydown', alPulsar)
    return () => window.removeEventListener('keydown', alPulsar)
  }, [premove])

  // Procesa una jugada del usuario en la posición `fenActual` con las
  // jugadas previas `previas`: veredicto del core y transición de
  // estado (incluye la reversión a los 300 ms al fallar y la respuesta
  // del rival al acertar y quedar puzzle).
  const procesarJugadaUsuario = useCallback(
    async (
      san: string,
      fenActual: string,
      previas: string[],
      carga: number,
    ): Promise<void> => {
      const nuevas = [...previas, san]
      const veredicto = await checkSolution(actual, nuevas)
      if (carga !== cargaRef.current) return
      const fenMovido = fenTrasJugada(fenActual, san)
      if (fenMovido === null) {
        setMensaje(`La jugada ${san} no se pudo aplicar.`)
        return
      }
      if (veredicto === 'failed') {
        // Jugada legal pero no es la del puzzle: se explica (nunca un
        // fallo silencioso) y la pieza vuelve a los 300 ms.
        const esperada = actual.solution[2 * previas.length] ?? ''
        setFen(fenMovido)
        setRevirtiendo(true)
        setMensaje(
          `«${san}» es legal, pero no es la jugada del puzzle. La solución era «${esperada}».`,
        )
        reversionTimerRef.current = setTimeout(() => {
          if (carga !== cargaRef.current) return
          setFen(fenActual)
          setRevirtiendo(false)
          setEstado('fallado')
        }, RETRASO_REVERSION_MS)
        return
      }
      setJugadasUsuario(nuevas)
      setFen(fenMovido)
      if (veredicto === 'solved') {
        setEstado('resuelto')
        setMensaje('¡Puzzle resuelto!')
        return
      }
      // Acierto parcial: el rival responde con la siguiente jugada de
      // la solución; mientras tanto se puede poner un premove.
      const respuesta = actual.solution[2 * nuevas.length - 1]
      if (!respuesta) {
        setMensaje('La solución no tiene respuesta del rival.')
        return
      }
      const fenRespuesta = fenTrasJugada(fenMovido, respuesta)
      if (fenRespuesta === null) {
        setMensaje('La respuesta del rival no se pudo aplicar.')
        return
      }
      setEstado('esperando-rival')
      setMensaje('Correcto. Ahora mueve el rival…')
      if (gameId) {
        legalMoves(gameId, fenRespuesta)
          .then((legales) => {
            if (carga === cargaRef.current) setOpcionesPremove(legales)
          })
          .catch(() => {
            // Sin lista de legales no hay premove; la respuesta sigue.
          })
      }
      respuestaTimerRef.current = setTimeout(() => {
        if (carga !== cargaRef.current) return
        setFen(fenRespuesta)
        setMensaje(null)
        const enCola = premoveRef.current
        setPremove(null)
        premoveRef.current = null
        setOpcionesPremove([])
        setOpcionPremove('')
        if (enCola) {
          void procesarJugadaUsuario(enCola, fenRespuesta, nuevas, carga)
        } else {
          setEstado('jugando')
        }
      }, RETRASO_RESPUESTA_MS)
    },
    [actual, gameId],
  )

  const alMover = useCallback(
    (san: string): void => {
      if (estado !== 'jugando' || revirtiendo || veredictoPendienteRef.current) {
        return
      }
      veredictoPendienteRef.current = true
      void procesarJugadaUsuario(san, fen, jugadasUsuario, cargaRef.current)
        .finally(() => {
          veredictoPendienteRef.current = false
        })
    },
    [estado, revirtiendo, fen, jugadasUsuario, procesarJugadaUsuario],
  )

  const ponerPremove = useCallback((): void => {
    if (!opcionPremove) return
    setPremove(opcionPremove)
    premoveRef.current = opcionPremove
  }, [opcionPremove])

  const cancelarPremove = useCallback((): void => {
    setPremove(null)
    premoveRef.current = null
  }, [])

  const cargarPuzzle = useCallback((p: Puzzle): void => {
    setActual(p)
    setIntento((i) => i + 1)
  }, [])

  const reintentar = useCallback((): void => {
    setIntento((i) => i + 1)
  }, [])

  const siguiente = useCallback((): void => {
    const i = lista.findIndex((p) => p.id === actual.id)
    cargarPuzzle(lista[(i + 1) % lista.length])
  }, [actual, lista, cargarPuzzle])

  const cambiarDuracion = useCallback((min: DuracionMin): void => {
    setDuracionMin(min)
  }, [])

  const orientacion: BoardOrientation =
    (fen.split(' ')[1] ?? 'w') === 'b' ? 'black' : 'white'
  // El tablero solo recibe sesión cuando está desbloqueado, en juego y
  // fuera de la ventana de reversión: sin `gameId`, `<Board2D />` no
  // ofrece destinos y no se puede mover.
  const tableroActivo = !bloqueado && estado === 'jugando' && !revirtiendo
  const terminal =
    estado === 'resuelto' || estado === 'fallado' || estado === 'tiempo-agotado'

  return (
    <section className="puzzles" aria-label="Puzzles">
      <h2 className="puzzles-titulo">Puzzles</h2>
      {esConvertido ? (
        <p className="puzzles-origen">De tu partida</p>
      ) : null}
      <p className="puzzles-info">
        {actual.id} · {actual.themes.join(', ')} · Dificultad {actual.rating}
      </p>

      <div
        className="puzzles-reloj"
        role="group"
        aria-label="Reloj del puzzle"
      >
        {([3, 5, 10] as DuracionMin[]).map((min) => (
          <button
            key={min}
            type="button"
            aria-pressed={duracionMin === min}
            onClick={() => cambiarDuracion(min)}
          >
            {min} min
          </button>
        ))}
        <span data-clock>{formatearReloj(restanteSeg)}</span>
      </div>

      {bloqueado && !cargaFallida ? (
        <p className="puzzles-cargando" data-board-locked role="status">
          Cargando puzzle…
        </p>
      ) : null}

      {cargaFallida ? (
        <button type="button" className="btn-primary" onClick={reintentar}>
          Reintentar
        </button>
      ) : null}

      <div className="coach-lado">
        <Board2D
          fen={fen}
          onMove={alMover}
          orientation={orientacion}
          gameId={tableroActivo ? gameId : undefined}
        />
        <CoachPanel fen={fen} />
      </div>

      {mensaje ? (
        <p className="puzzles-mensaje" role="status">
          {mensaje}
        </p>
      ) : null}

      {estado === 'esperando-rival' ? (
        <div className="puzzles-premove">
          <label htmlFor="puzzle-premove-select">
            Premove (tu próxima jugada)
          </label>
          <select
            id="puzzle-premove-select"
            data-premove-select
            value={opcionPremove}
            onChange={(e) => setOpcionPremove(e.target.value)}
          >
            <option value="">Elige una jugada…</option>
            {opcionesPremove.map((san) => (
              <option key={san} value={san}>
                {san}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={ponerPremove}
            disabled={!opcionPremove || premove !== null}
          >
            Poner premove
          </button>
          {premove ? (
            <span data-premove className="puzzles-premove-cola">
              Premove: {premove}{' '}
              <button type="button" onClick={cancelarPremove}>
                Cancelar premove
              </button>
            </span>
          ) : null}
        </div>
      ) : null}

      {terminal ? (
        <div className="puzzles-final">
          <p>Solución: {actual.solution.join(' ')}</p>
          <button type="button" onClick={reintentar}>
            Reintentar
          </button>
          <button type="button" onClick={siguiente}>
            Siguiente puzzle
          </button>
        </div>
      ) : null}

      <div className="puzzles-lista" role="group" aria-label="Lista de puzzles">
        {lista.map((p) => (
          <button
            key={p.id}
            type="button"
            data-puzzle-id={p.id}
            aria-pressed={p.id === actual.id}
            onClick={() => cargarPuzzle(p)}
          >
            {p.id === puzzleConvertido?.id
              ? `De tu partida (${p.rating})`
              : `${p.id} — ${p.themes.join(', ')}`}{' '}
            ({p.rating})
          </button>
        ))}
      </div>
    </section>
  )
}
