# Resolver un puzzle

## Sub-features

- Lista de puzzles (`aria-label="Lista de puzzles"`), cada uno con
  `[data-puzzle-id="<id>"]`.
- Jugar la solución: jugada correcta → «¡Puzzle resuelto!»; jugada
  incorrecta → mensaje «no es la jugada del puzzle» y la pieza vuelve
  a su casilla.
- Reloj (`[data-clock]`): al agotarse, «Se acabó el tiempo» y el
  tablero se bloquea (`[data-board-locked]`).
- Premove: elegir una jugada en `[data-premove-select]`, pulsar «Poner
  premove» (`[data-premove]` muestra la jugada) y «Cancelar premove»
  la quita.

## How to get to it (user POV)

1. Ir a `/puzzles`. Se muestra el primer puzzle con su reloj.
2. Arrastrar la pieza a la casilla de la solución.
3. Si es correcta, aparece «¡Puzzle resuelto!»; si no, el mensaje de
   error y la pieza vuelve.

## Driving it with Playwright + tauri-driver

**Camino A (binario):** pulsar el botón **«Puzzles»** de la
navegación (`nav[aria-label="Secciones"]`); el `page.goto('/puzzles')`
de abajo solo vale para el camino B (vista previa web). Ver Drive en
`../SKILL.md` para las equivalencias WebdriverIO.

```ts
await page.goto('/puzzles')
await expect(page.locator('[data-board-locked]')).toHaveCount(0)
// Puzzle 'horquilla': Cf5-e7 es la solución (ver tests/e2e/puzzles.spec.ts).
await page.locator('[data-puzzle-id="horquilla"]').click()
await expect(page.locator('[data-board-locked]')).toHaveCount(0)
await page.locator('[data-square="f5"]')
  .dragTo(page.locator('[data-square="e7"]'), { force: true })
await expect(page.getByText('¡Puzzle resuelto!')).toBeVisible()
```

Jugada incorrecta (vuelve a su casilla). La posición anterior es
`horquilla` (rey en g1 y caballo en f5, **sin torre**), así que antes
hay que cambiar de puzzle: volver al primer puzzle, `mate-trasera`,
cuya torre blanca está en a1 (FEN `6k1/5ppp/8/8/8/8/8/R5K1`,
`src/puzzles/data.ts:23`):

```ts
await page.locator('[data-puzzle-id="mate-trasera"]').click()
await expect(page.locator('[data-board-locked]')).toHaveCount(0)
await page.locator('[data-square="a1"]')
  .dragTo(page.locator('[data-square="a2"]'), { force: true })
await expect(page.getByText('no es la jugada del puzzle')).toBeVisible()
await expect(page.locator('[data-square="a1"] [data-piece="wR"]')).toBeVisible()
await expect(page.locator('[data-square="a2"] [data-piece="wR"]')).toHaveCount(0)
```

Premove:

```ts
await page.locator('[data-premove-select]').selectOption('Nxd5')
await page.getByRole('button', { name: 'Poner premove' }).click()
await expect(page.locator('[data-premove]')).toContainText('Nxd5')
await page.getByRole('button', { name: 'Cancelar premove' }).click()
await expect(page.locator('[data-premove]')).toHaveCount(0)
```

Estado que prueba que funciona: «¡Puzzle resuelto!» visible tras la
jugada correcta, y tras una incorrecta la pieza de vuelta en su casilla
original. IDs reales de puzzles (`src/puzzles/data.ts`):
`mate-trasera`, `mate-dama`, `mate-asfixiado`, `sac-f7`, `horquilla`,
`clavada`, `final-peon`, `mate-torre-2`.

## Gotchas

- El tablero bloqueado (`[data-board-locked]`) aparece mientras el
  puzzle carga y cuando se acaba el tiempo: antes de arrastrar, esperar
  a que tenga count 0.
- El reloj corre en tiempo real: un journey con reloj no puede pararse
  a mitad sin que el tiempo se agote; para journeys largos, usar un
  puzzle sin reloj o aceptar el «Se acabó el tiempo» como estado final.
- La solución se verifica con `check_solution` del core: en la vista
  previa web el mock replica esa regla, así que un puzzle resuelto en
  web prueba el cableado, no el core Rust.
