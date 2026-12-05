//! Costura del motor de análisis: trait `EngineAdapter` y tipos de evaluación.
//!
//! El núcleo no conoce Stockfish: cualquier motor que implemente el trait
//! sirve. Eso deja abierta la puerta al fallback de iOS/Android, donde el
//! sidecar no puede arrancar (ver `tauri.conf.json` y el informe de la tarea).

use serde::{Deserialize, Serialize};
use thiserror::Error;

/// Profundidad de análisis por defecto (la del plan: 13).
pub const DEFAULT_DEPTH: u8 = 13;

/// Error tipado del motor de análisis.
#[derive(Debug, Error)]
pub enum EngineError {
    /// El binario del motor no se pudo lanzar en la ruta indicada.
    #[error("no se pudo lanzar el motor en {path}")]
    SpawnFailed {
        /// Ruta que se intentó lanzar.
        path: String,
        /// Causa del sistema operativo.
        #[source]
        source: std::io::Error,
    },

    /// El motor no completó el handshake UCI (`uciok` / `readyok`).
    #[error("el motor no completó el handshake UCI")]
    HandshakeFailed,

    /// El motor arrancó pero no entregó sus canales de entrada/salida.
    #[error("el motor no entregó sus canales de entrada/salida")]
    SinCanales,

    /// El motor no devolvió ninguna jugada (p. ej. posición de mate o tablas).
    #[error("el motor no devolvió jugada")]
    NoBestMove,

    /// El FEN no es una posición válida.
    #[error("FEN inválido: {0}")]
    InvalidFen(String),

    /// El motor respondió algo fuera del protocolo UCI esperado.
    #[error("protocolo UCI inesperado: {0}")]
    Protocol(String),

    /// Error de E/S hablando con el motor.
    #[error("error de E/S con el motor: {0}")]
    Io(#[from] std::io::Error),
}

/// Evaluación de una posición según el motor.
///
/// Se serializa a JSON con los campos en camelCase (`scoreCp`, `mateIn`,
/// `bestMove`, `pv`) para que el espejo TS de `src/api/tauri.ts` coincida.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EvalInfo {
    /// Ventaja en centipeones desde el punto de vista del bando que mueve.
    /// `None` cuando la evaluación es un mate.
    pub score_cp: Option<i32>,
    /// Mate en N jugadas para el bando que mueve (`Some(1)` = mate en 1).
    /// Negativo si el bando que mueve recibe el mate. `None` si no hay mate.
    pub mate_in: Option<i32>,
    /// Mejor jugada en coordenadas UCI (p. ej. `"f7g7"`).
    pub best_move: String,
    /// Variante principal en coordenadas UCI.
    pub pv: Vec<String>,
}

/// Adaptador de un motor de análisis.
///
/// `analyze` es la operación general; `best_move` es un atajo a profundidad
/// [`DEFAULT_DEPTH`] con una sola variante.
pub trait EngineAdapter {
    /// Evalúa `fen` a `depth` con `multipv` variantes y devuelve la mejor.
    ///
    /// Limitación: solo se conserva la información de `multipv=1`.
    /// Las líneas `info` de otras variantes se descartan y `EvalInfo`
    /// no tiene campo para líneas extra, así que un llamador con
    /// `multipv > 1` recibe los datos de la primera variante sin
    /// señal de que pidió más. MultiPV necesita un cambio de forma
    /// de `EvalInfo` (trampa para el Lab de la Fase 2, Task 20).
    fn analyze(&mut self, fen: &str, depth: u8, multipv: u8) -> Result<EvalInfo, EngineError>;

    /// Mejor jugada para `fen` a profundidad [`DEFAULT_DEPTH`].
    fn best_move(&mut self, fen: &str) -> Result<String, EngineError>;

    /// Detiene el motor y libera el proceso hijo.
    fn stop(&mut self);
}
