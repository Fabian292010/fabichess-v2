// Panel del coach Aurelio al lado del tablero (Task 11).
//
// Pide al core la narración (`narrate`) y la jugada del libro
// (`book_move`) para el FEN actual. Sin eval ni signo solo narra la
// idea de la apertura: nunca un texto vacío ni inventado. Si el IPC
// falla, muestra un aviso honesto en vez de quedarse en blanco.
import { useEffect, useState } from 'react'
import type { JSX } from 'react'
import { bookMove, narrate } from '../api/tauri'
import type { EvalInfo, Sign } from '../api/tauri'
import './CoachPanel.css'

// Evaluación vacía: sin score ni mate, `narrate` solo narra la idea
// de la apertura (ver `coach.rs`).
const EVAL_VACIA: EvalInfo = {
  scoreCp: null,
  mateIn: null,
  bestMove: '',
  pv: [],
}

export default function CoachPanel({
  fen,
  eval: evalInfo,
  sign,
}: {
  fen: string
  eval?: EvalInfo | null
  sign?: Sign | null
}): JSX.Element {
  const [texto, setTexto] = useState<string | null>(null)
  const [libro, setLibro] = useState<string | null>(null)

  useEffect(() => {
    if (!fen) return
    let vivo = true
    const color = (fen.split(' ')[1] ?? 'w') === 'b' ? 'black' : 'white'
    Promise.all([
      narrate(fen, evalInfo ?? EVAL_VACIA, sign ?? null),
      bookMove(fen, color),
    ])
      .then(([textoNarrado, jugadaLibro]) => {
        if (!vivo) return
        setTexto(textoNarrado)
        setLibro(jugadaLibro)
      })
      .catch(() => {
        if (!vivo) return
        setTexto('Aurelio no pudo comentar esta posición.')
        setLibro(null)
      })
    return () => {
      vivo = false
    }
  }, [fen, evalInfo, sign])

  return (
    <aside className="coach" aria-label="Coach Aurelio">
      <h3 className="coach-titulo">Aurelio</h3>
      <p className="coach-texto">{texto ?? 'Aurelio está pensando…'}</p>
      {libro ? (
        <p className="coach-libro">Tu libro sugiere: {libro}</p>
      ) : null}
    </aside>
  )
}
