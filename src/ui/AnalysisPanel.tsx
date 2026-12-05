// Panel de análisis de partidas: revisión jugada a jugada.
//
// Flujo: PGN pegado → `import_pgn` (el core valida: PGN malformado,
// Chess960, etiqueta FEN o jugada ilegal dan error en español) → se
// camina el PGN con chess.js SOLO para construir los FENs (traducción,
// no reglas: la legalidad ya la decidió el core) → `analyze_position`
// por posición (una por jugada, más la final si la partida no terminó)
// → `classify_move` por jugada → `accuracy` (total y por color).
//
// Convención de evaluación (la misma que `classify.rs`): los evals van
// en la perspectiva del bando que mueve. `eval_before` es la evaluación
// de la posición anterior tal cual; `eval_after` es la evaluación
// NEGADA de la posición posterior (le toca mover al rival). Un mate se
// convierte a ±MATE_CP (mismo valor que en `classify.rs`).
//
// Profundidad fija 10: la Task 3 midió que profundidad 13 tarda más
// de 15–20 s por posición abierta en una máquina débil, así que una
// partida entera a 13 serían minutos; a 10 cada posición tarda unos
// pocos segundos y el progreso se muestra jugada a jugada. El panel
// nunca se congela (las llamadas son async) y ante un fallo del motor
// aparece «Reintentar», nunca una recarga automática de la página.
//
// La precisión que se muestra es solo la de Stockfish en la app,
// rotulada «Precisión (Stockfish, en la app)». Nunca se muestra
// «Precisión oficial» (eso es Fase 2, desde Chess.com) ni
// «Elo estimado» (prohibido siempre).
//
// El sacrificio lo decide el panel por material (P=100, C=A=300,
// T=500, D=900): se compara el material del que mueve antes de su
// jugada con después de la respuesta del rival; si bajó, la pieza se
// entregó de verdad. En la propia jugada el material del que mueve
// nunca baja (capturar quita piezas del rival), así que medirlo solo
// en la jugada no detectaría ningún sacrificio. Sin respuesta (última
// jugada) no se puede confirmar y es false. No se afirma análisis de
// compensación.
//
// Teoría solo en la apertura: `classify_move` devuelve Book para
// cualquier mejor jugada que mantiene la igualdad, pero sin libro de
// aperturas eso solo es fiable en los primeros 12 plies; fuera de
// ellos el panel muestra la jugada como La mejor (ver `PLY_MAX_TEORIA`
// y la regla en `classify.rs`).
//
// Mate/ahogado: si la partida termina en mate o ahogado, el análisis
// termina ahí (no se llama al motor sobre la posición terminal) y la
// precisión se calcula con las jugadas analizadas.
import { useCallback, useMemo, useRef, useState } from 'react'
import type { JSX } from 'react'
import { Chess } from 'chess.js'
import type { Key } from 'chessground/types'
import Board2D from './Board2D'
import CoachPanel from './CoachPanel'
import {
  accuracy,
  analyzePosition,
  classifyMove,
  importPgn,
} from '../api/tauri'
import type { AnalyzedMove, EvalInfo, Puzzle, Sign } from '../api/tauri'
import { RATING_PUZZLE_CONVERTIDO } from '../puzzles/data'
import './AnalysisPanel.css'

// Profundidad fija de búsqueda de Stockfish por posición.
const PROFUNDIDAD = 10

// Teoría solo en la apertura: `classify_move` puede devolver Book en
// cualquier ply, pero sin libro de aperturas solo es fiable en los
// primeros 12 plies (índices de jugada 0-11); a partir del ply 13 el
// panel muestra esa jugada como La mejor.
const PLY_MAX_TEORIA = 12

// Centipeones que representan un mate ya dado (mismo valor que
// `MATE_CP` en `classify.rs`).
const MATE_CP = 100_000

// Valores de material para detectar sacrificios (regla honesta del panel).
const VALOR_PIEZA: Record<string, number> = {
  p: 100,
  n: 300,
  b: 300,
  r: 500,
  q: 900,
}

type FinPartida = 'mate' | 'ahogado' | 'tablas'

type Fase = 'listo' | 'analizando' | 'hecho' | 'error'

const SIGNOS: Record<Sign, { glifo: string; nombre: string; explicacion: string }> = {
  brilliant: {
    glifo: '!!',
    nombre: '¡Brillante!',
    explicacion: 'La mejor jugada y un sacrificio que funciona.',
  },
  best: {
    glifo: '★',
    nombre: 'La mejor',
    explicacion: 'La mejor jugada según Stockfish.',
  },
  excellent: {
    glifo: '!',
    nombre: 'Excelente',
    explicacion: 'Casi la mejor jugada.',
  },
  good: {
    glifo: '✓',
    nombre: 'Buena',
    explicacion: 'Buena jugada: mantiene la posición.',
  },
  book: {
    glifo: '',
    nombre: 'Teoría',
    explicacion: 'Jugada de teoría: mantiene la igualdad.',
  },
  forced: {
    glifo: '',
    nombre: 'Forzada',
    explicacion: 'La mejor jugada en una posición forzada, aunque cede ventaja.',
  },
  inaccuracy: {
    glifo: '?!',
    nombre: 'Imprecisión',
    explicacion: 'Imprecisión: cede un poco de ventaja.',
  },
  mistake: {
    glifo: '?',
    nombre: 'Error',
    explicacion: 'Error: cede ventaja.',
  },
  blunder: {
    glifo: '??',
    nombre: 'Error grave',
    explicacion: 'Error grave: pierde material o la partida.',
  },
  'missed-win': {
    glifo: '✕',
    nombre: 'Victoria escapada',
    explicacion: 'Se escapó la victoria: había una jugada ganadora.',
  },
}

// Material del bando `color` ('w' | 'b') en el FEN, en centipeones.
function materialDeFen(fen: string, color: 'w' | 'b'): number {
  let total = 0
  const colocacion = fen.split(' ')[0] ?? ''
  for (const ch of colocacion) {
    const esBlanca = ch === ch.toUpperCase()
    if ((color === 'w') !== esBlanca) continue
    total += VALOR_PIEZA[ch.toLowerCase()] ?? 0
  }
  return total
}

// Evaluación de la posición anterior en la perspectiva del que mueve:
// el mate se convierte a ±MATE_CP; sin score ni mate, null.
function cpAntes(info: EvalInfo): number | null {
  if (info.scoreCp !== null) return info.scoreCp
  if (info.mateIn !== null) {
    return info.mateIn > 0
      ? MATE_CP - info.mateIn
      : -(MATE_CP + info.mateIn)
  }
  return null
}

// Evaluación de la posición posterior en la perspectiva del que mueve:
// es la evaluación NEGADA de esa posición. Una posición terminal no se
// analiza: mate = el que mueve dio mate (+MATE_CP), ahogado/tablas = 0.
function cpDespues(info: EvalInfo | null, fin: FinPartida | null): number | null {
  if (fin === 'mate') return MATE_CP
  if (fin === 'ahogado' || fin === 'tablas') return 0
  if (!info) return null
  if (info.scoreCp !== null) return -info.scoreCp
  if (info.mateIn !== null) {
    return info.mateIn > 0
      ? -(MATE_CP - info.mateIn)
      : MATE_CP + info.mateIn
  }
  return null
}

// Traduce la mejor jugada UCI del motor a SAN en la posición dada.
// Falla si la UCI no está en la lista legal (fail-closed, como GameView).
function sanDeUci(fen: string, uci: string): string {
  const partida = new Chess(fen)
  const jugada = partida
    .moves({ verbose: true })
    .find((m) => `${m.from}${m.to}${m.promotion ?? ''}` === uci)
  if (!jugada) {
    throw new Error('la mejor jugada del motor no está en la lista legal')
  }
  return jugada.san
}

// Centipeones en perspectiva blanca, formateados (+1.2, -0.5, #).
function formatearCpBlancas(cp: number | null): string {
  if (cp === null) return '—'
  if (Math.abs(cp) >= MATE_CP - 1000) return '#'
  const peones = cp / 100
  return peones > 0 ? `+${peones.toFixed(1)}` : peones.toFixed(1)
}

// Precisión de un color: null (sin jugadas analizadas) se muestra «—».
function formatearPrecision(precision: number | null): string {
  if (precision === null) return '—'
  return `${Math.round(precision)}%`
}

export default function AnalysisPanel({
  onConvertirEnPuzzle,
}: {
  // La App recibe el puzzle creado y navega a `/puzzles` (Ruling P13).
  onConvertirEnPuzzle?: (puzzle: Puzzle) => void
}): JSX.Element {
  const [pgn, setPgn] = useState('')
  const [fase, setFase] = useState<Fase>('listo')
  const [error, setError] = useState<string | null>(null)
  const [puedeReintentar, setPuedeReintentar] = useState(false)
  const [progreso, setProgreso] = useState<string | null>(null)
  const [fens, setFens] = useState<string[]>([])
  const [terminal, setTerminal] = useState<(FinPartida | null)[]>([])
  const [resultadoTexto, setResultadoTexto] = useState<string | null>(null)
  const [evals, setEvals] = useState<(EvalInfo | null)[]>([])
  const [analizados, setAnalizados] = useState<AnalyzedMove[]>([])
  const [mejores, setMejores] = useState<string[]>([])
  const [precision, setPrecision] = useState<{
    total: number
    blancas: number | null
    negras: number | null
  } | null>(null)
  const [seleccionada, setSeleccionada] = useState<number | null>(null)
  const [mensajePuzzle, setMensajePuzzle] = useState<string | null>(null)

  // Cada análisis lleva un número de serie: un análisis viejo en vuelo
  // no pisa el resultado de uno nuevo.
  const runRef = useRef(0)

  const analizar = useCallback(async (): Promise<void> => {
    const run = ++runRef.current
    setFase('analizando')
    setError(null)
    setPuedeReintentar(false)
    setMensajePuzzle(null)
    setPrecision(null)
    setAnalizados([])
    setMejores([])
    setSeleccionada(null)
    setResultadoTexto(null)
    // Solo se ofrece Reintentar si el PGN ya se importó y caminó: si
    // falló el import, el usuario corrige el PGN y pulsa Analizar.
    let importOk = false
    try {
      // 1. Importar y validar en el core.
      const resumen = await importPgn(pgn)
      if (run !== runRef.current) return
      if (resumen.moves.length === 0) {
        throw new Error('el PGN no tiene jugadas')
      }
      // 2. Caminar el PGN con chess.js: FENs por posición y fin de partida.
      const partida = new Chess()
      const fensCaminados: string[] = [partida.fen()]
      const terminalCaminado: (FinPartida | null)[] = [null]
      for (let i = 0; i < resumen.moves.length; i++) {
        const san = resumen.moves[i]
        try {
          partida.move(san)
        } catch {
          if (terminalCaminado[fensCaminados.length - 1]) {
            throw new Error(
              'la partida ya había terminado y el PGN sigue con más jugadas',
            )
          }
          throw new Error(`la jugada ${san} no es legal en esta partida`)
        }
        fensCaminados.push(partida.fen())
        terminalCaminado.push(
          partida.isCheckmate()
            ? 'mate'
            : partida.isStalemate()
              ? 'ahogado'
              : partida.isDraw()
                ? 'tablas'
                : null,
        )
        if (
          terminalCaminado[fensCaminados.length - 1] &&
          i < resumen.moves.length - 1
        ) {
          throw new Error(
            'la partida ya había terminado y el PGN sigue con más jugadas',
          )
        }
      }
      importOk = true
      const n = resumen.moves.length
      const finUltimo = terminalCaminado[n]
      let textoResultado: string | null = null
      if (finUltimo === 'mate') {
        textoResultado =
          partida.turn() === 'w'
            ? 'Jaque mate — ganan las negras'
            : 'Jaque mate — ganan las blancas'
      } else if (finUltimo === 'ahogado') {
        textoResultado = 'Tablas por ahogado'
      } else if (finUltimo === 'tablas') {
        textoResultado = 'Tablas'
      } else if (resumen.result) {
        textoResultado =
          resumen.result === '1-0'
            ? '1-0 (ganan las blancas)'
            : resumen.result === '0-1'
              ? '0-1 (ganan las negras)'
              : '1/2-1/2 (tablas)'
      }
      setFens(fensCaminados)
      setTerminal(terminalCaminado)
      setResultadoTexto(textoResultado)
      // 3. Analizar las posiciones no terminales (una por jugada, más
      // la final si la partida no terminó).
      const evalsCaminados: (EvalInfo | null)[] = new Array<EvalInfo | null>(
        fensCaminados.length,
      ).fill(null)
      for (let i = 0; i < fensCaminados.length; i++) {
        if (terminalCaminado[i]) continue
        setProgreso(
          i < n
            ? `Analizando jugada ${i + 1} de ${n}…`
            : 'Analizando la posición final…',
        )
        const info = await analyzePosition(
          fensCaminados[i],
          PROFUNDIDAD,
          1,
        )
        if (run !== runRef.current) return
        evalsCaminados[i] = info
      }
      setEvals(evalsCaminados)
      setProgreso('Clasificando las jugadas…')
      // 4. Clasificar jugada a jugada (perspectiva del que mueve).
      const analizadosCaminados: AnalyzedMove[] = []
      const mejoresCaminados: string[] = []
      for (let i = 0; i < n; i++) {
        const infoAntes = evalsCaminados[i]
        if (!infoAntes) {
          throw new Error('Stockfish no devolvió evaluación para una jugada')
        }
        const antes = cpAntes(infoAntes)
        const despues = cpDespues(evalsCaminados[i + 1], terminalCaminado[i + 1])
        const mejorSan = sanDeUci(fensCaminados[i], infoAntes.bestMove)
        const color: 'w' | 'b' = i % 2 === 0 ? 'w' : 'b'
        // Sacrificio: el material del que mueve antes de su jugada
        // comparado con después de la respuesta del rival; si bajó, la
        // pieza se entregó de verdad. Sin respuesta (última jugada) no
        // se puede confirmar y es false.
        const sacrificio =
          i + 2 <= n &&
          materialDeFen(fensCaminados[i], color) >
            materialDeFen(fensCaminados[i + 2], color)
        let signo = await classifyMove(
          antes,
          despues,
          resumen.moves[i],
          mejorSan,
          sacrificio,
        )
        // Teoría solo en la apertura (ver `PLY_MAX_TEORIA`): fuera de
        // ella, una mejor jugada que mantiene la igualdad es La mejor.
        if (signo === 'book' && i >= PLY_MAX_TEORIA) {
          signo = 'best'
        }
        if (run !== runRef.current) return
        analizadosCaminados.push({
          san: resumen.moves[i],
          sign: signo,
          evalBeforeCp: antes,
          evalAfterCp: despues,
        })
        mejoresCaminados.push(mejorSan)
      }
      setAnalizados(analizadosCaminados)
      setMejores(mejoresCaminados)
      // 5. Precisión total y por color, solo con Stockfish. Un color
      // sin jugadas analizadas es null y se muestra «—»: sin la
      // guarda, `accuracy([])` es 0 y un color sin jugadas mostraba
      // «Negras: 0%» (M-2).
      setProgreso('Calculando la precisión…')
      const total = await accuracy(analizadosCaminados)
      if (run !== runRef.current) return
      const blancasMov = analizadosCaminados.filter((_, i) => i % 2 === 0)
      const negrasMov = analizadosCaminados.filter((_, i) => i % 2 === 1)
      const blancas =
        blancasMov.length > 0 ? await accuracy(blancasMov) : null
      if (run !== runRef.current) return
      const negras = negrasMov.length > 0 ? await accuracy(negrasMov) : null
      if (run !== runRef.current) return
      setPrecision({ total, blancas, negras })
      setProgreso(null)
      setFase('hecho')
    } catch (e) {
      if (run !== runRef.current) return
      setProgreso(null)
      setError(
        e instanceof Error ? e.message : 'No se pudo analizar la partida.',
      )
      setPuedeReintentar(importOk)
      setFase('error')
    }
  }, [pgn])

  const reintentar = useCallback((): void => {
    setError(null)
    setPuedeReintentar(false)
    void analizar()
  }, [analizar])

  // Posición mostrada: tras la jugada seleccionada, o la inicial.
  const posMostrada = seleccionada === null ? 0 : seleccionada + 1
  const fenMostrado = fens[posMostrada] ?? fens[0] ?? ''

  // Barra de evaluación en perspectiva blanca para la posición mostrada.
  const barra = useMemo(() => {
    if (!fenMostrado) return { pctBlancas: 50, texto: '—' }
    const turnoBlancas = (fenMostrado.split(' ')[1] ?? 'w') === 'w'
    const fin = terminal[posMostrada] ?? null
    let cpBlancas: number | null = null
    if (fin === 'mate') {
      cpBlancas = turnoBlancas ? -MATE_CP : MATE_CP
    } else if (fin === 'ahogado' || fin === 'tablas') {
      cpBlancas = 0
    } else {
      const info = evals[posMostrada]
      if (info) {
        const cp = cpAntes(info)
        cpBlancas = cp === null ? null : turnoBlancas ? cp : -cp
      }
    }
    const pctBlancas =
      cpBlancas === null
        ? 50
        : 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cpBlancas)) - 1)
    return { pctBlancas, texto: formatearCpBlancas(cpBlancas) }
  }, [fenMostrado, terminal, posMostrada, evals])

  // Flecha de la mejor jugada para la posición mostrada.
  const flechas = useMemo(() => {
    const info = evals[posMostrada]
    if (!info || !/^[a-h][1-8][a-h][1-8]/.test(info.bestMove)) {
      return undefined
    }
    return [
      {
        from: info.bestMove.slice(0, 2) as Key,
        to: info.bestMove.slice(2, 4) as Key,
      },
    ]
  }, [evals, posMostrada])

  const seleccion = seleccionada !== null ? analizados[seleccionada] : null

  return (
    <section className="analisis" aria-label="Análisis de partida">
      <h2 className="analisis-titulo">Análisis de partida</h2>

      <div className="analisis-form">
        <label htmlFor="analisis-pgn">Pegar PGN</label>
        <textarea
          id="analisis-pgn"
          value={pgn}
          onChange={(e) => setPgn(e.target.value)}
          rows={4}
          placeholder="1. d4 d5 2. c4 e6 *"
        />
        <span className="analisis-profundidad">
          Profundidad de búsqueda: {PROFUNDIDAD}
        </span>
        <button
          type="button"
          className="btn-primary"
          onClick={() => void analizar()}
          disabled={fase === 'analizando'}
        >
          Analizar
        </button>
      </div>

      {fase === 'analizando' && progreso ? (
        <p className="analisis-progreso" role="status">
          {progreso}
        </p>
      ) : null}
      {error ? (
        <p className="analisis-error" role="alert">
          {error}{' '}
          {puedeReintentar ? (
            <button type="button" onClick={reintentar}>
              Reintentar
            </button>
          ) : null}
        </p>
      ) : null}

      {fase === 'hecho' && fens.length > 0 ? (
        <>
          {resultadoTexto ? (
            <p className="analisis-resultado" role="status">
              {resultadoTexto}
            </p>
          ) : null}
          <div className="coach-lado">
            <div className="analisis-tablero">
              <div
                className="analisis-barra"
                role="img"
                aria-label={`Evaluación: ${barra.texto} para las blancas`}
              >
                <div
                  className="analisis-barra-blanca"
                  style={{ height: `${barra.pctBlancas}%` }}
                />
                <span className="analisis-barra-texto">{barra.texto}</span>
              </div>
              <Board2D
                fen={fenMostrado}
                onMove={() => {}}
                orientation="white"
                arrows={flechas}
              />
            </div>
            <CoachPanel
              fen={fenMostrado}
              eval={evals[posMostrada] ?? undefined}
              sign={seleccion?.sign}
            />
          </div>

          {precision ? (
            <div className="analisis-precision">
              <h3>Precisión (Stockfish, en la app)</h3>
              <p className="analisis-precision-total">
                {Math.round(precision.total)}%
              </p>
              <p>
                Blancas: {formatearPrecision(precision.blancas)} · Negras:{' '}
                {formatearPrecision(precision.negras)}
              </p>
            </div>
          ) : null}

          <ol className="analisis-lista" data-move-list>
            {analizados.map((jugada, i) => {
              const numero = Math.floor(i / 2) + 1
              const etiqueta = `${i % 2 === 0 ? `${numero}.` : `${numero}…`} ${jugada.san}`
              const signo = SIGNOS[jugada.sign]
              return (
                <li key={i}>
                  <button
                    type="button"
                    data-move-index={i}
                    aria-pressed={seleccionada === i}
                    onClick={() => setSeleccionada(i)}
                  >
                    {etiqueta}
                    {signo.glifo ? ` ${signo.glifo}` : ''} {signo.nombre}
                  </button>
                </li>
              )
            })}
          </ol>

          {seleccion ? (
            <div className="analisis-detalle">
              <p>
                <strong>
                  {Math.floor(seleccionada! / 2) + 1}. {seleccion.san}{' '}
                  {SIGNOS[seleccion.sign].glifo}{' '}
                  {SIGNOS[seleccion.sign].nombre}
                </strong>
              </p>
              <p>{SIGNOS[seleccion.sign].explicacion}</p>
              <p>
                Evaluación antes:{' '}
                {formatearCpBlancas(
                  seleccion.evalBeforeCp === null
                    ? null
                    : seleccionada! % 2 === 0
                      ? seleccion.evalBeforeCp
                      : -seleccion.evalBeforeCp,
                )}{' '}
                · después:{' '}
                {formatearCpBlancas(
                  seleccion.evalAfterCp === null
                    ? null
                    : seleccionada! % 2 === 0
                      ? seleccion.evalAfterCp
                      : -seleccion.evalAfterCp,
                )}
              </p>
              <p>Mejor jugada: {mejores[seleccionada!] ?? '—'}</p>
              <button
                type="button"
                onClick={() => {
                  if (seleccionada === null) return
                  // Solo un error se convierte en puzzle: la posición es
                  // la anterior a la jugada errada y la solución es la
                  // mejor jugada. La dificultad es un valor fijo
                  // documentado, no calculado.
                  const signo = analizados[seleccionada].sign
                  if (
                    signo !== 'inaccuracy' &&
                    signo !== 'mistake' &&
                    signo !== 'blunder' &&
                    signo !== 'missed-win'
                  ) {
                    setMensajePuzzle(
                      'Solo se puede convertir un error en puzzle.',
                    )
                    return
                  }
                  const mejor = mejores[seleccionada]
                  if (!mejor) {
                    setMensajePuzzle(
                      'No hay mejor jugada para convertir en puzzle.',
                    )
                    return
                  }
                  onConvertirEnPuzzle?.({
                    id: 'convertido',
                    fen: fens[seleccionada],
                    solution: [mejor],
                    themes: ['de tu partida'],
                    rating: RATING_PUZZLE_CONVERTIDO,
                  })
                }}
              >
                Convertir en puzzle
              </button>
              {mensajePuzzle ? (
                <p className="analisis-mensaje" role="status">
                  {mensajePuzzle}
                </p>
              ) : null}
            </div>
          ) : (
            <p className="analisis-ayuda" role="status">
              Toca una jugada para verla en el tablero. Si es un error,
              puedes convertirla en puzzle con el botón de abajo.
            </p>
          )}
        </>
      ) : null}
    </section>
  )
}
