//! Dominio de ajedrez: única fuente de verdad sobre la legalidad de jugadas.
//!
//! Implementado sobre `shakmaty` (reglas) y `pgn-reader` (PGN).
//! Nada fuera de este módulo valida jugadas.

use std::io::Cursor;
use std::ops::ControlFlow;
use std::str::FromStr;

use pgn_reader::{Outcome, RawTag, Reader, SanPlus, Visitor};
use shakmaty::fen::Fen;
use shakmaty::san::San;
use shakmaty::{CastlingMode, Chess, EnPassantMode, Position};

use crate::error::ChessError;
use crate::games::INITIAL_FEN;

/// Una partida parseada desde PGN: jugadas en SAN y resultado conocido.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Game {
    /// Jugadas de la línea principal, en notación SAN.
    pub moves: Vec<String>,
    /// Resultado (`"1-0"`, `"0-1"` o `"1/2-1/2"`), o `None` si es desconocido (`*`).
    pub result: Option<String>,
}

/// Interpreta un FEN como posición estándar.
fn parse_fen(fen: &str) -> Result<Chess, ChessError> {
    let parsed = Fen::from_str(fen).map_err(|_| ChessError::InvalidFen(fen.to_string()))?;
    parsed
        .into_position(CastlingMode::Standard)
        .map_err(|_| ChessError::InvalidFen(fen.to_string()))
}

/// Comprueba que `fen` tiene sintaxis FEN válida, sin exigir legalidad
/// completa de la posición.
///
/// El motor acepta posiciones que `parse_fen` rechazaría, como un mate en 1
/// con el bando en jaque distinto del bando que mueve (`6k1/5Q2/6K1/...
/// w - - 0 1`): imposible en una partida real. Ojo: Stockfish 17.1 muere
/// con SIGSEGV al buscar en esa clase de posiciones (ver el test
/// `posicion_ilegal_el_motor_muere_y_da_error_tipado`); esta función solo
/// valida la sintaxis, no promete que el motor la analice.
pub fn valid_fen(fen: &str) -> bool {
    Fen::from_str(fen).is_ok()
}

/// Jugadas legales de la posición dada por `fen`, en notación SAN.
pub fn legal_moves(fen: &str) -> Result<Vec<String>, ChessError> {
    let pos = parse_fen(fen)?;
    Ok(pos
        .legal_moves()
        .iter()
        .map(|m| San::from_move(&pos, *m).to_string())
        .collect())
}

/// Aplica la jugada `san` a la posición dada por `fen` y devuelve el nuevo FEN.
///
/// Rechaza con `ChessError::IllegalMove` cualquier jugada que no sea legal
/// en esa posición, y con `ChessError::InvalidSan` un SAN mal formado.
pub fn apply_move(fen: &str, san: &str) -> Result<String, ChessError> {
    let pos = parse_fen(fen)?;
    let san = San::from_str(san).map_err(|_| ChessError::InvalidSan(san.to_string()))?;
    let m = san
        .to_move(&pos)
        .map_err(|_| ChessError::IllegalMove(san.to_string()))?;
    let pos = pos
        .play(m)
        .map_err(|_| ChessError::IllegalMove(san.to_string()))?;
    // `EnPassantMode::Legal` emite el campo al paso solo cuando la
    // captura al paso es legal de verdad (sin casilla `d3` fantasma).
    Ok(Fen::from_position(&pos, EnPassantMode::Legal).to_string())
}

/// Visitante de `pgn-reader` que recoge la línea principal y el resultado.
///
/// También detecta las etiquetas que cambian la partida: `Variant`
/// distinta de `Standard` (p. ej. Chess960) o `FEN` (posición inicial
/// personalizada). Solo se analiza ajedrez estándar desde la posición
/// inicial, así que `parse_pgn` rechaza esos PGN.
struct GameVisitor {
    moves: Vec<String>,
    result: Option<String>,
    variant: Option<String>,
    has_fen: bool,
}

impl Visitor for GameVisitor {
    type Tags = ();
    type Movetext = ();
    type Output = Game;

    fn begin_tags(&mut self) -> ControlFlow<Self::Output, Self::Tags> {
        ControlFlow::Continue(())
    }

    fn tag(
        &mut self,
        _tags: &mut Self::Tags,
        name: &[u8],
        value: RawTag<'_>,
    ) -> ControlFlow<Self::Output> {
        if name.eq_ignore_ascii_case(b"Variant") {
            let variant = value.decode_utf8_lossy();
            if !variant.eq_ignore_ascii_case("Standard") {
                self.variant = Some(variant.into_owned());
            }
        } else if name.eq_ignore_ascii_case(b"FEN") {
            self.has_fen = true;
        }
        ControlFlow::Continue(())
    }

    fn begin_movetext(&mut self, _tags: Self::Tags) -> ControlFlow<Self::Output, Self::Movetext> {
        ControlFlow::Continue(())
    }

    fn san(
        &mut self,
        _movetext: &mut Self::Movetext,
        san_plus: SanPlus,
    ) -> ControlFlow<Self::Output> {
        self.moves.push(san_plus.san.to_string());
        ControlFlow::Continue(())
    }

    fn outcome(
        &mut self,
        _movetext: &mut Self::Movetext,
        outcome: Outcome,
    ) -> ControlFlow<Self::Output> {
        if let Outcome::Known(known) = outcome {
            self.result = Some(known.to_string());
        }
        ControlFlow::Continue(())
    }

    fn end_game(&mut self, _movetext: Self::Movetext) -> Self::Output {
        Game {
            moves: std::mem::take(&mut self.moves),
            result: self.result.take(),
        }
    }
}

/// Parsea la primera partida de un texto PGN y devuelve sus jugadas en SAN.
///
/// Las variantes se ignoran (solo se recoge la línea principal).
/// Un PGN vacío o mal formado da `ChessError::InvalidPgn`.
/// Un PGN de otra variante (etiqueta `Variant`, p. ej. Chess960) o con
/// posición inicial personalizada (etiqueta `FEN`) da
/// `ChessError::UnsupportedVariant`: solo se analiza ajedrez estándar
/// desde la posición inicial. Las jugadas se revalidan jugándolas desde
/// la posición inicial: `pgn-reader` solo comprueba la sintaxis SAN, así
/// que una jugada ilegal (p. ej. `1. e5`) también da `InvalidPgn`.
pub fn parse_pgn(text: &str) -> Result<Game, ChessError> {
    let mut reader = Reader::new(Cursor::new(text.as_bytes()));
    let mut visitor = GameVisitor {
        moves: Vec::new(),
        result: None,
        variant: None,
        has_fen: false,
    };
    let game = match reader.read_game(&mut visitor) {
        Ok(Some(game)) => game,
        Ok(None) => return Err(ChessError::InvalidPgn),
        Err(_) => return Err(ChessError::InvalidPgn),
    };
    if let Some(variant) = visitor.variant {
        return Err(ChessError::UnsupportedVariant(variant));
    }
    if visitor.has_fen {
        return Err(ChessError::UnsupportedVariant(
            "posición inicial personalizada (etiqueta FEN)".to_string(),
        ));
    }
    // Un PGN sin jugadas (solo etiquetas) no es una partida: se
    // rechaza aquí, igual que el vacío o el mal formado.
    if game.moves.is_empty() {
        return Err(ChessError::InvalidPgn);
    }
    // Revalida la legalidad jugando la línea principal desde la
    // posición inicial (mismo FEN que `games::INITIAL_FEN`).
    let mut fen = INITIAL_FEN.to_string();
    for san in &game.moves {
        fen = apply_move(&fen, san).map_err(|_| ChessError::InvalidPgn)?;
    }
    Ok(game)
}
