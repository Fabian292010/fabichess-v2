// Compañero TS del currículo Rust (`crates/fabichess-core/src/plan.rs`).
//
// SOLO metadatos de meses, helpers de vista y re-exportos de tipos.
// El contenido de las lecciones vive UNA sola vez en Rust y llega al
// frontend por `get_plan_day`: aquí no se duplica ninguna lección,
// ejercicio ni título de día (Ruling P16).
//
// Espejo TS de las reglas de `plan.rs` (misma fórmula, mismo número):
// 10 XP por día completado, nivel = XP / 100 + 1. Si la regla Rust
// cambia, hay que cambiar aquí también.

import type { Progress } from '../api/tauri'

export type { PlanDay, Progress } from '../api/tauri'

/// XP que da completar un día del plan (igual que `XP_PER_DAY` en Rust).
export const XP_PER_DAY = 10

/// Número de días del plan (igual que `PLAN_DAYS` en Rust).
export const PLAN_DAYS = 84

export type MesPlan = {
  month: number
  name: string
  range: string
  theme: string
}

/// Los tres meses del plan: nombre, días y tema (metadatos, no contenido).
export const MESES: MesPlan[] = [
  {
    month: 1,
    name: 'Mes 1',
    range: 'Días 1–28',
    theme: 'Fundamentos del Gambito de Dama, ataque de minorías y peón d aislado',
  },
  {
    month: 2,
    name: 'Mes 2',
    range: 'Días 29–56',
    theme: 'Ataque al rey, sacrificios en f7/h7 y defensa sólida',
  },
  {
    month: 3,
    name: 'Mes 3',
    range: 'Días 57–84',
    theme: 'Finales de rey y peón y de torre y peón, revisión y consolidación',
  },
]

/// Mes (1–3) del día `day` (28 días por mes).
export function monthOf(day: number): number {
  return Math.floor((day - 1) / 28) + 1
}

/// Nivel para `xp`: 1 con 0 XP, 2 con 100 XP… (igual que `level_for_xp`).
export function levelForXp(xp: number): number {
  return Math.floor(xp / 100) + 1
}

/// Completar el día `day`: +10 XP, nivel por XP, avanza al día siguiente
/// si el completado era el día actual (máx. 84). Espejo TS de
/// `complete_day` en `plan.rs`. Completar un día ya completado no cambia
/// nada. La racha NO se calcula aquí: la recalcula Rust en `save_progress`
/// desde las fechas de finalización, y se lee con `load_progress`.
export function completarDia(progress: Progress, day: number): Progress {
  if (day < 1 || day > PLAN_DAYS || progress.completedDays.includes(day)) {
    return progress
  }
  const completedDays = [...progress.completedDays, day].sort((a, b) => a - b)
  const xp = progress.xp + XP_PER_DAY
  return {
    day: day === progress.day && progress.day < PLAN_DAYS ? progress.day + 1 : progress.day,
    xp,
    level: levelForXp(xp),
    streakDays: progress.streakDays,
    completedDays,
  }
}

/// Porcentaje del plan completado (0–100), solo con días reales.
export function planPercent(progress: Progress): number {
  return Math.round((progress.completedDays.length / PLAN_DAYS) * 100)
}

/// El Dashboard muestra «sin datos todavía» mientras no haya ningún día
/// completado ni XP: sin datos reales no se inventa ni una racha ni un
/// nivel. En cuanto hay progreso, muestra los números reales.
export function hasProgressData(progress: Progress): boolean {
  return progress.completedDays.length > 0 || progress.xp > 0
}
