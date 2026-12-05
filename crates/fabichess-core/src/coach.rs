//! Coach Aurelio: narración por reglas en español + libro de aperturas.
//!
//! Sin LLM: todo el texto sale de reglas sobre lo que `fen`, `eval` y
//! `sign` permiten afirmar, nada más. El libro (Gambito de Dama con
//! blancas, Eslava con negras) es un dato — la línea principal elegida
//! por el autor — no una base de datos de aperturas: fuera de esa línea
//! `book_move` devuelve `None` y nunca se inventa una jugada.
//!
//! Honestidad (Global Constraints): sin evaluación no se afirma ninguna
//! ventaja ni número; si se menciona la evaluación, es la real de
//! Stockfish (`score_cp` / `mate_in` del `EvalInfo`). La mejor jugada
//! solo se nombra cuando el `EvalInfo` la trae, en SAN (convertida
//! desde sus coordenadas UCI con el core, nunca inventada).
//!
//! El libro se indexa por colocación + turno (`"colocación w|b"`), no
//! por el FEN completo: el campo de captura al paso, el contador de
//! medio-movimientos y el número de jugada no cambian la posición, y
//! dos fuentes (el core y chess.js) los escriben distinto (p. ej. tras
//! 2...c6 uno escribe `-` y el otro `c6`).

use std::str::FromStr;

use shakmaty::fen::Fen;
use shakmaty::san::San;
use shakmaty::{CastlingMode, Chess, Position};

pub use shakmaty::Color;

use crate::chess::legal_moves;
use crate::classify::Sign;
use crate::engine::EvalInfo;
use crate::games::INITIAL_FEN;

/// FEN inicial (alias de `games::INITIAL_FEN`, no un literal duplicado).
pub const START_FEN: &str = INITIAL_FEN;

/// Libro de aperturas: línea principal elegida, por colocación + turno.
///
/// Blancas (Gambito de Dama): 1. d4 d5 2. c4, y 3. Cf3 contra la Eslava
/// (2...c6) o 3. Cc3 contra el rehusado (2...e6). Negras (Eslava):
/// 1...d5, 2...c6 y 3...Cf6. Cada jugada se verificó legal contra el
/// core (ver `tests/coach.rs`, que camina la línea con `apply_move`).
const LIBRO: &[(&str, &str)] = &[
    // Posición inicial, blancas: 1. d4.
    ("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w", "d4"),
    // Tras 1. d4, negras: 1...d5.
    ("rnbqkbnr/pppppppp/8/8/3P4/8/PPP1PPPP/RNBQKBNR b", "d5"),
    // Tras 1. d4 d5, blancas: 2. c4 (el Gambito de Dama).
    ("rnbqkbnr/ppp1pppp/8/3p4/3P4/8/PPP1PPPP/RNBQKBNR w", "c4"),
    // Tras 2. c4, negras: 2...c6 (la Eslava).
    ("rnbqkbnr/ppp1pppp/8/3p4/2PP4/8/PP2PPPP/RNBQKBNR b", "c6"),
    // Tras 2...c6, blancas: 3. Cf3.
    ("rnbqkbnr/pp2pppp/2p5/3p4/2PP4/8/PP2PPPP/RNBQKBNR w", "Nf3"),
    // Tras 3. Cf3, negras: 3...Cf6.
    ("rnbqkbnr/pp2pppp/2p5/3p4/2PP4/5N2/PP2PPPP/RNBQKB1R b", "Nf6"),
    // Tras 2...e6 (rehusado), blancas: 3. Cc3.
    ("rnbqkbnr/ppp2ppp/4p3/3p4/2PP4/8/PP2PPPP/RNBQKBNR w", "Nc3"),
];

/// Jugada del libro para `fen` con el bando `color`, en SAN.
///
/// `None` fuera del libro, si el turno del FEN no es `color`, si el FEN
/// es inválido o si la jugada del libro no fuera legal (defensa: el
/// libro nunca devuelve una jugada ilegal).
pub fn book_move(fen: &str, color: Color) -> Option<String> {
    let mut campos = fen.split(' ');
    let colocacion = campos.next()?;
    let turno = campos.next()?;
    let turno_color = match turno {
        "w" => Color::White,
        "b" => Color::Black,
        _ => return None,
    };
    if turno_color != color {
        return None;
    }
    let clave = format!("{colocacion} {turno}");
    let san = LIBRO
        .iter()
        .find(|(pos, _)| *pos == clave)
        .map(|(_, san)| *san)?;
    // Verificación de legalidad contra el core: el libro es un dato y
    // un dato erróneo no debe llegar nunca al tablero.
    match legal_moves(fen) {
        Ok(legales) if legales.iter().any(|m| m == san) => Some(san.to_string()),
        _ => None,
    }
}

/// Narra la posición en español simple, como un entrenador que conoce a
/// Fabián: idea de la apertura, motivo táctico del signo y consejo de
/// final. Solo afirma lo que `fen`, `eval` y `sign` respaldan.
pub fn narrate(fen: &str, eval: &EvalInfo, sign: Option<Sign>) -> String {
    let mut partes: Vec<String> = Vec::new();

    if let Some(signo) = sign {
        partes.push(frase_signo(signo).to_string());
        if matches!(
            signo,
            Sign::Brilliant | Sign::Inaccuracy | Sign::Mistake | Sign::Blunder | Sign::MissedWin
        ) {
            if let Some(mejor) = mejor_jugada_san(fen, &eval.best_move) {
                partes.push(format!("La mejor jugada era {mejor}."));
            }
        }
    }

    if let Some(mate) = eval.mate_in {
        if mate > 0 {
            partes.push(format!(
                "Stockfish ve mate en {mate} para el bando que mueve."
            ));
        } else {
            partes.push(format!(
                "El bando que mueve recibe mate en {}.",
                -mate
            ));
        }
    } else if let Some(cp) = eval.score_cp {
        let peones = (cp.unsigned_abs() as f64) / 100.0;
        if cp >= 0 {
            partes.push(format!(
                "Stockfish evalúa la posición en +{peones:.1} peones a favor del bando que mueve."
            ));
        } else {
            partes.push(format!(
                "Stockfish evalúa la posición en {peones:.1} peones en contra del bando que mueve."
            ));
        }
    }

    partes.push(idea_posicion(fen));
    partes.join(" ")
}

/// Frase del signo: el motivo táctico, en palabras de entrenador.
fn frase_signo(signo: Sign) -> &'static str {
    match signo {
        Sign::Brilliant => "¡Brillante! La mejor jugada y un sacrificio que funciona.",
        Sign::Best => "Es la mejor jugada según Stockfish.",
        Sign::Excellent => "Excelente: casi la mejor jugada.",
        Sign::Good => "Buena jugada: mantiene la posición.",
        Sign::Book => "Jugada de libro: sigue la teoría de tu apertura.",
        Sign::Forced => "Era la mejor jugada en una posición forzada, aunque cede ventaja.",
        Sign::Inaccuracy => "Imprecisión: cede un poco de ventaja.",
        Sign::Mistake => "Error: cede ventaja.",
        Sign::Blunder => "Error grave: pierde material o la partida.",
        Sign::MissedWin => "Se escapó la victoria: había una jugada ganadora.",
    }
}

/// Mejor jugada del `EvalInfo` (coordenadas UCI) en SAN, o `None` si no
/// hay ninguna o no es legal en la posición.
fn mejor_jugada_san(fen: &str, uci: &str) -> Option<String> {
    if uci.is_empty() {
        return None;
    }
    let pos: Chess = Fen::from_str(fen)
        .ok()?
        .into_position(CastlingMode::Standard)
        .ok()?;
    pos.legal_moves().iter().find(|m| {
        m.to_uci(CastlingMode::Standard).to_string() == uci
    }).map(|m| San::from_move(&pos, *m).to_string())
}

/// Idea de la posición: apertura (Gambito de Dama / 1. d4), consejo de
/// final o, si no se deduce nada, un consejo general sin inventar datos.
fn idea_posicion(fen: &str) -> String {
    let colocacion = fen.split(' ').next().unwrap_or("");
    if colocacion == START_FEN.split(' ').next().unwrap_or("") {
        return "Desde la posición inicial, tu libro abre con 1. d4: ocupas el centro y preparas el Gambito de Dama."
            .to_string();
    }
    let tablero = casillas(colocacion);
    // El final se evalúa ANTES que las ramas de apertura: un final con
    // peón en d4 (o con la estructura c4+d4) es un final, no una
    // apertura, y sugerir c4 ahí sería imposible.
    if es_final(&tablero) {
        return "Es un final: activa el rey y avanza los peones pasados; en el final el rey es una pieza más."
            .to_string();
    }
    // Estructura del Gambito de Dama: peones blancos en d4 y c4. Es la
    // estructura de Fabián, la diga quien la diga la réplica negra: el
    // texto que sigue se adapta a lo que las negras jugaron de verdad
    // (d5 clásico, c6 Eslava, o algo distinto como c5).
    if pieza_en(&tablero, 3, 4) == Some('P') && pieza_en(&tablero, 2, 4) == Some('P') {
        if pieza_en(&tablero, 3, 5) == Some('p') {
            if pieza_en(&tablero, 2, 6) == Some('p') {
                return "Gambito de Dama, variante Eslava: las negras apoyan d5 con c6. Si toman en c4, recuperas el peón y te quedas con el centro. Sigue desarrollando: Cf3 y Cc3, y luego ataca al rey en el medio juego."
                    .to_string();
            }
            return "Gambito de Dama: ofreces el peón de c4 para desviar el peón de d5 y quedarte con el centro. La idea es desarrollar las piezas y atacar al rey en el medio juego, como a ti te gusta."
                .to_string();
        }
        return "Tienes la estructura de tu Gambito de Dama con los peones en c4 y d4. Las negras no jugaron d5, así que la idea cambia: mantén el centro, desarrolla las piezas y ataca al rey en el medio juego."
            .to_string();
    }
    // Solo 1. d4 jugado: la idea del libro es seguir con c4.
    if pieza_en(&tablero, 3, 4) == Some('P') {
        return "Juego con 1. d4: ya tienes el centro. La idea de tu libro es seguir con c4, el Gambito de Dama."
            .to_string();
    }
    "Busca jugadas que mejoren tus piezas y controlen el centro.".to_string()
}

/// Expande la colocación FEN a 64 casillas (fila 8 primero).
fn casillas(colocacion: &str) -> [Option<char>; 64] {
    let mut tablero = [None; 64];
    let mut i = 0;
    for ch in colocacion.chars() {
        match ch {
            '/' => {}
            '1'..='8' => i += (ch as u8 - b'0') as usize,
            _ => {
                if i < 64 {
                    tablero[i] = Some(ch);
                    i += 1;
                }
            }
        }
    }
    tablero
}

/// Pieza en la casilla (`file` 0=a..7=h, `rank` 1..=8).
fn pieza_en(tablero: &[Option<char>; 64], file: usize, rank: u8) -> Option<char> {
    let fila = 8usize.checked_sub(rank as usize)?;
    tablero.get(fila * 8 + file).copied().flatten()
}

/// Final: sin damas y como mucho cuatro piezas menores o torres.
fn es_final(tablero: &[Option<char>; 64]) -> bool {
    let mut damas = 0;
    let mut piezas = 0;
    for casilla in tablero.iter().flatten() {
        match casilla {
            'q' | 'Q' => damas += 1,
            'n' | 'N' | 'b' | 'B' | 'r' | 'R' => piezas += 1,
            _ => {}
        }
    }
    damas == 0 && piezas <= 4
}
