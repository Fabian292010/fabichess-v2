//! Precisión Stockfish «en la app»: media de la precisión por jugada.
//!
//! Solo la fórmula, sin E/S ni motor. La precisión sale únicamente de
//! las evaluaciones del motor: nada de números inventados.
//!
//! Precisión por jugada, a partir de la pérdida en centipeones
//! (`perdida = eval_antes − eval_despues`, en la perspectiva del bando
//! que mueve; la misma convención que `classify.rs`):
//!
//! ```text
//! perdida <= 0 → 100
//! en otro caso → 103.1668 · e^(−0.004354 · perdida) − 3.1669, entre 0 y 100
//! ```
//!
//! Es la curva exponencial estándar de las herramientas de análisis:
//! una jugada perfecta es 100, una pérdida de 10 cp ≈ 95.6, de 50 cp
//! ≈ 79.8, de 100 cp ≈ 63.6, de 300 cp ≈ 24.8 y de 900 cp ≈ 0. Una
//! jugada que da mate tiene pérdida muy negativa (el mate se convierte
//! a ±`MATE_CP` antes de llamar) y cuenta 100 para esa jugada.
//!
//! Las jugadas sin evaluación (`None` en alguno de los dos evals) no
//! entran en la media; si ninguna jugada tiene evaluación, la precisión
//! es 0.0 (definido, no inventado: no hay nada que medir).

use serde::{Deserialize, Serialize};

use crate::classify::Sign;

/// Una jugada ya analizada: SAN, signo y evals en la perspectiva del
/// bando que mueve (`None` cuando el motor reportó mate sin convertir
/// o no dio evaluación).
///
/// Espejo del tipo `AnalyzedMove` de `src/api/tauri.ts`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnalyzedMove {
    /// La jugada, en SAN.
    pub san: String,
    /// Signo asignado por `classify_move`.
    pub sign: Sign,
    /// Evaluación antes de la jugada (perspectiva del que mueve).
    pub eval_before_cp: Option<i32>,
    /// Evaluación después de la jugada (perspectiva del que mueve).
    pub eval_after_cp: Option<i32>,
}

/// Precisión media (0–100) de las jugadas con evaluación.
pub fn accuracy(moves: &[AnalyzedMove]) -> f64 {
    let mut suma = 0.0;
    let mut n = 0usize;
    for jugada in moves {
        let (Some(antes), Some(despues)) = (jugada.eval_before_cp, jugada.eval_after_cp)
        else {
            continue;
        };
        let perdida = antes - despues;
        let por_jugada = if perdida <= 0 {
            100.0
        } else {
            (103.1668 * (-0.004354 * perdida as f64).exp() - 3.1669).clamp(0.0, 100.0)
        };
        suma += por_jugada;
        n += 1;
    }
    if n == 0 {
        0.0
    } else {
        suma / n as f64
    }
}
