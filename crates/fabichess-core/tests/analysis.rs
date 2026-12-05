//! Análisis de partidas: signos (`classify.rs`) y precisión (`accuracy.rs`).
//!
//! Los dos tests del brief van verbatim; el resto fija los umbrales, el
//! manejo de mate y la fórmula de precisión.

use fabichess_core::accuracy::{accuracy, AnalyzedMove};
use fabichess_core::classify::{classify_move, Sign, MATE_CP};
use fabichess_core::games::import_pgn;

fn jugada(antes: Option<i32>, despues: Option<i32>) -> AnalyzedMove {
    AnalyzedMove {
        san: "Nf3".to_string(),
        sign: Sign::Best,
        eval_before_cp: antes,
        eval_after_cp: despues,
    }
}

// --- Tests del brief (verbatim) ---

#[test]
fn brillante_exige_mejor_y_sacrificio() {
    assert_eq!(
        classify_move(Some(0), Some(300), "Bxh7+", "Bxh7+", true),
        Sign::Brilliant
    );
    assert_ne!(
        classify_move(Some(0), Some(300), "Bxh7+", "Bxh7+", false),
        Sign::Brilliant
    );
}

#[test]
fn error_grave_por_perder_dama() {
    assert_eq!(
        classify_move(Some(0), Some(-900), "Qa5", "Nf3", false),
        Sign::Blunder
    );
}

// --- Umbrales de pérdida (perspectiva del bando que mueve) ---

#[test]
fn mejor_jugada_sin_sacrificio_es_best() {
    assert_eq!(
        classify_move(Some(0), Some(300), "Bxh7+", "Bxh7+", false),
        Sign::Best
    );
}

#[test]
fn casi_la_mejor_es_excellent_y_perdida_pequena_es_good() {
    // Pérdida de 5 cp sin ser la mejor: excelente.
    assert_eq!(
        classify_move(Some(100), Some(95), "Nf3", "d4", false),
        Sign::Excellent
    );
    // Pérdida de 30 cp: buena.
    assert_eq!(
        classify_move(Some(100), Some(70), "Nf3", "d4", false),
        Sign::Good
    );
}

#[test]
fn umbrales_de_imprecision_error_y_error_grave() {
    // Pérdida de 70 cp: imprecisión.
    assert_eq!(
        classify_move(Some(100), Some(30), "Nf3", "d4", false),
        Sign::Inaccuracy
    );
    // Pérdida de 200 cp: error.
    assert_eq!(
        classify_move(Some(100), Some(-100), "Nf3", "d4", false),
        Sign::Mistake
    );
    // Pérdida de 400 cp a posición perdedora: error grave.
    assert_eq!(
        classify_move(Some(100), Some(-300), "Nf3", "d4", false),
        Sign::Blunder
    );
}

#[test]
fn victoria_que_se_escapa_es_missed_win_no_blunder() {
    // De +9 a +0.5: la victoria se escapó, pero no se pierde la partida.
    assert_eq!(
        classify_move(Some(900), Some(50), "Qa5", "Qxf7#", false),
        Sign::MissedWin
    );
}

#[test]
fn mejor_jugada_que_aun_asi_cede_es_forzada() {
    // La mejor jugada cede 150 cp: la posición obligaba a conceder.
    assert_eq!(
        classify_move(Some(0), Some(-150), "Rxd5", "Rxd5", false),
        Sign::Forced
    );
}

#[test]
fn mejor_jugada_que_mantiene_la_igualdad_es_teoria() {
    assert_eq!(
        classify_move(Some(10), Some(10), "Nf3", "Nf3", false),
        Sign::Book
    );
}

#[test]
fn sin_evaluacion_no_se_inventa_perdida() {
    assert_eq!(
        classify_move(None, None, "Nf3", "Nf3", false),
        Sign::Best
    );
    assert_eq!(
        classify_move(None, None, "a3", "Nf3", false),
        Sign::Good
    );
}

// --- Mate (el llamador convierte el mate a ±MATE_CP) ---

#[test]
fn jugada_que_da_mate_nunca_es_error_grave() {
    assert_eq!(
        classify_move(Some(500), Some(MATE_CP), "Qxf7#", "Qxf7#", false),
        Sign::Best
    );
}

#[test]
fn mate_en_1_que_se_escapa_es_missed_win() {
    // Mate en 1 (MATE_CP - 1) que se deja pasar por +2: victoria escapada.
    assert_eq!(
        classify_move(Some(MATE_CP - 1), Some(200), "Qa5", "Qxf7#", false),
        Sign::MissedWin
    );
}

#[test]
fn recibir_mate_es_error_grave() {
    assert_eq!(
        classify_move(Some(0), Some(-MATE_CP), "Qa5", "Qxf7#", false),
        Sign::Blunder
    );
}

// --- Serialización exacta del enum (contrato IPC con el TS) ---

#[test]
fn sign_serializa_exactamente_al_union_ts() {
    let pares = [
        (Sign::Brilliant, "brilliant"),
        (Sign::Best, "best"),
        (Sign::Excellent, "excellent"),
        (Sign::Good, "good"),
        (Sign::Book, "book"),
        (Sign::Forced, "forced"),
        (Sign::Inaccuracy, "inaccuracy"),
        (Sign::Mistake, "mistake"),
        (Sign::Blunder, "blunder"),
        (Sign::MissedWin, "missed-win"),
    ];
    for (signo, texto) in pares {
        assert_eq!(serde_json::to_string(&signo).unwrap(), format!("\"{texto}\""));
        assert_eq!(
            serde_json::from_str::<Sign>(&format!("\"{texto}\"")).unwrap(),
            signo
        );
    }
}

// --- Precisión ---

#[test]
fn precision_sin_perdida_es_100_y_vacia_es_0() {
    assert_eq!(accuracy(&[jugada(Some(0), Some(0))]), 100.0);
    assert_eq!(accuracy(&[]), 0.0);
}

#[test]
fn precision_promedia_las_jugadas() {
    // Una jugada perfecta (100) y un error grave de 900 cp (~0).
    let movimientos = [jugada(Some(0), Some(0)), jugada(Some(0), Some(-900))];
    assert!((accuracy(&movimientos) - 50.0).abs() < 0.01);
}

#[test]
fn precision_jugada_que_da_mate_es_100() {
    assert_eq!(accuracy(&[jugada(Some(500), Some(MATE_CP))]), 100.0);
}

#[test]
fn precision_ignora_jugadas_sin_evaluacion() {
    let movimientos = [jugada(None, None), jugada(Some(0), Some(0))];
    assert_eq!(accuracy(&movimientos), 100.0);
    assert_eq!(accuracy(&[jugada(None, None)]), 0.0);
}

// --- Validación del PGN (Review Focus 1) ---

#[test]
fn pgn_chess960_se_rechaza() {
    let err = import_pgn("[Variant \"Chess960\"]\n\n1. e4 e5 *").unwrap_err();
    assert!(err.to_string().contains("variante"), "{err}");
}

#[test]
fn pgn_con_fen_se_rechaza() {
    let err = import_pgn(
        "[FEN \"rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1\"]\n\n1. e5 *",
    )
    .unwrap_err();
    assert!(err.to_string().contains("variante"), "{err}");
}

#[test]
fn pgn_con_jugada_ilegal_se_rechaza() {
    assert!(import_pgn("1. e5 e6 *").is_err());
}
