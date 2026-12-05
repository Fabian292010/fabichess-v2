// Plan de 84 días y Panel (Task 10).
//
// El e2e verifica COMPORTAMIENTO contra la cáscara estructural del mock
// (`get_plan_day` devuelve día/mes/título, sin lección): el Plan muestra
// el día actual, completar un día sube el XP, y el Panel pasa de «sin
// datos todavía» a números reales. El texto de las lecciones lo
// verifican los tests Rust (`crates/fabichess-core/tests/db.rs`).
import { test, expect } from '@playwright/test'
import { installTauriMock } from './mock-tauri'

test.beforeEach(async ({ page }) => {
  await installTauriMock(page)
})

test('el plan muestra el día actual', async ({ page }) => {
  await page.goto('/plan')
  await expect(page.getByRole('heading', { name: 'Plan de 84 días' })).toBeVisible()
  await expect(page.getByText('Día 1 de 84')).toBeVisible()
  await expect(page.getByText('Día 1: Día 1')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Completar día' })).toBeVisible()
})

test('completar un día sube el XP y avanza al día siguiente', async ({ page }) => {
  await page.goto('/plan')
  await page.getByRole('button', { name: 'Completar día' }).click()
  await expect(page.getByText('Día 2 de 84')).toBeVisible()
  await expect(page.getByText('10 XP')).toBeVisible()
  await expect(page.getByText('Día 2: Día 2')).toBeVisible()
  await expect(page.getByText('1 días completados')).toBeVisible()
})

test('el panel muestra «sin datos todavía» sin progreso', async ({ page }) => {
  await page.goto('/panel')
  await expect(page.getByRole('heading', { name: 'Panel' })).toBeVisible()
  await expect(
    page.getByText('Sin datos todavía: completa tu primer día del plan'),
  ).toBeVisible()
  // Las partidas siempre muestran «sin datos todavía» en la Fase 1.
  await expect(
    page.getByText('Sin datos todavía: en esta fase aún no se guardan partidas.'),
  ).toBeVisible()
})

test('el panel muestra números reales tras completar un día', async ({ page }) => {
  await page.goto('/plan')
  await page.getByRole('button', { name: 'Completar día' }).click()
  await expect(page.getByText('Día 2 de 84')).toBeVisible()
  await page.getByRole('button', { name: 'Panel' }).click()
  await expect(page.getByText('Sin datos todavía: completa tu primer día')).toHaveCount(0)
  await expect(page.locator('.panel-datos')).toContainText('10')
  await expect(page.locator('.panel-datos')).toContainText('1 de 84 días')
  // La sección de partidas sigue sin datos en la Fase 1.
  await expect(
    page.getByText('Sin datos todavía: en esta fase aún no se guardan partidas.'),
  ).toBeVisible()
})

test('fallo al guardar: muestra error con Reintentar y no resetea a día 1', async ({
  page,
}) => {
  // I-1: si `save_progress` rechaza, el Plan muestra el error con
  // Reintentar en vez de tragárselo y mostrar el día 1 por defecto.
  await page.goto('/plan')
  await page.evaluate(() => {
    ;(window as unknown as Record<string, unknown>).__MOCK_SAVE_FAIL_ONCE =
      true
  })
  await page.getByRole('button', { name: 'Completar día' }).click()
  await expect(page.getByRole('alert')).toContainText(/guardar/i)
  await expect(page.getByRole('button', { name: 'Reintentar' })).toBeVisible()
  await expect(page.getByText('Día 2 de 84')).toHaveCount(0)
  // Reintentar recarga el progreso real (día 1, sin guardar): no hubo
  // reseteo silencioso.
  await page.getByRole('button', { name: 'Reintentar' }).click()
  await expect(page.getByText('Día 1 de 84')).toBeVisible()
  await expect(page.getByText('0 XP')).toBeVisible()
})
