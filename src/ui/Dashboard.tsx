import { useCallback, useEffect, useState } from 'react'
import type { JSX } from 'react'
import { loadProgress } from '../api/tauri'
import type { Progress } from '../api/tauri'
import { hasProgressData, planPercent } from '../plan/curriculum'
import './Dashboard.css'
import './shared.css'

// Panel de progreso (Task 10): racha, XP, nivel y progreso del plan,
// solo con números reales.
//
// «Sin datos todavía» aparece en dos sitios, con dos reglas distintas:
// - Progreso: mientras no haya ningún día completado ni XP (el progreso
//   es el valor por defecto), no se inventa ni racha ni nivel.
// - Partidas: siempre en la Fase 1. La tabla `games` se crea vacía y
//   ningún comando guarda partidas todavía; las estadísticas de
//   partidas llegan en tareas posteriores.

export default function Dashboard(): JSX.Element {
  const [progress, setProgress] = useState<Progress | null>(null)
  const [error, setError] = useState<string | null>(null)

  const cargar = useCallback(() => {
    setError(null)
    loadProgress()
      .then((p) => setProgress(p))
      .catch((e: unknown) => {
        setError(e instanceof Error ? e.message : 'no se pudo cargar el progreso')
      })
  }, [])

  useEffect(() => {
    cargar()
  }, [cargar])

  if (error !== null) {
    return (
      <section className="panel-plan" aria-label="Panel de progreso">
        <h2 className="titulo-seccion">Panel</h2>
        <p role="alert">Error: {error}</p>
        <button type="button" className="btn-primary" onClick={cargar}>
          Reintentar
        </button>
      </section>
    )
  }

  if (progress === null) {
    return (
      <section className="panel-plan" aria-label="Panel de progreso">
        <h2 className="titulo-seccion">Panel</h2>
        <p role="status">Cargando el progreso…</p>
      </section>
    )
  }

  return (
    <section className="panel-plan" aria-label="Panel de progreso">
      <h2 className="titulo-seccion">Panel</h2>
      {!hasProgressData(progress) ? (
        <p>
          Sin datos todavía: completa tu primer día del plan para ver tu racha, XP y
          nivel.
        </p>
      ) : (
        <dl className="panel-datos">
          <div>
            <dt>Racha</dt>
            <dd>
              {progress.streakDays} {progress.streakDays === 1 ? 'día' : 'días'}
            </dd>
          </div>
          <div>
            <dt>XP</dt>
            <dd>{progress.xp}</dd>
          </div>
          <div>
            <dt>Nivel</dt>
            <dd>{progress.level}</dd>
          </div>
          <div>
            <dt>Progreso del plan</dt>
            <dd>
              {progress.completedDays.length} de 84 días ({planPercent(progress)} %)
            </dd>
          </div>
        </dl>
      )}
      <h3 className="panel-subtitulo">Partidas</h3>
      <p>Sin datos todavía: en esta fase aún no se guardan partidas.</p>
    </section>
  )
}
