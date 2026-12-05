import { test, expect } from '@playwright/test'
import type { Page } from '@playwright/test'
import { installTauriMock } from './mock-tauri'

// Humo de empaquetado (Task 12).
//
// Desviación documentada del test verbatim del plan (Ruling P18): el
// plan espera un botón «Reintentar» visible con un simple `goto('/')`,
// lo que obligaría a mostrarlo siempre (mala UX). En su lugar, el
// smoke provoca un fallo de carga forzado (gancho `__MOCK_*` del mock,
// como hacen los demás specs) y aserta que aparece «Reintentar» y que
// al pulsarlo se reintenta solo el paso fallido. La vista normal sin
// fallo NO muestra «Reintentar».
//
// Además: `grep -r "location.reload" src/` debe salir vacío (se
// comprueba fuera de Playwright; ver el reporte de la Task 12).

test.beforeEach(async ({ page }) => {
  await installTauriMock(page)
})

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

test('ante un fallo de carga aparece Reintentar y al pulsarlo se reintenta', async ({
  page,
}) => {
  await setMockFlagBeforeLoad(page, '__MOCK_NEWGAME_FAIL_ONCE', true)
  await page.goto('/puzzles')
  await expect(
    page.getByRole('button', { name: 'Reintentar' }),
  ).toBeVisible()
  await page.getByRole('button', { name: 'Reintentar' }).click()
  // El reintento repite solo la carga del puzzle: el tablero se
  // desbloquea y el botón desaparece.
  await expect(page.locator('[data-board-locked]')).toHaveCount(0)
  await expect(
    page.getByRole('button', { name: 'Reintentar' }),
  ).toHaveCount(0)
})

test('sin fallo de carga no se muestra ningún Reintentar', async ({
  page,
}) => {
  await page.goto('/puzzles')
  await expect(page.locator('[data-board-locked]')).toHaveCount(0)
  await expect(
    page.getByRole('button', { name: 'Reintentar' }),
  ).toHaveCount(0)
})

test('Ajustes muestra la sección del motor y la de instalación', async ({
  page,
}) => {
  await page.goto('/ajustes')
  await expect(page.getByRole('heading', { name: 'Ajustes' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Motor' })).toBeVisible()
  await expect(
    page.getByRole('heading', { name: 'Instalación' }),
  ).toBeVisible()
  await expect(page.getByText('Stockfish 17')).toBeVisible()
  await expect(
    page.getByText(/el motor no está disponible en Android en esta fase/),
  ).toBeVisible()
  await expect(page.getByText(/sideloading/i)).toBeVisible()
})
