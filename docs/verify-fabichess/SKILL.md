---
name: verify-fabichess
description: "Verifica FabiChess v2 manejando la app Tauri real como un usuario: arranca el binario o el dev server, juega contra Stockfish, analiza un PGN, resuelve un puzzle y completa un día del plan, capturando capturas, estado SQLite y logs como evidencia. Úsala cuando haya que probar que una feature funciona de verdad en la app, no solo en tests."
---

# verify-fabichess

Skill de verificación de FabiChess v2 (Tauri 2 + React + núcleo Rust).
Generada con la metodología `create-verification-skill`: cada dato de
esta skill se verificó en el repo (rutas, selectores, comandos IPC,
puertos, binarios) y se probó manejando una feature real el 2026-12-05
(ver `evidence/2026-12-05-step4/step4-log.md`).

**Reglas duras del proyecto (nunca se rompen en una verificación):**
nunca mostrar Elo estimado por partida; nunca inventar números
(precisión, rachas, piezas reconocidas: si no hay dato, se dice
«sin datos todavía»); nunca descargar de YouTube; las llaves (Lichess,
YouTube) solo en Ajustes o en el entorno, nunca en código ni en la
evidencia; la UI está en español; piezas estilo Neo; tema oscuro
cinematográfico.

## Superficie

- **App Tauri 2** (`src-tauri/`, producto `FabiChess v2`,
  identificador `com.fabichess.app`). Frontend React + TypeScript en
  `src/` (Vite), servido en dev por `http://localhost:1420` y en el
  build por `dist/`. Núcleo de ajedrez en Rust (`crates/`,
  `src-tauri/src/commands.rs`).
- **Rutas (sin router: `src/App.tsx` lee `window.location.pathname`):**
  `/` tablero libre y partida contra el motor, `/analisis` análisis de
  PGN, `/puzzles` puzzles, `/plan` plan de 84 días, `/panel` panel de
  progreso, `/ajustes` ajustes.
- **Datos:** SQLite en `<app_data_dir>/app.db`
  (`crates/fabichess-core/src/db.rs` vía `commands::db_path` en
  `src-tauri/src/commands.rs`; en Linux dev es
  `~/.local/share/com.fabichess.app/app.db`). El progreso del plan
  (días completados, XP, racha) vive ahí, no en el frontend.
- **Motor:** Stockfish 17.1 como sidecar externo
  (`src-tauri/binaries/stockfish-x86_64-unknown-linux-gnu`, declarado
  en `tauri.conf.json` → `bundle.externalBin: ["binaries/stockfish"]`).
  El frontend lo usa solo vía IPC (`best_move`, `analyze_position`).
- **Comandos IPC** (`src-tauri/src/lib.rs`, `generate_handler!`;
  envoltorios tipados en `src/api/tauri.ts`): `new_game`,
  `legal_moves`, `make_move`, `analyze_position`, `best_move`,
  `import_pgn`, `classify_move`, `accuracy`, `narrate`, `book_move`,
  `check_solution`, `get_plan_day`, `save_progress`, `load_progress`.

## Entorno (hechos de esta VM, verificados 2026-12-05)

- `cargo` 1.100.1 en `~/.cargo/bin` (NO está en el PATH por defecto):
  `export PATH="$HOME/.cargo/bin:$PATH"`.
- Node 24, npm 10.9.4. Playwright usa el Chromium cacheado en
  `~/.cache/ms-playwright/chromium-1255` (`playwright.config.ts` ya lo
  fija; baseURL `http://127.0.0.1:4173`).
- **Prefijo local de dependencias del sistema** (esta VM no puede
  instalar paquetes por un conflicto de `libzstd1`; en la PC de Fabián
  no hace falta: allí vale `apt install libgtk-3-dev
  libwebkit2gtk-4.1-dev librsvg2-dev libayatana-appindicator3-dev`):
  `/home/hatch/workspace/.tauri-prefix` (51 paquetes `-dev` + 21
  runtime extraídos con `dpkg-deb -x`, fuera del repo). Para
  `cargo check` / `cargo tauri build`, con `export` en líneas separadas:
  ```bash
  export PATH="$HOME/.cargo/bin:$PATH"
  PREFIX=/home/hatch/workspace/.tauri-prefix
  export PKG_CONFIG_PATH=$PREFIX/usr/lib/x86_64-linux-gnu/pkgconfig:$PREFIX/usr/share/pkgconfig
  export CFLAGS="-I$PREFIX/usr/include" CXXFLAGS="-I$PREFIX/usr/include"
  export RUSTFLAGS="-L native=/tmp/fabichess-linkfix -L native=$PREFIX/usr/lib/x86_64-linux-gnu"
  ```
  `/tmp/fabichess-linkfix/` son symlinks a `/lib/x86_64-linux-gnu/`
  que resuelven el enlazado (los `.so` del prefijo apuntan a `.so.0`
  del sistema). Sigue siendo necesario para `tauri build` en esta VM.
- **`tauri build` reescribe `src-tauri/Cargo.toml` de forma cosmética**
  (`tauri = "2"` → `tauri = { version = "2", features = [] }`).
  Revertir con `git checkout -- src-tauri/Cargo.toml` antes de
  commitear; reaparece en cada build local.
- **Límites conocidos de esta VM (no del proyecto):** al binario
  release le faltan en runtime `libdw.so.1`, `libEGL.so.1` y
  `libevdev.so.2` (`ldd target/release/fabichess` con el prefijo en
  `LD_LIBRARY_PATH` solo deja esas tres) y no hay FUSE (el AppImage no
  se puede montar). No hay `WebKitWebDriver` en la VM: `tauri-driver`
  arranca pero aborta con `can not find binary WebKitWebDriver in the
  PATH`. En una máquina con display y las dependencias de Tauri
  instaladas, estos bloqueos no existen.

## Launch

El camino real es el **binario Tauri con tauri-driver**. La vista
previa web es solo superficie de reserva (ver Drive).

### A. Binario real (camino principal, máquina con display)

```bash
export PATH="$HOME/.cargo/bin:$PATH"
# 1. Compilar (una vez; con el env del prefijo solo si hace falta en esta VM)
cargo tauri build   # binario en target/release/fabichess
# 2. Servidor WebDriver de Tauri (puerto 4444 por defecto).
#    tauri-driver 3.0.0-alpha.1 en ~/.cargo/bin (verificado: `tauri-driver
#    --help` responde; opciones: --port, --native-port, --native-host,
#    --native-driver). Necesita el driver nativo de la plataforma en el
#    PATH: WebKitWebDriver en Linux (paquete webkit2gtk-driver).
tauri-driver &
echo $! > /tmp/tauri-driver.pid   # PID_TAUDRI_DRIVER para el Cleanup
# 3. Crear la sesión WebDriver desde un cliente (el driver por sí solo
#    no lanza la app ni expone su PID: la sesión la crea el cliente).
#    Cliente elegido: WebdriverIO (Node), el de la documentación oficial
#    de Tauri 2 (v2.tauri.app/develop/tests/webdriver/example/webdriverio).
#    NO es una dependencia del repo: se instala en una carpeta aparte,
#    fuera del código de la app (ver receta abajo).
```

**Receta del cliente WebDriver (WebdriverIO, Node 24).** En una
carpeta aparte (p. ej. `~/fabichess-wdio/`, fuera del repo):

```bash
npm init -y
npm install --save-dev @wdio/cli   # verificado instalable: webdriverio 10.2.0 en npm
npx wdio config   # interactivo: runner local, Mocha, Spec Reporter
```

`wdio.conf.mjs` (adaptado de la documentación oficial de Tauri 2;
la clave de la capability es `application`, no `binary`):

```js
import path from 'node:path'

// Ruta del repo (ajustar si cambia); el binario es target/release/fabichess.
const REPO = '/home/hatch/workspace/fabichess-v2'

export const config = {
  host: '127.0.0.1',
  port: 4444,
  specs: ['./specs/**/*.js'],
  maxInstances: 1,
  capabilities: [
    {
      maxInstances: 1,
      // La sesión abre la app en su ruta inicial `/` (tablero libre).
      'tauri:options': {
        application: path.join(REPO, 'target', 'release', 'fabichess'),
      },
    },
  ],
  framework: 'mocha',
  reporters: ['spec'],
  mochaOpts: { ui: 'bdd', timeout: 60000 },
  // tauri-driver se arranca UNA sola vez, a mano, en el paso 2 de
  // Launch A (`tauri-driver &` + PID en /tmp/tauri-driver.pid); esta
  // config solo se conecta a él (host 127.0.0.1, puerto 4444). No hay
  // beforeSession que lo arranque ni afterSession que lo mate: el
  // Cleanup es el único dueño de matarlo, por ese PID.
}
```

Ejecutar con `npx wdio run wdio.conf.mjs`. La sesión la crea
WebdriverIO al arrancar el primer spec: `tauri-driver` lanza el
binario y lo conecta a WebKitWebDriver. **La sesión se crea UNA vez**
y todos los journeys de `features/` comparten esa misma sesión y los
mismos selectores (ver Drive).

**PID de la app (para el Cleanup).** La sesión WebDriver no devuelve
el PID de la app; se obtiene con `pgrep` una vez creada la sesión:

```bash
pgrep -f 'target/release/fabichess' > /tmp/fabichess-app.pid   # PID_APP
# Antes de crear la sesión debe devolver vacío (ninguna instancia en
# marcha); después, exactamente un PID. Si hay más de uno, hay otra
# instancia abierta: cerrarla antes de seguir. Si el `pgrep` sale
# vacío tras crear la sesión, probar `pgrep -f fabichess` (por si el
# driver lanzó el binario por otra ruta) y guardar ese PID en
# /tmp/fabichess-app.pid igualmente.
```

Si `browser.deleteSession()` (o el fin de la corrida wdio) no cierra
la app, matarla por ese PID en el Cleanup. `tauri-driver` se mata por
el PID guardado en `/tmp/tauri-driver.pid`, y solo el Cleanup lo
mata: `wdio.conf.mjs` no lo arranca ni lo mata (una sola vía de
arranque, la manual del paso 2).

**Navegación dentro de la app bajo el driver.** La sesión abre la app
en `/`; NO se usa `browser.url()` ni `page.goto()`: la webview es
`tauri://localhost` y la app solo lee `window.location.pathname` al
cargar (`src/App.tsx:41-45`); dentro, la navegación es por clic en los
botones de `nav[aria-label="Secciones"]` (`src/App.tsx:178-221`):
**Tablero**, **Análisis**, **Puzzles**, **Plan**, **Panel**,
**Ajustes**. Cada journey indica su botón (ver Drive).

> **Estado de esta receta (honestidad):** verificada contra la
> documentación oficial de Tauri 2 y el binario instalado
> (`tauri-driver --help` responde, `target/release/fabichess` es un
> ELF 64-bit de 14 MB, WebdriverIO 10.2.0 está en npm), **pendiente de
> primera ejecución en máquina con display**: en esta VM no hay
> display ni WebKitWebDriver (el driver aborta con `can not find
> binary WebKitWebDriver in the PATH`), así que la sesión no se pudo
> crear aquí. La primera corrida en máquina con display debe confirmar
> que la sesión abre la ventana y que `pgrep` devuelve el PID. Si la
> sesión falla con release, probar con `target/debug/fabichess` tras
> `cargo tauri build --debug`.

Listo significa: la ventana `FabiChess v2` (1280×800, título en
`tauri.conf.json`) está visible y el tablero de `/` responde. Un
proceso que responde no basta: hay que ver el tablero.

**Datos vacíos:** antes de lanzar, renombrar (no borrar) el
directorio de datos si existe, para partir de cero:

```bash
mv ~/.local/share/com.fabichess.app ~/.local/share/com.fabichess.app.bak  # Linux
```

La app crea `app.db` sola al arrancar (migración en `db.rs`); sin DB
previa, el plan muestra «Día 1 de 84 · 0 días completados»
(`src/ui/PlanView.tsx:90`) y el panel muestra «Sin datos todavía:
completa tu primer día del plan…» sin renderizar `.panel-datos`
(`src/ui/Dashboard.tsx:60-66`). «1 de 84 días» solo aparece DESPUÉS
de completar un día (`Dashboard.tsx:84`). Restaurar el `.bak` en
Cleanup si se apartó el real.

### B. Vista previa web (reserva, sin runtime Tauri)

Solo cuando no hay display ni binario usable. Playwright ya la sirve
sola (`playwright.config.ts`: `webServer` = `npm run build && npm run
preview -- --port 4173 --strictPort`, baseURL
`http://127.0.0.1:4173`). En este modo el runtime Rust NO existe y el
frontend usa el mock de `tests/e2e/mock-tauri.ts`: **el mock no es
Stockfish** (`analyze_position` devuelve balance material, `best_move`
la primera jugada legal; ver el encabezado de ese archivo). Lo que se
prueba aquí es el cableado de la UI, nunca el motor. Toda evidencia de
esta superficie debe decir «web + mock», nunca «Stockfish real».

## Doctor

Antes de manejar nada, y siempre que algo se vea raro, correr este
chequeo de solo lectura. Si algo falla, no se maneja: se arregla o se
reporta el bloqueador exacto.

```bash
export PATH="$HOME/.cargo/bin:$PATH"
ls -l target/release/fabichess src-tauri/binaries/stockfish-x86_64-unknown-linux-gnu
file target/release/fabichess            # ELF 64-bit esperado
printf 'uci\nisready\nquit\n' | target/release/stockfish
# esperado: "id name Stockfish 17.1", "uciok", "readyok"
tauri-driver --help >/dev/null && echo "tauri-driver OK"
which WebKitWebDriver || echo "FALTA WebKitWebDriver: tauri-driver no podra manejar la app"
ls ~/.local/share/com.fabichess.app/app.db 2>/dev/null || echo "sin app.db previo (datos vacios)"
```

Doctor en verde = binario presente, sidecar Stockfish responde UCI,
`tauri-driver` instalado y su driver nativo en el PATH, datos vacíos o
apartados. Si el binario no arranca, `ldd target/release/fabichess |
grep "not found"` dice qué librería falta (en esta VM: `libdw.so.1`,
`libEGL.so.1`, `libevdev.so.2`).

## Drive

Harness: **Playwright + tauri-driver** contra el binario real (A) o,
de reserva, Playwright contra la vista previa (B). Nunca coordenadas
ni tabulación: selectores estables verificados en el repo.

Selectores reales (verificados por grep/lectura en `src/` y
`tests/e2e/`; todos existen en el código):

| Selector | Qué es | Dónde |
|---|---|---|
| `[data-board="2d"] [data-square="e4"]` | casilla del tablero 2D | `src/ui/Board2D.tsx:248,254` |
| `[data-board="3d"] [data-square="e4"]` | casilla del tablero 3D | `src/ui/Board3D.tsx:565,581` |
| `[data-square="d4"] [data-piece="wP"]` | pieza blanca en una casilla | `Board2D.tsx` / `Board3D.tsx` |
| `[data-move-list]` | historial de jugadas (`<ol>`) | `src/ui/GameView.tsx:392`, `AnalysisPanel.tsx:541` |
| `[data-resultado]` | resultado de la partida | `src/ui/GameView.tsx:387` |
| `[data-board-locked]` | tablero bloqueado (puzzle) | `src/ui/PuzzlePlayer.tsx:386` |
| `[data-clock]` | reloj del puzzle | `src/ui/PuzzlePlayer.tsx:382` |
| `[data-puzzle-id="horquilla"]` | puzzle por id | `src/ui/PuzzlePlayer.tsx:466` |
| `[data-premove-select]`, `[data-premove]` | premove en puzzles | `src/ui/PuzzlePlayer.tsx:420,439` |

Botones y etiquetas por rol (nombres exactos en español, verificados
en `src/ui/` y `tests/e2e/`):

- Jugar: `getByRole('button', { name: 'Jugar contra Stockfish' })`,
  grupo `Color` (`Blancas` / `Negras`, `GameView.tsx:305,311`),
  `aria-label="Nivel"` (niveles 1–5, profundidad 1/3/5/8/11),
  `Rendirse`, `Nueva partida`, `Ofrecer tablas`, `Volver al tablero`.
- Análisis: `getByLabel('Pegar PGN')`, botón `Analizar`, texto
  `Precisión (Stockfish, en la app)`, botón `Convertir en puzzle`,
  etiqueta `Coach Aurelio`.
- Puzzles: lista `aria-label="Lista de puzzles"`, ids reales en
  `src/puzzles/data.ts`: `mate-trasera`, `mate-dama`, `mate-asfixiado`,
  `sac-f7`, `horquilla`, `clavada`, `final-peon`, `mate-torre-2`.
- Plan: `getByRole('heading', { name: 'Plan de 84 días' })`, botón
  `Completar día`, texto `Día N completado. ¡Sigue así!`; panel:
  heading `Panel`; con datos vacíos el panel muestra «Sin datos
  todavía…» (sin `.panel-datos`); tras completar un día,
  `.panel-datos` muestra `1 de 84 días` (`Dashboard.tsx:84`).

**Cómo se mueve una pieza (patrón real de `tests/e2e/play.spec.ts`):**
la cuadrícula `[data-square]` es un gancho de testeo con
`pointer-events: none`; el arrastre real cae sobre chessground, por
eso se usa `force: true`:

```ts
await page.locator('[data-square="d2"]')
  .dragTo(page.locator('[data-square="d4"]'), { force: true })
await expect(page.locator('[data-move-list]')).toContainText('1. d4')
```

**Corrección al plan:** el plan citaba `data-square` y
`data-move-list` sin más; en el repo el tablero 2D y el 3D comparten
`data-square`, así que el selector debe cualificarse con
`[data-board="2d"]` o `[data-board="3d"]` cuando ambos puedan estar
presentes. `[data-move-list]` existe en dos vistas (`GameView` y
`AnalysisPanel`); cualificar por la ruta visitada.

### Camino A (binario): una sesión, navegación por clic

Los snippets de `features/` están escritos en sintaxis Playwright
porque esa es la forma en que se probaron en la vista previa web
(camino B). En el binario (camino A) valen con estas adaptaciones:

- **La sesión se crea UNA vez** (Launch A, `wdio.conf.mjs`) y todos
  los journeys comparten esa sesión y los mismos selectores de arriba.
  No se crea una sesión por feature ni se relanza la app entre
  journeys.
- **`page.goto('/ruta')` solo vale para el camino B.** En el binario
  la sesión ya abre la app en `/` y se navega por clic en los botones
  de `nav[aria-label="Secciones"]` (`src/App.tsx:178-221`): **Tablero**
  (`/`), **Análisis** (`/analisis`), **Puzzles** (`/puzzles`),
  **Plan** (`/plan`), **Panel** (`/panel`), **Ajustes** (`/ajustes`).
  Cada feature indica su botón al inicio de su sección de manejo.
- **Equivalencias WebdriverIO** (misma semántica, API del cliente;
  no ejecutadas en esta VM, ver Launch A):

  | Playwright (camino B) | WebdriverIO (camino A) |
  |---|---|
  | `page.goto('/ruta')` | clic en el botón de navegación (`$('button=Panel')`, etc.) |
  | `page.locator('sel')` | `$('sel')` |
  | `page.getByRole('button', { name: 'X' })` | `$('button=X')` |
  | `page.getByLabel('X')` | `$('label=X')` o el selector por `for`/`id` |
  | `page.getByText('X')` | `$('*=X')` |
  | `locator.dragTo(otro, { force: true })` | `$('orig').dragAndDrop($('dest'))` |
  | `expect(loc).toContainText('X')` | `await expect($('sel')).toHaveText(expect.stringContaining('X'))` |
  | `expect(loc).toHaveCount(0)` | `await expect($('sel')).not.toExist()` |

  El arrastre en WebdriverIO usa acciones WebDriver a coordenadas
  (sin el chequeo de actionability de Playwright), por eso no lleva
  `force: true`; si un arrastre no llega, verificarlo con la captura
  de evidencia antes de tocar el journey.

El mapa de features con los journeys completos está en
`features/README.md`.

## Evidence

Dónde va: `docs/verify-fabichess/evidence/<AAAA-MM-DD>-<feature>/`
(dentro del repo; ignorado por git salvo su `README.md` — la
evidencia no se commitea, solo la skill). Cada corrida deja:

- captura(s) PNG del antes/después de la acción y del estado final;
- texto observable: contenido de `[data-move-list]`, resultado,
  precisión rotulada, estado del panel;
- **efectos secundarios reales:** `sqlite3
  ~/.local/share/com.fabichess.app/app.db "SELECT ..."` sobre la
  tabla de progreso tras completar un día (el archivo debe cambiar);
- logs del proceso lanzado (stdout/stderr) si hubo error.

**Estándar de prueba:** se ejerce la ruta real de usuario (clic,
arrastre, tecleo en el campo), nunca setters internos
(`window.__MOCK_*` solo existen en los e2e y no cuentan como prueba
de la app real), ni endpoints de solo-test. Se captura la acción Y el
estado resultante, no solo la pantalla final. El mock e2e solo se usa
donde la frontera de producción ya lo aísla (vista previa web sin
runtime Tauri) y su evidencia se rotula «web + mock». Un journey sin
su precondición reporta el fallo y el motivo en `Gotchas`, nunca se
debilita el journey para que pase.

## Cleanup

Matar **solo lo que esta corrida arrancó**, por PID guardado, nunca
por nombre de proceso (`pkill fabichess` mataría la sesión del
usuario). Los PIDs se guardaron en Launch A
(`/tmp/fabichess-app.pid` vía `pgrep`, `/tmp/tauri-driver.pid` vía
`$!`). Este paso es el **único** dueño de matar `tauri-driver`
(`wdio.conf.mjs` no lo mata en `afterSession`): una sola vía de
arranque y un solo dueño del proceso, para que ningún `kill` se
encuentre el proceso ya muerto:

```bash
kill $(cat /tmp/fabichess-app.pid 2>/dev/null) $(cat /tmp/tauri-driver.pid 2>/dev/null) <PID_PREVIEW> 2>/dev/null
# restaurar los datos apartados, si se apartaron:
mv ~/.local/share/com.fabichess.app.bak ~/.local/share/com.fabichess.app
git checkout -- src-tauri/Cargo.toml   # si un build local lo reescribió
```

El cleanup **nunca borra la evidencia**: lo de
`docs/verify-fabichess/evidence/` sobrevive. Después de cada intento
fallido también se corre el cleanup, para no dejar procesos ni puertos
(4444, 1420, 4173) ocupados. Tras el cleanup, verificar que la
evidencia sigue en su ruta; un cleanup que se come la prueba es un
fallo de la skill, no de la app.

## Helpers

No hay scripts auxiliares: los comandos de Launch, Doctor y Cleanup
están inline arriba y son los únicos que hacen falta. Si una futura
corrida necesita un helper (p. ej. volcar `app.db`), se añade como
script ejecutable en esta carpeta y se documenta su invocación aquí.
