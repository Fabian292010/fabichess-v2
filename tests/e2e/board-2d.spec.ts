import { test, expect } from '@playwright/test'
import { installTauriMock } from './mock-tauri'

test.beforeEach(async ({ page }) => {
  await installTauriMock(page)
})

test('arrastrar d2-d4 mueve el peón', async ({ page }) => {
  await page.goto('/')
  // `force: true` porque la cuadrícula `[data-square]` es un gancho de
  // testeo con `pointer-events: none` (nunca intercepta la entrada del
  // tablero): el clic real cae sobre el tablero de chessground, que es
  // quien gestiona el arrastre. La comprobación de Playwright de "qué
  // elemento recibe el puntero" fallaría sin él; el arrastre en sí es el
  // mismo (ratón de d2 a d4).
  await page
    .locator('[data-square="d2"]')
    .dragTo(page.locator('[data-square="d4"]'), { force: true })
  await expect(page.locator('[data-square="d4"] [data-piece="wP"]')).toBeVisible()
})
test('soltar en casilla ilegal rebota', async ({ page }) => {
  await page.goto('/')
  // No vacío: antes del arrastre, `legal_moves` responde con las 20
  // jugadas iniciales (e4 entre ellas). Si no devolviera nada, el
  // rebote pasaría igual y el test no probaría nada.
  const legales = await page.evaluate(() =>
    (
      window as unknown as {
        __TAURI_INTERNALS__: {
          invoke: (cmd: string, args: unknown) => Promise<string[]>
        }
      }
    ).__TAURI_INTERNALS__.invoke('legal_moves', {
      gameId: 'game-1',
      fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    }),
  )
  expect(legales).toHaveLength(20)
  expect(legales).toContain('e4')
  await page
    .locator('[data-square="e2"]')
    .dragTo(page.locator('[data-square="e5"]'), { force: true })
  await expect(page.locator('[data-square="e2"] [data-piece="wP"]')).toBeVisible()
})

test('el título usa la fuente Oswald cargada', async ({ page }) => {
  // M-5: Oswald está empaquetada (`@fontsource/oswald`, peso 700, el
  // que usa `.titulo`): tras `document.fonts.ready` hay una cara
  // Oswald cargada de verdad, no solo referenciada en el CSS.
  // (`document.fonts.check()` no sirve de pin: devuelve true aunque
  // la familia no tenga ninguna @font-face registrada.)
  await page.goto('/')
  await page.evaluate(() => document.fonts.ready)
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          [...document.fonts].some(
            (cara) => cara.family === 'Oswald' && cara.status === 'loaded',
          ),
      ),
    )
    .toBe(true)
  const familia = await page.evaluate(
    () =>
      getComputedStyle(
        document.querySelector('.titulo') as HTMLElement,
      ).fontFamily,
  )
  expect(familia).toContain('Oswald')
})
