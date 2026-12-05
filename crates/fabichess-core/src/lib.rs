//! Núcleo de FabiChess v2: reglas de ajedrez, motores, datos y coach.

pub mod accuracy;
pub mod chess;
pub mod classify;
pub mod coach;
pub mod db;
pub mod engine;
pub mod error;
pub mod games;
pub mod plan;
pub mod puzzles;
pub mod stockfish;

/// Versión del núcleo (misma que la del workspace).
pub fn version() -> &'static str {
    env!("CARGO_PKG_VERSION")
}
