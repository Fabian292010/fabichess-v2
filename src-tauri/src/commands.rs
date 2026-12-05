//! Puente IPC Tauri: única frontera frontend ↔ Rust.
//!
//! Cada comando valida, delega al core y devuelve JSON tipado. Nada de
//! lógica de ajedrez aquí: la legalidad vive en `chess.rs`, las sesiones
//! en `games.rs`, el plan en `plan.rs` y el motor tras `EngineAdapter`.
//! Todo error llega al frontend como `Err(String)`.
//!
//! CONTRATO DE BLOQUEO (Ruling P7): `StockfishEngine::analyze` lee del
//! motor sin límite de tiempo y `stop()` no puede interrumpirlo mientras
//! retiene `&mut self`. Por eso `analyze_position` y `best_move` lanzan
//! el motor y lo consultan dentro de `spawn_blocking`: un motor colgado
//! nunca congela el runtime async de Tauri. Además cada llamada usa un
//! motor nuevo: si el proceso muere, el comando devuelve el error
//! tipado (`EngineError`) y nunca se reutiliza la instancia muerta.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, MutexGuard};

use fabichess_core::accuracy::{accuracy as core_accuracy, AnalyzedMove};
use fabichess_core::chess::{legal_moves as core_legal_moves, valid_fen};
use fabichess_core::classify::{classify_move as core_classify_move, Sign};
use fabichess_core::coach::{
    book_move as core_book_move, narrate as core_narrate, Color as CoachColor,
};
use fabichess_core::engine::{EngineAdapter, EngineError, EvalInfo};
use fabichess_core::games::{
    import_pgn as core_import_pgn, make_move as core_make_move, new_game as core_new_game,
    GameSession, GameSummary, MoveResult,
};
use fabichess_core::db::{
    load_progress as core_load_progress, save_progress as core_save_progress,
};
use fabichess_core::plan::{plan_day as core_plan_day, PlanDay, Progress};
use fabichess_core::puzzles::{
    check_solution as core_check_solution, Puzzle, PuzzleVerdict,
};
use fabichess_core::stockfish::StockfishEngine;
use tauri::{AppHandle, Manager, State};

/// Estado compartido de la app: sesiones en curso.
///
/// El progreso ya NO vive aquí: lo persiste `db.rs` en SQLite (Task 10).
/// Las sesiones tampoco se persisten: al cerrar la app se pierden.
pub struct GameState {
    sessions: Mutex<HashMap<String, GameSession>>,
    next_game_id: AtomicU64,
}

impl Default for GameState {
    fn default() -> Self {
        Self {
            sessions: Mutex::new(HashMap::new()),
            next_game_id: AtomicU64::new(1),
        }
    }
}

/// Bloquea las sesiones; si el mutex está envenenado (un comando
/// anterior entró en pánico teniéndolo), se recupera el contenido en
/// vez de entrar en pánico también.
fn bloquear_sesiones<'a>(
    state: &'a State<'_, GameState>,
) -> MutexGuard<'a, HashMap<String, GameSession>> {
    state.sessions.lock().unwrap_or_else(|e| e.into_inner())
}

/// Crea una partida nueva y devuelve su identificador de sesión.
#[tauri::command]
pub fn new_game(state: State<'_, GameState>) -> String {
    let id = state.next_game_id.fetch_add(1, Ordering::Relaxed);
    let game_id = format!("game-{id}");
    bloquear_sesiones(&state).insert(game_id.clone(), core_new_game());
    game_id
}

/// Jugadas legales de la posición `fen`, en SAN.
///
/// `game_id` identifica la sesión, pero la posición la da `fen`: el
/// comando es apátrida y no exige que la sesión exista.
#[tauri::command]
pub fn legal_moves(game_id: String, fen: String) -> Result<Vec<String>, String> {
    let _ = game_id;
    core_legal_moves(&fen).map_err(|e| e.to_string())
}

/// Aplica `san` a la partida `game_id`.
///
/// Jugada ilegal → `Err`: el tablero rebota la pieza y la sesión no cambia.
#[tauri::command]
pub fn make_move(
    state: State<'_, GameState>,
    game_id: String,
    san: String,
) -> Result<MoveResult, String> {
    let mut sessions = bloquear_sesiones(&state);
    let session = sessions
        .get(&game_id)
        .ok_or_else(|| format!("partida no encontrada: {game_id}"))?
        .clone();
    // Se trabaja sobre una copia: si la jugada es ilegal, la sesión
    // guardada queda intacta.
    let (updated, result) = core_make_move(session, &san).map_err(|e| e.to_string())?;
    sessions.insert(game_id, updated);
    Ok(result)
}

/// Nombre del binario sidecar para `(sistema, arquitectura)`, según la
/// convención de Tauri (`stockfish-<triple>`, con `.exe` en Windows).
/// Función pura para pinchar los nombres en tests: en Android y otros
/// sistemas no hay sidecar (`None`, se cae en `spawn()`).
fn sidecar_name_for(os: &str, arch: &str) -> Option<&'static str> {
    match (os, arch) {
        ("linux", "x86_64") => Some("stockfish-x86_64-unknown-linux-gnu"),
        ("linux", "aarch64") => Some("stockfish-aarch64-unknown-linux-gnu"),
        ("windows", "x86_64") => Some("stockfish-x86_64-pc-windows-msvc.exe"),
        ("windows", "aarch64") => Some("stockfish-aarch64-pc-windows-msvc.exe"),
        ("macos", "aarch64") => Some("stockfish-aarch64-apple-darwin"),
        ("macos", "x86_64") => Some("stockfish-x86_64-apple-darwin"),
        _ => None,
    }
}

/// Nombre del sidecar para la plataforma de compilación.
fn sidecar_name() -> Option<&'static str> {
    sidecar_name_for(std::env::consts::OS, std::env::consts::ARCH)
}

/// Ruta del sidecar empaquetado (`resource_dir/binaries/...`), si existe.
///
/// En desarrollo no existe y se usa `StockfishEngine::spawn()` (rutas de
/// desarrollo y `PATH`). En Android no hay sidecar (ver
/// `tauri.android.conf.json`) y se cae en `spawn()`.
fn sidecar_path(app: &AppHandle) -> Option<PathBuf> {
    let name = sidecar_name()?;
    let path = app.path().resource_dir().ok()?.join("binaries").join(name);
    path.is_file().then_some(path)
}

/// Lanza Stockfish: sidecar empaquetado si existe, si no `spawn()`.
fn spawn_engine(sidecar: Option<PathBuf>) -> Result<StockfishEngine, EngineError> {
    match sidecar {
        Some(path) => StockfishEngine::spawn_from(path),
        None => StockfishEngine::spawn(),
    }
}

/// Evalúa `fen` a `depth` con `multipv` variantes.
///
/// El motor corre en un hilo de bloqueo (ver el contrato de bloqueo del
/// encabezado) y cada llamada usa un motor nuevo.
#[tauri::command]
pub async fn analyze_position(
    app: AppHandle,
    fen: String,
    depth: u8,
    multipv: u8,
) -> Result<EvalInfo, String> {
    if !valid_fen(&fen) {
        return Err(format!("FEN inválido: {fen}"));
    }
    if depth == 0 {
        return Err("la profundidad debe ser al menos 1".to_string());
    }
    if multipv == 0 {
        return Err("multipv debe ser al menos 1".to_string());
    }
    let sidecar = sidecar_path(&app);
    let analysis = tauri::async_runtime::spawn_blocking(move || {
        let mut engine = spawn_engine(sidecar)?;
        engine.analyze(&fen, depth, multipv)
    })
    .await
    .map_err(|e| format!("el análisis se interrumpió: {e}"))?;
    analysis.map_err(|e| e.to_string())
}

/// Mejor jugada para `fen` a profundidad 13, en coordenadas UCI.
///
/// `engine` es `"stockfish"`, el único motor por ahora (Maia 3 llega en
/// la Fase 2). Cualquier otro valor devuelve `Err`.
#[tauri::command]
pub async fn best_move(app: AppHandle, fen: String, engine: String) -> Result<String, String> {
    if engine != "stockfish" {
        return Err(format!(
            "motor desconocido: {engine} (solo 'stockfish' por ahora)"
        ));
    }
    if !valid_fen(&fen) {
        return Err(format!("FEN inválido: {fen}"));
    }
    let sidecar = sidecar_path(&app);
    let result = tauri::async_runtime::spawn_blocking(move || {
        let mut engine = spawn_engine(sidecar)?;
        engine.best_move(&fen)
    })
    .await
    .map_err(|e| format!("la búsqueda se interrumpió: {e}"))?;
    result.map_err(|e| e.to_string())
}

/// Importa la primera partida de un PGN y devuelve su resumen.
#[tauri::command]
pub fn import_pgn(pgn: String) -> Result<GameSummary, String> {
    core_import_pgn(&pgn).map_err(|e| e.to_string())
}

/// Clasifica una jugada con los 10 signos de Chess.com.
///
/// `eval_before_cp` y `eval_after_cp` van en la perspectiva del bando
/// que mueve (el `eval_after` es la evaluación negada de la posición
/// posterior); el mate se pasa como ±`MATE_CP` (ver `classify.rs`).
/// `is_sacrifice` lo decide el llamador (el panel, por material).
/// Función pura: solo valida y delega.
#[tauri::command]
pub fn classify_move(
    eval_before_cp: Option<i32>,
    eval_after_cp: Option<i32>,
    played: String,
    best: String,
    is_sacrifice: bool,
) -> Sign {
    core_classify_move(eval_before_cp, eval_after_cp, &played, &best, is_sacrifice)
}

/// Precisión media (0–100) de las jugadas analizadas, solo con
/// evaluaciones de Stockfish. Función pura: solo delega.
#[tauri::command]
pub fn accuracy(moves: Vec<AnalyzedMove>) -> f64 {
    core_accuracy(&moves)
}

/// Narración de Aurelio para una posición (Ruling P17, Task 11).
///
/// Texto por reglas en español, solo desde `fen`, `eval` y `sign`
/// (ver `coach.rs`): sin evaluación no se afirma ninguna ventaja.
/// Función pura: solo delega.
#[tauri::command]
pub fn narrate(fen: String, eval: EvalInfo, sign: Option<Sign>) -> String {
    core_narrate(&fen, &eval, sign)
}

/// Jugada del libro de Aurelio para `fen` (Ruling P17, Task 11).
///
/// `color` es `"white"` o `"black"`; cualquier otro valor devuelve
/// `None`. Fuera de la línea principal (QG blancas, Eslava negras)
/// devuelve `None`: nunca se inventa una jugada. Función pura: solo
/// delega.
#[tauri::command]
pub fn book_move(fen: String, color: String) -> Option<String> {
    let color = match color.as_str() {
        "white" => CoachColor::White,
        "black" => CoachColor::Black,
        _ => return None,
    };
    core_book_move(&fen, color)
}

/// Veredicto de las jugadas del usuario (`moves`, en orden) contra la
/// solución de un puzzle. Función pura: solo delega en `puzzles.rs`.
/// La solución lleva las jugadas del usuario en los índices pares y
/// las respuestas del rival en los impares; solo se verifican las del
/// usuario (ver `puzzles.rs`).
#[tauri::command]
pub fn check_solution(puzzle: Puzzle, moves: Vec<String>) -> PuzzleVerdict {
    core_check_solution(&puzzle, &moves)
}

/// Día `day` del plan (1..=84).
#[tauri::command]
pub fn get_plan_day(day: u8) -> Result<PlanDay, String> {
    core_plan_day(day).ok_or_else(|| format!("día fuera del plan: {day} (1-84)"))
}

/// Ruta de la base de datos: `<app_data_dir>/app.db` (Task 10).
///
/// En desarrollo es `~/.local/share/<app>/app.db` (Linux); en cada
/// plataforma, el directorio de datos de la app. `db.rs` recibe la
/// ruta explícita, así los tests Rust usan tempdirs.
fn db_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("no se pudo localizar el directorio de datos: {e}"))?;
    std::fs::create_dir_all(&dir)
        .map_err(|e| format!("no se pudo crear el directorio de datos: {e}"))?;
    Ok(dir.join("app.db"))
}

/// Guarda el progreso en SQLite (`db.rs`). La racha se recalcula desde
/// las fechas de finalización y el nivel desde el XP; el comando solo
/// valida y delega. Misma firma IPC que en la Task 4, salvo que ahora
/// devuelve `Result`: un fallo de la ruta o de la BD llega al frontend
/// como `Err` en vez de tragarse en silencio (I-1) — `PlanView` ya
/// muestra el error con Reintentar.
#[tauri::command]
pub fn save_progress(app: AppHandle, progress: Progress) -> Result<Progress, String> {
    let path = db_path(&app)?;
    core_save_progress(&path, &progress).map_err(|e| e.to_string())
}

/// Carga el progreso desde SQLite (`db.rs`); sin DB, el progreso por
/// defecto. Devuelve `Result`: un fallo de la ruta o una DB corrupta
/// llega al frontend como `Err` en vez de disfrazarse de progreso por
/// defecto (I-1) — `PlanView` y `Dashboard` ya muestran el error con
/// Reintentar.
#[tauri::command]
pub fn load_progress(app: AppHandle) -> Result<Progress, String> {
    let path = db_path(&app)?;
    core_load_progress(&path).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sidecar_name_cubre_los_seis_triples_tauri() {
        assert_eq!(
            sidecar_name_for("linux", "x86_64"),
            Some("stockfish-x86_64-unknown-linux-gnu")
        );
        assert_eq!(
            sidecar_name_for("linux", "aarch64"),
            Some("stockfish-aarch64-unknown-linux-gnu")
        );
        assert_eq!(
            sidecar_name_for("windows", "x86_64"),
            Some("stockfish-x86_64-pc-windows-msvc.exe")
        );
        assert_eq!(
            sidecar_name_for("windows", "aarch64"),
            Some("stockfish-aarch64-pc-windows-msvc.exe")
        );
        assert_eq!(
            sidecar_name_for("macos", "aarch64"),
            Some("stockfish-aarch64-apple-darwin")
        );
        assert_eq!(
            sidecar_name_for("macos", "x86_64"),
            Some("stockfish-x86_64-apple-darwin")
        );
    }

    #[test]
    fn sidecar_name_sin_sidecar_en_android_y_otros() {
        assert_eq!(sidecar_name_for("android", "aarch64"), None);
        assert_eq!(sidecar_name_for("linux", "riscv64"), None);
        assert_eq!(sidecar_name_for("freebsd", "x86_64"), None);
    }

    #[test]
    fn sidecar_name_usa_la_plataforma_de_compilacion() {
        assert_eq!(
            sidecar_name(),
            sidecar_name_for(std::env::consts::OS, std::env::consts::ARCH)
        );
    }
}
