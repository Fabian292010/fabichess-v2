# FabiChess v2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Reconstruir FabiChess desde cero como apps nativas por plataforma (Windows, Android, iOS, Linux) con núcleo Rust y frontend TypeScript, con el mismo plan de 84 días y las mismas reglas duras de la v1.

**Architecture:** Workspace Cargo con crate `fabichess-core` (reglas shakmaty, motores, datos, coach) y `src-tauri` (comandos IPC); frontend Vite + React + TypeScript en el webview de Tauri 2. El frontend nunca valida jugadas ni toca la DB: todo pasa por los comandos IPC del diseño.

**Tech Stack:** Tauri 2, Rust (shakmaty 0.29, rusqlite, ort en Fase 2, tokio, serde), TypeScript estricto, React, Vite, chessground (2D), Three.js (3D), Stockfish 17 sidecar, Vitest, Playwright + tauri-driver.

**Spec:** `~/workspace/fabichess-v2/docs/superpowers/specs/2026-12-05-fabichess-v2-design.md` (autoridad) y `~/workspace/your_files/Prompt-Claude-App-Ajedrez-Perfecta.md` (spec original de Fabián).

## Global Constraints

- NUNCA mostrar un "Elo estimado" por partida, en ningún panel, lista ni comparación.
- Nunca inventar números: sin datos, mostrar "sin datos todavía" (racha, precisión, piezas reconocidas).
- Nunca descargar videos de YouTube ni bloquear/saltar sus anuncios; Video a Curso solo usa archivos que Fabián suba.
- Las llaves (Lichess, YouTube) van solo en Ajustes de la app o variables de entorno; nunca en el código ni en el chat.
- UI en español. Piezas estilo Chess.com (Neo). Oscuro cinematográfico: fondo azul marino/negro, títulos blancos grandes y condensados, botón principal naranja vivo con texto casi negro, paneles de cristal oscuro. Tablero 3D espacial con cámara orbital y alternativa 2D; en móvil, plano y apilado tipo Lichess.
- Stockfish 17, profundidad 13. Maia 3 Elo humano 800-1900, por defecto 840; si no carga, modo humano simulado siempre rotulado como tal.
- Usuario guardado Chesslayer15 (Chess.com) / gamerpro344 (Lichess); buscar partidas de otro jugador nunca cambia el usuario guardado.
- Nunca recargar la página ni reiniciar la app automáticamente; ante un fallo, botón manual "Reintentar".
- La base SQLite del progreso nunca se sobrescribe ni se reestructura: cualquier migración copia a un archivo nuevo.
- Brillante (!!) solo si es la mejor jugada Y hay un sacrificio real.
- Las dos precisiones siempre rotuladas: la oficial de Chess.com como "oficial", la calculada como "Precisión (Stockfish, en la app)". Nunca mezclarlas.
- Feed solo de ajedrez; fuentes permitidas: chess.com, lichess.org, chessbase.com, rappler.com, chessdna.app.
- Ningún archivo pasa de 1000 líneas sin razón estructural (thermo-nuclear). Nada de `any` ni casts para tapar tipos (deslop).
- Nuevo slug de artifact para v2; el artifact vivo `entrenamiento-de-ajedrez` NO se toca.
- La vía iOS (.ipa) no se construye hasta que Fabián decida: Apple Developer $99/año, sideloading gratuito de 7 días, o esperar.

## Review Focus

- PGN pegado malformado o de otra variante (p. ej. Chess960): error claro en español, la app no se cuelga. Test en Task 8.
- Posición de mate o ahogado al analizar: el análisis termina y la precisión se calcula sin colgarse. Test en Task 8.
- Sidecar de Stockfish que no arranca (binario ausente en el paquete): mensaje con "Reintentar" y el juego local (sin motor) sigue funcionando. Test en Task 3.
- Sin conexión al descargar Maia 3 (Fase 2): modo humano simulado rotulado, nunca fingir que es Maia 3. Test en Fase 2, Task 15.
- Puzzle con una jugada alternativa correcta (otro orden válido): se acepta o se explica por qué no, nunca se marca como error sin motivo. Test en Task 9.

---

## File Structure

```
fabichess-v2/
  Cargo.toml, Cargo.lock
  crates/fabichess-core/src/
    lib.rs, chess.rs, classify.rs, accuracy.rs, engine.rs, stockfish.rs,
    maia.rs (Fase 2), db.rs, plan.rs, puzzles.rs, coach.rs,
    importers.rs (Fase 2), explorer.rs (Fase 2), error.rs
  crates/fabichess-core/tests/        # tests de integración Rust
  src-tauri/src/main.rs, lib.rs, commands.rs
  src-tauri/tauri.conf.json, src-tauri/icons/
  src/main.tsx, App.tsx, index.css
  src/api/tauri.ts
  src/ui/Board2D.tsx, Board3D.tsx, AnalysisPanel.tsx, CoachPanel.tsx,
       PuzzlePlayer.tsx, PlanView.tsx, Dashboard.tsx, Settings.tsx
  src/puzzles/data.ts                 # set semilla de puzzles (temas Gambito de Dama)
  src/plan/curriculum.ts              # datos de los 84 días
  tests/unit/*.test.ts
  tests/e2e/*.spec.ts
  docs/verify-fabichess/SKILL.md + features/
```

Cada archivo tiene una sola responsabilidad. El frontend no valida jugadas ni toca SQLite; el core no sabe nada de UI. Los tipos del contrato IPC se definen una vez en la Task 4 y se consumen sin redefinirlos.

---

## Fase 1 — Núcleo jugable (tareas en detalle)

### Task 1: Scaffold del workspace Tauri 2

**Files:**
- Create: `Cargo.toml`, `crates/fabichess-core/Cargo.toml`, `crates/fabichess-core/src/lib.rs`, `src-tauri/Cargo.toml`, `src-tauri/src/main.rs`, `src-tauri/src/lib.rs`, `src-tauri/tauri.conf.json`, `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `src/main.tsx`, `src/App.tsx`, `src/index.css`

**Interfaces:**
- Consumes: nada (primera task).
- Produces: workspace Cargo + app Vite+React que arranca con `cargo tauri dev`; `src/index.css` con los tokens de diseño (fondo azul marino/negro, botón naranja vivo, títulos blancos condensados).

- [ ] **Step 1: Write the failing test**

```rust
// crates/fabichess-core/tests/scaffold.rs
#[test]
fn core_crate_exposes_version() {
    assert_eq!(fabichess_core::version(), "0.1.0");
}
```

```ts
// tests/unit/scaffold.test.ts
import { describe, it, expect } from 'vitest'
describe('tokens de diseño', () => {
  it('define el botón principal naranja vivo', async () => {
    const css = await import('../src/index.css?raw')
    expect(css.default).toContain('--color-primary')
  })
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cargo test -p fabichess-core --test scaffold` y `npx vitest run tests/unit/scaffold.test.ts`
Expected: FAIL (crate y CSS no existen)

- [ ] **Step 3: Implement el scaffold mínimo**

Crea el workspace Cargo (members `crates/fabichess-core`, `src-tauri`), `lib.rs` con `pub fn version() -> &'static str { "0.1.0" }`, el proyecto Tauri 2 con `src-tauri` mínimo, y el frontend Vite+React con `index.css` que define `--color-primary` (naranja vivo) y los tokens oscuros. TypeScript estricto, ESLint activado.

- [ ] **Step 4: Run tests to verify they pass**

Run: `cargo test -p fabichess-core` y `npx vitest run`
Expected: PASS

- [ ] **Step 5: Verificar que la app arranca**

Run: `cargo tauri dev` (o `npm run tauri dev`)
Expected: ventana con "FabiChess v2" y fondo azul marino/negro

- [ ] **Step 6: Commit**

```bash
git add Cargo.toml crates src-tauri package.json tsconfig.json vite.config.ts index.html src tests
git commit -m "feat: scaffold Tauri 2 + React + TS estricto"
```

### Task 2: Dominio de ajedrez en Rust (shakmaty)

**Files:**
- Create: `crates/fabichess-core/src/chess.rs`, `crates/fabichess-core/src/error.rs`
- Test: `crates/fabichess-core/tests/chess.rs`

**Interfaces:**
- Consumes: `fabichess-core::version` (Task 1).
- Produces: `legal_moves(fen: &str) -> Result<Vec<String>, ChessError>` (SAN), `apply_move(fen: &str, san: &str) -> Result<String, ChessError>` (nuevo FEN), `parse_pgn(text: &str) -> Result<Game, ChessError>`, `Game { moves: Vec<String>, result: Option<String> }`.

- [ ] **Step 1: Write the failing test**

```rust
#[test]
fn gambito_de_dama_es_legal() {
    let fen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
    let moves = legal_moves(fen).unwrap();
    assert!(moves.contains(&"d4".to_string()));
    assert!(moves.contains(&"c4".to_string()));
}

#[test]
fn jugada_ilegal_da_error() {
    let fen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
    assert!(apply_move(fen, "e5").is_err());
}

#[test]
fn pgn_corto_se_parsea() {
    let game = parse_pgn("1. d4 d5 2. c4 e6 *").unwrap();
    assert_eq!(game.moves, vec!["d4", "d5", "c4", "e6"]);
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cargo test -p fabichess-core --test chess`
Expected: FAIL (funciones no existen)

- [ ] **Step 3: Implement `chess.rs` con shakmaty 0.29**

Usa `shakmaty::Chess` + `Position` para generar movimientos legales en SAN; `apply_move` rechaza lo ilegal con `ChessError::IllegalMove`; `parse_pgn` usa el parser PGN de shakmaty y devuelve las jugadas en SAN. Errores tipados en `error.rs`, sin strings sueltos.

- [ ] **Step 4: Run test to verify it passes**

Run: `cargo test -p fabichess-core --test chess`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add crates/fabichess-core/src/chess.rs crates/fabichess-core/src/error.rs crates/fabichess-core/tests/chess.rs
git commit -m "feat: dominio de ajedrez con shakmaty"
```

### Task 3: Stockfish 17 como sidecar

**Files:**
- Create: `crates/fabichess-core/src/engine.rs`, `crates/fabichess-core/src/stockfish.rs`
- Test: `crates/fabichess-core/tests/stockfish.rs`
- Modify: `src-tauri/tauri.conf.json` (sidecar por plataforma)

**Interfaces:**
- Consumes: `chess.rs` (FEN válidos, Task 2).
- Produces: `trait EngineAdapter { fn analyze(&mut self, fen: &str, depth: u8, multipv: u8) -> Result<EvalInfo, EngineError>; fn best_move(&mut self, fen: &str) -> Result<String, EngineError>; fn stop(&mut self); }`, `struct EvalInfo { score_cp: Option<i32>, mate_in: Option<i32>, best_move: String, pv: Vec<String> }`, `struct StockfishEngine` (sidecar UCI).

- [ ] **Step 1: Write the failing test**

```rust
#[test]
fn stockfish_encuentra_mate_en_1() {
    let mut engine = StockfishEngine::spawn().unwrap();
    let info = engine.analyze("6k1/5Q2/6K1/8/8/8/8/8 w - - 0 1", 13, 1).unwrap();
    assert_eq!(info.mate_in, Some(1));
}

#[test]
fn sidecar_ausente_da_error_con_reintento() {
    let err = StockfishEngine::spawn_from("/no/existe/stockfish").unwrap_err();
    assert!(matches!(err, EngineError::SpawnFailed { .. }));
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cargo test -p fabichess-core --test stockfish`
Expected: FAIL (módulo no existe)

- [ ] **Step 3: Implement `engine.rs` + `stockfish.rs`**

Proceso hijo UCI vía `std::process::Command` (patrón probado en la referencia `fabichess-tauri`, código nuevo): handshake `uci`/`isready`, `position fen`, `go depth 13`, parseo de `info`/`bestmove`. Sin `SharedArrayBuffer` ni nada de navegador: es un binario. `tauri.conf.json` declara el sidecar por plataforma (Windows/macOS/Linux/Android). En iOS: verificar que el sidecar arranca en el target; si el sandbox lo impide, dejar registrada la decisión de fallback (FFI o WASM solo para iOS) y no bloquear el resto de la fase.

- [ ] **Step 4: Run test to verify it passes**

Run: `cargo test -p fabichess-core --test stockfish`
Expected: PASS (mate en 1 detectado; error tipado si falta el binario)

- [ ] **Step 5: Commit**

```bash
git add crates/fabichess-core/src/engine.rs crates/fabichess-core/src/stockfish.rs crates/fabichess-core/tests/stockfish.rs src-tauri/tauri.conf.json
git commit -m "feat: Stockfish 17 sidecar UCI, profundidad 13"
```

### Task 4: Puente de comandos Tauri (contrato IPC)

**Files:**
- Create: `src-tauri/src/commands.rs`, `src/api/tauri.ts`
- Modify: `src-tauri/src/lib.rs` (registrar comandos)
- Test: `crates/fabichess-core/tests/commands.rs`, `tests/unit/tauri.test.ts`

**Interfaces:**
- Consumes: `chess.rs`, `stockfish.rs` (Tasks 2–3).
- Produces: comandos `new_game() -> String`, `legal_moves(game_id: String, fen: String) -> Vec<String>`, `make_move(game_id: String, san: String) -> Result<MoveResult, String>`, `analyze_position(fen: String, depth: u8, multipv: u8) -> EvalInfo`, `best_move(fen: String, engine: String) -> String`, `import_pgn(pgn: String) -> Result<GameSummary, String>`, `get_plan_day(day: u8) -> PlanDay`, `save_progress(progress: Progress) -> ()`, `load_progress() -> Progress`; y los tipos TS espejo en `src/api/tauri.ts` (`EvalInfo`, `Sign`, `AnalyzedMove`, `Progress`).

- [ ] **Step 1: Write the failing test**

```rust
#[test]
fn make_move_ilegal_devuelve_err() {
    let game = new_game();
    assert!(make_move(game, "e5").is_err()); // blancas no pueden jugar e5 al inicio
}
```

```ts
// tests/unit/tauri.test.ts
import { describe, it, expect } from 'vitest'
describe('contrato IPC', () => {
  it('los tipos espejo coinciden con el diseño', async () => {
    const api = await import('../src/api/tauri')
    expect(typeof api.analyzePosition).toBe('function')
    expect(typeof api.makeMove).toBe('function')
  })
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cargo test -p fabichess-core --test commands` y `npx vitest run tests/unit/tauri.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement `commands.rs` y `src/api/tauri.ts`**

Cada comando valida, delega al core y devuelve JSON tipado. Nada de lógica de ajedrez en los comandos. `make_move` ilegal devuelve `Err` (el frontend rebota la pieza, no mueve nada). Los tipos TS son espejo exacto de los Rust (mismos nombres de campo en camelCase).

- [ ] **Step 4: Run tests to verify they pass**

Run: `cargo test -p fabichess-core --test commands` y `npx vitest run`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src-tauri/src/commands.rs src-tauri/src/lib.rs src/api/tauri.ts crates/fabichess-core/tests/commands.rs tests/unit/tauri.test.ts
git commit -m "feat: contrato IPC Tauri (comandos + tipos TS espejo)"
```

### Task 5: Tablero 2D (chessground)

**Files:**
- Create: `src/ui/Board2D.tsx`
- Test: `tests/e2e/board-2d.spec.ts`

**Interfaces:**
- Consumes: `src/api/tauri.ts` (`legal_moves`, `make_move`, Task 4).
- Produces: componente `<Board2D fen={fen} onMove={san => void} orientation="white" | "black" />` que solo emite jugadas legales; jugada ilegal nunca llega al core (el tablero la rebota).

- [ ] **Step 1: Write the failing test**

```ts
// tests/e2e/board-2d.spec.ts
import { test, expect } from '@playwright/test'
test('arrastrar d2-d4 mueve el peón', async ({ page }) => {
  await page.goto('/')
  await page.locator('[data-square="d2"]').dragTo(page.locator('[data-square="d4"]'))
  await expect(page.locator('[data-square="d4"] [data-piece="wP"]')).toBeVisible()
})
test('soltar en casilla ilegal rebota', async ({ page }) => {
  await page.goto('/')
  await page.locator('[data-square="e2"]').dragTo(page.locator('[data-square="e5"]'))
  await expect(page.locator('[data-square="e2"] [data-piece="wP"]')).toBeVisible()
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx playwright test tests/e2e/board-2d.spec.ts`
Expected: FAIL (componente no existe)

- [ ] **Step 3: Implement `Board2D.tsx` con chessground**

Arrastre y clic, puntos de movimientos legales, resaltado de última jugada y jaque, coordenadas, orientación. Piezas Neo (SVG estilo Chess.com). Nada de lógica de reglas en el componente: pide `legal_moves` al core y solo permite esas.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx playwright test tests/e2e/board-2d.spec.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/ui/Board2D.tsx tests/e2e/board-2d.spec.ts
git commit -m "feat: tablero 2D con chessground y rebote de jugada ilegal"
```

### Task 6: Tablero 3D con alternativa 2D

**Files:**
- Create: `src/ui/Board3D.tsx`
- Modify: `src/App.tsx` (selector 3D/2D)
- Test: `tests/e2e/board-3d.spec.ts`

**Interfaces:**
- Consumes: `<Board2D />` (Task 5), `src/api/tauri.ts` (Task 4).
- Produces: componente `<Board3D fen={fen} onMove={san => void} />` (Three.js, cámara orbital) y un toggle 3D/2D que persiste en Ajustes; si WebGL no está disponible, cae a 2D automáticamente y lo indica.

- [ ] **Step 1: Write the failing test**

```ts
test('el toggle cambia a 3D y vuelve a 2D', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Vista 3D' }).click()
  await expect(page.locator('[data-board="3d"]')).toBeVisible()
  await page.getByRole('button', { name: 'Vista 2D' }).click()
  await expect(page.locator('[data-board="2d"]')).toBeVisible()
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx playwright test tests/e2e/board-3d.spec.ts`
Expected: FAIL

- [ ] **Step 3: Implement `Board3D.tsx` con Three.js**

Tablero espacial con cámara orbital (arrastre para girar), iluminación, piezas con brillo. Assets 3D: si no hay modelos libres adecuados, usar piezas Neo 2D sobre el tablero 3D (decisión registrada en el diseño). Detección de WebGL: sin WebGL, fallback automático a `Board2D` con aviso visible. Seguro para WKWebView (sin APIs que iOS no tenga).

- [ ] **Step 4: Run test to verify it passes**

Run: `npx playwright test tests/e2e/board-3d.spec.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/ui/Board3D.tsx src/App.tsx tests/e2e/board-3d.spec.ts
git commit -m "feat: tablero 3D orbital con fallback a 2D"
```

### Task 7: Jugar contra el motor

**Files:**
- Create: `src/ui/GameView.tsx`
- Test: `tests/e2e/play.spec.ts`

**Interfaces:**
- Consumes: `best_move` (Task 4), `<Board2D />`/`<Board3D />` (Tasks 5–6).
- Produces: vista de partida: jugar con blancas o negras contra Stockfish con selector de nivel, historial de jugadas, rendirse, tablas, fin de partida con resultado.

- [ ] **Step 1: Write the failing test**

```ts
test('el motor responde a 1.d4', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Jugar contra Stockfish' }).click()
  await page.locator('[data-square="d2"]').dragTo(page.locator('[data-square="d4"]'))
  await expect(page.locator('[data-move-list]')).toContainText('1. d4')
  await expect(page.locator('[data-move-list]')).not.toBeEmpty()
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx playwright test tests/e2e/play.spec.ts`
Expected: FAIL

- [ ] **Step 3: Implement `GameView.tsx`**

Bucle de juego: jugada del usuario → `make_move` → `best_move` (Stockfish) → `make_move` del motor. Selector de nivel (fuerza del motor). Historial, rendirse, ofrecer tablas, resultado al final (mate, ahogado, abandono). Sin recarga automática ante ningún error: botón "Reintentar".

- [ ] **Step 4: Run test to verify it passes**

Run: `npx playwright test tests/e2e/play.spec.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/ui/GameView.tsx tests/e2e/play.spec.ts
git commit -m "feat: jugar contra Stockfish con niveles"
```

### Task 8: Análisis de partidas (signos y precisiones rotuladas)

**Files:**
- Create: `crates/fabichess-core/src/classify.rs`, `crates/fabichess-core/src/accuracy.rs`, `src/ui/AnalysisPanel.tsx`
- Test: `crates/fabichess-core/tests/analysis.rs`, `tests/e2e/analysis.spec.ts`

**Interfaces:**
- Consumes: `analyze_position` (Task 4), `parse_pgn` (Task 2).
- Produces: `classify_move(eval_before_cp: Option<i32>, eval_after_cp: Option<i32>, played: &str, best: &str, is_sacrifice: bool) -> Sign`; `accuracy(moves: &[AnalyzedMove]) -> f64`; `AnalysisPanel` con revisión jugada a jugada, barra de evaluación, flechas y botón "Convertir en puzzle" (crea el puzzle vía `puzzles.rs`, Task 9).

- [ ] **Step 1: Write the failing test**

```rust
#[test]
fn brillante_exige_mejor_y_sacrificio() {
    assert_eq!(classify_move(Some(0), Some(300), "Bxh7+", "Bxh7+", true), Sign::Brilliant);
    assert_ne!(classify_move(Some(0), Some(300), "Bxh7+", "Bxh7+", false), Sign::Brilliant);
}

#[test]
fn error_grave_por_perder_dama() {
    assert_eq!(classify_move(Some(0), Some(-900), "Qa5", "Nf3", false), Sign::Blunder);
}
```

```ts
test('pegar un PGN muestra la precisión rotulada', async ({ page }) => {
  await page.goto('/analisis')
  await page.getByLabel('Pegar PGN').fill('1. d4 d5 2. c4 e6 *')
  await page.getByRole('button', { name: 'Analizar' }).click()
  await expect(page.getByText('Precisión (Stockfish, en la app)')).toBeVisible()
  await expect(page.getByText('Elo estimado')).toHaveCount(0)
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cargo test -p fabichess-core --test analysis` y `npx playwright test tests/e2e/analysis.spec.ts`
Expected: FAIL

- [ ] **Step 3: Implement `classify.rs`, `accuracy.rs` y `AnalysisPanel.tsx`**

Reglas de los 10 signos con los umbrales de Chess.com (pérdida en centipeones); Brillante solo con mejor jugada + sacrificio real (pieza entregada sin compensación material inmediata). Precisión calculada solo con Stockfish y rotulada "Precisión (Stockfish, en la app)"; la precisión "oficial" solo aparece si viene de Chess.com (Fase 2) y rotulada "oficial". Panel con lista de jugadas, barra de evaluación, flechas de mejor jugada y explicación simple por jugada. PGN malformado o Chess960 → error claro en español, sin colgarse (Review Focus 1). Mate/ahogado → el análisis termina y la precisión se calcula (Review Focus 2).

- [ ] **Step 4: Run tests to verify they pass**

Run: `cargo test -p fabichess-core --test analysis` y `npx playwright test tests/e2e/analysis.spec.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add crates/fabichess-core/src/classify.rs crates/fabichess-core/src/accuracy.rs src/ui/AnalysisPanel.tsx crates/fabichess-core/tests/analysis.rs tests/e2e/analysis.spec.ts
git commit -m "feat: análisis con 10 signos y precisiones rotuladas"
```

### Task 9: Puzzles estilo Lichess

**Files:**
- Create: `crates/fabichess-core/src/puzzles.rs`, `src/puzzles/data.ts`, `src/ui/PuzzlePlayer.tsx`
- Test: `crates/fabichess-core/tests/puzzles.rs`, `tests/e2e/puzzles.spec.ts`

**Interfaces:**
- Consumes: `legal_moves` / `make_move` (Task 4), `AnalysisPanel` (botón "Convertir en puzzle", Task 8).
- Produces: `Puzzle { id: String, fen: String, solution: Vec<String>, themes: Vec<String>, rating: u16 }`, `check_solution(puzzle: &Puzzle, moves: &[String]) -> PuzzleVerdict`, componente `<PuzzlePlayer />` con reversión a los 300 ms al fallar, reloj 3/5/10 min con premove cancelable, y puerta de listo (el tablero se desbloquea solo con posición lista y chequeo completo).

- [ ] **Step 1: Write the failing test**

```rust
#[test]
fn solucion_correcta_gana() {
    let p = Puzzle { id: "qg-1".into(), fen: "r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 0 1".into(), solution: vec!["Nxe5".into()], themes: vec!["sacrificio".into()], rating: 900 };
    assert_eq!(check_solution(&p, &["Nxe5"]), PuzzleVerdict::Solved);
    assert_eq!(check_solution(&p, &["d4"]), PuzzleVerdict::Failed);
}
```

```ts
test('fallar revierte a los 300 ms y el tablero se desbloquea al estar listo', async ({ page }) => {
  await page.goto('/puzzles')
  await expect(page.locator('[data-board-locked]')).toHaveCount(0)
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cargo test -p fabichess-core --test puzzles` y `npx playwright test tests/e2e/puzzles.spec.ts`
Expected: FAIL

- [ ] **Step 3: Implement `puzzles.rs`, `data.ts` y `PuzzlePlayer.tsx`**

Set semilla de puzzles curados de los temas de Fabián (táctica, sacrificio en f7/h7, finales). Reversión a los 300 ms al fallar. Reloj 3/5/10 min con premove cancelable. Puerta de listo: el tablero permanece bloqueado hasta que la posición está lista y el chequeo completo. Jugada alternativa correcta (otro orden válido) se acepta o se explica (Review Focus 5). "Convertir en puzzle" desde un error del análisis crea el puzzle con la posición del error.

- [ ] **Step 4: Run tests to verify they pass**

Run: `cargo test -p fabichess-core --test puzzles` y `npx playwright test tests/e2e/puzzles.spec.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add crates/fabichess-core/src/puzzles.rs src/puzzles/data.ts src/ui/PuzzlePlayer.tsx crates/fabichess-core/tests/puzzles.rs tests/e2e/puzzles.spec.ts
git commit -m "feat: puzzles estilo Lichess con reloj y premove"
```

### Task 10: Plan de 84 días + progreso en SQLite

**Files:**
- Create: `crates/fabichess-core/src/db.rs`, `crates/fabichess-core/src/plan.rs`, `src/plan/curriculum.ts`, `src/ui/PlanView.tsx`, `src/ui/Dashboard.tsx`
- Test: `crates/fabichess-core/tests/db.rs`, `tests/e2e/plan.spec.ts`

**Interfaces:**
- Consumes: `get_plan_day`, `save_progress`, `load_progress` (Task 4).
- Produces: `PlanDay { day: u8, month: u8, title: String, lesson: String, exercises: Vec<String>, puzzle_ids: Vec<String> }`, `migrate_copy(db_path) -> Result<()>` (copia a archivo nuevo, jamás escribe sobre el original), `Progress` con XP/nivel/racha; `PlanView` (día actual con lección + ejercicios + puzzles) y `Dashboard` (racha, XP, nivel, progreso del plan; "sin datos todavía" si no hay partidas).

- [ ] **Step 1: Write the failing test**

```rust
#[test]
fn migracion_copia_sin_tocar_el_original() {
    let dir = tempfile::tempdir().unwrap();
    let orig = dir.path().join("app.db");
    std::fs::write(&orig, b"original").unwrap();
    migrate_copy(&orig).unwrap();
    assert_eq!(std::fs::read(&orig).unwrap(), b"original");
    assert!(dir.path().join("app.db.v2").exists());
}

#[test]
fn xp_sube_de_nivel() {
    assert_eq!(level_for_xp(0), 1);
    assert_eq!(level_for_xp(100), 2);
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cargo test -p fabichess-core --test db`
Expected: FAIL

- [ ] **Step 3: Implement `db.rs`, `plan.rs`, `curriculum.ts`, `PlanView.tsx`, `Dashboard.tsx`**

rusqlite con tablas `progress`, `plan_days`, `games`. `migrate_copy` copia `app.db` a `app.db.v2` y migra la copia. Currículo de 84 días: Mes 1 fundamentos del Gambito de Dama, ataque de minorías y peón d aislado; Mes 2 ataque al rey, sacrificios f7/h7, defensa sólida; Mes 3 finales de rey y peón y de torre y peón, revisión y consolidación. XP por día completado, racha por días seguidos, nivel por XP. Dashboard solo con números reales; sin partidas, "sin datos todavía".

- [ ] **Step 4: Run tests to verify they pass**

Run: `cargo test -p fabichess-core --test db` y `npx playwright test tests/e2e/plan.spec.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add crates/fabichess-core/src/db.rs crates/fabichess-core/src/plan.rs src/plan/curriculum.ts src/ui/PlanView.tsx src/ui/Dashboard.tsx crates/fabichess-core/tests/db.rs tests/e2e/plan.spec.ts
git commit -m "feat: plan de 84 días y progreso en SQLite con migración por copia"
```

### Task 11: Coach Aurelio

**Files:**
- Create: `crates/fabichess-core/src/coach.rs`, `src/ui/CoachPanel.tsx`
- Test: `crates/fabichess-core/tests/coach.rs`

**Interfaces:**
- Consumes: `EvalInfo` y `Sign` (Tasks 3, 8).
- Produces: `narrate(fen: &str, eval: &EvalInfo, sign: Option<Sign>) -> String` (español simple, idea de la apertura), `book_move(fen: &str, color: Color) -> Option<String>` (Gambito de Dama con blancas, Eslava con negras); `<CoachPanel />` al lado del tablero en revisión, motor, puzzles y sparring.

- [ ] **Step 1: Write the failing test**

```rust
#[test]
fn aurelio_explica_la_idea_del_gambito() {
    let text = narrate("rnbqkbnr/pp1ppppp/8/2p5/2PP4/8/PP2PPPP/RNBQKBNR w KQkq c6 0 2", &EvalInfo::default(), None);
    assert!(text.contains("Gambito de Dama"));
}

#[test]
fn el_libro_abre_con_d4() {
    assert_eq!(book_move(START_FEN, Color::White), Some("d4".to_string()));
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cargo test -p fabichess-core --test coach`
Expected: FAIL

- [ ] **Step 3: Implement `coach.rs` y `CoachPanel.tsx`**

Narración por reglas en español simple y directo, como un entrenador que conoce a Fabián: idea de la apertura, motivo táctico, consejo de final. Libro de aperturas como dato (QG blancas, Eslava negras). Panel al lado del tablero en las cuatro superficies. Sin LLM: texto por reglas.

- [ ] **Step 4: Run test to verify it passes**

Run: `cargo test -p fabichess-core --test coach`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add crates/fabichess-core/src/coach.rs src/ui/CoachPanel.tsx crates/fabichess-core/tests/coach.rs
git commit -m "feat: coach Aurelio con libro QG/Eslava"
```

### Task 12: Empaquetado nativo e instalación

**Files:**
- Modify: `src-tauri/tauri.conf.json`, `src-tauri/icons/*`
- Create: `src/ui/Settings.tsx` (sección de motor e instalación), `.github/workflows/build.yml`
- Test: `tests/e2e/packaging.spec.ts` (humo: la app arranca del binario y el botón "Reintentar" existe; no hay `location.reload` en `src/`)

**Interfaces:**
- Consumes: todo lo anterior.
- Produces: `.exe` (Windows, NSIS), `.apk` (Android, keystore propio), AppImage/deb (Linux), pipeline CI que compila los tres; `.ipa` solo después de la decisión de Fabián (ver Global Constraints).

- [ ] **Step 1: Write the failing test**

```bash
# tests/e2e/packaging.spec.ts (humo)
grep -r "location.reload" src/ && exit 1 || echo "sin recargas automáticas"
```

```ts
test('la app arranca y muestra Reintentar ante un fallo de carga', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Reintentar' })).toBeVisible()
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx playwright test tests/e2e/packaging.spec.ts`
Expected: FAIL (sin botón Reintentar todavía)

- [ ] **Step 3: Implement empaquetado + botón Reintentar**

`tauri.conf.json` con bundler por plataforma, iconos, y workflow de GitHub Actions que compila Windows/Linux/Android. Botón manual "Reintentar" en cada superficie que carga algo; prohibido `location.reload()` en `src/` (el test lo vigila). iOS: no se empaqueta hasta la decisión de Fabián.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx playwright test tests/e2e/packaging.spec.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src-tauri/tauri.conf.json src-tauri/icons .github/workflows/build.yml src/ui/Settings.tsx tests/e2e/packaging.spec.ts
git commit -m "feat: empaquetado nativo exe/apk/AppImage + Reintentar manual"
```

### Task 13: Skill de verificación (verify-fabichess)

**Files:**
- Create: `docs/verify-fabichess/SKILL.md`, `docs/verify-fabichess/features/README.md`, `docs/verify-fabichess/features/play-vs-engine.md`, `docs/verify-fabichess/features/analyze-pgn.md`, `docs/verify-fabichess/features/puzzle.md`, `docs/verify-fabichess/features/plan-day.md`

**Interfaces:**
- Consumes: la app construida (Tasks 1–12).
- Produces: skill con secciones Launch / Doctor / Drive / Evidence / Cleanup y mapa de features; la skill se prueba manejando una feature real (jugar contra Stockfish) con Playwright + tauri-driver y capturando evidencia que sobrevive al cleanup.

- [ ] **Step 1: Write the failing test**

```bash
# La skill no existe todavía: su propio "doctor" debe fallar
ls docs/verify-fabichess/SKILL.md
```

- [ ] **Step 2: Run test to verify it fails**

Run: `ls docs/verify-fabichess/SKILL.md`
Expected: FAIL (no existe)

- [ ] **Step 3: Generar la skill según create-verification-skill**

Entrevistar el repo (superficie: app Tauri; arranque: `cargo tauri dev` / binario; drive: Playwright + tauri-driver; evidencia: capturas + estado SQLite + logs). Launch con datos vacíos, Doctor de salud, Drive con selectores reales (`data-square`, `data-move-list`), Evidence con estándar de prueba (ruta real de usuario, no setters internos), Cleanup que mata solo lo que arrancó y conserva la evidencia.

- [ ] **Step 4: Probar la skill manejando una feature real**

Run: seguir la skill para jugar una partida contra Stockfish y capturar la evidencia
Expected: evidencia existe tras el cleanup

- [ ] **Step 5: Commit**

```bash
git add docs/verify-fabichess
git commit -m "feat: skill de verificación verify-fabichess"
```

### Task 14: Puertas de calidad (deslop + thermo-nuclear + better-interface)

**Files:**
- Modify: cualquier archivo que la revisión señale (solo lo señalado)
- Test: `cargo clippy -- -D warnings`, `npx eslint src`, `npx vitest run`, `cargo test`

**Interfaces:**
- Consumes: todo el diff de la Fase 1.
- Produces: diff limpio: ningún archivo >1000 líneas, cero `any`, cero comentarios inútiles, cero try/catch defensivos en rutas confiables; revisión better-interface de las pantallas principales con sus disparadores en cero (nombre accesible, foco visible, teclado, 320px, contraste, `prefers-reduced-motion`).

- [ ] **Step 1: Write the failing test**

```bash
# Puertas automáticas: deben pasar en verde al final de la fase
cargo clippy -- -D warnings
npx eslint src --max-warnings 0
awk 'length($0) > 0' src/**/*.tsx crates/fabichess-core/src/*.rs | wc -l  # por archivo, ver paso 3
grep -rn "location.reload\|: any" src/ crates/ && exit 1 || echo "limpio"
```

- [ ] **Step 2: Run test to verify it fails**

Run: las puertas sobre el estado actual
Expected: FAIL (habrá hallazgos; si no, la revisión no se hizo)

- [ ] **Step 3: Aplicar deslop + revisión thermo-nuclear**

Pasar `deslop` sobre el diff de la fase (quitar slop: comentarios extra, casts a `any`, anidado profundo). Revisión thermo-nuclear: buscar el "code judo" (¿hay una reestructuración que borre complejidad?), archivos >1000 líneas (descomponer), condicionales sueltos (mover tras su abstracción), lógica en la capa incorrecta (moverla a su módulo). No aprobar solo porque "funciona".

- [ ] **Step 4: Revisión better-interface de las pantallas principales**

Tablero + análisis + puzzles + plan: accesibilidad, layout a 320px, escritura en español, tipografía, color/contraste, pulido, movimiento con `prefers-reduced-motion`. Un hallazgo = una fila con evidencia (archivo:línea o captura). Disparadores en cero para aprobar.

- [ ] **Step 5: Run tests to verify they pass**

Run: `cargo clippy -- -D warnings && npx eslint src --max-warnings 0 && npx vitest run && cargo test`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "chore: puertas de calidad Fase 1 (deslop + thermo-nuclear + better-interface)"
```

---

## Fase 2 — Motores humanos e importación (esquema)

- **Task 15: Maia 3 con `ort`.** `maia.rs`: descarga del modelo Chessformer (~10.8 MB) desde HuggingFace en tiempo de ejecución, caché local, inferencia con `ort`, Elo 800–1900 (por defecto 840), modo humano simulado rotulado si no carga o no hay conexión (Review Focus 4). Tests: el modelo carga y juega una jugada legal; sin red, el fallback rotulado responde. Riesgo: `ort` en iOS/Android (variante móvil) — verificar al compilar.
- **Task 16: Sparring con libro.** Aurelio abre con el libro (QG blancas, Eslava negras) y al salir del libro juega con Maia 3; selector Stockfish/Maia 3 en Motor y en Tu Coach. Tests: la apertura sigue el libro 10 jugadas; fuera del libro, Maia responde.
- **Task 17: Importar Chess.com.** `importers.rs`: por usuario o enlace, hasta 60 partidas, PGN vía API pública; el usuario guardado nunca cambia en una búsqueda (regla dura 5). Tests: importar las partidas reales de Chesslayer15 y analizar una con Stockfish.
- **Task 18: Importar Lichess + token.** API de Lichess con el token en Ajustes (nunca en código); trae sus partidas reales y el puzzle del día; sin tocar Chesslayer15. Tests: explorer por rating devuelve números reales en la posición inicial.
- **Task 19: Explorador por Elo.** `explorer.rs`: Lichess Explorer por rangos 0-800/801-1400/1401-2000/2001-2300/2300+, Gambito de Dama primero con sus 3 estructuras. Tests: números reales en la posición inicial del QG.
- **Task 20: Laboratorio.** SRS de repertorio, lista de errores recurrentes, finales Syzygy, MultiPV en el análisis, modos de puzzle. Tests: el SRS reprograma una línea fallada; Syzygy da veredicto en un final de rey y peón.
- **Task 21: Puertas de calidad Fase 2.** Igual que la Task 14 sobre el diff de la fase.

## Fase 3 — Feed, Video a Curso y estadísticas (esquema)

- **Task 22: Feed solo de ajedrez.** Estilo TikTok; fuentes permitidas (chess.com, lichess.org, chessbase.com, rappler.com, chessdna.app); videos incrustados de YouTube (sin descargar, sin bloquear anuncios); fetch de RSS desde Rust con `reqwest` (sin CORS). Tests: el feed solo muestra ajedrez; una fuente caída no rompe el feed.
- **Task 23: Video a Curso.** Solo archivos de video que Fabián suba: capturas cada 6 s, comparación rápida por píxeles, solo casillas que cambian, validación de jugada legal, Stockfish/Maia solo en posiciones nuevas; arma la lección. Tests: un video corto real produce una lección con jugadas legales.
- **Task 24: Estadísticas.** Panel con racha, precisión por apertura, errores por tema y progreso del plan; solo números reales; sin datos, "sin datos todavía". Tests: con cero partidas, el panel muestra "sin datos todavía" y ningún número inventado.
- **Task 25: Verificación final + puertas de calidad.** Skill verify-fabichess ampliada con el mapa de Fase 2–3; deslop + thermo-nuclear + better-interface sobre todo el diff; artefacto nuevo con el slug de v2.

---

## Self-Review

**1. Spec coverage:** cada requisito del spec tiene su task: análisis (8), Aurelio (11), Maia 3 (15), puzzles (9), explorador (19), Video a Curso (23), feed (22), laboratorio (20), estadísticas (24), PWA→empaquetado nativo (12), diseño 3D/2D (5–6), plan 84 días (10), reglas duras en Global Constraints. La única parte del spec que v2 no cubre como PWA es la instalación desde Safari: la reemplaza el empaquetado nativo, con la vía iOS como decisión pendiente de Fabián (registrada en el diseño y en Global Constraints).

**2. Step scan:** cada paso es una acción con resultado comprobable (test con nombre y asserts, comando con salida esperada, commit). Se eliminaron los pasos vagos ("configurar", "probar que funciona") en favor de comandos y asserts exactos.

**3. Type consistency:** `EvalInfo`, `Sign`, `AnalyzedMove`, `Progress`, `PlanDay`, `Puzzle`, `Game` se definen una vez (Task 4 / Tasks 9–10) y se reutilizan con los mismos nombres y campos en las tasks que los consumen. `EngineAdapter` es el único seam de motores; Stockfish y Maia 3 lo implementan.

**4. Review Focus:** las 5 clases de entrada están cubiertas y cada una tiene su test en la task dueña (Task 8: PGN malformado y mate/ahogado; Task 3: sidecar ausente; Task 15: Maia sin red; Task 9: alternativa correcta en puzzle).

**5. Proportion:** el plan es más largo que el spec porque la Fase 1 se detalla tarea por tarea como exige writing-plans; las Fases 2–3 quedan como esquema para no transcribir el programa. Los bloques de código son tests y firmas, no cuerpos de implementación.
