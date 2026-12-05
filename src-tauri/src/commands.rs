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
use std::sync::Mutex;

use fabichess_core::accuracy::{accuracy as core_accuracy, AnalyzedMove};
use fabichess_core::chess::{legal_moves as core_legal_moves, valid_fen};
use fabichess_core::classify::{classify_move as core_classify_move, Sign};
use fabichess_core::engine::{EngineAdapter, EngineError, EvalInfo};
use fabichess_core::games::{
    import_pgn as core_import_pgn, make_move as core_make_move, new_game as core_new_game,
    GameSession, GameSummary, MoveResult,
};
use fabichess_core::plan::{plan_day as core_plan_day, PlanDay, Progress};
use fabichess_core::puzzles::{
    check_solution as core_check_solution, Puzzle, PuzzleVerdict,
};
use fabichess_core::stockfish::StockfishEngine;
use tauri::{AppHandle, Manager, State};

/// Estado compartido de la app: sesiones en curso y progreso.
///
/// PLACEHOLDER (Task 10): el progreso vive solo en memoria; la Task 10
/// lo persiste en SQLite (`db.rs`) y estos comandos delegarán en ella.
/// Las sesiones tampoco se persisten: al cerrar la app se pierden.
pub struct GameState {
    sessions: Mutex<HashMap<String, GameSession>>,
    progress: Mutex<Progress>,
    next_game_id: AtomicU64,
}

impl Default for GameState {
    fn default() -> Self {
        Self {
            sessions: Mutex::new(HashMap::new()),
            progress: Mutex::new(Progress::default()),
            next_game_id: AtomicU64::new(1),
        }
    }
}

/// Crea una partida nueva y devuelve su identificador de sesión.
#[tauri::command]
pub fn new_game(state: State<'_, GameState>) -> String {
    let id = state.next_game_id.fetch_add(1, Ordering::Relaxed);
    let game_id = format!("game-{id}");
    state
        .sessions
        .lock()
        .expect("sesiones bloqueadas")
        .insert(game_id.clone(), core_new_game());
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
    let mut sessions = state.sessions.lock().expect("sesiones bloqueadas");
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

/// Ruta del sidecar empaquetado (`resource_dir/binaries/...`), si existe.
///
/// En desarrollo no existe y se usa `StockfishEngine::spawn()` (rutas de
/// desarrollo y `PATH`). Solo se conoce el nombre del sidecar de
/// Linux x86_64; otras plataformas caen siempre en `spawn()`.
fn sidecar_path(app: &AppHandle) -> Option<PathBuf> {
    let name = if cfg!(all(target_os = "linux", target_arch = "x86_64")) {
        "stockfish-x86_64-unknown-linux-gnu"
    } else {
        return None;
    };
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

/// Guarda el progreso (en memoria hasta la Task 10, que lo persiste en SQLite).
#[tauri::command]
pub fn save_progress(state: State<'_, GameState>, progress: Progress) {
    *state.progress.lock().expect("progreso bloqueado") = progress;
}

/// Carga el progreso (en memoria hasta la Task 10).
#[tauri::command]
pub fn load_progress(state: State<'_, GameState>) -> Progress {
    state.progress.lock().expect("progreso bloqueado").clone()
}
