//! Sesión de partida del contrato IPC (Task 4, Ruling P1).
//!
//! Las funciones de sesión (`new_game`, `make_move`) viven en el core y
//! las prueban los tests de aquí; `commands.rs` solo delega en ellas.

use fabichess_core::engine::EvalInfo;
use fabichess_core::games::{import_pgn, make_move, new_game, INITIAL_FEN};
use fabichess_core::plan::{plan_day, Progress};

#[test]
fn make_move_ilegal_devuelve_err() {
    let game = new_game();
    assert!(make_move(game, "e5").is_err()); // blancas no pueden jugar e5 al inicio
}

#[test]
fn partida_nueva_empieza_en_posicion_inicial() {
    let game = new_game();
    assert_eq!(game.fen(), INITIAL_FEN);
    assert!(game.moves().is_empty());
}

#[test]
fn make_move_legal_actualiza_la_sesion() {
    let (game, result) = make_move(new_game(), "e4").unwrap();
    assert_eq!(result.san, "e4");
    assert_eq!(result.fen, game.fen());
    assert_eq!(game.moves(), ["e4"]);
    // Y ahora las negras sí pueden jugar e5.
    let (_, result) = make_move(game, "e5").unwrap();
    assert_eq!(result.san, "e5");
}

#[test]
fn import_pgn_valido_devuelve_resumen() {
    let summary = import_pgn("1. d4 d5 2. c4 e6 1-0").unwrap();
    assert_eq!(summary.moves, vec!["d4", "d5", "c4", "e6"]);
    assert_eq!(summary.result.as_deref(), Some("1-0"));
}

#[test]
fn import_pgn_vacio_da_error() {
    assert!(import_pgn("").is_err());
}

#[test]
fn plan_day_dentro_de_rango() {
    let day = plan_day(1).unwrap();
    assert_eq!(day.day, 1);
    assert_eq!(day.month, 1);
    assert_eq!(plan_day(28).unwrap().month, 1);
    assert_eq!(plan_day(29).unwrap().month, 2);
    assert_eq!(plan_day(84).unwrap().month, 3);
}

#[test]
fn plan_day_fuera_de_rango_da_none() {
    assert!(plan_day(0).is_none());
    assert!(plan_day(85).is_none());
}

#[test]
fn progreso_por_defecto_empieza_en_dia_1_nivel_1() {
    let progress = Progress::default();
    assert_eq!(progress.day, 1);
    assert_eq!(progress.xp, 0);
    assert_eq!(progress.level, 1);
    assert_eq!(progress.streak_days, 0);
    assert!(progress.completed_days.is_empty());
}

/// El JSON que emite Rust debe usar los mismos nombres de campo en
/// camelCase que los tipos espejo de `src/api/tauri.ts`.
#[test]
fn json_usa_camelcase_como_el_espejo_ts() {
    let info = EvalInfo {
        score_cp: Some(35),
        mate_in: None,
        best_move: "e2e4".to_string(),
        pv: vec!["e2e4".to_string()],
    };
    let json = serde_json::to_value(&info).unwrap();
    assert_eq!(json["scoreCp"], 35);
    assert!(json["mateIn"].is_null());
    assert_eq!(json["bestMove"], "e2e4");
    assert_eq!(json["pv"][0], "e2e4");

    let progress = Progress {
        day: 2,
        xp: 10,
        level: 1,
        streak_days: 3,
        completed_days: vec![1],
    };
    let json = serde_json::to_value(&progress).unwrap();
    assert_eq!(json["streakDays"], 3);
    assert_eq!(json["completedDays"], serde_json::json!([1]));

    let day = plan_day(5).unwrap();
    let json = serde_json::to_value(&day).unwrap();
    assert_eq!(json["puzzleIds"], serde_json::json!([]));

    let (_, result) = make_move(new_game(), "d4").unwrap();
    let json = serde_json::to_value(&result).unwrap();
    assert_eq!(json["san"], "d4");
    let fen = json["fen"].as_str().unwrap();
    assert!(fen.contains(" KQkq ") && fen != INITIAL_FEN);

    let summary = import_pgn("1. d4 d5 *").unwrap();
    let json = serde_json::to_value(&summary).unwrap();
    assert_eq!(json["moves"], serde_json::json!(["d4", "d5"]));
    assert!(json["result"].is_null());
}
