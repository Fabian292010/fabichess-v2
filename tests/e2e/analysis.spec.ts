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

test('Convertir en puzzle solo funciona con un error', async ({
  page,
}) => {
  await analizarPgn(page, '1. d4 d5 2. c4 e6 *')
  await expect(page.getByText('Precisión (Stockfish, en la app)')).toBeVisible()
  await page.locator('[data-move-list] [data-move-index="0"]').click()
  await page.getByRole('button', { name: 'Convertir en puzzle' }).click()
  // 1. d4 no es un error: el botón explica que solo un error se
  // convierte en puzzle (la conversión de un error se prueba en
  // puzzles.spec.ts, con el signo forzado por el mock).
  await expect(
    page.getByText('Solo se puede convertir un error en puzzle.'),
  ).toBeVisible()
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

test('un sacrificio real con la mejor jugada se marca brillante', async ({
  page,
}) => {
  // 3. b6 entrega el peón (3...cxb6 lo captura en la respuesta) y es
  // la mejor jugada según el mock: con la regla vieja salía «Teoría»
  // porque el sacrificio se medía solo en la propia jugada.
  await analizarPgn(page, '1. a4 b5 2. axb5 a5 3. b6 cxb6 *')
  await expect(page.getByText('Precisión (Stockfish, en la app)')).toBeVisible()
  await expect(
    page.locator('[data-move-list] [data-move-index="4"]'),
  ).toContainText('¡Brillante!')
})

test('una dama perdida muestra el signo y la evaluación con el signo correcto', async ({
  page,
}) => {
  // 3. Qxf7+ cuelga la dama (3...Kxf7 la captura): la evaluación
  // después es +1.0 para las blancas (un peón de ventaja antes de
  // perder la dama); sin la negación de la evaluación posterior
  // saldría −1.0 y el signo sería un error.
  await analizarPgn(page, '1. e4 e5 2. Qh5 Nf6 3. Qxf7+ Kxf7 *')
  await expect(page.getByText('Precisión (Stockfish, en la app)')).toBeVisible()
  await expect(
    page.locator('[data-move-list] [data-move-index="4"]'),
  ).toContainText('Excelente')
  await expect(
    page.locator('[data-move-list] [data-move-index="5"]'),
  ).toContainText('La mejor')
  await page.locator('[data-move-list] [data-move-index="4"]').click()
  await expect(
    page.getByText(/Evaluación antes: 0\.0 · después: \+1\.0/),
  ).toBeVisible()
})

test('ahogado con ventaja material: signo real y precisión por debajo de 100', async ({
  page,
}) => {
  // Ahogado más rápido de Sam Loyd: las blancas llegan con +10 de
  // ventaja material y 10. Qe6 ahoga en vez de ganar; la precisión
  // total no es 100% y el signo de la última jugada es real.
  await analizarPgn(
    page,
    '1. e3 a5 2. Qh5 Ra6 3. Qxa5 h5 4. Qxc7 Rah6 5. h4 f6 6. Qxd7+ Kf7 7. Qxb7 Qd3 8. Qxb8 Qh7 9. Qxc8 Kg6 10. Qe6 *',
  )
  await expect(page.getByText('Precisión (Stockfish, en la app)')).toBeVisible()
  await expect(page.getByText(/Tablas por ahogado/i)).toBeVisible()
  await expect(
    page.locator('[data-move-list] [data-move-index="18"]'),
  ).toContainText('Victoria escapada')
  await expect(page.locator('.analisis-precision-total')).toContainText('95%')
  await expect(page.getByText(/Blancas: 90% · Negras: 100%/)).toBeVisible()
})

test('una mejor jugada en el medio juego no se marca como teoría', async ({
  page,
}) => {
  // Ruy Lopez, línea principal: 17. a5 es la mejor jugada con pérdida 0
  // e igualdad material, pero está en el medio juego (ply 33), así que
  // no es teoría; solo 2...Nc6 (apertura) conserva «Teoría».
  await analizarPgn(
    page,
    '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 6. Re1 b5 7. Bb3 d6 8. c3 O-O 9. h3 Nb8 10. d4 Nbd7 11. Nbd2 Bb7 12. Bc2 Re8 13. Nf1 Bf8 14. Ng3 g6 15. a4 c5 16. d5 Nb6 17. a5 Nc4 18. b3 Na3 19. b4 cxb4 20. cxb4 *',
  )
  await expect(page.getByText('Precisión (Stockfish, en la app)')).toBeVisible()
  await expect(
    page.locator('[data-move-list] [data-move-index="32"]'),
  ).toContainText('La mejor')
  await expect(page.getByText('Teoría')).toHaveCount(1)
})

test('Aurelio aparece junto al tablero y explica el Gambito de Dama', async ({
  page,
}) => {
  await analizarPgn(page, '1. d4 d5 2. c4 c6 *')
  await page.locator('[data-move-index="3"]').click()
  const coach = page.getByLabel('Coach Aurelio')
  await expect(coach).toBeVisible()
  await expect(coach).toContainText('Gambito de Dama')
  await expect(coach).toContainText('Eslava')
  await expect(coach).toContainText('Tu libro sugiere: Nf3')
})

test('un color sin jugadas muestra «—» en vez de 0%', async ({ page }) => {
  // M-2: en `1. e4 *` las negras no tienen jugadas analizadas: su
  // precisión es «—», no «0%».
  await analizarPgn(page, '1. e4 *')
  await expect(page.getByText('Precisión (Stockfish, en la app)')).toBeVisible()
  await expect(page.getByText(/Blancas: \d+% · Negras: —/)).toBeVisible()
})
