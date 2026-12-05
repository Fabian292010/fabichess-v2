use fabichess_core::chess::{apply_move, legal_moves, parse_pgn};
use fabichess_core::error::ChessError;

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
    assert_eq!(
        apply_move(fen, "e5").unwrap_err(),
        ChessError::IllegalMove("e5".to_string())
    );
}

#[test]
fn pgn_corto_se_parsea() {
    let game = parse_pgn("1. d4 d5 2. c4 e6 *").unwrap();
    assert_eq!(game.moves, vec!["d4", "d5", "c4", "e6"]);
    assert_eq!(game.result, None);
}

#[test]
fn pgn_con_resultado_lo_devuelve() {
    let game = parse_pgn("1. d4 d5 2. c4 e6 1-0").unwrap();
    assert_eq!(game.moves, vec!["d4", "d5", "c4", "e6"]);
    assert_eq!(game.result, Some("1-0".to_string()));
}

#[test]
fn pgn_sin_jugadas_da_error() {
    assert!(matches!(
        parse_pgn("[White \"A\"]\n[Black \"B\"]\n*").unwrap_err(),
        ChessError::InvalidPgn
    ));
    assert!(matches!(parse_pgn("").unwrap_err(), ChessError::InvalidPgn));
}
