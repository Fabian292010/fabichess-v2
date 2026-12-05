# Analizar un PGN

## Sub-features

- Pegar un PGN y analizarlo con Stockfish: precisión total y por color,
  rotulada «Precisión (Stockfish, en la app)».
- Clasificación de jugadas con signos (la vista usa `classify_move` y
  `accuracy` del core; en web el mock replica las reglas de
  `classify.rs` / `accuracy.rs`).
- PGN malformado: error claro en español, sin colgarse.
- «Convertir en puzzle»: crea un puzzle desde una jugada clasificada
  con error.

## How to get to it (user POV)

1. Ir a `/analisis`.
2. Pegar un PGN en el campo **«Pegar PGN»** (etiqueta
   `label htmlFor="analisis-pgn"`).
3. Pulsar **«Analizar»**. Aparece la precisión y el análisis jugada a
   jugada en `[data-move-list]`.

## Driving it with Playwright + tauri-driver

**Camino A (binario):** pulsar el botón **«Análisis»** de la
navegación (`nav[aria-label="Secciones"]`); el `page.goto('/analisis')`
de abajo solo vale para el camino B (vista previa web). Ver Drive en
`../SKILL.md` para las equivalencias WebdriverIO.

```ts
await page.goto('/analisis')
await page.getByLabel('Pegar PGN').fill('1. d4 d5 2. c4 e6 *')
await page.getByRole('button', { name: 'Analizar' }).click()
await expect(page.getByText('Precisión (Stockfish, en la app)')).toBeVisible()
// Regla dura: nunca Elo estimado por partida.
await expect(page.getByText('Elo estimado')).toHaveCount(0)
```

PGN malformado:

```ts
await page.getByLabel('Pegar PGN').fill('esto no es un PGN')
await page.getByRole('button', { name: 'Analizar' }).click()
await expect(page.getByRole('alert')).toContainText(/PGN/i)
```

Convertir en puzzle (desde una jugada con error clasificado):

```ts
await page.getByRole('button', { name: 'Convertir en puzzle' }).click()
// El puzzle creado debe aparecer en /puzzles (lista de puzzles).
```

Estado que prueba que funciona: la precisión visible y rotulada como
«(Stockfish, en la app)», el historial analizado en
`[data-move-list]` y cero apariciones de «Elo estimado» en toda la
página. El `Coach Aurelio` (`getByLabel('Coach Aurelio')`) narra el
análisis.

## Gotchas

- La precisión es la del motor **en la app**, nunca «Precisión
  oficial» (eso es Fase 2, desde Chess.com). Si aparece «oficial» o
  «Elo estimado», es un fallo de regla dura.
- En la vista previa web, `analyze_position` del mock devuelve balance
  material (P=100, C=A=300, T=500, D=900), no evaluación de Stockfish:
  la precisión que se ve ahí es estructural, no del motor. La
  precisión real solo se verifica contra el binario.
- `import_pgn` rechaza etiquetas `Variant` y `FEN`: un PGN con esas
  etiquetas debe dar error claro, no un análisis a medias.
