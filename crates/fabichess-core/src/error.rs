//! Errores tipados del dominio de ajedrez.
//!
//! Ninguna función del núcleo devuelve errores como strings sueltos:
//! todo fallo de reglas, FEN, SAN o PGN se expresa con `ChessError`.

use thiserror::Error;

/// Error del dominio de ajedrez.
#[derive(Debug, Error, PartialEq, Eq)]
pub enum ChessError {
    /// El FEN no se pudo interpretar como una posición válida.
    #[error("FEN inválido: {0}")]
    InvalidFen(String),

    /// La jugada en notación SAN no es legal en la posición dada.
    #[error("Jugada ilegal: {0}")]
    IllegalMove(String),

    /// El texto no es una jugada válida en notación SAN.
    #[error("SAN inválido: {0}")]
    InvalidSan(String),

    /// El texto no es un PGN válido o no contiene ninguna partida.
    #[error("PGN inválido")]
    InvalidPgn,

    /// El PGN es de otra variante (p. ej. Chess960) o empieza desde una
    /// posición personalizada: solo se analiza ajedrez estándar.
    #[error("variante no compatible: {0} (solo ajedrez estándar desde la posición inicial)")]
    UnsupportedVariant(String),
}
