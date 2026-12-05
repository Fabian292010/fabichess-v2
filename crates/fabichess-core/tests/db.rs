//! Persistencia del plan en SQLite y reglas de XP/racha/nivel (Task 10).
//!
//! `db.rs` es el único módulo que toca SQLite; `plan.rs` guarda el
//! currículo y las reglas puras. La migración nunca escribe sobre el
//! original: copia a `app.db.v2` y migra la copia.

use fabichess_core::db::{
    completion_dates, load_progress, migrate_copy, record_completion, save_progress,
};
use fabichess_core::plan::{
    civil_from_days, complete_day, level_for_xp, parse_iso_date, plan_day, streak_days, today_iso,
    Progress, PLAN_DAYS, XP_PER_DAY,
};

/// IDs de puzzles semilla reales (Task 9, `src/puzzles/data.ts`): los
/// únicos que el currículo puede referenciar. Nunca se inventa un id.
const SEED_IDS: [&str; 8] = [
    "mate-trasera",
    "mate-dama",
    "mate-asfixiado",
    "sac-f7",
    "horquilla",
    "clavada",
    "final-peon",
    "mate-torre-2",
];

/// Fecha `YYYY-MM-DD` a `dias` días de hoy (negativo = pasado).
/// Las pruebas de racha ancladas a hoy no pueden usar fechas fijas:
/// quedarían obsoletas al pasar los días.
fn fecha_hace(dias: i64) -> String {
    let hoy = parse_iso_date(&today_iso()).unwrap();
    let (anno, mes, dia) = civil_from_days(hoy + dias);
    format!("{anno:04}-{mes:02}-{dia:02}")
}

#[test]
fn migracion_copia_sin_tocar_el_original() {
    let dir = tempfile::tempdir().unwrap();
    let orig = dir.path().join("app.db");
    std::fs::write(&orig, b"original").unwrap();
    migrate_copy(&orig).unwrap();
    assert_eq!(std::fs::read(&orig).unwrap(), b"original");
    assert!(dir.path().join("app.db.v2").exists());
}

#[test]
fn xp_sube_de_nivel() {
    assert_eq!(level_for_xp(0), 1);
    assert_eq!(level_for_xp(100), 2);
}

#[test]
fn plan_completo_84_dias_con_contenido() {
    assert_eq!(PLAN_DAYS, 84);
    for day in 1..=PLAN_DAYS {
        let plan = plan_day(day).unwrap_or_else(|| panic!("falta el día {day}"));
        assert_eq!(plan.month, (day - 1) / 28 + 1, "mes del día {day}");
        assert!(!plan.title.is_empty(), "título vacío el día {day}");
        assert_ne!(plan.title, format!("Día {day}"), "título genérico el día {day}");
        assert!(!plan.lesson.trim().is_empty(), "lección vacía el día {day}");
        assert!(!plan.exercises.is_empty(), "sin ejercicios el día {day}");
        for ejercicio in &plan.exercises {
            assert!(!ejercicio.trim().is_empty(), "ejercicio vacío el día {day}");
        }
        for id in &plan.puzzle_ids {
            assert!(
                SEED_IDS.contains(&id.as_str()),
                "puzzle inventado {id} el día {day}"
            );
        }
    }
    assert!(plan_day(0).is_none());
    assert!(plan_day(85).is_none());
}

#[test]
fn completar_dia_suma_xp_y_avanza() {
    assert_eq!(XP_PER_DAY, 10);
    let progreso = complete_day(&Progress::default(), 1);
    assert_eq!(progreso.day, 2);
    assert_eq!(progreso.xp, XP_PER_DAY);
    assert_eq!(progreso.level, level_for_xp(XP_PER_DAY));
    assert_eq!(progreso.completed_days, vec![1]);
    // Completar el mismo día dos veces no duplica XP ni días.
    let repetido = complete_day(&progreso, 1);
    assert_eq!(repetido, progreso);
    // Completar el día 84 no avanza más allá del plan.
    let mut casi = Progress::default();
    casi.day = 84;
    let fin = complete_day(&casi, 84);
    assert_eq!(fin.day, 84);
    assert_eq!(fin.completed_days, vec![84]);
}

#[test]
fn racha_cuenta_dias_seguidos_del_calendario() {
    let fechas = |dias: &[&str]| dias.iter().map(|d| d.to_string()).collect::<Vec<_>>();
    // «Hoy» es la última fecha del tramo: la racha cuenta hasta hoy.
    assert_eq!(streak_days(&fechas(&[]), "2026-12-01"), 0);
    assert_eq!(streak_days(&fechas(&["2026-12-01"]), "2026-12-01"), 1);
    assert_eq!(
        streak_days(
            &fechas(&["2026-12-01", "2026-12-02", "2026-12-03"]),
            "2026-12-03"
        ),
        3
    );
    // Un hueco rompe la racha: solo cuenta el tramo final seguido.
    assert_eq!(
        streak_days(&fechas(&["2026-12-01", "2026-12-03"]), "2026-12-03"),
        1
    );
    assert_eq!(
        streak_days(
            &fechas(&["2026-12-01", "2026-12-02", "2026-12-04"]),
            "2026-12-04"
        ),
        1
    );
    // El orden de entrada y los duplicados no afectan.
    assert_eq!(
        streak_days(
            &fechas(&["2026-12-03", "2026-12-01", "2026-12-02", "2026-12-02"]),
            "2026-12-03"
        ),
        3
    );
    // Cruce de mes y de año.
    assert_eq!(
        streak_days(&fechas(&["2026-11-30", "2026-12-01"]), "2026-12-01"),
        2
    );
    assert_eq!(
        streak_days(&fechas(&["2026-12-31", "2027-01-01"]), "2027-01-01"),
        2
    );
    // Si hoy aún no se entrenó pero ayer sí, la racha sigue viva.
    assert_eq!(streak_days(&fechas(&["2026-12-01"]), "2026-12-02"), 1);
    assert_eq!(
        streak_days(
            &fechas(&["2026-12-01", "2026-12-02", "2026-12-03"]),
            "2026-12-04"
        ),
        3
    );
}

#[test]
fn racha_se_ancla_a_hoy_ultima_fecha_en_el_pasado() {
    let fechas = |dias: &[&str]| dias.iter().map(|d| d.to_string()).collect::<Vec<_>>();
    // Lunes–miércoles: 30 nov, 1 y 2 dic 2026.
    let semana = fechas(&["2026-11-30", "2026-12-01", "2026-12-02"]);
    // Hoy jueves: el tramo lunes–miércoles sigue vigente → racha 3.
    assert_eq!(streak_days(&semana, "2026-12-03"), 3);
    // Hoy viernes: el jueves no se entrenó, la racha ya se rompió → 0.
    assert_eq!(streak_days(&semana, "2026-12-04"), 0);
    // Hoy sábado: dos días sin entrenar → racha 0.
    assert_eq!(streak_days(&semana, "2026-12-05"), 0);
    // Hoy domingo: la última fecha (miércoles) quedó atrás → racha 0.
    assert_eq!(streak_days(&semana, "2026-12-06"), 0);
}

#[test]
fn fecha_imposible_se_rechaza() {
    assert!(parse_iso_date("2026-02-31").is_none());
    assert!(parse_iso_date("2026-02-30").is_none());
    assert!(parse_iso_date("2026-04-31").is_none());
    assert!(parse_iso_date("2026-02-29").is_none()); // 2026 no es bisiesto
    assert!(parse_iso_date("2024-02-29").is_some()); // 2024 sí es bisiesto
    assert!(parse_iso_date("2026-12-05").is_some());
    // `record_completion` también rechaza la fecha imposible: no guarda nada.
    let dir = tempfile::tempdir().unwrap();
    let ruta = dir.path().join("app.db");
    assert!(record_completion(&ruta, 1, "2026-02-31").is_err());
    assert!(completion_dates(&ruta).unwrap().is_empty());
}

#[test]
fn save_progress_rechaza_dias_fuera_del_plan() {
    // I-1: `day` fuera de 1..=84 y cualquier entrada de
    // `completed_days` fuera de 1..=84 se rechazan con error, en vez
    // de guardarse y corromper el progreso.
    let dir = tempfile::tempdir().unwrap();
    let ruta = dir.path().join("app.db");
    let progreso = Progress {
        day: 0,
        ..Progress::default()
    };
    assert!(save_progress(&ruta, &progreso).is_err());
    let progreso2 = Progress {
        day: 1,
        completed_days: vec![200],
        ..Progress::default()
    };
    assert!(save_progress(&ruta, &progreso2).is_err());
    // Nada se guardó: la carga sigue devolviendo el progreso por defecto.
    assert_eq!(load_progress(&ruta).unwrap(), Progress::default());
}

#[test]
fn progreso_se_guarda_y_se_carga() {
    let dir = tempfile::tempdir().unwrap();
    let ruta = dir.path().join("app.db");
    let mut progreso = Progress::default();
    progreso.day = 3;
    progreso.xp = 20;
    progreso.completed_days = vec![1, 2];
    let guardado = save_progress(&ruta, &progreso).unwrap();
    assert_eq!(guardado.day, 3);
    assert_eq!(guardado.xp, 20);
    assert_eq!(guardado.level, level_for_xp(20));
    assert_eq!(guardado.completed_days, vec![1, 2]);
    // Los dos días se registraron hoy: misma fecha, racha 1.
    assert_eq!(guardado.streak_days, 1);
    assert_eq!(load_progress(&ruta).unwrap(), guardado);
    // Sin DB, cargar devuelve el progreso por defecto.
    let vacia = dir.path().join("nueva.db");
    assert_eq!(load_progress(&vacia).unwrap(), Progress::default());
}

#[test]
fn racha_se_recalcula_desde_fechas_registradas() {
    // Fechas relativas a hoy: `save_progress` ancla la racha a hoy
    // (I-1), así que unas fechas fijas de diciembre quedarían en el
    // pasado y darían racha 0 al pasar los días.
    let dir = tempfile::tempdir().unwrap();
    let ruta = dir.path().join("app.db");
    record_completion(&ruta, 1, &fecha_hace(-2)).unwrap();
    record_completion(&ruta, 2, &fecha_hace(-1)).unwrap();
    record_completion(&ruta, 3, &fecha_hace(0)).unwrap();
    assert_eq!(
        completion_dates(&ruta).unwrap(),
        vec![fecha_hace(-2), fecha_hace(-1), fecha_hace(0)]
    );
    let mut progreso = Progress::default();
    progreso.day = 4;
    progreso.xp = 30;
    progreso.completed_days = vec![1, 2, 3];
    let guardado = save_progress(&ruta, &progreso).unwrap();
    assert_eq!(guardado.streak_days, 3);
    // Un hueco en el calendario rompe la racha aunque los días del
    // plan sean seguidos: día 1 hace dos días, día 2 hoy.
    let ruta2 = dir.path().join("app2.db");
    record_completion(&ruta2, 1, &fecha_hace(-2)).unwrap();
    record_completion(&ruta2, 2, &fecha_hace(0)).unwrap();
    let mut progreso2 = Progress::default();
    progreso2.day = 3;
    progreso2.xp = 20;
    progreso2.completed_days = vec![1, 2];
    assert_eq!(save_progress(&ruta2, &progreso2).unwrap().streak_days, 1);
}

#[test]
fn migracion_de_db_real_conserva_el_progreso() {
    let dir = tempfile::tempdir().unwrap();
    let orig = dir.path().join("app.db");
    let mut progreso = Progress::default();
    progreso.day = 2;
    progreso.xp = 10;
    progreso.completed_days = vec![1];
    save_progress(&orig, &progreso).unwrap();
    let copia = migrate_copy(&orig).unwrap();
    assert_eq!(copia, dir.path().join("app.db.v2"));
    assert_eq!(load_progress(&copia).unwrap().xp, 10);
    // El original sigue intacto y usable.
    assert_eq!(load_progress(&orig).unwrap().xp, 10);
}
