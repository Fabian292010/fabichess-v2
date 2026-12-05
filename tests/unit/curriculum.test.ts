// Helpers del plan (Task 10): espejo TS de las reglas de `plan.rs`.
import { describe, expect, it } from 'vitest'
import {
  completarDia,
  hasProgressData,
  levelForXp,
  monthOf,
  planPercent,
  XP_PER_DAY,
} from '../../src/plan/curriculum'
import type { Progress } from '../../src/api/tauri'

const inicio: Progress = {
  day: 1,
  xp: 0,
  level: 1,
  streakDays: 0,
  completedDays: [],
}

describe('levelForXp', () => {
  it('1 con 0 XP, 2 con 100 XP', () => {
    expect(levelForXp(0)).toBe(1)
    expect(levelForXp(99)).toBe(1)
    expect(levelForXp(100)).toBe(2)
  })
})

describe('monthOf', () => {
  it('28 días por mes', () => {
    expect(monthOf(1)).toBe(1)
    expect(monthOf(28)).toBe(1)
    expect(monthOf(29)).toBe(2)
    expect(monthOf(57)).toBe(3)
    expect(monthOf(84)).toBe(3)
  })
})

describe('completarDia', () => {
  it('suma 10 XP, recalcula el nivel y avanza al día siguiente', () => {
    expect(XP_PER_DAY).toBe(10)
    const p = completarDia(inicio, 1)
    expect(p.day).toBe(2)
    expect(p.xp).toBe(10)
    expect(p.level).toBe(1)
    expect(p.completedDays).toEqual([1])
  })

  it('no duplica XP al completar el mismo día dos veces', () => {
    const p = completarDia(completarDia(inicio, 1), 1)
    expect(p.xp).toBe(10)
    expect(p.completedDays).toEqual([1])
  })

  it('el día 84 no avanza más allá del plan', () => {
    const casi = { ...inicio, day: 84 }
    expect(completarDia(casi, 84).day).toBe(84)
  })
})

describe('hasProgressData', () => {
  it('sin datos con el progreso por defecto', () => {
    expect(hasProgressData(inicio)).toBe(false)
  })

  it('con datos tras completar un día', () => {
    expect(hasProgressData(completarDia(inicio, 1))).toBe(true)
  })
})

describe('planPercent', () => {
  it('0 % al inicio y 100 % con los 84 días', () => {
    expect(planPercent(inicio)).toBe(0)
    const completo = { ...inicio, completedDays: Array.from({ length: 84 }, (_, i) => i + 1) }
    expect(planPercent(completo)).toBe(100)
  })
})
