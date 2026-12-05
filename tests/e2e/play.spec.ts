import { test, expect } from '@playwright/test'
import type { Page } from '@playwright/test'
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

// Activa un gancho de solo-test del mock (`window.__MOCK_*`): el mock
// los lee en cada `invoke`, así que se pueden activar después de cargar
// la página y antes del paso que se quiere ralentizar o hacer fallar.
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

test('rendirse está deshabilitado mientras Stockfish piensa', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Jugar contra Stockfish' }).click()
  await setMockFlag(page, '__MOCK_ANALYZE_DELAY_MS', 800)
  await page
    .locator('[data-square="d2"]')
    .dragTo(page.locator('[data-square="d4"]'), { force: true })
  await expect(page.getByText('Stockfish está pensando…')).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Rendirse' }),
  ).toBeDisabled()
  // El motor termina respondiendo y el botón vuelve a habilitarse.
  await expect(page.locator('[data-move-list]')).toContainText(/1\. d4 \S+/)
  await expect(page.getByRole('button', { name: 'Rendirse' })).toBeEnabled()
})

// Nota: no hay test e2e de la carrera «rendirse con el motor en
// vuelo» porque es inalcanzable por la UI en este entorno, y se verificó
// (fix round 1, sondas Playwright): el único llamador de `rendirse` es
// el botón «Rendirse», deshabilitado mientras `pensando`; ni `.click()`
// tras quitar `disabled` en el DOM, ni `dispatchEvent`, ni un clic real
// de ratón tras quitar `disabled` invocan el handler. El evento sí
// burbujea hasta `#root` y `document` (oyentes nativos lo reciben),
// pero React 19 descarta el `onClick` cuando las props del fiber dicen
// `disabled: true` (`getListener` en react-dom: `case "onClick": ...
// (props = !props.disabled) || ...` → `return null`). El ref
// `finPartidaRef` es, por tanto, defensa en profundidad y solo se
// verifica por inspección del código; el test de arriba cubre la guarda
// de UI (botón deshabilitado mientras piensa). Un test de componente
// queda fuera de alcance: el repo no tiene @testing-library y sus tests
// unitarios no renderizan componentes.

test('nueva partida: no se puede mover contra la sesión vieja mientras se crea', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Jugar contra Stockfish' }).click()
  await page
    .locator('[data-square="d2"]')
    .dragTo(page.locator('[data-square="d4"]'), { force: true })
  await expect(page.locator('[data-move-list]')).toContainText(/1\. d4 \S+/)
  // La próxima creación de partida tarda 2 s: en esa ventana el tablero
  // muestra el FEN inicial pero no debe aceptar jugadas de la sesión
  // vieja (e2-e4 es legal en la posición vieja tras 1.d4 y la réplica).
  await setMockFlag(page, '__MOCK_NEWGAME_DELAY_MS', 2000)
  await page.getByRole('button', { name: 'Nueva partida' }).click()
  await page.waitForTimeout(400)
  await page
    .locator('[data-square="e2"]')
    .dragTo(page.locator('[data-square="e4"]'), { force: true })
  await page.waitForTimeout(500)
  await expect(page.locator('[data-move-list] li')).toHaveCount(0)
  // Cuando la sesión nueva existe, el tablero vuelve a aceptar jugadas.
  await page.waitForTimeout(1800)
  await page
    .locator('[data-square="e2"]')
    .dragTo(page.locator('[data-square="e4"]'), { force: true })
  await expect(page.locator('[data-move-list]')).toContainText('1. e4')
})

test('nueva partida fallida: el tablero queda bloqueado y Reintentar crea la sesión', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Jugar contra Stockfish' }).click()
  await page
    .locator('[data-square="d2"]')
    .dragTo(page.locator('[data-square="d4"]'), { force: true })
  await expect(page.locator('[data-move-list]')).toContainText(/1\. d4 \S+/)
  // La próxima creación de partida falla una vez: el tablero muestra el
  // FEN inicial con el error y Reintentar, sin sesión válida.
  await setMockFlag(page, '__MOCK_NEWGAME_FAIL_ONCE', true)
  await page.getByRole('button', { name: 'Nueva partida' }).click()
  await expect(page.getByRole('alert')).toContainText(
    'No se pudo crear la partida',
  )
  await expect(
    page.getByRole('button', { name: 'Reintentar' }),
  ).toBeVisible()
  await page.waitForTimeout(400)
  await page
    .locator('[data-square="e2"]')
    .dragTo(page.locator('[data-square="e4"]'), { force: true })
  await page.waitForTimeout(500)
  await expect(page.locator('[data-move-list] li')).toHaveCount(0)
  await page.getByRole('button', { name: 'Reintentar' }).click()
  await page.waitForTimeout(400)
  await page
    .locator('[data-square="e2"]')
    .dragTo(page.locator('[data-square="e4"]'), { force: true })
  await expect(page.locator('[data-move-list]')).toContainText('1. e4')
})

test('Aurelio aparece junto al tablero en la partida', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Jugar contra Stockfish' }).click()
  const coach = page.getByLabel('Coach Aurelio')
  await expect(coach).toBeVisible()
  await expect(coach).toContainText('Gambito de Dama')
  await expect(coach).toContainText('Tu libro sugiere: d4')
})

test('cambiar de color en mitad de partida no descarta la partida', async ({
  page,
}) => {
  // I-2: los botones de color se deshabilitan mientras hay partida en
  // curso (historial no vacío y sin resultado); sin el fix, el clic
  // en «Negras» reseteaba FEN e historial sin confirmación.
  await page.goto('/')
  await page.getByRole('button', { name: 'Jugar contra Stockfish' }).click()
  await page
    .locator('[data-square="d2"]')
    .dragTo(page.locator('[data-square="d4"]'), { force: true })
  await expect(page.locator('[data-move-list]')).toContainText(/1\. d4 \S+/)
  await expect(
    page.getByRole('button', { name: 'Negras', exact: true }),
  ).toBeDisabled()
  await expect(
    page.getByRole('button', { name: 'Blancas', exact: true }),
  ).toBeDisabled()
  // La partida sobrevive: el historial sigue ahí.
  await expect(page.locator('[data-move-list]')).toContainText(/1\. d4 \S+/)
})

test('cambiar de color vuelve a habilitarse al terminar la partida', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Jugar contra Stockfish' }).click()
  await page
    .locator('[data-square="d2"]')
    .dragTo(page.locator('[data-square="d4"]'), { force: true })
  await expect(page.locator('[data-move-list]')).toContainText(/1\. d4 \S+/)
  await page.getByRole('button', { name: 'Rendirse' }).click()
  await expect(page.locator('[data-resultado]')).toContainText(/rendiste/i)
  await expect(
    page.getByRole('button', { name: 'Negras', exact: true }),
  ).toBeEnabled()
})
