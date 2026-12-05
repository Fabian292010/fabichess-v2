// Set semilla de puzzles curados (temas de Fabián: táctica, sacrificio
// en f7/h7, finales). Solo datos: el jugador vive en `PuzzlePlayer.tsx`
// y el veredicto en `puzzles.rs`.
//
// CONVENCIÓN DE LA SOLUCIÓN (ver `puzzles.rs`): la solución es la
// secuencia SAN completa; las jugadas del usuario van en los índices
// pares y las respuestas del rival en los impares. La respuesta
// registrada es la línea principal (no necesariamente la única jugada
// legal del rival: p. ej. en `horquilla` tras Ne7+ también vale Kh8;
// el jugador auto-juega Kf8).
//
// DIFICULTAD (`rating`): valor elegido por el autor para este set
// curado — contenido, no una estadística medida. Nunca es un Elo
// estimado de una partida (prohibido).
//
// Cada solución está verificada como legal desde su FEN por
// `tests/unit/puzzles.test.ts` (camina la secuencia con chess.js).

import type { Puzzle } from '../api/tauri'

export const SEED_PUZZLES: Puzzle[] = [
  {
    id: 'mate-trasera',
    fen: '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1',
    solution: ['Ra8#'],
    themes: ['mate', 'finales'],
    rating: 700,
  },
  {
    id: 'mate-dama',
    fen: '6k1/8/6K1/8/8/8/8/3Q4 w - - 0 1',
    solution: ['Qd8#'],
    themes: ['mate', 'finales'],
    rating: 700,
  },
  {
    id: 'mate-asfixiado',
    fen: '6rk/5ppp/8/4N3/8/8/8/6K1 w - - 0 1',
    solution: ['Nxf7#'],
    themes: ['mate asfixiado', 'táctica'],
    rating: 1100,
  },
  {
    id: 'sac-f7',
    fen: 'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 0 1',
    solution: ['Qxf7#'],
    themes: ['sacrificio en f7', 'mate', 'táctica'],
    rating: 1000,
  },
  {
    id: 'horquilla',
    fen: '6k1/5ppp/8/3q1N2/8/8/8/6K1 w - - 0 1',
    solution: ['Ne7+', 'Kf8', 'Nxd5'],
    themes: ['horquilla', 'táctica'],
    rating: 900,
  },
  {
    id: 'clavada',
    fen: '4k3/8/8/4n3/8/8/4R3/4K3 w - - 0 1',
    solution: ['Rxe5+'],
    themes: ['clavada', 'táctica'],
    rating: 800,
  },
  {
    id: 'final-peon',
    fen: '8/4P3/8/8/8/8/5k2/7K w - - 0 1',
    solution: ['e8=Q'],
    themes: ['finales', 'promoción'],
    rating: 700,
  },
  {
    id: 'mate-torre-2',
    fen: '6k1/5ppp/8/8/8/8/8/1R4K1 w - - 0 1',
    solution: ['Rb8#'],
    themes: ['mate', 'táctica'],
    rating: 750,
  },
]

// Dificultad FIJA de los puzzles convertidos desde el análisis (Ruling
// P13): no se calcula ni se inventa a partir de la partida; todos los
// convertidos llevan este valor documentado.
export const RATING_PUZZLE_CONVERTIDO = 1000
