import { test, expect } from '@playwright/test'
import type { Page } from '@playwright/test'
import { installTauriMock } from './mock-tauri'

test.beforeEach(async ({ page }) => {
  await installTauriMock(page)
})

async function setMockFlag(
  page: Page,
  flag: string,
  value: unknown,
): Promise<void> {
  await page.evaluate(
    ({ flag, value }) => {
      ;(window as unknown as Record<string, unknown>)[flag] = value
    },
    { flag, value },
  )
}

async function analizarPgn(page: Page, pgn: string): Promise<void> {
  await page.goto('/analisis')
  await page.getByLabel('Pegar PGN').fill(pgn)
  await page.getByRole('button', { name: 'Analizar' }).click()
}

test('pegar un PGN muestra la precisión rotulada', async ({ page }) => {
  await page.goto('/analisis')
  await page.getByLabel('Pegar PGN').fill('1. d4 d5 2. c4 e6 *')
  await page.getByRole('button', { name: 'Analizar' }).click()
  await expect(page.getByText('Precisión (Stockfish, en la app)')).toBeVisible()
  await expect(page.getByText('Elo estimado')).toHaveCount(0)
})

test('PGN malformado da un error claro en español, sin colgarse', async ({
  page,
}) => {
  await analizarPgn(page, 'esto no es un PGN')
  await expect(page.getByRole('alert')).toContainText(/PGN/i)
  await expect(page.getByText('Precisión (Stockfish, en la app)')).toHaveCount(0)
})

test('PGN de Chess960 se rechaza con un mensaje claro', async ({ page }) => {
  await analizarPgn(page, '[Variant "Chess960"]\n\n1. e4 e5 *')
  await expect(page.getByRole('alert')).toContainText(/variante/i)
  await expect(page.getByText('Precisión (Stockfish, en la app)')).toHaveCount(0)
})

test('mate al final: el análisis termina y la precisión se calcula', async ({
  page,
}) => {
  await analizarPgn(page, '1. f3 e5 2. g4 Qh4# 0-1')
  await expect(page.getByText('Precisión (Stockfish, en la app)')).toBeVisible()
  await expect(page.getByText(/Jaque mate/i)).toBeVisible()
  await expect(page.getByText('Elo estimado')).toHaveCount(0)
})

test('clic en una jugada muestra esa posición en el tablero', async ({
  page,
}) => {
  await analizarPgn(page, '1. d4 d5 2. c4 e6 *')
  await expect(page.getByText('Precisión (Stockfish, en la app)')).toBeVisible()
  // La jugada 4 (e6) deja un peón negro en e6 y vacía e7.
  await page.locator('[data-move-list] [data-move-index="3"]').click()
  await expect(
    page.locator('[data-square="e6"] [data-piece="bP"]'),
  ).toBeVisible()
  await expect(
    page.locator('[data-square="e7"] [data-piece="bP"]'),
  ).toHaveCount(0)
})

test('Convertir en puzzle avisa que llega en la próxima tarea', async ({
  page,
}) => {
  await analizarPgn(page, '1. d4 d5 2. c4 e6 *')
  await expect(page.getByText('Precisión (Stockfish, en la app)')).toBeVisible()
  await page.locator('[data-move-list] [data-move-index="0"]').click()
  await page.getByRole('button', { name: 'Convertir en puzzle' }).click()
  await expect(page.getByText(/puzzles llegan en la próxima tarea/i)).toBeVisible()
})

test('fallo del motor: Reintentar repite el análisis sin recargar', async ({
  page,
}) => {
  await page.goto('/analisis')
  await setMockFlag(page, '__MOCK_ANALYZE_FAIL_ONCE', true)
  await page.getByLabel('Pegar PGN').fill('1. d4 d5 2. c4 e6 *')
  await page.getByRole('button', { name: 'Analizar' }).click()
  await expect(page.getByRole('alert')).toContainText(/Stockfish/i)
  await expect(
    page.getByRole('button', { name: 'Reintentar' }),
  ).toBeVisible()
  await page.getByRole('button', { name: 'Reintentar' }).click()
  await expect(page.getByText('Precisión (Stockfish, en la app)')).toBeVisible()
})
