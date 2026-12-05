//! Plan de 84 días y progreso: currículo, XP, nivel y racha (Task 10).
//!
//! El currículo vive UNA sola vez aquí, en Rust: cada día tiene título,
//! lección, ejercicios y puzzles reales (en español, en el estilo de
//! aprender de Fabián: concreto, con la idea de la apertura pegada).
//! El compañero TS (`src/plan/curriculum.ts`) solo lleva metadatos de
//! meses y helpers de vista, sin duplicar lecciones.
//!
//! Reglas (puras, sin I/O; la persistencia vive en `db.rs`):
//! - XP: 10 por día completado (`XP_PER_DAY`).
//! - Nivel: `xp / 100 + 1` (`level_for_xp`).
//! - Racha: días de calendario seguidos con al menos un día completado,
//!   contados hacia atrás desde hoy (`streak_days`, anclada a la fecha
//!   de hoy: si la última fecha es anterior a ayer, la racha es 0).
//!   Un hueco en el calendario rompe la racha. Las fechas viven en la
//!   tabla `plan_days` de `db.rs`; aquí solo se calculan.
//! - El día avanza solo cuando se completa el día actual (máx. 84).
//!
//! Los `puzzle_ids` referencian solo los ids semilla reales de la
//! Task 9 (`mate-trasera`, `mate-dama`, `mate-asfixiado`, `sac-f7`,
//! `horquilla`, `clavada`, `final-peon`, `mate-torre-2`). Un día sin
//! puzzle es un día de teoría o estructura sin semilla que encaje:
//! nunca se inventa un id para rellenar.

use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};

/// Número de días del plan (3 meses de 28 días).
pub const PLAN_DAYS: u8 = 84;

/// XP que da completar un día del plan.
pub const XP_PER_DAY: u32 = 10;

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
    /// Lección del día.
    pub lesson: String,
    /// Ejercicios del día.
    pub exercises: Vec<String>,
    /// IDs de los puzzles del día (solo ids semilla reales de la Task 9).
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
    /// Nivel (1 con 0 XP; sube cada 100 XP).
    pub level: u8,
    /// Días seguidos entrenando (por calendario, ver `streak_days`).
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

/// Nivel para `xp`: 1 con 0 XP, 2 con 100 XP, 3 con 200 XP…
pub fn level_for_xp(xp: u32) -> u8 {
    ((xp / 100) + 1).min(u8::MAX as u32) as u8
}

/// Completar el día `day`: suma `XP_PER_DAY`, recalcula el nivel y
/// avanza al día siguiente si el completado era el día actual (máx. 84).
/// Completar un día ya completado (o fuera del plan) no cambia nada:
/// nunca se duplica XP.
pub fn complete_day(progress: &Progress, day: u8) -> Progress {
    if !(1..=PLAN_DAYS).contains(&day) || progress.completed_days.contains(&day) {
        return progress.clone();
    }
    let mut next = progress.clone();
    next.completed_days.push(day);
    next.completed_days.sort_unstable();
    next.xp += XP_PER_DAY;
    next.level = level_for_xp(next.xp);
    if day == progress.day && next.day < PLAN_DAYS {
        next.day += 1;
    }
    next
}

// --- Fechas de calendario (algoritmo civil de Howard Hinnant) --------

/// Días desde 1970-01-01 para una fecha civil.
pub fn days_from_civil(year: i32, month: u32, day: u32) -> i64 {
    let y = if month <= 2 { year - 1 } else { year } as i64;
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = y - era * 400;
    let mp = ((month + 9) % 12) as i64;
    let doy = (153 * mp + 2) / 5 + day as i64 - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

/// Fecha civil para días desde 1970-01-01.
pub fn civil_from_days(z: i64) -> (i32, u32, u32) {
    let z = z + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let m = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    let y = if m <= 2 { y + 1 } else { y };
    (y as i32, m, d)
}

/// Parsea una fecha `YYYY-MM-DD` a días desde 1970-01-01; `None` si no
/// es una fecha válida.
pub fn parse_iso_date(s: &str) -> Option<i64> {
    let bytes = s.as_bytes();
    if bytes.len() != 10 || bytes[4] != b'-' || bytes[7] != b'-' {
        return None;
    }
    let year: i32 = s[..4].parse().ok()?;
    let month: u32 = s[5..7].parse().ok()?;
    let day: u32 = s[8..10].parse().ok()?;
    if !(1..=12).contains(&month) || !(1..=31).contains(&day) {
        return None;
    }
    let days = days_from_civil(year, month, day);
    // Roundtrip: `days_from_civil` normaliza las fechas imposibles
    // (2026-02-31 → 3 de marzo) sin error; solo es válida si al
    // volver de días a fecha civil sale la misma fecha.
    if civil_from_days(days) != (year, month, day) {
        return None;
    }
    Some(days)
}

/// Fecha de hoy (UTC) en `YYYY-MM-DD`.
pub fn today_iso() -> String {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let (year, month, day) = civil_from_days((secs / 86_400) as i64);
    format!("{year:04}-{month:02}-{day:02}")
}

/// Racha de días seguidos con al menos una fecha de finalización,
/// contada hacia atrás desde `today` (`YYYY-MM-DD`). El orden de
/// entrada y los duplicados no afectan; un hueco rompe la racha.
/// Si la fecha más reciente es anterior a ayer, la racha es 0: una
/// racha es «días seguidos hasta hoy», no hasta la última vez que
/// se abrió la app. Si hoy aún no se entrenó pero ayer sí, la racha
/// sigue viva. Las fechas futuras no cuentan.
pub fn streak_days(dates: &[String], today: &str) -> u32 {
    let Some(hoy) = parse_iso_date(today) else {
        return 0;
    };
    let mut days: Vec<i64> = dates
        .iter()
        .filter_map(|d| parse_iso_date(d))
        .filter(|d| *d <= hoy)
        .collect();
    days.sort_unstable();
    days.dedup();
    let Some(&ultima) = days.last() else {
        return 0;
    };
    if ultima < hoy - 1 {
        return 0;
    }
    let mut streak = 0;
    let mut prev: Option<i64> = None;
    for day in days.iter().rev() {
        match prev {
            None => streak = 1,
            Some(p) if p - day == 1 => streak += 1,
            _ => break,
        }
        prev = Some(*day);
    }
    streak
}

// --- Currículo de 84 días ---------------------------------------------

struct Dia {
    title: &'static str,
    lesson: &'static str,
    exercises: &'static [&'static str],
    puzzle_ids: &'static [&'static str],
}

const CURRICULUM: [Dia; 84] = [
    // Mes 1 (días 1–28): Gambito de Dama, ataque de minorías, peón d aislado.
    Dia {
        title: "La idea del Gambito de Dama",
        lesson: "1.d4 d5 2.c4 no regala el peón: lo ofreces para luchar por el centro. Si las negras lo toman con 2...dxc4, lo recuperas con e3 y Axc4 y te quedas con el centro. La idea es siempre la misma: peones en d4 y c4, piezas detrás, y el centro es tuyo.",
        exercises: &["Juega 1.d4 d5 2.c4 contra Stockfish (nivel 1) y anota qué hace con el peón de c4.", "Explica sin mirar: ¿por qué c4 no es un peón perdido?"],
        puzzle_ids: &[],
    },
    Dia {
        title: "Gambito aceptado: 2...dxc4",
        lesson: "Tras 2...dxc4 no persigas el peón con Da4+ ni con e4 a lo loco: juega e3, Cf3 y Axc4, y el peón vuelve solo. Las negras quedan con un peón de más por un momento, pero sin centro y con la dama expuesta si intentan defenderlo.",
        exercises: &["Practica la recuperación: e3, Cf3, Axc4 contra Stockfish (nivel 1).", "Busca la casilla débil negra tras dxc4: ¿qué pieza queda sin defender?"],
        puzzle_ids: &[],
    },
    Dia {
        title: "Gambito rehusado: 2...e6",
        lesson: "Con 2...e6 las negras sostienen d5 y encierran su alfil de c8. Tu plan no cambia: Cf3, Cc3, e3 y Ag5, y el peón de c4 queda atacado pero bien defendido. La lección de hoy: el alfil encerrado es el precio que pagan por no tomar en c4.",
        exercises: &["Juega 1.d4 d5 2.c4 e6 3.Cf3 Cf6 4.Cc3 Ae7 5.Ag5 y fíjate dónde queda el alfil de c8.", "Di en voz alta el plan blanco tras 2...e6 antes de mover."],
        puzzle_ids: &[],
    },
    Dia {
        title: "La Eslava: 2...c6",
        lesson: "La Eslava (2...c6) defiende d5 sin encerrar el alfil de c8: es la defensa más sólida contra el Gambito. Tu plan sigue igual — Cf3, Cc3, e3 — pero el negro podrá jugar ...dxc4 y ...b5 para quedarse el peón. Aprende hoy a reconocerla: c6 en la segunda jugada.",
        exercises: &["Juega contra la Eslava y practica e3 y Cf3 sin empujar c5 demasiado pronto.", "Compara 2...e6 y 2...c6: ¿qué pieza queda libre en cada una?"],
        puzzle_ids: &[],
    },
    Dia {
        title: "Desarrollo natural: Cf3, Cc3, Ag5",
        lesson: "En el Gambito, desarrollar es más importante que ganar peones: Cf3, Cc3 y Ag5 salen antes que cualquier jugada de peón arriesgada. Regla de oro: no muevas la misma pieza dos veces en la apertura y no saques la dama pronto.",
        exercises: &["Juega las primeras 8 jugadas de un Gambito sin mover dos veces la misma pieza.", "Señala en el tablero las tres casillas de desarrollo de Cf3, Cc3 y Ag5."],
        puzzle_ids: &[],
    },
    Dia {
        title: "El centro con e3 y el alfil de dama",
        lesson: "e3 sostiene el peón de d4 y abre la diagonal para el alfil de f1 (Ad3), que apunta al enroque negro. El alfil de dama sale por g5 o f4, nunca se queda encerrado detrás de e3. La idea: cada pieza tiene su diagonal y su trabajo.",
        exercises: &["Coloca el alfil en d3 y el otro en g5 desde la posición inicial del Gambito.", "Explica por qué e3 es mejor que e4 en el Gambito rehusado."],
        puzzle_ids: &[],
    },
    Dia {
        title: "Repaso: las respuestas negras al Gambito",
        lesson: "Esta semana viste cuatro respuestas: dxc4 (aceptado), e6 (rehusado), c6 (Eslava) y Cf6 (desarrollo). En todas el plan blanco es el mismo — centro, desarrollo, e3 — y lo que cambia es qué pieza negra queda encerrada o expuesta. Si sabes la idea, no necesitas memorizar variantes.",
        exercises: &["Sin mirar las notas, di qué cambia tras dxc4, e6 y c6.", "Resuelve el puzzle del día buscando la horquilla del caballo."],
        puzzle_ids: &["horquilla"],
    },
    Dia {
        title: "Qué es el peón d aislado",
        lesson: "El peón d aislado (IQP) nace cuando cambias en d5 y el negro recaptura con el peón de e: te queda un peón en d4 sin peones vecinos. Es fuerte porque controla e5 y c5 y abre columnas, y débil porque nadie lo defiende: toda la partida gira en torno a él.",
        exercises: &["Pon en el tablero un peón blanco en d4 sin peones en c4 ni e4: ese es el peón aislado.", "Di una fortaleza y una debilidad del peón aislado sin mirar."],
        puzzle_ids: &[],
    },
    Dia {
        title: "Atacar con el peón aislado",
        lesson: "Con el peón aislado, el plan es atacar: el avance d5 abre líneas para tus piezas y el peón se sacrifica si hace falta. Prepara con torres en d1 y e1 y las piezas apuntando al rey. Si el peón avanza, el ataque llega; si se queda, se convierte en debilidad.",
        exercises: &["Desde una posición con IQP, prepara d5 con Td1 y Te1 y luego empújalo.", "Explica cuándo conviene empujar d5 y cuándo esperar."],
        puzzle_ids: &[],
    },
    Dia {
        title: "El peón aislado como debilidad",
        lesson: "Si el bando del peón aislado no ataca, el peón se vuelve un objetivo: lo bloqueas con un caballo en d5 y lo presionas con torres en la columna d. La lección vale para los dos lados: con IQP hay que atacar, y contra IQP hay que bloquear y presionar.",
        exercises: &["Juega con negras contra el IQP: bloquea con Cd5 y presiona con Td8.", "Señala la casilla de bloqueo ideal contra el peón de d4."],
        puzzle_ids: &["clavada"],
    },
    Dia {
        title: "La casilla d5: el puesto avanzado",
        lesson: "Un caballo en d5 — la casilla delante del peón aislado — vale oro: ataca todo, no lo puede echar ningún peón y sostiene el ataque. Llevar el caballo ahí (con c4 o e4 preparándolo, o tras un cambio) es el primer objetivo cuando juegas contra el peón aislado.",
        exercises: &["Lleva un caballo a d5 en tres jugadas desde una posición con IQP.", "Explica por qué un caballo en d5 es más fuerte que una torre en d5."],
        puzzle_ids: &[],
    },
    Dia {
        title: "Columnas abiertas c y e",
        lesson: "Con el peón aislado, las columnas c y e quedan abiertas para tus torres y la columna d para presionar el peón. Doblar torres en la columna d es el plan cuando el peón se queda quieto; la torre detrás del peón lo sostiene cuando avanza.",
        exercises: &["Dobla torres en la columna d contra el peón aislado.", "Di qué columna ocupa cada torre en una posición con IQP."],
        puzzle_ids: &[],
    },
    Dia {
        title: "El ataque de minorías empieza",
        lesson: "El ataque de minorías es el plan de flanco del Gambito: con menos peones en el flanco de dama (a2, b2 contra a7, b7, c6), empujas b4-b5 para crearle un peón débil al negro en c6. No es un ataque al rey: es un ataque a la estructura, y se juega con paciencia.",
        exercises: &["Prepara b4 con Tb1 y a4 en una posición de Gambito.", "Explica la idea del ataque de minorías en una frase, sin mirar."],
        puzzle_ids: &[],
    },
    Dia {
        title: "Repaso: el peón d aislado",
        lesson: "Esta semana: el peón aislado da espacio y casillas (e5, c5) pero exige atacar; si no ataca, se bloquea en d5 y se presiona. El ataque de minorías es el otro plan del Gambito: b4-b5 crea la debilidad en c6. Dos planes, una idea: el centro y la estructura mandan.",
        exercises: &["Sin mirar, di cuándo empujar d5 y cuándo jugar b4.", "Resuelve el puzzle buscando la horquilla."],
        puzzle_ids: &["horquilla"],
    },
    Dia {
        title: "b4: el primer paso del ataque",
        lesson: "El ataque de minorías empieza con b4, pero nunca se empuja sin sostener: primero Tb1, a4 si hace falta, y la dama en c2 apoyando. Si empujas b4 y el negro juega ...cxb4, tu torre en b1 recaptura y la columna b se abre para ti.",
        exercises: &["Prepara b4 con Tb1 en una posición de Gambito rehusado.", "Di qué pieza sostiene b4 antes de empujar."],
        puzzle_ids: &[],
    },
    Dia {
        title: "b5 y la debilidad de c6",
        lesson: "Tras b5, si el negro toma ...cxb5, recapturas axb5 y el peón de c6 queda débil para siempre: sin peón en b7 que lo defienda, tu torre en c1 y tu dama lo presionan toda la partida. Esa es la recompensa del ataque de minorías: una debilidad permanente, no un mate rápido.",
        exercises: &["Juega b5, deja que tomen en b5 y recaptura con a5: señala el peón débil.", "Explica por qué c6 es débil tras axb5."],
        puzzle_ids: &[],
    },
    Dia {
        title: "La columna c abierta",
        lesson: "Cuando cae el peón de b, la columna c se abre: tu torre va a c1 y presiona c6, y la dama en c2 se suma. El negro tiene que defender c6 con piezas que querría usar en otro lado. La presión no se ve como un ataque al rey, pero gana partidas igual.",
        exercises: &["Coloca torre en c1 y dama en c2 presionando c6.", "Cuenta cuántas piezas negras defienden c6 en esa posición."],
        puzzle_ids: &[],
    },
    Dia {
        title: "El caballo en c5",
        lesson: "El puesto avanzado del ataque de minorías es el caballo en c5: ataca e6 y e4, presiona b7 y no lo echa ningún peón. Se llega tras b5-b6 o con un cambio en c5, y una vez ahí, el negro tiene que gastar tiempo en echarlo. Un caballo en c5 vale más que un peón.",
        exercises: &["Lleva el caballo a c5 tras preparar b5.", "Resuelve el puzzle: el caballo ataca dos piezas a la vez."],
        puzzle_ids: &["horquilla"],
    },
    Dia {
        title: "Cuándo NO hacer el ataque de minorías",
        lesson: "El ataque de minorías es lento: si el negro contraataca en el centro (...e5, ...c5) o te ataca el rey, primero defiende y luego sigues con b4. Un plan de flanco no sirve si te dan mate en el centro. La regla: el plan del rival manda antes que el tuyo.",
        exercises: &["En una posición con ...e5 negro, di qué juegas antes de b4.", "Señala el contrajuego negro que te obliga a esperar."],
        puzzle_ids: &[],
    },
    Dia {
        title: "Defensa contra el ataque de minorías",
        lesson: "Contra b4-b5, el negro no se queda quieto: ...b6 frena el avance, ...c5 golpea el centro, y a veces se deja tomar en b5 para luego presionar el peón de b5 con la torre. Conocer la defensa te hace mejor atacando: sabes qué va a intentar el rival.",
        exercises: &["Defiende contra b4 con ...b6 y ...c5.", "Explica qué busca el negro con ...c5."],
        puzzle_ids: &[],
    },
    Dia {
        title: "Repaso: el ataque de minorías completo",
        lesson: "De principio a fin: Tb1, b4, b5, axb5, debilidad en c6, torre en c1, caballo en c5. El ataque de minorías no da mate: crea una debilidad permanente y la presiona hasta que cae un peón. Paciencia y piezas en su sitio, no jugadas brillantes.",
        exercises: &["Sin mirar, enumera los cinco pasos del ataque de minorías.", "Resuelve el puzzle buscando la clavada."],
        puzzle_ids: &["clavada"],
    },
    Dia {
        title: "Táctica en el Gambito: la horquilla",
        lesson: "La horquilla es el truco táctico más rentable del Gambito: el caballo ataca dos piezas a la vez, y el rey es el mejor objetivo porque no puede quedarse quieto. Tras dxc4 o en posiciones con IQP, busca siempre Ce5 o Cd5: si ataca rey y dama, ganas material.",
        exercises: &["Resuelve el puzzle del día: encuentra la horquilla.", "En una posición de Gambito, busca todas las horquillas de caballo en un minuto."],
        puzzle_ids: &["horquilla"],
    },
    Dia {
        title: "Táctica en el Gambito: la clavada",
        lesson: "La clavada deja una pieza inmóvil: si está clavada al rey, no se puede mover sin perderlo. En el Gambito, Ag5 clava el caballo de f6 al rey (o a la dama) y la torre en d1 clava piezas en la columna d. Antes de mover, pregunta: ¿qué pieza está clavada?",
        exercises: &["Resuelve el puzzle del día: encuentra la clavada.", "Clava el caballo de f6 con Ag5 y explica qué gana la clavada."],
        puzzle_ids: &["clavada"],
    },
    Dia {
        title: "El sacrificio en f7 empieza",
        lesson: "f7 es el punto débil del enroque: solo lo defiende el rey. Cuando tu dama o tu alfil pueden tomarlo y otra pieza da mate detrás, el sacrificio es bueno. Hoy solo aprende a reconocer el patrón: rey sin casilla de escape + pieza que llega a f7.",
        exercises: &["Resuelve el puzzle del día: la dama toma en f7 y es mate.", "Señala en tres posiciones si el rey negro tiene casilla de escape."],
        puzzle_ids: &["sac-f7"],
    },
    Dia {
        title: "Finales que nacen del Gambito",
        lesson: "El Gambito no siempre termina en ataque: si simplificas con la debilidad de c6 en el tablero, el final es favorable. La idea: cambia damas, lleva el rey al centro y presiona el peón débil con la torre. El plan del medio juego se convierte en el plan del final.",
        exercises: &["Resuelve el puzzle del día: el peón pasado corona.", "Explica cómo la debilidad de c6 se gana en el final."],
        puzzle_ids: &["final-peon"],
    },
    Dia {
        title: "Partida modelo: el plan completo",
        lesson: "Hoy no hay idea nueva: repasa una partida corta de Gambito de Dama jugada por ti o contra Stockfish, y anota el plan en cada fase — apertura (centro), medio juego (minorías o IQP), final (debilidad). Si no puedes explicar una jugada, ahí está lo que falta por aprender.",
        exercises: &["Juega una partida con 1.d4 contra Stockfish (nivel 1) y anota el plan de cada fase.", "Señala la jugada donde tu plan cambió y por qué."],
        puzzle_ids: &[],
    },
    Dia {
        title: "Repaso del Mes 1: estructuras",
        lesson: "Cierre del Mes 1: el Gambito te da el centro, el peón aislado te da ataque (o debilidad si te quedas quieto) y el ataque de minorías te da una debilidad permanente en c6. Las tres ideas salen de la misma posición inicial: por eso el Gambito es tu apertura.",
        exercises: &["Sin mirar, explica el IQP y el ataque de minorías.", "Resuelve el puzzle buscando la horquilla."],
        puzzle_ids: &["horquilla"],
    },
    Dia {
        title: "Examen del Mes 1",
        lesson: "Examen: juega una partida completa contra Stockfish (nivel 1) con 1.d4 y explica cada jugada del plan en voz alta — qué estructura buscas, cuándo empujas d5 o b4, y qué debilidad presionas. No importa el resultado: importa que cada jugada tenga su idea.",
        exercises: &["Juega la partida de examen y anota tres jugadas con su idea.", "Resuelve el puzzle del día buscando la clavada."],
        puzzle_ids: &["clavada"],
    },
    // Mes 2 (días 29–56): ataque al rey, sacrificios f7/h7, defensa sólida.
    Dia {
        title: "La idea del ataque al rey",
        lesson: "Atacar al rey no es mover una pieza hacia él: es llevar TODAS las piezas hacia él. Una sola pieza no da mate; cuatro sí. El objetivo es el rey en el centro o el rey enrocado sin defensores, y el plan es siempre el mismo: abrir líneas, traer piezas, dar mate.",
        exercises: &["En una posición de ataque, cuenta cuántas piezas atacan al rey rival.", "Explica por qué una sola pieza no basta para dar mate."],
        puzzle_ids: &[],
    },
    Dia {
        title: "Abrir líneas hacia el rey",
        lesson: "Sin líneas abiertas no hay ataque: las rupturas de peón (e5, h4-h5, f4-f5) abren columnas y diagonales hacia el rey. La ruptura se prepara con piezas detrás, nunca se empuja un peón solo. Si la línea se abre y tus piezas están listas, el ataque llega solo.",
        exercises: &["Prepara h4-h5 con la torre en h1 y el alfil apuntando.", "Di qué línea abre cada ruptura: e5, h5 y f5."],
        puzzle_ids: &[],
    },
    Dia {
        title: "La torre en la columna del rey",
        lesson: "La torre pertenece a la columna abierta que mira al rey: si el rey está en g8, la torre en la columna g o en la séptima fila. Doblar torres en esa columna multiplica la presión: una torre ataca, dos dan mate. Primero abre la columna, luego trae las torres.",
        exercises: &["Dobla torres en la columna del rey enrocado.", "Explica por qué la séptima fila es tan peligrosa para el rey."],
        puzzle_ids: &[],
    },
    Dia {
        title: "El alfil apuntando al enroque",
        lesson: "El alfil es el francotirador del ataque: en d3 apunta a h7, en g5 clava y presiona, en c4 mira f7. Antes de atacar, coloca el alfil en su diagonal: si el alfil no apunta al rey, no está en el ataque. La diagonal b1-h7 es la más famosa del ajedrez.",
        exercises: &["Coloca el alfil en d3 apuntando a h7.", "Señala la diagonal b1-h7 y di qué piezas la usan."],
        puzzle_ids: &[],
    },
    Dia {
        title: "El caballo se suma al ataque",
        lesson: "El caballo ataca saltando: Cf3-g5 amenaza h7, Ce4 mira f6 y d6, y un caballo en f7 o h7 es casi mate. El caballo es la pieza que llega donde las demás no llegan: súmalo al ataque por la casilla que el rival no puede cubrir.",
        exercises: &["Lleva el caballo a g5 amenazando h7.", "Busca la casilla de salto que el rival no defiende."],
        puzzle_ids: &[],
    },
    Dia {
        title: "La dama en el ataque",
        lesson: "La dama es la pieza que remata: Dh5 y Dg4 atacan h7 y f7 y apoyan el mate, pero no entra sola. Primero van alfil y caballo, luego la dama por la columna o diagonal abierta. Si la dama entra sin apoyo, el rival la echa con ...g6 y el ataque se acaba.",
        exercises: &["Lleva la dama a h5 con el alfil en d3 apoyando.", "Explica por qué la dama no debe entrar primera al ataque."],
        puzzle_ids: &[],
    },
    Dia {
        title: "Repaso: las cuatro piezas del ataque",
        lesson: "El ataque al rey es un trabajo en equipo: el alfil apunta, el caballo salta, la torre ocupa la columna y la dama remata. Si falta una pieza, el ataque no llega; si están las cuatro, el mate es cuestión de tiempo. Cuenta tus piezas antes de atacar, no después.",
        exercises: &["Sin mirar, di qué hace cada pieza en el ataque.", "Resuelve el puzzle buscando la horquilla."],
        puzzle_ids: &["horquilla"],
    },
    Dia {
        title: "El punto f7: por qué es débil",
        lesson: "f7 solo lo defiende el rey: es el peón más débil del enroque desde la primera jugada. Una pieza lo ataca (alfil en c4, dama en h5) y otra sostiene el mate (torre, caballo). Si el rey no tiene casilla de escape, tomar en f7 es mate o ganancia de material.",
        exercises: &["Resuelve el puzzle del día: la dama toma en f7.", "En tres posiciones, di si f7 está defendido y por quién."],
        puzzle_ids: &["sac-f7"],
    },
    Dia {
        title: "El sacrificio clásico Axh7+",
        lesson: "Axh7+ es el sacrificio de alfil más famoso: el alfil toma en h7, el rey tiene que tomar (Rxh7) y la dama entra con Dh5+ seguida de mate o ganancia. Antes de sacrificar, calcula: ¿tiene el rey escape en g8? ¿Llega tu dama a h5? Si las dos respuestas son sí, el sacrificio es bueno.",
        exercises: &["Resuelve el puzzle del día buscando el sacrificio en f7.", "Calcula Axh7+ en una posición dada: ¿hay mate tras Rxh7?"],
        puzzle_ids: &["sac-f7"],
    },
    Dia {
        title: "Dxf7: la dama se sacrifica",
        lesson: "La dama también se sacrifica en f7: Dxf7+ obliga al rey a tomar, y detrás llega el mate con la torre o el alfil. Es el mismo patrón que Axh7+ pero al revés: la dama se entrega y las piezas menores rematan. La regla no cambia: calcula el mate hasta el final antes de soltar la dama.",
        exercises: &["Resuelve el puzzle del día: la dama toma en f7 y es mate.", "Explica qué pieza da el mate tras Dxf7+ Rxf7."],
        puzzle_ids: &["sac-f7"],
    },
    Dia {
        title: "El regalo griego: Axh7+",
        lesson: "El regalo griego es el patrón completo: Axh7+ Rxh7, Dh5+ Rg8, y el mate llega con Dh7# o con el caballo en g5. Se llama regalo porque el alfil se entrega, y griego porque el truco es viejo como el ajedrez. Apréndetelo de memoria: es el sacrificio que más partidas gana.",
        exercises: &["Repite el regalo griego en el tablero sin mirar las notas.", "Resuelve el puzzle del día: el sacrificio en f7."],
        puzzle_ids: &["sac-f7"],
    },
    Dia {
        title: "Sacrificar y NO dar mate",
        lesson: "No todo sacrificio da mate: a veces sacrificas en f7 y el rey escapa, pero te quedas con dos peones de más y el rey rival expuesto. Un sacrificio es bueno si después de la mejor defensa rival sigues mejor — por mate, por material o por posición. Si no lo ves claro, no sacrifiques.",
        exercises: &["En una posición de sacrificio, calcula la mejor defensa rival antes de jugar.", "Explica la diferencia entre sacrificio de mate y sacrificio posicional."],
        puzzle_ids: &[],
    },
    Dia {
        title: "Defender f7 y h7",
        lesson: "Defender es tan importante como atacar: ...g6 frena la dama en h5, ...Cf6 defiende h7, ...De7 sostiene f7. No dejes f7 con solo el rey defendiéndolo cuando el rival tiene alfil en c4 y dama en camino. Una jugada de defensa a tiempo vale más que un peón.",
        exercises: &["Defiende f7 con ...Cf6 y ...De7 contra el alfil en c4.", "Señala qué jugada negra frena Dh5."],
        puzzle_ids: &[],
    },
    Dia {
        title: "Repaso: sacrificios",
        lesson: "El patrón del sacrificio en tres preguntas: ¿tiene el rey casilla de escape? ¿Llega otra pieza a rematar? ¿He calculado el mate hasta el final? Si las tres respuestas son sí, sacrifica. Si una es no, el sacrificio es un regalo para el rival.",
        exercises: &["Sin mirar, repite las tres preguntas del sacrificio.", "Resuelve el puzzle del día: el sacrificio en f7."],
        puzzle_ids: &["sac-f7"],
    },
    Dia {
        title: "La defensa empieza antes del ataque",
        lesson: "La profilaxis es la defensa que se juega antes de que el rival ataque: una jugada que para su plan antes de que empiece. ...h6 frena Ag5, ...a6 frena b5, ...Cf6 defiende h7. El mejor defensor no es el que aguanta el mate: es el que no deja que el ataque empiece.",
        exercises: &["En una posición de ataque rival, encuentra la jugada profiláctica.", "Explica qué plan rival para ...h6."],
        puzzle_ids: &[],
    },
    Dia {
        title: "Contraataque en el centro",
        lesson: "La mejor defensa contra un ataque al flanco es golpear el centro: mientras el rival trae piezas a tu rey, tú abres el centro con ...e5 o ...c5 y su rey queda expuesto. El ataque al flanco necesita tiempo; el contraataque central se lo quita.",
        exercises: &["Contra un ataque de flanco, juega ...e5 y abre el centro.", "Explica por qué el centro abierto castiga el ataque al flanco."],
        puzzle_ids: &[],
    },
    Dia {
        title: "Cambiar piezas atacantes",
        lesson: "Sin piezas no hay mate: cambiar la dama o el alfil que ataca es la defensa más práctica que existe. Si el rival trae la dama a h5, cámbiala; si el alfil apunta a h7, cámbialo por tu caballo. Cada cambio baja la temperatura del ataque un grado.",
        exercises: &["En una posición de ataque, encuentra el cambio que desactiva la dama rival.", "Cuenta cuántas piezas atacantes quedan tras el cambio."],
        puzzle_ids: &[],
    },
    Dia {
        title: "El rey se defiende con peones",
        lesson: "Los peones del enroque son el escudo del rey: cada avance (g6, h6, f5) abre una casilla que el rival usará. No muevas los peones del rey sin necesidad, y si los mueves, que sea para defender un punto concreto. Un enroque sin peones es un rey al aire libre.",
        exercises: &["Señala qué casilla debilita ...g6 en un enroque corto.", "Explica cuándo sí conviene jugar ...h6."],
        puzzle_ids: &[],
    },
    Dia {
        title: "Defender el mate de la última fila",
        lesson: "El mate de la última fila llega cuando el rey no tiene casilla de escape: una torre en la octava y el rey encerrado por sus propios peones. La defensa es simple y se olvida siempre: deja una casilla libre al rey (h7 o g7) con ...h6, ...g6 o un peón movido.",
        exercises: &["Resuelve el puzzle del día: el mate de la última fila.", "En tu próxima partida, deja siempre una casilla de escape a tu rey."],
        puzzle_ids: &["mate-trasera"],
    },
    Dia {
        title: "La defensa tenaz: aguantar",
        lesson: "Aguantar no es pasivo: es defender preciso, devolver material si hace falta y esperar a que el ataque se gaste. Todo ataque tiene un pico; si lo aguantas, el rival se queda con piezas mal colocadas y tú con el contraataque. La defensa tenaz gana partidas que parecían perdidas.",
        exercises: &["Defiende una posición de ataque contra Stockfish (nivel 1) sin perder material.", "Explica qué haces cuando el ataque rival ya no tiene más piezas que traer."],
        puzzle_ids: &[],
    },
    Dia {
        title: "Repaso: mates que hay que conocer",
        lesson: "Tres mates que tienes que ver sin pensar: el mate de la última fila (torre en la octava, rey sin escape), el mate con dama (dama apoyada por el rey) y el mate asfixiado (caballo da mate al rey encerrado por sus propias piezas). Si los reconoces, los das; si no, se te escapan.",
        exercises: &["Resuelve los tres puzzles del día seguidos.", "Sin mirar, explica el mate asfixiado en una frase."],
        puzzle_ids: &["mate-trasera", "mate-dama", "mate-asfixiado"],
    },
    Dia {
        title: "El ataque de minorías se encuentra con el ataque al rey",
        lesson: "Los planes se combinan: primero el ataque de minorías crea la debilidad en c6, y cuando el negro gasta piezas defendiéndola, el ataque al rey llega con menos defensores. Un plan abre la puerta del otro. La partida no tiene un solo plan: tiene un plan que se convierte en otro.",
        exercises: &["Explica cómo la debilidad de c6 ayuda al ataque al rey.", "En una posición dada, di qué plan juegas primero y por qué."],
        puzzle_ids: &[],
    },
    Dia {
        title: "Táctica: la horquilla en el ataque",
        lesson: "En medio del ataque al rey, la horquilla aparece sola: el caballo salta a e7 o g5 y ataca rey y torre a la vez. Cuando atacas, busca el salto del caballo antes que la jugada obvia: una horquilla en el ataque no solo gana material, también gana el tiempo del mate.",
        exercises: &["Resuelve el puzzle del día: encuentra la horquilla.", "Busca la horquilla de caballo en una posición de ataque al rey."],
        puzzle_ids: &["horquilla"],
    },
    Dia {
        title: "Táctica: la clavada en la defensa",
        lesson: "Clavar al defensor es quitarle la defensa sin tomarla: si la pieza que defiende f7 está clavada al rey, no puede moverse y f7 cae. En el ataque, busca primero qué defiende el punto débil y luego cómo clavar esa pieza.",
        exercises: &["Resuelve el puzzle del día: encuentra la clavada.", "Señala la pieza que defiende f7 y cómo clavarla."],
        puzzle_ids: &["clavada"],
    },
    Dia {
        title: "El sacrificio en f7 en partida real",
        lesson: "Hoy se junta todo el Mes 2: reconoce el patrón (rey sin escape), calcula el mate (Dxf7 o Axh7), y juega el sacrificio solo si el cálculo llega hasta el final. El puzzle del día es el patrón exacto: si lo resuelves sin dudar, el sacrificio ya es tuyo.",
        exercises: &["Resuelve el puzzle del día sin mirar la solución.", "Juega una partida buscando el sacrificio en f7: ¿apareció el patrón?"],
        puzzle_ids: &["sac-f7"],
    },
    Dia {
        title: "Jugar contra Stockfish: atacar",
        lesson: "Práctica: juega contra Stockfish (nivel 2) con la única misión de atacar al rey. No importa si pierdes: importa que tus piezas lleguen al rey rival — alfil en d3, caballo en g5, dama en h5, torres en la columna. Después, revisa: ¿cuántas piezas llegaron al ataque?",
        exercises: &["Juega la partida de ataque y cuenta tus piezas en el ataque al final.", "Anota la jugada donde el ataque se quedó sin piezas."],
        puzzle_ids: &[],
    },
    Dia {
        title: "Repaso del Mes 2: ataque y defensa",
        lesson: "El Mes 2 en una idea: el ataque es llevar piezas al rey con líneas abiertas, y la defensa es parar el plan antes de que empiece, contraatacar en el centro o cambiar piezas. Atacar sin calcular es regalar; defender sin contraatacar es esperar el mate.",
        exercises: &["Sin mirar, explica el patrón del sacrificio en f7.", "Resuelve el puzzle del día: el mate con dama."],
        puzzle_ids: &["mate-dama"],
    },
    Dia {
        title: "Examen del Mes 2",
        lesson: "Examen: juega una partida completa contra Stockfish (nivel 2) y explica cada decisión de ataque o defensa en voz alta — cuándo atacas, cuándo defiendes, cuándo sacrificas y cuándo no. El resultado no es la nota: la nota es que cada jugada tenga su idea.",
        exercises: &["Juega la partida de examen y anota tres decisiones con su idea.", "Resuelve el puzzle del día: el mate con dos torres."],
        puzzle_ids: &["mate-torre-2"],
    },
    // Mes 3 (días 57–84): finales de rey y peón y de torre y peón, revisión y consolidación.
    Dia {
        title: "El final de rey y peón: la idea",
        lesson: "En el final, el rey es una pieza más: se activa, se centraliza y escolta sus peones. La primera regla del final de rey y peón es no empujar peones con el rey lejos: el rey va primero, los peones después. Un rey activo vale más que un peón.",
        exercises: &["Resuelve el puzzle del día: el peón pasado corona.", "Centraliza el rey en un final de rey y peón antes de empujar."],
        puzzle_ids: &["final-peon"],
    },
    Dia {
        title: "La oposición",
        lesson: "La oposición es la regla de oro del final de rey y peón: reyes frente a frente con una casilla entre ellos, y quien NO tiene el turno gana la casilla que disputan. Si tienes la oposición, el rey rival tiene que ceder; si la pierdes, cedes tú. Es el primer cálculo de todo final.",
        exercises: &["Pon los reyes en oposición y practica ganar la casilla.", "Explica con tus palabras qué es la oposición."],
        puzzle_ids: &[],
    },
    Dia {
        title: "La regla del cuadrado",
        lesson: "La regla del cuadrado te dice si el rey llega a parar un peón pasado: dibuja un cuadrado con el peón en una esquina y su casilla de coronación en la otra; si el rey rival entra en el cuadrado, llega; si no, el peón corona. Un cálculo de cinco segundos que decide finales.",
        exercises: &["Resuelve el puzzle del día: ¿llega el rey al peón?", "Dibuja el cuadrado en tres posiciones y decide si el peón corona."],
        puzzle_ids: &["final-peon"],
    },
    Dia {
        title: "Casillas clave",
        lesson: "Las casillas clave son las que ganan el final: si tu rey llega a una de ellas, el peón corona sí o sí. Para un peón en la sexta fila, las casillas clave son las dos de delante y las de los lados; para un peón en la quinta, una fila más. Aprende a verlas antes de empujar.",
        exercises: &["Señala las casillas clave de un peón en la sexta fila.", "Lleva el rey a una casilla clave y corona el peón."],
        puzzle_ids: &[],
    },
    Dia {
        title: "El peón pasado",
        lesson: "El peón pasado es el que no tiene peones rivales delante: se empuja con el rey escoltándolo, no persiguiéndolo. El rey va delante del peón, limpiando el camino; si el rey se queda atrás, el peón se queda solo y lo paran.",
        exercises: &["Resuelve el puzzle del día: el peón pasado corona.", "Escolta el peón con el rey por delante hasta coronar."],
        puzzle_ids: &["final-peon"],
    },
    Dia {
        title: "El peón pasado lejano",
        lesson: "Un peón pasado lejano — en el flanco contrario al resto — es un arma: el rey rival tiene que ir a pararlo y abandona el otro lado, donde tú ganas los peones. No siempre hay que coronarlo: a veces basta con que el rey rival tenga que irse a por él.",
        exercises: &["Crea un peón pasado lejano y gana los peones del otro flanco.", "Explica por qué el peón lejano distrae al rey rival."],
        puzzle_ids: &[],
    },
    Dia {
        title: "Repaso: rey y peón",
        lesson: "La semana en tres reglas: oposición (quien no tiene el turno gana la casilla), cuadrado (si el rey entra, llega) y casillas clave (si el rey llega, el peón corona). Con esas tres reglas, casi ningún final de rey y peón se te escapa.",
        exercises: &["Sin mirar, repite las tres reglas del final de rey y peón.", "Resuelve el puzzle del día: el peón pasado corona."],
        puzzle_ids: &["final-peon"],
    },
    Dia {
        title: "La torre detrás del peón",
        lesson: "La primera regla del final de torre y peón: la torre apoya desde DETRÁS del peón, nunca delante. Detrás, empuja el peón y ataca al rey que lo frena; delante, estorba y la echan con el rey. Si tu torre está delante de tu peón, está mal colocada.",
        exercises: &["Resuelve el puzzle del día: el peón corona con la torre detrás.", "Coloca la torre detrás del peón y empuja hasta coronar."],
        puzzle_ids: &["final-peon"],
    },
    Dia {
        title: "La posición de Lucena",
        lesson: "La posición de Lucena es el método para ganar con torre y peón en la séptima: rey delante del peón, torre rival dando jaques, y se construye el puente — la torre se pone entre el rey y los jaques para que el rey se esconda detrás y el peón corone. Es el final que todo jugador debe saber.",
        exercises: &["Construye el puente de Lucena en el tablero paso a paso.", "Explica qué hace la torre en el puente."],
        puzzle_ids: &[],
    },
    Dia {
        title: "La defensa Philidor",
        lesson: "La defensa Philidor es el método para empatar con torre contra torre y peón: la torre se queda en la tercera fila, impide que el rey rival suba y da jaques por detrás cuando el peón avanza. Si tu rival sabe Lucena, tú necesitas Philidor: son las dos caras del mismo final.",
        exercises: &["Defiende con la torre en la tercera fila contra el peón en séptima.", "Explica por qué la tercera fila es la clave de Philidor."],
        puzzle_ids: &[],
    },
    Dia {
        title: "Cortar al rey con la torre",
        lesson: "Una torre en la quinta fila corta al rey rival y lo deja fuera del juego: el rey no puede cruzar la fila y el peón avanza solo. Es el mismo truco que en Philidor pero al revés: cortar al rey es atacar, y la tercera fila es defender. La fila que ocupa la torre decide el final.",
        exercises: &["Corta al rey rival con la torre en la quinta fila.", "Señala qué filas cortan al rey y cuáles lo dejan pasar."],
        puzzle_ids: &[],
    },
    Dia {
        title: "Torre contra peón pasado",
        lesson: "Contra un peón pasado, la torre lo para desde atrás: da jaques por detrás mientras el rey se acerca, y cuando el peón corona, la torre toma la dama. La regla: la torre nunca se queda delante del peón, y el rey ayuda desde el lado.",
        exercises: &["Resuelve el puzzle del día: el peón pasado con la torre detrás.", "Para un peón pasado con la torre por detrás y el rey acercándose."],
        puzzle_ids: &["final-peon"],
    },
    Dia {
        title: "El peón de torre (a y h)",
        lesson: "El peón de la esquina (a o h) es el que más empata: el rey rival se queda sin casillas junto al peón y no puede dejarle paso. Es la excepción que confirma todas las reglas del final: con peón de torre, el bando débil tiene tablas casi siempre.",
        exercises: &["Defiende un final con peón de torre en la esquina.", "Explica por qué el peón de la esquina empata más que uno central."],
        puzzle_ids: &[],
    },
    Dia {
        title: "Repaso: torre y peón",
        lesson: "La semana en dos métodos: Lucena para ganar (puente) y Philidor para empatar (tercera fila). Y una regla para los dos: la torre detrás del peón, nunca delante. Si sabes estos dos métodos, los finales de torre y peón dejan de dar miedo.",
        exercises: &["Sin mirar, explica Lucena y Philidor.", "Resuelve el puzzle del día: el mate con dos torres."],
        puzzle_ids: &["mate-torre-2"],
    },
    Dia {
        title: "Repaso: el Gambito de Dama completo",
        lesson: "Vuelta al principio: 1.d4 d5 2.c4, centro, desarrollo, e3, y los dos planes — peón aislado para atacar, minorías para crear la debilidad en c6. Si hoy puedes explicar el Gambito entero sin mirar las notas, el Mes 1 quedó aprendido de verdad.",
        exercises: &["Explica el Gambito entero sin mirar las notas.", "Resuelve el puzzle buscando la horquilla."],
        puzzle_ids: &["horquilla"],
    },
    Dia {
        title: "Repaso: el ataque al rey",
        lesson: "Vuelta al Mes 2: abrir líneas, traer las cuatro piezas, y el patrón del sacrificio en f7 — rey sin escape, pieza que remata, cálculo hasta el final. El ataque no es valentía: es piezas en su sitio y cálculo.",
        exercises: &["Sin mirar, repite las tres preguntas del sacrificio.", "Resuelve el puzzle del día: el sacrificio en f7."],
        puzzle_ids: &["sac-f7"],
    },
    Dia {
        title: "Repaso: la defensa sólida",
        lesson: "Vuelta a la defensa: profilaxis (parar el plan antes), contraataque en el centro, cambiar piezas atacantes y no debilitar los peones del enroque. La defensa que solo aguanta pierde; la defensa que contraataca gana.",
        exercises: &["En una posición de ataque rival, encuentra la profilaxis y el contraataque.", "Resuelve el puzzle buscando la clavada."],
        puzzle_ids: &["clavada"],
    },
    Dia {
        title: "Repaso: finales de rey y peón",
        lesson: "Vuelta a los finales: oposición, cuadrado y casillas clave en posiciones nuevas, sin mirar las notas. El final se aprende jugándolo: pon posiciones de rey y peón y decide en cinco segundos si el peón corona.",
        exercises: &["Decide en cinco segundos si coronan tres peones pasados.", "Resuelve el puzzle del día: el peón pasado corona."],
        puzzle_ids: &["final-peon"],
    },
    Dia {
        title: "Repaso: finales de torre y peón",
        lesson: "Vuelta a Lucena y Philidor sin mirar las notas: construye el puente para ganar y defiende en la tercera fila para empatar. Si puedes hacer los dos métodos de memoria, los finales de torre ya no se te escapan.",
        exercises: &["Construye el puente de Lucena de memoria.", "Resuelve el puzzle del día: el mate con dos torres."],
        puzzle_ids: &["mate-torre-2"],
    },
    Dia {
        title: "Táctica mixta: horquillas y clavadas",
        lesson: "La táctica no es un tema: es el ojo. Hoy mezclas los dos trucos que más material ganan — la horquilla del caballo y la clavada al rey — y los buscas en posiciones del Gambito y del ataque. Si ves la táctica antes de calcular, el cálculo sale solo.",
        exercises: &["Resuelve los dos puzzles del día sin errores.", "Busca una horquilla y una clavada en una partida tuya."],
        puzzle_ids: &["horquilla", "clavada"],
    },
    Dia {
        title: "Mates mixtos",
        lesson: "Los cuatro mates del set semilla seguidos: última fila, dama, asfixiado y dos torres. Cada mate tiene su patrón y su señal — rey sin escape, dama apoyada, rey encerrado por sus piezas, torres en la séptima. Si los ves venir, los das; si no, te los dan.",
        exercises: &["Resuelve los cuatro puzzles del día seguidos.", "Sin mirar, di la señal de cada mate."],
        puzzle_ids: &["mate-trasera", "mate-dama", "mate-asfixiado", "mate-torre-2"],
    },
    Dia {
        title: "Tu repertorio con blancas",
        lesson: "Escribe tu repertorio con blancas en una página: 1.d4, Gambito de Dama, y los dos planes según lo que juegue el negro — IQP si cambia en d5, minorías si se encierra. Un repertorio escrito es un plan que no se olvida: cada jugada tiene su idea pegada.",
        exercises: &["Escribe tu repertorio con blancas: apertura y plan contra dxc4, e6 y c6.", "Juega una partida siguiendo solo lo escrito."],
        puzzle_ids: &[],
    },
    Dia {
        title: "Tu repertorio con negras",
        lesson: "Tu repertorio con negras contra 1.d4 es la Eslava: 1...d5 2...c6, sólida, sin alfil encerrado, con ...dxc4 y ...b5 cuando toca. Escribe el plan: qué haces si el blanco juega el ataque de minorías y qué haces si te deja el peón aislado.",
        exercises: &["Escribe tu repertorio con negras: la Eslava y su plan.", "Defiende con la Eslava contra el ataque de minorías."],
        puzzle_ids: &[],
    },
    Dia {
        title: "Partida de práctica: blancas",
        lesson: "Práctica: juega contra Stockfish (nivel 2) con blancas y el plan del Mes 1 — Gambito, centro, y el plan que toque (IQP o minorías). No busques ganar: busca jugar el plan entero sin perder el hilo. Después, revisa dónde el plan se rompió.",
        exercises: &["Juega la partida con el plan del Mes 1 y anota dónde se rompió.", "Señala la jugada donde dejaste de seguir el plan."],
        puzzle_ids: &[],
    },
    Dia {
        title: "Partida de práctica: negras",
        lesson: "Práctica: juega contra Stockfish (nivel 2) con negras, defiende con la Eslava y busca el contraataque en el centro cuando el blanco ataque el flanco. La lección del Mes 2 vale aquí: defender es parar el plan, no esperar el mate.",
        exercises: &["Juega con la Eslava y busca el contraataque central.", "Anota la jugada donde el contraataque empezó."],
        puzzle_ids: &[],
    },
    Dia {
        title: "Análisis de tus partidas",
        lesson: "Hoy no juegas: analizas. Toma una partida tuya y busca el momento del plan — no solo los errores, también las jugadas donde el plan era bueno y no lo seguiste. El análisis que busca el plan enseña más que el que solo busca errores.",
        exercises: &["Analiza una partida tuya y marca tres momentos del plan.", "Escribe qué harías distinto en cada momento."],
        puzzle_ids: &[],
    },
    Dia {
        title: "El plan de los próximos 84 días",
        lesson: "El plan termina, el entrenamiento no: lo que sigue es finales y cálculo — los dos temas que más partidas deciden a tu nivel. Escribe qué vas a entrenar los próximos 84 días: un final por semana, táctica todos los días, y una partida analizada por semana.",
        exercises: &["Escribe tu próximo plan de 84 días en tres líneas.", "Elige el primer final que vas a dominar."],
        puzzle_ids: &[],
    },
    Dia {
        title: "Día final: el plan completo",
        lesson: "Día 84: las tres ideas grandes del plan — el centro y la estructura del Gambito, el ataque al rey con sus sacrificios, y los finales que se ganan con el rey activo. Ochenta y cuatro días no te hacen maestro: te hacen un jugador con plan. Y un jugador con plan siempre tiene qué jugar.",
        exercises: &["Explica las tres ideas grandes del plan sin mirar las notas.", "Resuelve el puzzle del día: el mate con dama."],
        puzzle_ids: &["mate-dama"],
    },
];

/// Día del plan, o `None` si `day` está fuera de 1..=84.
///
/// El mes se deriva del día (28 días por mes: 1-28 mes 1, 29-56 mes 2,
/// 57-84 mes 3). El contenido sale del currículo (una sola fuente).
pub fn plan_day(day: u8) -> Option<PlanDay> {
    if !(1..=PLAN_DAYS).contains(&day) {
        return None;
    }
    let dia = &CURRICULUM[(day - 1) as usize];
    Some(PlanDay {
        day,
        month: (day - 1) / 28 + 1,
        title: dia.title.to_string(),
        lesson: dia.lesson.to_string(),
        exercises: dia.exercises.iter().map(|e| e.to_string()).collect(),
        puzzle_ids: dia.puzzle_ids.iter().map(|p| p.to_string()).collect(),
    })
}
