import { test, expect } from '@playwright/test'
import { installTauriMock } from './mock-tauri'

test.beforeEach(async ({ page }) => {
  await installTauriMock(page)
})

test('el toggle cambia a 3D y vuelve a 2D', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Vista 3D' }).click()
  await expect(page.locator('[data-board="3d"]')).toBeVisible()
  await page.getByRole('button', { name: 'Vista 2D' }).click()
  await expect(page.locator('[data-board="2d"]')).toBeVisible()
})

test('la vista 3D persiste al recargar', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Vista 3D' }).click()
  await expect(page.locator('[data-board="3d"]')).toBeVisible()
  await page.reload()
  await expect(page.locator('[data-board="3d"]')).toBeVisible()
})

test('arrastrar en 3D gira la cámara orbital', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Vista 3D' }).click()
  const celda = page.locator('[data-board="3d"] [data-square="e4"]')
  await expect(celda).toBeVisible()
  const antes = await celda.boundingBox()
  if (!antes) throw new Error('sin caja para e4')
  const lienzo = page.locator('[data-board="3d"] canvas')
  const caja = await lienzo.boundingBox()
  if (!caja) throw new Error('sin caja para el lienzo 3D')
  const cx = caja.x + caja.width / 2
  const cy = caja.y + caja.height / 2
  await page.mouse.move(cx, cy)
  await page.mouse.down()
  await page.mouse.move(cx + 200, cy, { steps: 10 })
  await page.mouse.up()
  // Al soltar, OrbitControls dispara 'end' y el componente reproyecta
  // las casillas: la posición en pantalla de e4 tiene que haber cambiado.
  await expect
    .poll(async () => (await celda.boundingBox())?.x ?? 0)
    .not.toBeCloseTo(antes.x, 0)
})

test('clic en 3D mueve el peón d2-d4', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Vista 3D' }).click()
  await expect(page.locator('[data-board="3d"]')).toBeVisible()
  // Esperar a que el core devuelva las jugadas legales de la posición
  // inicial (20): sin ellas el tablero no deja mover.
  await expect(page.locator('[data-board="3d"]')).toHaveAttribute(
    'data-legales',
    '20',
  )
  // Las celdas `[data-square]` son un gancho de testeo sin eventos: el
  // clic real cae sobre el canvas en el centro proyectado de la casilla,
  // que es donde el tablero 3D hace el raycast.
  const clickEnCasilla = async (casilla: string): Promise<void> => {
    const caja = await page
      .locator(`[data-board="3d"] [data-square="${casilla}"]`)
      .boundingBox()
    if (!caja) throw new Error(`sin caja para ${casilla}`)
    await page.mouse.click(caja.x + caja.width / 2, caja.y + caja.height / 2)
  }
  await clickEnCasilla('d2')
  await clickEnCasilla('d4')
  await expect(
    page.locator('[data-board="3d"] [data-square="d4"] [data-piece="wP"]'),
  ).toBeVisible()
})

test('sin WebGL, cae a 2D con aviso visible', async ({ page }) => {
  // Sin WebGL en el navegador: `getContext('webgl*')` devuelve null.
  await page.addInitScript(() => {
    // eslint-disable-next-line @typescript-eslint/unbound-method
    const original = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      type: string,
      ...rest: unknown[]
    ) {
      if (type === 'webgl' || type === 'webgl2' || type === 'experimental-webgl') {
        return null
      }
      return (original as (...args: unknown[]) => unknown).apply(this, [
        type,
        ...rest,
      ])
    } as typeof HTMLCanvasElement.prototype.getContext
  })
  // Preferencia guardada en 3D: aun así debe caer a 2D.
  await page.addInitScript(() => {
    localStorage.setItem('fabichess.vistaTablero', '3d')
  })
  await page.goto('/')
  await expect(page.locator('[data-board="2d"]')).toBeVisible()
  await expect(page.locator('[data-board="3d"]')).toHaveCount(0)
  await expect(page.getByText(/sin WebGL/i)).toBeVisible()
})

test('fallo de carga de texturas: aviso visible con Reintentar', async ({
  page,
}) => {
  // M-3: si los SVG Neo no cargan, el tablero avisa y ofrece
  // Reintentar en vez de quedarse vacío en silencio.
  await page.route('**/pieces/neo/*.svg', (route) => route.abort())
  await page.goto('/')
  await page.getByRole('button', { name: 'Vista 3D' }).click()
  await expect(page.locator('[data-board="3d"]')).toBeVisible()
  await expect(page.getByRole('alert')).toContainText(
    /no se pudieron cargar las piezas 3D/i,
  )
  await expect(
    page.getByRole('button', { name: 'Reintentar' }),
  ).toBeVisible()
  // Reintentar vuelve a intentar la carga: con los SVG aún abortados,
  // el aviso sigue ahí (el reintento re-ejecuta el cargador).
  await page.getByRole('button', { name: 'Reintentar' }).click()
  await expect(page.getByRole('alert')).toContainText(
    /no se pudieron cargar las piezas 3D/i,
  )
})
