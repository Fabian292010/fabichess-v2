//! SQLite local: progreso, días completados y partidas (Task 10).
//!
//! Este es el ÚNICO módulo que toca SQLite: todo lo demás habla con
//! `db.rs`, nunca con SQL directo. Esquema (versión 1):
//!
//! - `meta(key, value)`: metadatos (p. ej. la versión del esquema).
//! - `progress(id = 1, day, xp, level, streak_days, completed_days)`:
//!   una sola fila con el progreso. `completed_days` es una lista de
//!   días separada por comas (`"1,2,3"`).
//! - `plan_days(day, completed_date)`: una fila por día completado,
//!   con la FECHA de finalización (`YYYY-MM-DD`). La racha es de
//!   calendario: se recalcula desde estas fechas con `streak_days`
//!   (`plan.rs`), nunca se guarda como un contador que se incrementa
//!   a ciegas. Un hueco en el calendario rompe la racha.
//! - `games(id, pgn, result, created_at)`: partidas guardadas. En la
//!   Fase 1 se crea vacía: ningún comando guarda partidas todavía; las
//!   estadísticas de partidas llegan en tareas posteriores.
//!
//! Migración: `migrate_copy` copia `app.db` a `app.db.v2` y migra la
//! COPIA; el original jamás se toca. En la Fase 1 solo existe el
//! esquema v1 (v2 es una reconstrucción y no hay ninguna DB anterior
//! que migrar), así que la migración NO se dispara automáticamente:
//! `open` crea el esquema v1 directamente. Cuando llegue un esquema
//! v2, el disparo será: al arrancar, si `user_version < 2`, llamar a
//! `migrate_copy` y seguir con `app.db.v2`.

use std::fs;
use std::path::{Path, PathBuf};

use rusqlite::{params, Connection};

use crate::plan::{level_for_xp, parse_iso_date, streak_days, today_iso, Progress, PLAN_DAYS};

/// Versión del esquema que crea este módulo.
pub const SCHEMA_VERSION: i64 = 1;

const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS progress (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    day INTEGER NOT NULL,
    xp INTEGER NOT NULL,
    level INTEGER NOT NULL,
    streak_days INTEGER NOT NULL,
    completed_days TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS plan_days (
    day INTEGER PRIMARY KEY,
    completed_date TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS games (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    pgn TEXT NOT NULL,
    result TEXT,
    created_at TEXT NOT NULL
);
";

/// Error de la capa de datos (SQLite o archivo).
#[derive(Debug, thiserror::Error)]
pub enum DbError {
    /// Fallo de SQLite.
    #[error("error de SQLite: {0}")]
    Sqlite(#[from] rusqlite::Error),
    /// Fallo de archivo (copia, borrado, directorios).
    #[error("error de archivo: {0}")]
    Io(#[from] std::io::Error),
    /// Fecha de finalización inválida (`YYYY-MM-DD`).
    #[error("fecha inválida: {0} (se esperaba YYYY-MM-DD)")]
    FechaInvalida(String),
    /// Día del plan fuera de 1..=84.
    #[error("día fuera del plan: {0} (1-84)")]
    DiaInvalido(u8),
}

/// Resultado de la capa de datos.
pub type DbResult<T> = Result<T, DbError>;

/// Ruta de la copia migrada: `app.db` → `app.db.v2`.
pub fn v2_path(db_path: &Path) -> PathBuf {
    let mut nombre = db_path.as_os_str().to_owned();
    nombre.push(".v2");
    PathBuf::from(nombre)
}

fn apply_schema(conn: &Connection) -> DbResult<()> {
    conn.execute_batch(SCHEMA)?;
    conn.pragma_update(None, "user_version", SCHEMA_VERSION)?;
    Ok(())
}

/// Abre (o crea) la DB en `db_path` con el esquema v1.
pub fn open(db_path: &Path) -> DbResult<Connection> {
    if let Some(padre) = db_path.parent() {
        if !padre.as_os_str().is_empty() {
            fs::create_dir_all(padre)?;
        }
    }
    let conn = Connection::open(db_path)?;
    apply_schema(&conn)?;
    Ok(conn)
}

fn progreso_desde_fila(day: i64, xp: i64, level: i64, streak: i64, dias: &str) -> Progress {
    let completed_days = dias
        .split(',')
        .filter(|s| !s.is_empty())
        .filter_map(|s| s.parse::<u8>().ok())
        .collect();
    Progress {
        day: day as u8,
        xp: xp as u32,
        level: level as u8,
        streak_days: streak as u32,
        completed_days,
    }
}

fn cargar_desde(conn: &Connection) -> DbResult<Progress> {
    let mut stmt =
        conn.prepare("SELECT day, xp, level, streak_days, completed_days FROM progress WHERE id = 1")?;
    let mut filas = stmt.query([])?;
    if let Some(fila) = filas.next()? {
        let dias: String = fila.get(4)?;
        Ok(progreso_desde_fila(
            fila.get(0)?,
            fila.get(1)?,
            fila.get(2)?,
            fila.get(3)?,
            &dias,
        ))
    } else {
        Ok(Progress::default())
    }
}

fn fechas_desde(conn: &Connection) -> DbResult<Vec<String>> {
    let mut stmt = conn.prepare("SELECT completed_date FROM plan_days ORDER BY completed_date")?;
    let fechas = stmt
        .query_map([], |fila| fila.get::<_, String>(0))?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(fechas)
}

/// Carga el progreso guardado; si no hay DB, devuelve el progreso por defecto.
pub fn load_progress(db_path: &Path) -> DbResult<Progress> {
    if !db_path.exists() {
        return Ok(Progress::default());
    }
    let conn = open(db_path)?;
    cargar_desde(&conn)
}

/// Registra que el día `day` se completó en la fecha `date`
/// (`YYYY-MM-DD`). Si el día ya estaba registrado, no lo toca.
pub fn record_completion(db_path: &Path, day: u8, date: &str) -> DbResult<()> {
    if parse_iso_date(date).is_none() {
        return Err(DbError::FechaInvalida(date.to_string()));
    }
    let conn = open(db_path)?;
    conn.execute(
        "INSERT OR IGNORE INTO plan_days (day, completed_date) VALUES (?1, ?2)",
        params![day, date],
    )?;
    Ok(())
}

/// Fechas de finalización registradas, ordenadas.
pub fn completion_dates(db_path: &Path) -> DbResult<Vec<String>> {
    if !db_path.exists() {
        return Ok(Vec::new());
    }
    let conn = open(db_path)?;
    fechas_desde(&conn)
}

/// Guarda el progreso y devuelve el progreso almacenado, corregido
/// desde los datos reales:
/// - cada día nuevo de `completed_days` se registra en `plan_days`
///   con la fecha de hoy (los ya registrados conservan su fecha);
/// - la racha se recalcula desde las fechas de `plan_days`, anclada
///   a hoy (ver `streak_days` en `plan.rs`);
/// - el nivel se recalcula desde el XP (`xp / 100 + 1`).
///
/// Rechaza el progreso con `day` fuera de 1..=84 o con cualquier
/// entrada de `completed_days` fuera de 1..=84 (I-1): un día inválido
/// nunca se escribe en la DB.
///
/// Todo se escribe en una sola transacción: si falla a mitad, nada
/// queda a medias (ni días registrados sin su fila de `progress`).
pub fn save_progress(db_path: &Path, progress: &Progress) -> DbResult<Progress> {
    if !(1..=PLAN_DAYS).contains(&progress.day) {
        return Err(DbError::DiaInvalido(progress.day));
    }
    for day in &progress.completed_days {
        if !(1..=PLAN_DAYS).contains(day) {
            return Err(DbError::DiaInvalido(*day));
        }
    }
    let mut conn = open(db_path)?;
    let tx = conn.transaction()?;
    let hoy = today_iso();
    for day in &progress.completed_days {
        tx.execute(
            "INSERT OR IGNORE INTO plan_days (day, completed_date) VALUES (?1, ?2)",
            params![day, hoy],
        )?;
    }
    let fechas = fechas_desde(&tx)?;
    let mut dias: Vec<u8> = progress.completed_days.clone();
    dias.sort_unstable();
    dias.dedup();
    let corregido = Progress {
        day: progress.day,
        xp: progress.xp,
        level: level_for_xp(progress.xp),
        streak_days: streak_days(&fechas, &hoy),
        completed_days: dias,
    };
    let dias_txt = corregido
        .completed_days
        .iter()
        .map(|d| d.to_string())
        .collect::<Vec<_>>()
        .join(",");
    tx.execute(
        "INSERT INTO progress (id, day, xp, level, streak_days, completed_days)
         VALUES (1, ?1, ?2, ?3, ?4, ?5)
         ON CONFLICT(id) DO UPDATE SET
           day = excluded.day, xp = excluded.xp, level = excluded.level,
           streak_days = excluded.streak_days, completed_days = excluded.completed_days",
        params![
            corregido.day,
            corregido.xp,
            corregido.level,
            corregido.streak_days,
            dias_txt
        ],
    )?;
    tx.commit()?;
    Ok(corregido)
}

/// Migra copiando: copia `db_path` a `app.db.v2` y aplica el esquema
/// v1 a la COPIA. El original queda byte a byte igual.
///
/// Si la copia no es una base SQLite válida (p. ej. un archivo
/// heredado con otro formato), se descarta y se crea una `app.db.v2`
/// nueva con el esquema v1: una copia que no se puede leer no se
/// puede migrar, y el original sigue intacto en cualquier caso.
pub fn migrate_copy(db_path: &Path) -> DbResult<PathBuf> {
    let destino = v2_path(db_path);
    fs::copy(db_path, &destino)?;
    let migrada = (|| -> DbResult<()> {
        let conn = Connection::open(&destino)?;
        apply_schema(&conn)?;
        Ok(())
    })();
    if migrada.is_err() {
        fs::remove_file(&destino)?;
        let conn = Connection::open(&destino)?;
        apply_schema(&conn)?;
    }
    Ok(destino)
}
