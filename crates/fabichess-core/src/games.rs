//! Sesión de partida: estado de una partida en curso.
//!
//! Una sesión es solo un FEN más el historial de jugadas en SAN. Toda la
//! legalidad la decide `chess.rs`; aquí solo se guarda el estado y se
//! construyen los tipos que el IPC devuelve. `commands.rs` delega en
//! estas funciones y guarda las sesiones en memoria (sin persistencia:
//! la DB es la Task 10).

use serde::Serialize;

use crate::chess::{apply_move, parse_pgn, Game};
use crate::error::ChessError;

/// FEN de la posición inicial.
pub const INITIAL_FEN: &str = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

/// Partida en curso: posición actual e historial de jugadas en SAN.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GameSession {
    fen: String,
    moves: Vec<String>,
}

impl GameSession {
    /// Posición actual, en FEN.
    pub fn fen(&self) -> &str {
        &self.fen
    }

    /// Jugadas realizadas, en SAN.
    pub fn moves(&self) -> &[String] {
        &self.moves
    }
}

/// Resultado de una jugada aplicada: la jugada y el FEN resultante.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MoveResult {
    /// FEN de la posición tras la jugada.
    pub fen: String,
    /// La jugada, en SAN.
    pub san: String,
}

/// Resumen de una partida importada desde PGN.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GameSummary {
    /// Jugadas de la línea principal, en SAN.
    pub moves: Vec<String>,
    /// Resultado (`"1-0"`, `"0-1"` o `"1/2-1/2"`), o `None` si es desconocido.
    pub result: Option<String>,
}

/// Crea una sesión nueva en la posición inicial.
pub fn new_game() -> GameSession {
    GameSession {
        fen: INITIAL_FEN.to_string(),
        moves: Vec::new(),
    }
}

/// Aplica `san` a la sesión y devuelve la sesión actualizada y el resultado.
///
/// Consume la sesión: si la jugada es ilegal, devuelve el error y la
/// sesión se descarta (el llamador conserva una copia si quiere seguir
/// jugando tras el error).
pub fn make_move(
    mut game: GameSession,
    san: &str,
) -> Result<(GameSession, MoveResult), ChessError> {
    let fen = apply_move(&game.fen, san)?;
    game.moves.push(san.to_string());
    game.fen = fen.clone();
    Ok((
        game,
        MoveResult {
            fen,
            san: san.to_string(),
        },
    ))
}

/// Importa la primera partida de un texto PGN y devuelve su resumen.
pub fn import_pgn(pgn: &str) -> Result<GameSummary, ChessError> {
    let game: Game = parse_pgn(pgn)?;
    Ok(GameSummary {
        moves: game.moves,
        result: game.result,
    })
}
