//! Plan de 84 días y progreso: tipos del contrato IPC (Task 4).
//!
//! PLACEHOLDER: el contenido real del plan (lecciones, ejercicios,
//! puzzles) y la persistencia en SQLite son la Task 10 (`db.rs` y el
//! currículo en `src/plan/curriculum.ts`). Hasta entonces, `plan_day`
//! devuelve la estructura con día y mes correctos y el contenido vacío,
//! y el progreso vive solo en memoria (lo guarda `commands.rs` en el
//! estado gestionado de Tauri). Nada de esto inventa contenido del plan:
//! lo que no existe todavía llega vacío, no con texto inventado.

use serde::{Deserialize, Serialize};

/// Número de días del plan (3 meses de 28 días).
pub const PLAN_DAYS: u8 = 84;

/// Un día del plan de entrenamiento.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlanDay {
    /// Día del plan (1..=84).
    pub day: u8,
    /// Mes del plan (1..=3).
    pub month: u8,
    /// Título del día.
    pub title: String,
    /// Lección del día (vacía hasta la Task 10).
    pub lesson: String,
    /// Ejercicios del día (vacíos hasta la Task 10).
    pub exercises: Vec<String>,
    /// IDs de los puzzles del día (vacíos hasta la Task 10).
    pub puzzle_ids: Vec<String>,
}

/// Progreso del usuario en el plan.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
    /// Día actual del plan.
    pub day: u8,
    /// Puntos de experiencia acumulados.
    pub xp: u32,
    /// Nivel (1 con 0 XP; sube cada 100 XP, lo define la Task 10).
    pub level: u8,
    /// Días seguidos entrenando.
    pub streak_days: u32,
    /// Días del plan completados.
    pub completed_days: Vec<u8>,
}

impl Default for Progress {
    fn default() -> Self {
        Self {
            day: 1,
            xp: 0,
            level: 1,
            streak_days: 0,
            completed_days: Vec::new(),
        }
    }
}

/// Día del plan, o `None` si `day` está fuera de 1..=84.
///
/// El mes se deriva del día (28 días por mes: 1-28 mes 1, 29-56 mes 2,
/// 57-84 mes 3). El contenido (lección, ejercicios, puzzles) llega vacío
/// hasta que la Task 10 lo rellene con el currículo real.
pub fn plan_day(day: u8) -> Option<PlanDay> {
    if !(1..=PLAN_DAYS).contains(&day) {
        return None;
    }
    Some(PlanDay {
        day,
        month: (day - 1) / 28 + 1,
        title: format!("Día {day}"),
        lesson: String::new(),
        exercises: Vec::new(),
        puzzle_ids: Vec::new(),
    })
}
