# FabiChess v2 — Design Doc

**Fecha:** 2026-12-05
**Estado:** Borrador para revisión de Fabián (nada se construye hasta que él apruebe este doc)
**Spec autoridad:** `~/workspace/your_files/Prompt-Claude-App-Ajedrez-Perfecta.md`
**Repositorio nuevo:** `~/workspace/fabichess-v2/` (código nuevo y limpio; el artifact vivo `entrenamiento-de-ajedrez` NO se toca)
**Decisión de stack (del coordinador, no de Fabián):** Tauri 2 — núcleo Rust + frontend web TypeScript, un solo código que produce apps nativas: `.exe` (Windows), `.apk` (Android), `.ipa` (iOS) y AppImage/deb (Linux).

## Intent (el porqué)

Fabián pidió reconstruir FabiChess desde cero, sin slop, como apps nativas por plataforma, usando las skills nuevas. La app v1 (web) funciona pero arrastra tres problemas que v2 debe resolver de raíz: el motor y la lógica viven en el navegador (frágil en Safari/WKWebView), no hay instaladores nativos por plataforma, y el código acumuló parches sin verificar (Maia 3 truncado, Video a Curso sin probar en su iPad). v2 es un rebuild limpio con la misma especificación, el mismo plan de 84 días y las mismas reglas duras, pero con el ajedrez, los motores y los datos en un núcleo Rust testeado, y la UI en TypeScript dentro del webview de Tauri.

## Goals

1. Una sola base de código que compile a Windows, Android, iOS y Linux.
2. Ajedrez correcto siempre: reglas con shakmaty, jugada ilegal rechazada con rebote, árbol de variantes real.
3. Stockfish 17 real en todas las plataformas, profundidad 13, análisis con los 10 signos de Chess.com y las dos precisiones siempre rotuladas.
4. Maia 3 como sparring humano (Elo 800–1900, por defecto 840), con modo humano simulado rotulado si no carga.
5. Plan de 84 días completo (Mes 1 Gambito de Dama, Mes 2 ataque al rey, Mes 3 finales), con XP, rachas y nivel, guardado en SQLite local.
6. Coach Aurelio al lado del tablero en revisión, motor, puzzles y sparring, en español simple.
7. Puzzles estilo Lichess, explorador por Elo con números reales, laboratorio, feed solo de ajedrez, Video a Curso desde archivos subidos, estadísticas solo con números reales.
8. Diseño oscuro cinematográfico, tablero 3D espacial con alternativa 2D, piezas Neo, instalable como app nativa en cada plataforma.

## Non-goals

- No se reescribe ni se toca la app v1 (`entrenamiento-de-ajedrez`); sigue viva hasta que v2 la reemplace con la aprobación de Fabián.
- No hay backend ni cuentas ni nube: todo es local, sin servidor.
- No se descarga nada de YouTube ni se bloquean sus anuncios (Video a Curso solo usa archivos que Fabián suba).
- No hay modo multijugador en línea ni juego contra personas.
- No se implementa detección por visión ni inferencia ONNX de Maia en el frontend web: eso vive en Rust (`ort`).

## Anti-goals (qué haría fracasar v2 aunque funcione)

- Mostrar un "Elo estimado" por partida en cualquier panel.
- Inventar un solo número (racha, precisión, pieza reconocida) cuando no hay datos.
- Fingir que Maia 3 cargó cuando lo que corre es el modo simulado.
- Recargar la página o reiniciar la app automáticamente ante un fallo.
- Pedir o guardar una API key en el código o en el chat.

## Constraints (reglas duras, del spec y de las lecciones de v1)

1. **NUNCA Elo estimado por partida.** Eliminado a petición de Fabián; no resucita en ningún panel, lista ni comparación.
2. **Nunca inventar números.** Sin datos, mostrar "sin datos todavía".
3. **Nunca descargar videos de YouTube** ni bloquear/saltar sus anuncios.
4. **Nunca poner secretos en el código.** Las llaves (Lichess, YouTube) van solo en Ajustes de la app (almacenadas por el SO) o variables de entorno; nunca en el chat.
5. El usuario guardado es **Chesslayer15** (Chess.com) / **gamerpro344** (Lichess). Buscar partidas de otro jugador **nunca** cambia el usuario guardado; cambiarlo exige pulsar "Guardar como mi usuario".
6. UI en español. Piezas estilo Chess.com (Neo). Oscuro cinematográfico: fondo azul marino/negro, títulos blancos grandes y condensados, botón principal naranja vivo con texto casi negro, paneles de cristal oscuro. Tablero 3D espacial con cámara orbital y alternativa 2D; en móvil, plano y apilado tipo Lichess.
7. Stockfish debe funcionar en el iPad (v1 falló ahí con el WASM en el navegador; en v2 es binario sidecar — ver Riesgos).
8. **Nunca recargar la página automáticamente.** Ante un fallo de carga, botón manual "Reintentar".
9. La base SQLite del progreso nunca se sobrescribe ni se reestructura: cualquier migración **copia** a un archivo nuevo.
10. Brillante (!!) solo si es la mejor jugada **Y** hay un sacrificio real.
11. Las dos precisiones siempre rotuladas: la oficial de Chess.com como "oficial", la calculada como "Precisión (Stockfish, en la app)". Nunca mezclarlas.
12. Feed solo de ajedrez; fuentes permitidas: chess.com, lichess.org, chessbase.com, rappler.com, chessdna.app.
13. Nuevo slug de artifact para v2; el artifact vivo no se toca.
14. **Calidad (deslop + thermo-nuclear):** ningún archivo pasa de 1000 líneas sin razón estructural; nada de `any` ni casts para tapar tipos; nada de comentarios inútiles ni try/catch defensivos en rutas confiables; código directo y aburrido antes que mágico; cada cambio pasa `deslop` sobre su diff; una revisión thermo-nuclear bloquea spaghetti, condicionales sueltos y abstracciones que no se ganan su lugar.

## Approaches

### Decisión: Tauri 2 (Rust + TypeScript) — recomendada

Un workspace Cargo con un crate `fabichess-core` (reglas, motores, datos, coach) y `src-tauri` (comandos IPC), más un frontend TypeScript (Vite + React) que corre en el webview de cada plataforma. Un solo código, cuatro instaladores. El núcleo Rust es testeable con `cargo test` sin UI; el frontend es testeable con Vitest/Playwright. Es el stack que la referencia `~/workspace/fabichess-tauri` ya probó (fases 1–4, 78/78 tests): sidecar de Stockfish, SQLite con migración por copia y estilo CAISSA. v2 toma de ahí **solo los patrones probados**, con código nuevo y limpio — nada de copiar su slop.

### Alternativas descartadas

- **Web PWA sola (como v1):** descartada por Fabián — quiere apps nativas por plataforma, no solo web. Además el WASM de Stockfish en Safari/WKWebView ya falló en v1.
- **Flutter:** descartado — el engine ONNX y el Stockfish embebido son inmaduros en Flutter, y publicar exige tiendas de apps y sus revisiones.
- **Python + servidor (FastAPI):** descartado — exige un servidor siempre encendido; v2 es local y sin backend.
- **Reutilizar `fabichess-tauri` tal cual:** descartado — ese proyecto está pausado en fase 4, con Maia 3 sin verificar y código acumulado; v2 parte limpio y solo reutiliza sus patrones (sidecar, migración por copia, comandos IPC).
- **Tauri 1:** descartado — Tauri 2 es la versión con soporte móvil (Android/iOS) que v2 necesita.

## Arquitectura

### Layout del workspace

```
fabichess-v2/
  Cargo.toml                 # workspace: fabichess-core + src-tauri
  crates/fabichess-core/     # núcleo Rust, sin UI, sin Tauri
    src/lib.rs               # re-exporta los módulos
    src/chess.rs             # reglas con shakmaty: movimientos legales, FEN, PGN, árbol de variantes
    src/classify.rs          # los 10 signos de Chess.com + regla de Brillante (mejor + sacrificio real)
    src/accuracy.rs          # precisión Stockfish en la app (rotulada), nunca "oficial"
    src/engine.rs            # trait EngineAdapter + tipos EvalInfo
    src/stockfish.rs         # sidecar Stockfish 17: proceso UCI, profundidad 13, MultiPV
    src/maia.rs              # (Fase 2) ONNX Runtime vía crate ort, descarga en tiempo de ejecución
    src/db.rs                # rusqlite: progreso, plan, partidas, puzzles; migración por copia
    src/plan.rs              # currículo de 84 días + XP/racha/nivel
    src/puzzles.rs           # motor de puzzles: temas, reloj, premove, puerta de listo
    src/coach.rs             # Aurelio: narración por reglas en español + libro (QG blancas, Eslava negras)
    src/importers.rs         # (Fase 2) Chess.com / Lichess (PGN y API)
    src/explorer.rs          # (Fase 2) Lichess Explorer por rangos de Elo
    src/error.rs             # errores tipados, sin strings sueltos
  src-tauri/
    src/main.rs, lib.rs      # arranque Tauri
    src/commands.rs          # comandos IPC (el contrato exacto, ver abajo)
    tauri.conf.json          # bundler: exe, apk, ipa, AppImage/deb; sidecars por plataforma
    icons/                   # iconos por plataforma
  src/                        # frontend TypeScript (Vite + React) en el webview
    main.tsx, App.tsx, index.css   # tokens de diseño oscuro cinematográfico
    api/tauri.ts             # wrappers tipados de invoke() (espejo de commands.rs)
    ui/Board2D.tsx           # chessground: 2D, arrastre/clic, puntos legales
    ui/Board3D.tsx           # Three.js: tablero espacial, cámara orbital, fallback a 2D
    ui/AnalysisPanel.tsx     # revisión jugada a jugada, barra de eval, flechas
    ui/CoachPanel.tsx        # Aurelio al lado del tablero
    ui/PuzzlePlayer.tsx      # puzzles estilo Lichess
    ui/PlanView.tsx          # plan de 84 días + panel de progreso
    ui/Dashboard.tsx         # racha, XP, nivel, precisión por apertura
    ui/Settings.tsx          # usuario guardado, llaves (Lichess, YouTube), motor
  tests/e2e/                  # Playwright + tauri-driver (verificación, ver abajo)
  docs/verify-fabichess/      # skill de verificación (create-verification-skill)
```

### Módulos profundos (improve-codebase-architecture)

Cada módulo tiene una interfaz estrecha y una sola responsabilidad; la interfaz **es** la superficie de test:

- **`chess.rs`** (reglas): la única fuente de verdad de legalidad. Nadie más valida jugadas. Interfaz: `legal_moves(fen) -> Vec<San>`, `apply(fen, san) -> Result<Fen>`, `parse_pgn(text) -> Result<Game>`. El test de borrado: si se quita, nada sabe mover piezas.
- **`engine.rs` (trait `EngineAdapter`)**: el seam entre "motor" y el resto. `analyze(fen, depth, multipv) -> EvalInfo`, `best_move(fen) -> San`, `stop()`. Stockfish y Maia 3 son dos implementaciones del mismo seam; el selector Stockfish/Maia es un cambio de implementación, no de llamadas. Un adapter = seam hipotético; dos = real.
- **`db.rs`**: la única que toca SQLite. Interfaz: `save_progress`, `load_progress`, `migrate_copy` (copia a archivo nuevo, jamás escribe sobre el original). Todo lo demás habla con `db.rs`, nunca con SQL directo.
- **`commands.rs`**: la única frontera frontend↔Rust. Cada comando es una función pequeña que valida, delega al core y devuelve JSON tipado. Nada de lógica de ajedrez en los comandos.
- **`coach.rs`**: narración por reglas, sin LLM. Entrada: posición + evaluación + signo. Salida: texto en español con la idea de la apertura. El libro (QG blancas, Eslava negras) es un dato, no código disperso.

### Contrato IPC (Tauri commands — nombres y tipos exactos)

```rust
new_game() -> GameId
legal_moves(game_id: String, fen: String) -> Vec<String>              // SAN
make_move(game_id: String, san: String) -> Result<MoveResult, String> // jugada ilegal -> Err, el tablero rebota
analyze_position(fen: String, depth: u8, multipv: u8) -> EvalInfo
best_move(fen: String, engine: EngineKind) -> String
import_pgn(pgn: String) -> Result<GameSummary, String>
get_plan_day(day: u8) -> PlanDay
save_progress(progress: Progress) -> ()
load_progress() -> Progress
// Fase 2: load_maia(elo: u16), import_chesscom(user: String), import_lichess(user: String),
//         explorer(fen: String, elo_range: String), syzygy(fen: String)
```

```ts
// Tipos espejo en src/api/tauri.ts (los define la Task 4; los demás tasks los consumen sin redefinirlos)
type EvalInfo = { scoreCp: number | null; mateIn: number | null; bestMove: string; pv: string[] }
type Sign = 'brilliant' | 'best' | 'excellent' | 'good' | 'book' | 'forced' | 'inaccuracy' | 'mistake' | 'blunder' | 'missed-win'
type AnalyzedMove = { san: string; sign: Sign; evalBeforeCp: number | null; evalAfterCp: number | null }
type Progress = { day: number; xp: number; level: number; streakDays: number; completedDays: number[] }
```

### Flujo de datos

Tablero (TS) → `invoke('make_move')` → `commands.rs` → `chess.rs` (valida) → `db.rs` (guarda) → respuesta → tablero actualiza. Análisis: `AnalysisPanel` → `analyze_position` (depth 13) → `classify.rs` (signos) → `accuracy.rs` (precisión rotulada). Motores: `stockfish.rs` habla UCI con el sidecar; `maia.rs` (Fase 2) con `ort`. Todo error llega al frontend como `Err(String)` y se muestra con botón "Reintentar" manual — nunca `location.reload()`.

## Verificación (create-verification-skill)

Cada fase termina con una skill de verificación `docs/verify-fabichess/` (Launch / Doctor / Drive / Evidence / Cleanup) que maneja la app real como un usuario: arranca el binario (o el dev server del frontend), juega una partida contra Stockfish, analiza un PGN, resuelve un puzzle y captura evidencia (capturas, estado de la DB, logs). La skill se prueba manejando una feature real antes de darse por entregada. El mapa de features cubre las 3–5 features principales por fase. Regla: un feature sin journey en el mapa no se da por verificado.

## UI (better-interface + impeccable — modo Operate)

Es una app de trabajo, no una landing: manda la escaneabilidad y la consistencia. Tokens fijos: fondo azul marino/negro, títulos blancos grandes condensados, botón principal naranja vivo con texto casi negro, paneles de cristal oscuro, piezas Neo con brillo. La revisión de interfaz es por dominios (accesibilidad → layout → escritura → tipografía → color → pulido → movimiento) con evidencia, no gusto. Disparadores que bloquean: control sin nombre accesible, sin indicador de foco visible, inalcanzable por teclado, contenido cortado a 320px, contraste insuficiente, movimiento que ignora `prefers-reduced-motion`, acción destructiva sin confirmación. La revisión se hace sobre la app renderizada, no solo sobre el código.

## Firma y distribución

| Plataforma | Artefacto | Coste | Cómo se firma |
|---|---|---|---|
| Windows | `.exe` (NSIS) | Gratis | Sin certificado: el exe instala pero SmartScreen avisa. Certificado de firma de código (de pago, opcional) lo quita. |
| Android | `.apk` / `.aab` | Gratis | Android SDK + JDK gratuitos; se firma con un keystore generado por Fabián (gratis). Publicar en Play exige cuenta de desarrollador ($25, una vez) — no necesaria para instalar el .apk directo. |
| Linux | AppImage / deb | Gratis | Sin firma. |
| iOS | `.ipa` | **$99/año** | Exige cuenta Apple Developer de pago + certificados y provisioning. Se compila en un runner macOS (GitHub Actions) o en un Mac. |

**Punto de decisión para Fabián (iPad):** la vía oficial al iPad es la cuenta Apple Developer de $99/año. La alternativa es el **sideloading con certificado gratuito de Apple ID (7 días)**: se instala el .ipa con AltStore o similar y hay que volver a firmarlo cada 7 días. Tercera vía: seguir usando la app web v1 en el iPad mientras v2 no tenga firma. **Fabián debe elegir antes de la Task 12 (empaquetado iOS): pagar $99/año, sideloading de 7 días, o esperar.** El plan no construye la vía iOS hasta que él decida.

## Riesgos y preguntas abiertas

1. **Stockfish sidecar en iOS.** Tauri mobile empaqueta sidecars en Android sin problema; en iOS el sandbox restringe lanzar binarios externos. Si el sidecar no arranca en iOS, el fallback es compilar Stockfish como librería vía FFI o usar el motor WASM dentro del webview solo para iOS. La Task 3 lo verifica en el target iOS (o deja registrada la decisión de fallback) antes de seguir.
2. **ONNX `ort` en móvil (Fase 2).** El crate `ort` necesita binarios de ONNX Runtime por plataforma; en iOS/Android exige la variante móvil. Si no compila, Maia 3 queda solo en escritorio y en móvil usa el modo humano simulado rotulado.
3. **WKWebView en iOS.** El webview es WKWebView: el frontend debe evitar APIs que WKWebView no tiene (lección de v1: error 153, video que no carga). El plan lo cubre con una lista de APIs prohibidas en el frontend y un test que las detecta.
4. **Assets 3D.** Las piezas 3D necesitan modelos con licencia libre; si no hay unos adecuados, el tablero 3D usa piezas Neo 2D sobre tablero 3D (decisión del builder, registrada en el plan).
5. **Feed y CORS.** Los RSS de chess.com/lichess/chessbase pueden bloquear fetch desde el webview; la Task de Feed (Fase 3) usa `reqwest` desde Rust (sin CORS) y lo verifica con una fuente real.

## Llamadas del coordinador (el builder no necesita preguntar)

- Stack: Tauri 2, decisión mía (ver Approaches); Fabián solo pidió "nativo por plataforma".
- Workspace Cargo con `fabichess-core` + `src-tauri`, espejo de la referencia (patrones, no código copiado).
- Frontend: Vite + React + TypeScript estricto, chessground para 2D, Three.js para 3D.
- Verificación con skill `docs/verify-fabichess/` + tauri-driver/Playwright.
- La vía iOS es decisión de Fabián (ver Firma y distribución).

## Builder check

Leído como builder: el doc fija stack, módulos, contrato IPC, tipos y riesgos. Queda una pregunta para Fabián (la vía iOS) y dos decisiones menores para el builder (assets 3D, fallback de motor en iOS), ambas registradas arriba con su fallback. No hay nada más que bloquee el plan.
