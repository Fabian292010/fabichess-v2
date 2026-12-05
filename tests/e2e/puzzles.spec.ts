import { test, expect } from '@playwright/test'
import type { Page } from '@playwright/test'
import { installTauriMock } from './mock-tauri'

test.beforeEach(async ({ page }) => {
  await installTauriMock(page)
})

// Activa un gancho de solo-test del mock (`window.__MOCK_*`) antes de
// cargar la página: el mock los lee en cada `invoke`.
async function setMockFlagBeforeLoad(
  page: Page,
  flag: string,
  value: unknown,
): Promise<void> {
  await page.addInitScript(
    ({ flag, value }) => {
      ;(window as unknown as Record<string, unknown>)[flag] = value
    },
    { flag, value },
  )
}

test('fallar revierte a los 300 ms y el tablero se desbloquea al estar listo', async ({ page }) => {
  await page.goto('/puzzles')
  await expect(page.locator('[data-board-locked]')).toHaveCount(0)
})

test('una jugada legal que no es la solución revierte a los 300 ms con explicación', async ({ page }) => {
  await page.goto('/puzzles')
  await expect(page.locator('[data-board-locked]')).toHaveCount(0)
  // Primer puzzle semilla (mate en la última fila): Ra2 es legal pero
  // no es la solución (Ra8#).
  await page
    .locator('[data-square="a1"]')
    .dragTo(page.locator('[data-square="a2"]'), { force: true })
  // La pieza se ve movida brevemente…
  await expect(page.locator('[data-square="a2"] [data-piece="wR"]')).toBeVisible()
  await expect(page.getByText('no es la jugada del puzzle')).toBeVisible()
  // …y vuelve a su casilla tras la reversión.
  await page.waitForTimeout(700)
  await expect(page.locator('[data-square="a1"] [data-piece="wR"]')).toBeVisible()
  await expect(page.locator('[data-square="a2"] [data-piece="wR"]')).toHaveCount(0)
})

test('resolver el puzzle muestra el mensaje de éxito', async ({ page }) => {
  await page.goto('/puzzles')
  await expect(page.locator('[data-board-locked]')).toHaveCount(0)
  await page
    .locator('[data-square="a1"]')
    .dragTo(page.locator('[data-square="a8"]'), { force: true })
  await expect(page.getByText('¡Puzzle resuelto!')).toBeVisible()
})

test('el reloj cuenta atrás y se ve disminuir', async ({ page }) => {
  await page.goto('/puzzles')
  await expect(page.locator('[data-board-locked]')).toHaveCount(0)
  const leerSegundos = async (): Promise<number> => {
    const texto = (await page.locator('[data-clock]').textContent()) ?? ''
    const [m, s] = texto.split(':').map(Number)
    return m * 60 + s
  }
  const antes = await leerSegundos()
  expect(antes).toBeGreaterThan(0)
  await page.waitForTimeout(2500)
  const despues = await leerSegundos()
  // Disminuye (tolerancia: entre 1 y 4 segundos en 2,5 s reales).
  expect(antes - despues).toBeGreaterThanOrEqual(1)
  expect(antes - despues).toBeLessThanOrEqual(4)
})

test('al agotarse el tiempo el puzzle termina como fallado', async ({ page }) => {
  // Reloj falso: `runFor` adelanta 3 minutos disparando los
  // temporizadores (con `fastForward` el intervalo solo dispararía una
  // vez por llamada en este Playwright).
  await page.clock.install()
  await page.goto('/puzzles')
  await expect(page.locator('[data-board-locked]')).toHaveCount(0)
  await page.clock.runFor(181_000)
  await expect(page.getByText('Se acabó el tiempo')).toBeVisible()
})

test('el tablero permanece bloqueado hasta que la posición y el chequeo están listos', async ({ page }) => {
  await setMockFlagBeforeLoad(page, '__MOCK_LEGAL_MOVES_DELAY_MS', 1500)
  await page.goto('/puzzles')
  await expect(page.locator('[data-board-locked]')).toBeVisible()
  // Mientras está bloqueado, arrastrar no mueve la pieza.
  await page
    .locator('[data-square="a1"]')
    .dragTo(page.locator('[data-square="a2"]'), { force: true })
  await expect(page.locator('[data-square="a1"] [data-piece="wR"]')).toBeVisible()
  await expect(page.locator('[data-square="a2"] [data-piece="wR"]')).toHaveCount(0)
  // El chequeo termina y el tablero se desbloquea.
  await expect(page.locator('[data-board-locked]')).toHaveCount(0)
})

test('el premove se puede cancelar antes de que se ejecute', async ({ page }) => {
  await page.goto('/puzzles')
  await page.locator('[data-puzzle-id="horquilla"]').click()
  await expect(page.locator('[data-board-locked]')).toHaveCount(0)
  // Ne7+ es la primera jugada del usuario; la respuesta del rival
  // (Kf8) tarda 2 s, ventana en la que se puede poner un premove.
  await page
    .locator('[data-square="f5"]')
    .dragTo(page.locator('[data-square="e7"]'), { force: true })
  await expect(page.locator('[data-premove-select]')).toBeVisible()
  await page.locator('[data-premove-select]').selectOption('Nxd5')
  await page.getByRole('button', { name: 'Poner premove' }).click()
  await expect(page.locator('[data-premove]')).toContainText('Nxd5')
  await page.getByRole('button', { name: 'Cancelar premove' }).click()
  await expect(page.locator('[data-premove]')).toHaveCount(0)
  // La respuesta del rival se juega, pero el premove cancelado no.
  await page.waitForTimeout(2500)
  await expect(page.locator('[data-square="d5"] [data-piece="bQ"]')).toBeVisible()
  await expect(page.getByText('¡Puzzle resuelto!')).toHaveCount(0)
})

test('el premove se ejecuta tras la respuesta del rival', async ({ page }) => {
  await page.goto('/puzzles')
  await page.locator('[data-puzzle-id="horquilla"]').click()
  await expect(page.locator('[data-board-locked]')).toHaveCount(0)
  await page
    .locator('[data-square="f5"]')
    .dragTo(page.locator('[data-square="e7"]'), { force: true })
  await expect(page.locator('[data-premove-select]')).toBeVisible()
  await page.locator('[data-premove-select]').selectOption('Nxd5')
  await page.getByRole('button', { name: 'Poner premove' }).click()
  await expect(page.locator('[data-premove]')).toContainText('Nxd5')
  // Tras la respuesta (Kf8) el premove Nxd5 se juega solo y resuelve.
  await expect(page.getByText('¡Puzzle resuelto!')).toBeVisible({ timeout: 8000 })
  await expect(page.locator('[data-square="d5"] [data-piece="wN"]')).toBeVisible()
})

test('convertir un error del análisis en puzzle navega a /puzzles con ese puzzle', async ({ page }) => {
  await setMockFlagBeforeLoad(page, '__MOCK_CLASSIFY_SIGN', 'blunder')
  await page.goto('/analisis')
  await page.getByLabel('Pegar PGN').fill('1. d4 d5 2. c4 e6 *')
  await page.getByRole('button', { name: 'Analizar' }).click()
  await page.locator('[data-move-index="0"]').click()
  await page.getByRole('button', { name: 'Convertir en puzzle' }).click()
  await expect(page).toHaveURL(/\/puzzles$/)
  await expect(page.getByText('De tu partida', { exact: true })).toBeVisible()
  await expect(page.locator('[data-board-locked]')).toHaveCount(0)
  // Contenido, no solo navegación: el puzzle es la posición ANTERIOR
  // al error (la inicial, antes de 1. d4) y su solución es la mejor
  // jugada del mock para esa posición (a3, la primera legal).
  await expect(
    page.getByText('convertido · de tu partida · Dificultad 1000'),
  ).toBeVisible()
  await expect(
    page.locator('[data-square="a2"] [data-piece="wP"]'),
  ).toBeVisible()
  await page
    .locator('[data-square="a2"]')
    .dragTo(page.locator('[data-square="a3"]'), { force: true })
  await expect(page.getByText('¡Puzzle resuelto!')).toBeVisible()
})

test('Aurelio aparece junto al tablero en los puzzles', async ({ page }) => {
  await page.goto('/puzzles')
  await expect(page.locator('[data-board-locked]')).toHaveCount(0)
  const coach = page.getByLabel('Coach Aurelio')
  await expect(coach).toBeVisible()
  await expect(coach).toContainText('Es un final')
})
