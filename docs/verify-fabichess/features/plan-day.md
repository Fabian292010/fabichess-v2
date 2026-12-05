# Completar un día del plan

## Sub-features

- Plan de 84 días (`get_plan_day` del core): día actual con título y
  lección, «Día N de 84 · M días completados».
- **«Completar día»**: guarda el progreso en SQLite (`save_progress` /
  `load_progress`) y muestra «Día N completado. ¡Sigue así!».
- Panel de progreso (`/panel`): racha, XP, nivel y «N de 84 días» en
  `.panel-datos`.

## How to get to it (user POV)

1. Ir a `/plan`. Se muestra el plan de 84 días con el día actual.
2. Pulsar **«Completar día»**. El día queda marcado y el contador
   sube.
3. Ir a `/panel` (botón **«Panel»** en la navegación) para ver el
   progreso: racha, XP y días completados.

## Driving it with Playwright + tauri-driver

**Camino A (binario):** pulsar el botón **«Plan»** de la navegación
(`nav[aria-label="Secciones"]`); el `page.goto('/plan')` de abajo solo
vale para el camino B (vista previa web). El paso a `/panel` ya es por
clic en el botón **«Panel»** en ambos caminos. Ver Drive en
`../SKILL.md` para las equivalencias WebdriverIO.

```ts
await page.goto('/plan')
await expect(page.getByRole('heading', { name: 'Plan de 84 días' })).toBeVisible()
await page.getByRole('button', { name: 'Completar día' }).click()
await expect(page.getByText(/Día \d+ completado/)).toBeVisible()
await page.getByRole('button', { name: 'Panel' }).click()
await expect(page.locator('.panel-datos')).toContainText('1 de 84 días')
```

Estado que prueba que funciona: el texto «Día N completado» en la
vista **y** el efecto secundario real: una fila en SQLite. Con la app
cerrada (o tras el cleanup, sobre la copia de la DB de la corrida):

```bash
sqlite3 ~/.local/share/com.fabichess.app/app.db \
  "SELECT COUNT(*) FROM plan_days;"
# esperado: >= 1 tras completar un día desde datos vacíos
sqlite3 ~/.local/share/com.fabichess.app/app.db \
  "SELECT day, xp, streak_days, completed_days FROM progress WHERE id = 1;"
# esperado: completed_days incluye el día completado
```

Esquema verificado en `crates/fabichess-core/src/db.rs`: `progress`
es una sola fila (`id = 1`, con `completed_days TEXT`), y cada día
completado deja además una fila en `plan_days (day,
completed_date)`.

## Gotchas

- **En la vista previa web el progreso NO toca SQLite**: el mock
  guarda `save_progress` / `load_progress` en memoria
  (`tests/e2e/mock-tauri.ts`) y `get_plan_day` devuelve la cáscara
  estructural (día/mes/título, sin lección). Un «día completado» en
  web prueba el cableado de la vista, no la persistencia. La
  persistencia real solo se verifica contra el binario y con la
  consulta SQLite de arriba.
- El journey exige **datos vacíos** (Launch): si la DB ya tiene el día
  completado, el botón puede no aparecer o el contador no parte de 0.
  Apartar `~/.local/share/com.fabichess.app` antes de lanzar.
- La racha se recalcula desde los días completados en `db.rs`: no
  afirmar una racha sin leerla de la DB o del panel.
