import { test, expect } from '@playwright/test'
import { installTauriMock } from './mock-tauri'

test.beforeEach(async ({ page }) => {
  await installTauriMock(page)
})

test('el motor responde a 1.d4', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Jugar contra Stockfish' }).click()
  // `force: true` como en board-2d.spec.ts: la cuadrícula `[data-square]`
  // es un gancho de testeo con `pointer-events: none`; el arrastre real
  // cae sobre el tablero de chessground.
  await page
    .locator('[data-square="d2"]')
    .dragTo(page.locator('[data-square="d4"]'), { force: true })
  await expect(page.locator('[data-move-list]')).toContainText('1. d4')
  // El motor tiene que haber respondido: la fila muestra la réplica
  // junto a la jugada del usuario (`1. d4 <réplica>`).
  await expect(page.locator('[data-move-list]')).toContainText(/1\. d4 \S+/)
  await expect(page.locator('[data-move-list]')).not.toBeEmpty()
})

test('jugar con negras: el motor mueve primero', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Jugar contra Stockfish' }).click()
  await page.getByRole('button', { name: 'Negras', exact: true }).click()
  // Sin que el usuario mueva, el motor (blancas) ya jugó: la primera
  // fila del historial existe.
  await expect(page.locator('[data-move-list]')).toContainText(/^1\. \S+/)
})

test('rendirse termina la partida con resultado', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Jugar contra Stockfish' }).click()
  await page
    .locator('[data-square="d2"]')
    .dragTo(page.locator('[data-square="d4"]'), { force: true })
  await expect(page.locator('[data-move-list]')).toContainText('1. d4')
  await page.getByRole('button', { name: 'Rendirse' }).click()
  await expect(page.locator('[data-resultado]')).toContainText(/rendiste/i)
})
