//! Los 10 signos de Chess.com para una jugada, por pérdida en centipeones.
//!
//! Solo reglas puras: sin E/S ni llamadas al motor. La convención de
//! evaluación es crítica y la fija el llamador (el panel):
//!
//! * `eval_before_cp` y `eval_after_cp` están en la perspectiva del bando
//!   que mueve: `eval_before` es la evaluación de la posición antes de la
//!   jugada tal cual (le toca mover al que juega); `eval_after` es la
//!   evaluación NEGADA de la posición después de la jugada (le toca mover
//!   al rival). Si no se niega, todos los signos salen al revés.
//! * Un mate no tiene centipeones: el llamador lo convierte a ±`MATE_CP`
//!   (mate a favor del que mueve: +`MATE_CP` menos la distancia; mate en
//!   contra: −`MATE_CP` más la distancia). `None` significa «sin
//!   evaluación» y nunca se inventa una pérdida: sin datos, la mejor
//!   jugada es `Best` y el resto `Good`.
//!
//! Umbrales de pérdida (`perdida = antes − después`, en cp; positiva =
//! la jugada empeoró la posición):
//!
//! | Signo      | Condición                                                      |
//! |------------|----------------------------------------------------------------|
//! | Brilliant  | mejor jugada + sacrificio real + no empeora (`perdida <= 0`)   |
//! | Best       | es la mejor jugada (y no es Brilliant, Forced ni Book)        |
//! | Forced     | mejor jugada que aun así cede ≥ 100 cp (posición forzada)     |
//! | Book       | mejor jugada que mantiene la igualdad (`perdida == 0`,
//! |            |   ambos evals dentro de ±100 cp; aproximación sin libro)      |
//! | Excellent  | no es la mejor y `perdida <= 10`                              |
//! | Good       | `perdida <= 50`                                                |
//! | Inaccuracy | `perdida <= 100`                                               |
//! | Mistake    | `perdida <= 300`                                               |
//! | MissedWin  | había victoria clara (`antes >= 300`) y se escapó
//! |            |   (`despues <= 200`, `perdida >= 200`) sin quedar perdiendo   |
//! | Blunder    | `perdida > 300` (o quedar perdiendo tras una gran pérdida)    |
//!
//! `Book` lo devuelve `classify_move` para cualquier mejor jugada que
//! mantiene la igualdad, pero el panel lo restringe a la apertura
//! (primeros 12 plies) y fuera de ella lo muestra como `Best`: sin
//! libro de aperturas no se puede afirmar que una jugada tardía sea
//! teoría.
//!
//! Precedencia cuando la jugada no es la mejor: si la pérdida es grande
//! y la posición queda perdedora (`despues < -100`) es Blunder; si había
//! victoria clara y se escapó sin quedar perdiendo es MissedWin; si no,
//! Blunder por `perdida > 300`.
//!
//! Mate: una jugada que da mate nunca es Blunder (su `perdida` es muy
//! negativa); dejar escapar un mate en 1 es MissedWin (antes ≈ +`MATE_CP`);
//! recibir mate es Blunder (después ≈ −`MATE_CP`).

use serde::{Deserialize, Serialize};

/// Centipeones que representan un mate ya dado (distancia 0).
///
/// El llamador resta la distancia al mate (mate en N → `MATE_CP - N`).
/// El valor es mucho mayor que cualquier evaluación real, así que la
/// pérdida de una jugada que da mate es muy negativa (nunca un error) y
/// la de una jugada que recibe mate es muy positiva (siempre grave).
pub const MATE_CP: i32 = 100_000;

/// Signo de Chess.com para una jugada.
///
/// Se serializa exactamente al union TS de `src/api/tauri.ts`
/// (`'brilliant' | 'best' | ... | 'missed-win'`); el test
/// `sign_serializa_exactamente_al_union_ts` fija los strings.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Sign {
    /// La mejor jugada y un sacrificio real que no empeora la posición.
    Brilliant,
    /// La mejor jugada según el motor.
    Best,
    /// Casi la mejor (pérdida ≤ 10 cp).
    Excellent,
    /// Buena jugada (pérdida ≤ 50 cp).
    Good,
    /// Jugada de teoría: mejor jugada que mantiene la igualdad.
    /// El llamador (el panel) solo la muestra en la apertura
    /// (primeros 12 plies); fuera de ella la trata como `Best`.
    Book,
    /// La mejor jugada en una posición forzada (cede ≥ 100 cp aun así).
    Forced,
    /// Imprecisión (pérdida ≤ 100 cp).
    Inaccuracy,
    /// Error (pérdida ≤ 300 cp).
    Mistake,
    /// Error grave (pérdida > 300 cp).
    Blunder,
    /// Había una victoria clara y la jugada la dejó escapar.
    MissedWin,
}

/// Clasifica una jugada por la pérdida en centipeones.
///
/// `played` y `best` son SAN (la mejor jugada es la del motor para la
/// posición anterior). `is_sacrifice` lo decide el llamador: el material
/// del que mueve (P=100, C=A=300, T=500, D=900) es menor después de la
/// respuesta del rival que antes de su jugada, es decir, entregó una
/// pieza sin ganar material equivalente en esa jugada (sin análisis de
/// compensación). Sin respuesta (última jugada) el llamador pasa
/// `false`: en la propia jugada el material del que mueve nunca baja,
/// así que comparar solo antes/después de la jugada no detectaría
/// ningún sacrificio.
pub fn classify_move(
    eval_before_cp: Option<i32>,
    eval_after_cp: Option<i32>,
    played: &str,
    best: &str,
    is_sacrifice: bool,
) -> Sign {
    let (Some(antes), Some(despues)) = (eval_before_cp, eval_after_cp) else {
        // Sin evaluación no se inventa ninguna pérdida.
        return if played == best {
            Sign::Best
        } else {
            Sign::Good
        };
    };
    let perdida = antes - despues;
    if played == best {
        if is_sacrifice && perdida <= 0 {
            return Sign::Brilliant;
        }
        if perdida >= 100 {
            return Sign::Forced;
        }
        if perdida == 0 && antes.abs() <= 100 && despues.abs() <= 100 {
            return Sign::Book;
        }
        return Sign::Best;
    }
    if perdida > 300 && despues < -100 {
        return Sign::Blunder;
    }
    if antes >= 300 && despues <= 200 && perdida >= 200 {
        return Sign::MissedWin;
    }
    if perdida > 300 {
        return Sign::Blunder;
    }
    if perdida >= 100 {
        return Sign::Mistake;
    }
    if perdida >= 50 {
        return Sign::Inaccuracy;
    }
    if perdida >= 10 {
        return Sign::Good;
    }
    Sign::Excellent
}
