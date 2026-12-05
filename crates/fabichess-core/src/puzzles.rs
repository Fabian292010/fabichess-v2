//! Puzzles: tipo `Puzzle`, veredicto y `check_solution`.
//!
//! Funciones puras, sin E/S: la legalidad de las jugadas la decide
//! `chess.rs` y el jugador (`PuzzlePlayer`) solo pide aquí el veredicto.
//!
//! CONVENCIÓN DE LA SOLUCIÓN (fijada por esta tarea y documentada aquí):
//! `solution` es la secuencia SAN completa del puzzle. Las jugadas del
//! usuario van en los índices pares (0, 2, 4, …) y las respuestas del
//! rival en los impares (1, 3, 5, …). El jugador auto-juega la respuesta
//! tras cada jugada correcta del usuario; `check_solution` verifica
//! SOLO las jugadas del usuario contra los índices pares. Las jugadas
//! que el usuario ya hizo se pasan en `moves`, en orden, sin incluir
//! las respuestas del rival.
//!
//! JUGADA ALTERNATIVA CORRECTA (Review Focus 5): este módulo no puede
//! saber si una jugada legal distinta de la solución es también buena
//! (eso exigiría evaluar la posición con el motor). Por eso
//! `check_solution` devuelve `Failed` para cualquier jugada que no sea
//! la de la solución, y es el JUGADOR quien explica el fallo en la UI:
//! «esa jugada es legal, pero no es la del puzzle; la solución era …».
//! Una jugada legal nunca se cuenta como un fallo silencioso sin
//! mensaje.

use serde::{Deserialize, Serialize};

/// Un puzzle: posición inicial, solución y metadatos.
///
/// `rating` es un valor de dificultad elegido por el autor del puzzle
/// (semillas curadas o valor fijo documentado para los convertidos):
/// contenido, no una estadística medida. Nunca es un Elo estimado de
/// una partida (prohibido).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Puzzle {
    /// Identificador estable (`mate-trasera`, `convertido`, …).
    pub id: String,
    /// Posición inicial del puzzle, en FEN.
    pub fen: String,
    /// Secuencia SAN completa (ver la convención del encabezado).
    pub solution: Vec<String>,
    /// Temas (`táctica`, `sacrificio en f7`, `finales`, …).
    pub themes: Vec<String>,
    /// Dificultad elegida por el autor (ver el comentario del campo).
    pub rating: u16,
}

/// Veredicto de `check_solution` sobre las jugadas del usuario.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum PuzzleVerdict {
    /// Todas las jugadas del usuario de la solución, en orden.
    Solved,
    /// Alguna jugada del usuario no coincide con la solución.
    Failed,
    /// Las jugadas del usuario coinciden hasta ahora, pero faltan.
    InProgress,
}

/// Verifica las jugadas del usuario (`moves`, en orden) contra la
/// solución del puzzle (solo los índices pares, ver el encabezado).
///
/// `moves` acepta `&str` y `String` (`impl AsRef<str>`): el test del
/// plan pasa literales (`&["Nxe5"]`) y el comando Tauri pasa `String`.
///
/// - `moves` vacío → `InProgress` (aún no se ha jugado nada).
/// - Alguna jugada distinta de la solución → `Failed`.
/// - Todas las jugadas del usuario de la solución → `Solved`.
/// - Más jugadas que las de la solución → `Failed`.
/// - Solución vacía → `Failed`: un puzzle sin solución no se puede
///   resolver; sin esta guardia, `check_solution(&p, &[])` daba
///   `Solved` por construcción (M-7).
pub fn check_solution<S: AsRef<str>>(puzzle: &Puzzle, moves: &[S]) -> PuzzleVerdict {
    if puzzle.solution.is_empty() {
        return PuzzleVerdict::Failed;
    }
    let esperadas = puzzle.solution.len().div_ceil(2);
    if moves.len() > esperadas {
        return PuzzleVerdict::Failed;
    }
    for (i, jugada) in moves.iter().enumerate() {
        if jugada.as_ref() != puzzle.solution[2 * i].as_str() {
            return PuzzleVerdict::Failed;
        }
    }
    if moves.len() == esperadas {
        PuzzleVerdict::Solved
    } else {
        PuzzleVerdict::InProgress
    }
}
