# Jugar contra Stockfish

## Sub-features

- Partida con blancas: el usuario mueve primero y Stockfish responde.
- Partida con negras: Stockfish (blancas) mueve primero sin que el
  usuario toque el tablero.
- Niveles 1–5 (profundidad Stockfish 1/3/5/8/11, por defecto nivel 3).
- Rendirse: termina la partida con resultado visible.
- Narración de Aurelio: el coach comenta la jugada con el libro
  (Gambito de Dama con blancas, Eslava con negras) y al salir del libro
  sigue la idea de la posición.

## How to get to it (user POV)

1. Abrir la app. En `/` está el tablero libre.
2. Pulsar **«Jugar contra Stockfish»**. Aparece la vista de partida
   (`aria-label="Partida contra Stockfish"`).
3. Elegir color en el grupo **Color** (`Blancas` / `Negras`) y nivel en
   el selector **Nivel** (por defecto nivel 3, Intermedio).
4. Arrastrar una pieza a su casilla destino. El motor responde y el
   historial muestra ambas jugadas.

## Driving it with Playwright + tauri-driver

**Camino A (binario):** la sesión de Launch A ya abre la app en `/`;
el `page.goto('/')` de abajo solo vale para el camino B (vista previa
web). Ver Drive en `../SKILL.md` para las equivalencias WebdriverIO.

```ts
await page.goto('/')
await page.getByRole('button', { name: 'Jugar contra Stockfish' }).click()
// La cuadrícula [data-square] tiene pointer-events: none; el arrastre
// real cae sobre chessground, por eso force: true.
await page.locator('[data-board="2d"] [data-square="d2"]')
  .dragTo(page.locator('[data-board="2d"] [data-square="d4"]'), { force: true })
await expect(page.locator('[data-move-list]')).toContainText('1. d4')
// El motor tiene que haber respondido: la fila muestra la réplica.
await expect(page.locator('[data-move-list]')).toContainText(/1\. d4 \S+/)
```

Estado que prueba que funciona: `[data-move-list]` contiene `1. d4`
**y** la réplica del motor en la misma fila; el tablero muestra el peón
en `[data-square="d4"] [data-piece="wP"]`. Para negras:

```ts
await page.getByRole('button', { name: 'Negras', exact: true }).click()
await expect(page.locator('[data-move-list]')).toContainText(/^1\. \S+/)
```

sin haber movido. Para rendirse:

```ts
await page.getByRole('button', { name: 'Rendirse' }).click()
await expect(page.locator('[data-resultado]')).toContainText(/rendiste/i)
```

Evidencia: captura del tablero tras la réplica del motor + texto de
`[data-move-list]`. En el binario real, la réplica la da Stockfish
vía IPC `best_move`; en la vista previa web la da el mock
(`tests/e2e/mock-tauri.ts`) y la evidencia debe decir «web + mock».

## Gotchas

- El tablero 2D y el 3D comparten `data-square`: cualificar siempre
  con `[data-board="2d"]` o `[data-board="3d"]` (por defecto la vista
  es 2D).
- Sin `force: true` el arrastre no llega a chessground y la jugada no
  se hace (el gancho `[data-square]` no recibe eventos).
- El mock e2e responde la primera jugada legal, no la mejor: en la
  superficie web una réplica «rara» del motor no es un fallo de la
  app. La jugada real de Stockfish solo se verifica contra el binario
  (o directamente por UCI contra el sidecar).
- La narración de Aurelio aparece junto al tablero; no es el criterio
  de éxito de la partida, pero si falta tras 1.d4 d5 2.c4 es un hallazgo
  (el libro QG debe cubrir esa línea).
