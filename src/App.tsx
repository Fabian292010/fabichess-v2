import type { JSX } from 'react'

export default function App(): JSX.Element {
  return (
    <main className="app">
      <h1 className="titulo">FabiChess v2</h1>
      <p className="subtitulo">
        Entrenamiento de ajedrez: 84 días, Gambito de Dama y ataque al rey.
      </p>
      <button type="button" className="btn-primary">
        Empezar a entrenar
      </button>
    </main>
  )
}
