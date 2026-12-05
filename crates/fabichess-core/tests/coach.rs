//! Tests del coach Aurelio (Task 11): narración por reglas y libro QG/Eslava.
//!
//! Los dos primeros tests son los del brief, verbatim. El resto pincha el
//! comportamiento real: el signo se explica con su motivo, la línea del
//! libro se verifica jugada a jugada contra el core (legalidad) y fuera
//! del libro no se inventa ninguna jugada.

use fabichess_core::chess::apply_move;
use fabichess_core::classify::Sign;
use fabichess_core::coach::{book_move, narrate, Color, START_FEN};
use fabichess_core::engine::EvalInfo;

#[test]
fn aurelio_explica_la_idea_del_gambito() {
    let text = narrate(
        "rnbqkbnr/pp1ppppp/8/2p5/2PP4/8/PP2PPPP/RNBQKBNR w KQkq c6 0 2",
        &EvalInfo::default(),
        None,
    );
    assert!(text.contains("Gambito de Dama"));
}

#[test]
fn el_libro_abre_con_d4() {
    assert_eq!(book_move(START_FEN, Color::White), Some("d4".to_string()));
}

#[test]
fn narrar_con_signo_brillante_menciona_el_motivo() {
    let eval = EvalInfo {
        score_cp: Some(900),
        mate_in: None,
        best_move: "h5f7".to_string(),
        pv: vec!["h5f7".to_string()],
    };
    let text = narrate(
        "r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 0 1",
        &eval,
        Some(Sign::Brilliant),
    );
    assert!(text.contains("Brillante"), "{text}");
    assert!(text.contains("sacrificio"), "{text}");
    assert!(text.contains("Qxf7"), "{text}");
}

#[test]
fn narrar_con_error_grave_aconseja_la_mejor_jugada() {
    let eval = EvalInfo {
        score_cp: Some(-150),
        mate_in: None,
        best_move: "d2d4".to_string(),
        pv: vec!["d2d4".to_string()],
    };
    let text = narrate(START_FEN, &eval, Some(Sign::Blunder));
    assert!(text.contains("Error grave"), "{text}");
    assert!(text.contains("d4"), "{text}");
}

#[test]
fn narrar_con_mate_menciona_el_mate_real() {
    let eval = EvalInfo {
        score_cp: None,
        mate_in: Some(2),
        best_move: String::new(),
        pv: vec![],
    };
    let text = narrate(START_FEN, &eval, None);
    assert!(text.contains("mate en 2"), "{text}");
}

#[test]
fn narrar_con_evaluacion_menciona_la_real() {
    let eval = EvalInfo {
        score_cp: Some(150),
        mate_in: None,
        best_move: String::new(),
        pv: vec![],
    };
    let text = narrate(START_FEN, &eval, None);
    assert!(text.contains("1.5"), "{text}");
}

#[test]
fn narrar_sin_eval_no_inventa_numeros() {
    let text = narrate(START_FEN, &EvalInfo::default(), None);
    assert!(!text.contains("centipeones"), "{text}");
    assert!(!text.contains("mate en"), "{text}");
    assert!(!text.contains("Stockfish eval"), "{text}");
}

#[test]
fn el_libro_sigue_la_linea_principal() {
    // Línea principal verificada jugada a jugada contra el core: cada
    // FEN se obtiene aplicando la jugada anterior con `apply_move`, así
    // que una jugada ilegal del libro haría fallar el test aquí mismo.
    let mut fen = START_FEN.to_string();
    // Blancas: d4, c4, Nf3 (Eslava). Negras: d5, c6, Nf6.
    let linea: [(Color, &str); 6] = [
        (Color::White, "d4"),
        (Color::Black, "d5"),
        (Color::White, "c4"),
        (Color::Black, "c6"),
        (Color::White, "Nf3"),
        (Color::Black, "Nf6"),
    ];
    for (i, (color, esperada)) in linea.iter().enumerate() {
        assert_eq!(
            book_move(&fen, *color),
            Some(esperada.to_string()),
            "ply {i} en {fen}"
        );
        fen = apply_move(&fen, esperada).expect("la jugada del libro es legal");
    }
}

#[test]
fn el_libro_tiene_la_variante_e6_con_nc3() {
    // Tras 1. d4 d5 2. c4 e6 (Gambito de Dama rehusado), el libro juega Nc3.
    let fen = apply_move(START_FEN, "d4").unwrap();
    let fen = apply_move(&fen, "d5").unwrap();
    let fen = apply_move(&fen, "c4").unwrap();
    let fen = apply_move(&fen, "e6").unwrap();
    assert_eq!(book_move(&fen, Color::White), Some("Nc3".to_string()));
}

#[test]
fn fuera_del_libro_no_hay_jugada() {
    // 1. e4 no está en el libro de Fabián: None, nunca una jugada inventada.
    let fen_e4 = apply_move(START_FEN, "e4").unwrap();
    assert_eq!(book_move(&fen_e4, Color::White), None);
    // Color que no corresponde al turno: None.
    assert_eq!(book_move(START_FEN, Color::Black), None);
    // FEN inválido: None, sin pánico.
    assert_eq!(book_move("esto no es un fen", Color::White), None);
}

#[test]
fn narrar_la_eslava_nombra_la_variante() {
    // Eslava real, caminada con el core: 1. d4 d5 2. c4 c6.
    let fen = apply_move(START_FEN, "d4").unwrap();
    let fen = apply_move(&fen, "d5").unwrap();
    let fen = apply_move(&fen, "c4").unwrap();
    let fen = apply_move(&fen, "c6").unwrap();
    let text = narrate(&fen, &EvalInfo::default(), None);
    assert!(text.contains("Eslava"), "{text}");
    assert!(text.contains("Gambito de Dama"), "{text}");
    // M2: las negras SÍ pueden tomar en c4 (Eslava aceptada); el texto
    // no debe afirmar lo contrario.
    assert!(!text.contains("no pueden tomar en c4"), "{text}");
    assert!(text.contains("Si toman en c4, recuperas el peón"), "{text}");
}

#[test]
fn narrar_final_con_peon_en_d4_da_consejo_de_final() {
    // M1: rey+peón contra rey, peón blanco en d4, sin peón en c2: no hay
    // c4 que seguir; es un final, no una apertura.
    let text = narrate("8/8/4k3/8/3P4/8/4K3/8 w - - 0 1", &EvalInfo::default(), None);
    assert!(text.contains("Es un final"), "{text}");
    assert!(!text.contains("seguir con c4"), "{text}");
}

#[test]
fn narrar_final_con_estructura_c4_d4_da_consejo_de_final() {
    // M1: estructura c4+d4 sin damas ni piezas: el final manda sobre la
    // apertura; no hay texto del Gambito.
    let text = narrate("8/8/4k3/8/2PP4/8/4K3/8 w - - 0 1", &EvalInfo::default(), None);
    assert!(text.contains("Es un final"), "{text}");
    assert!(!text.contains("Gambito de Dama"), "{text}");
}

#[test]
fn narrar_sin_damas_con_cinco_piezas_menores_no_es_final() {
    // M4: sin damas pero con 5 piezas menores (2 caballos y alfil negros,
    // alfil y caballo blancos) NO es final según `es_final` (≤4).
    let text = narrate(
        "4k3/8/2nnb3/8/3B1N2/8/4K3/8 w - - 0 1",
        &EvalInfo::default(),
        None,
    );
    assert!(!text.contains("Es un final"), "{text}");
    assert!(text.contains("Busca jugadas"), "{text}");
}

#[test]
fn narrar_sin_damas_con_cuatro_piezas_menores_si_es_final() {
    // Frontera de `es_final`: sin damas y 4 piezas menores sí es final.
    let text = narrate(
        "4k3/8/2nnb3/8/3B4/8/4K3/8 w - - 0 1",
        &EvalInfo::default(),
        None,
    );
    assert!(text.contains("Es un final"), "{text}");
}
