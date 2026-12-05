import { useCallback, useEffect, useState } from 'react'
import type { JSX } from 'react'
import { getPlanDay, loadProgress, saveProgress } from '../api/tauri'
import type { PlanDay, Progress } from '../api/tauri'
import { completarDia, MESES } from '../plan/curriculum'
import './PlanView.css'
import './shared.css'

// Vista del plan de 84 días (Task 10): el día actual con su lección,
// ejercicios y puzzles, y la acción explícita de completar el día.
//
// El contenido (título, lección, ejercicios) llega de Rust por
// `get_plan_day`: en el mock e2e el día llega como cáscara estructural
// (título «Día N», lección vacía), así que la vista muestra la lección
// solo si viene con texto. Completar el día guarda el progreso con
// `save_progress` y recarga con `load_progress` para leer la racha que
// Rust recalcula desde las fechas de finalización.

export default function PlanView(): JSX.Element {
  const [progress, setProgress] = useState<Progress | null>(null)
  const [day, setDay] = useState<PlanDay | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [completando, setCompletando] = useState(false)

  const cargar = useCallback(() => {
    setError(null)
    loadProgress()
      .then((p) => {
        setProgress(p)
        return getPlanDay(p.day)
      })
      .then((d) => setDay(d))
      .catch((e: unknown) => {
        setError(e instanceof Error ? e.message : 'no se pudo cargar el plan')
      })
  }, [])

  useEffect(() => {
    cargar()
  }, [cargar])

  const completar = useCallback(() => {
    if (!progress || !day || completando) return
    setCompletando(true)
    const actualizado = completarDia(progress, day.day)
    saveProgress(actualizado)
      .then(() => loadProgress())
      .then((p) => {
        setProgress(p)
        return getPlanDay(p.day)
      })
      .then((d) => setDay(d))
      .catch((e: unknown) => {
        setError(e instanceof Error ? e.message : 'no se pudo guardar el progreso')
      })
      .finally(() => setCompletando(false))
  }, [progress, day, completando])

  if (error !== null) {
    return (
      <section className="panel-plan" aria-label="Plan de entrenamiento">
        <h2 className="titulo-seccion">Plan de 84 días</h2>
        <p role="alert">Error: {error}</p>
        <button type="button" className="btn-primary" onClick={cargar}>
          Reintentar
        </button>
      </section>
    )
  }

  if (progress === null || day === null) {
    return (
      <section className="panel-plan" aria-label="Plan de entrenamiento">
        <h2 className="titulo-seccion">Plan de 84 días</h2>
        <p role="status">Cargando el plan…</p>
      </section>
    )
  }

  const mes = MESES[day.month - 1]
  const completado = progress.completedDays.includes(day.day)

  return (
    <section className="panel-plan" aria-label="Plan de entrenamiento">
      <h2 className="titulo-seccion">Plan de 84 días</h2>
      <p className="plan-meta">
        {mes.name} · {mes.range} · {mes.theme}
      </p>
      <p className="plan-progreso">
        Día {day.day} de 84 · {progress.completedDays.length} días completados ·{' '}
        {progress.xp} XP · Nivel {progress.level} · Racha {progress.streakDays}{' '}
        {progress.streakDays === 1 ? 'día' : 'días'}
      </p>
      <h3 className="plan-dia">
        Día {day.day}: {day.title}
      </h3>
      {day.lesson !== '' ? <p className="plan-leccion">{day.lesson}</p> : null}
      {day.exercises.length > 0 ? (
        <>
          <h4>Ejercicios</h4>
          <ul className="plan-ejercicios">
            {day.exercises.map((ejercicio) => (
              <li key={ejercicio}>{ejercicio}</li>
            ))}
          </ul>
        </>
      ) : null}
      {day.puzzleIds.length > 0 ? (
        <p className="plan-puzzles">
          Puzzles del día: {day.puzzleIds.join(', ')} (resuélvelos en Puzzles)
        </p>
      ) : null}
      {completado ? (
        <p role="status">Día {day.day} completado. ¡Sigue así!</p>
      ) : (
        <button
          type="button"
          className="btn-primary"
          onClick={completar}
          disabled={completando}
        >
          {completando ? 'Guardando…' : 'Completar día'}
        </button>
      )}
    </section>
  )
}
