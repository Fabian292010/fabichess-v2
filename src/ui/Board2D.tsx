// Tablero 2D con chessground: solo la vista del tablero.
//
// Arrastre y clic, puntos de movimientos legales, resaltado de última
// jugada y jaque, coordenadas y orientación. Nada de lógica de reglas
// aquí: la legalidad la decide el core. El componente pide `legal_moves`
// al core para el FEN actual y solo permite esas jugadas; una jugada
// fuera de la lista nunca se emite (chessground la rebota con `dests` y
// el handler tiene un segundo rebote por seguridad).
//
// La lista del core llega en SAN y chessground trabaja con casillas
// (origen-destino). `chess.js` se usa SOLO como traductor SAN→casillas:
// una jugada solo se emite si su SAN está en la lista del core para el
// FEN actual. Si el traductor y el core discreparan, gana el core (la
// jugada no se ofrece). La promoción corona dama por defecto; el
// selector de pieza de promoción es trabajo futuro (Task 7+).
import { useEffect, useMemo, useRef } from 'react'
import type { JSX } from 'react'
import { Chessground } from 'chessground'
import type { Dests, Key } from 'chessground/types'
import { Chess } from 'chess.js'
import { legalMoves } from '../api/tauri'
import { prefiereMovimientoReducido, suscribirMovimientoReducido } from './webgl'
import 'chessground/assets/chessground.base.css'
import 'chessground/assets/chessground.brown.css'
import './Board2D.css'

export type BoardOrientation = 'white' | 'black'

export type Board2DProps = {
  fen: string
  onMove: (san: string) => void
  orientation?: BoardOrientation
  gameId?: string
  lastMove?: { from: Key; to: Key }
  // Flechas dibujadas sobre el tablero (p. ej. la mejor jugada del
  // panel de análisis): se aplican con `setAutoShapes` de chessground,
  // no son jugadas del usuario y no cambian la legalidad.
  arrows?: { from: Key; to: Key }[]
}

type ChessgroundApi = ReturnType<typeof Chessground>

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']
const RANKS_DESC = ['8', '7', '6', '5', '4', '3', '2', '1']

type DestsResult = {
  dests: Dests
  sanByMove: Map<string, string>
}

// Traduce la lista SAN del core a destinos por casilla. Solo entran las
// SAN que el core listó; el resto se descarta.
function legalDests(fen: string, sans: string[]): DestsResult {
  const dests: Dests = new Map()
  const sanByMove = new Map<string, string>()
  try {
    const game = new Chess(fen)
    for (const move of game.moves({ verbose: true })) {
      if (!sans.includes(move.san)) continue
      const key = `${move.from}-${move.to}`
      // Promoción: varias SAN comparten origen-destino; quedarse con dama.
      if (sanByMove.has(key) && move.promotion !== 'q') continue
      sanByMove.set(key, move.san)
      const list = dests.get(move.from) ?? []
      if (!list.includes(move.to)) list.push(move.to)
      dests.set(move.from, list)
    }
  } catch {
    // FEN inválido: sin destinos, el tablero no deja mover.
  }
  return { dests, sanByMove }
}

// Color del bando al que le toca y si su rey está en jaque.
function boardState(fen: string): {
  turnColor: BoardOrientation
  check: BoardOrientation | false
} | null {
  try {
    const game = new Chess(fen)
    const turnColor: BoardOrientation = game.turn() === 'w' ? 'white' : 'black'
    return { turnColor, check: game.isCheck() ? turnColor : false }
  } catch {
    return null
  }
}

// Piezas por casilla desde el FEN, para la cuadrícula de testeo
// (`data-square` / `data-piece`): chessground no expone una casilla por
// casilla en su DOM, así que esta cuadrícula transparente (sin eventos)
// es el gancho estable para los tests e2e. La exporta para que Board3D
// la reutilice (misma lectura del FEN, sin duplicar el parser).
export function piecesFromFen(fen: string): Map<string, string> {
  const pieces = new Map<string, string>()
  try {
    const rows = fen.split(' ')[0].split('/')
    rows.forEach((row, i) => {
      const rank = String(8 - i)
      let file = 0
      for (const ch of row) {
        if (/\d/.test(ch)) {
          file += Number(ch)
          continue
        }
        pieces.set(
          `${FILES[file]}${rank}`,
          `${ch === ch.toUpperCase() ? 'w' : 'b'}${ch.toUpperCase()}`,
        )
        file++
      }
    })
  } catch {
    // FEN inválido: cuadrícula vacía.
  }
  return pieces
}

function orderedSquares(orientation: BoardOrientation): string[] {
  const files =
    orientation === 'white' ? FILES : [...FILES].reverse()
  const ranks =
    orientation === 'white' ? RANKS_DESC : [...RANKS_DESC].reverse()
  return ranks.flatMap((rank) => files.map((file) => `${file}${rank}`))
}

export default function Board2D({
  fen,
  onMove,
  orientation = 'white',
  gameId,
  lastMove,
  arrows,
}: Board2DProps): JSX.Element {
  const boardElRef = useRef<HTMLDivElement>(null)
  const apiRef = useRef<ChessgroundApi | null>(null)
  const fenRef = useRef(fen)
  const onMoveRef = useRef(onMove)
  const sanByMoveRef = useRef<Map<string, string>>(new Map())
  const lastMoveInternalRef = useRef<{ from: Key; to: Key } | null>(null)
  const requestIdRef = useRef(0)

  // El `after` de chessground solo lee refs, así que `onMove` se
  // actualiza aquí tras cada render (no durante el render).
  useEffect(() => {
    onMoveRef.current = onMove
  })

  // Crea chessground una sola vez; la sincronización vive en el efecto
  // siguiente. El `after` solo lee refs, así que no se queda obsoleto.
  useEffect(() => {
    const el = boardElRef.current
    if (!el) return
    const api = Chessground(el, {
      fen,
      orientation,
      coordinates: true,
      // Sin animación de piezas si el usuario prefiere movimiento
      // reducido: la jugada se aplica al instante.
      animation: { enabled: !prefiereMovimientoReducido() },
      highlight: { lastMove: true, check: true },
      movable: {
        color: 'both',
        showDests: true,
        events: {
          after: (orig, dest) => {
            const san = sanByMoveRef.current.get(`${orig}-${dest}`)
            if (!san) {
              // Fuera de la lista del core: rebote a la posición actual.
              api.set({ fen: fenRef.current })
              return
            }
            lastMoveInternalRef.current = { from: orig, to: dest }
            api.set({ lastMove: [orig, dest] })
            onMoveRef.current(san)
          },
        },
      },
      premovable: { enabled: false },
    })
    apiRef.current = api
    // El ajuste del SO se observa en vivo: si cambia a mitad de
    // sesión, la animación se apaga o se enciende sin recargar.
    const dejarDeObservar = suscribirMovimientoReducido((reducido) => {
      api.set({ animation: { enabled: !reducido } })
    })
    return () => {
      dejarDeObservar()
      api.destroy()
      apiRef.current = null
    }
    // Solo al montar: el resto de la sincronización es del efecto de abajo.
  }, [])

  // Sincroniza chessground con el FEN actual: pide las jugadas legales al
  // core (siempre con el FEN actual, nunca uno viejo) y las vuelca como
  // destinos. Si el core no responde (vista previa web sin Tauri), el
  // tablero se muestra pero no deja mover; nunca se inventa una jugada.
  useEffect(() => {
    const api = apiRef.current
    if (!api) return
    fenRef.current = fen
    const state = boardState(fen)
    if (!state) return
    api.setAutoShapes(
      (arrows ?? []).map((a) => ({
        orig: a.from,
        dest: a.to,
        brush: 'green',
      })),
    )
    const last = lastMove ?? lastMoveInternalRef.current
    const lastMoveKeys = last ? [last.from, last.to] : undefined
    if (!gameId) {
      sanByMoveRef.current = new Map()
      api.set({
        fen,
        orientation,
        turnColor: state.turnColor,
        check: state.check,
        lastMove: lastMoveKeys,
        movable: { dests: new Map() },
      })
      return
    }
    const request = ++requestIdRef.current
    legalMoves(gameId, fen)
      .then((sans) => {
        if (request !== requestIdRef.current) return
        const { dests, sanByMove } = legalDests(fen, sans)
        sanByMoveRef.current = sanByMove
        api.set({
          fen,
          orientation,
          turnColor: state.turnColor,
          check: state.check,
          lastMove: lastMoveKeys,
          movable: { dests },
        })
      })
      .catch(() => {
        if (request !== requestIdRef.current) return
        sanByMoveRef.current = new Map()
        api.set({
          fen,
          orientation,
          turnColor: state.turnColor,
          check: state.check,
          lastMove: lastMoveKeys,
          movable: { dests: new Map() },
        })
      })
  }, [fen, orientation, gameId, lastMove, arrows])

  const pieces = useMemo(() => piecesFromFen(fen), [fen])
  const squares = useMemo(() => orderedSquares(orientation), [orientation])

  return (
    <div className="board2d" data-board="2d">
      <div ref={boardElRef} className="board2d-tablero" />
      <div className="board2d-cuadricula" aria-hidden="true">
        {squares.map((square) => {
          const piece = pieces.get(square)
          return (
            <div key={square} className="board2d-celda" data-square={square}>
              {piece ? <span data-piece={piece} /> : null}
            </div>
          )
        })}
      </div>
    </div>
  )
}
