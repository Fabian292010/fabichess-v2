//! Stockfish como sidecar: proceso hijo que habla UCI por stdin/stdout.
//!
//! Patrón probado en la referencia `fabichess-tauri`, código nuevo:
//! handshake `uci`/`isready`, `position fen`, `go depth N` y parseo de
//! las líneas `info` y `bestmove`. Sin nada de navegador: es un binario.
//!
//! El binario NO está en el repo. `spawn()` lo busca en este orden:
//! 1. variable de entorno `STOCKFISH_PATH`,
//! 2. `<raíz del workspace>/target/stockfish/stockfish` (descarga local),
//! 3. `<raíz del workspace>/bin/stockfish`,
//! 4. `stockfish` en el `PATH`.
//!    `spawn_from(path)` lanza una ruta explícita.

use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};

use crate::chess::valid_fen;
use crate::engine::{EngineAdapter, EngineError, EvalInfo, DEFAULT_DEPTH};

/// Motor Stockfish corriendo como proceso hijo UCI.
#[derive(Debug)]
pub struct StockfishEngine {
    child: Child,
    stdin: ChildStdin,
    stdout: BufReader<ChildStdout>,
}

impl StockfishEngine {
    /// Lanza Stockfish buscándolo en las ubicaciones convencionales.
    pub fn spawn() -> Result<Self, EngineError> {
        if let Ok(path) = std::env::var("STOCKFISH_PATH") {
            if !path.trim().is_empty() {
                return Self::spawn_from(path);
            }
        }
        if let Some(path) = Self::default_path() {
            return Self::spawn_from(path);
        }
        // Último intento: `stockfish` en el PATH.
        Self::spawn_from("stockfish")
    }

    /// Lanza Stockfish desde una ruta explícita.
    pub fn spawn_from(path: impl AsRef<Path>) -> Result<Self, EngineError> {
        let path = path.as_ref();
        let mut child = Command::new(path)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|source| EngineError::SpawnFailed {
                path: path.to_string_lossy().into_owned(),
                source,
            })?;
        // Con `Stdio::piped()` los canales siempre existen; si no
        // estuvieran, es un error tipado (nunca un pánico en la
        // librería) y el hijo se mata antes de devolverlo.
        let (Some(stdin), Some(stdout)) = (child.stdin.take(), child.stdout.take()) else {
            let _ = child.kill();
            let _ = child.wait();
            return Err(EngineError::SinCanales);
        };
        let stdout = BufReader::new(stdout);
        let mut engine = Self {
            child,
            stdin,
            stdout,
        };
        engine.handshake()?;
        Ok(engine)
    }

    /// Primera ruta convencional existente, si la hay.
    ///
    /// Solo para desarrollo y tests: en la app empaquetada el motor
    /// llega por `spawn_from` con la ruta del sidecar (ver
    /// `commands.rs`).
    fn default_path() -> Option<PathBuf> {
        // `CARGO_MANIFEST_DIR` es `crates/fabichess-core`; la raíz del
        // workspace está dos niveles arriba.
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).parent()?.parent()?;
        [
            root.join("target").join("stockfish").join("stockfish"),
            root.join("bin").join("stockfish"),
        ]
        .into_iter()
        .find(|candidate| candidate.is_file())
    }

    /// Handshake UCI: `uci` hasta `uciok`, `isready` hasta `readyok`.
    ///
    /// Si el motor muere durante el handshake, el error dice cómo
    /// terminó (estado de salida) en vez de un `HandshakeFailed` sin
    /// causa.
    fn handshake(&mut self) -> Result<(), EngineError> {
        self.send("uci")?;
        self.read_until("uciok").map_err(|e| self.fallo(e))?;
        self.send("isready")?;
        self.read_until("readyok").map_err(|e| self.fallo(e))?;
        Ok(())
    }

    /// Un fallo hablando con el motor: si el hijo ya terminó, el error
    /// lleva su estado de salida; si no, el error original.
    fn fallo(&mut self, error: EngineError) -> EngineError {
        if let Ok(Some(estado)) = self.child.try_wait() {
            return EngineError::Protocol(format!("el motor terminó (estado: {estado})"));
        }
        error
    }

    /// Escribe una línea UCI al motor.
    ///
    /// Una tubería rota (`EPIPE`) es el motor muriendo: hay una
    /// ventana en la que el hijo ya cerró su stdin pero `try_wait`
    /// aún lo ve vivo (volcado de núcleo del SIGSEGV), así que el
    /// error se traduce aquí a `Protocol` con su estado si ya se
    /// conoce, en vez de un `Io` opaco.
    fn send(&mut self, line: &str) -> Result<(), EngineError> {
        let res = writeln!(self.stdin, "{line}").and_then(|()| self.stdin.flush());
        match res {
            Ok(()) => Ok(()),
            Err(e) if e.kind() == std::io::ErrorKind::BrokenPipe => {
                let estado = self
                    .child
                    .try_wait()
                    .ok()
                    .flatten()
                    .map(|s| format!(" (estado: {s})"))
                    .unwrap_or_default();
                Err(EngineError::Protocol(format!("el motor terminó{estado}")))
            }
            Err(e) => Err(e.into()),
        }
    }

    /// Lee líneas hasta encontrar exactamente `needle`.
    ///
    /// EOF es el hijo cerrando su salida (murió): mismo error tipado
    /// de protocolo que `analyze()` da en su lectura, y cubre la
    /// ventana de volcado de núcleo en la que `try_wait()` aún ve
    /// vivo al hijo. Solo el tope de 1000 líneas sin `needle` (hijo
    /// vivo que no habla UCI) sigue siendo `HandshakeFailed`.
    fn read_until(&mut self, needle: &str) -> Result<(), EngineError> {
        let mut line = String::new();
        for _ in 0..1000 {
            line.clear();
            if self.stdout.read_line(&mut line)? == 0 {
                return Err(EngineError::Protocol(
                    "el motor cerró la salida".to_string(),
                ));
            }
            if line.trim() == needle {
                return Ok(());
            }
        }
        Err(EngineError::HandshakeFailed)
    }
}

impl EngineAdapter for StockfishEngine {
    /// Evalúa `fen` a `depth` con `multipv` variantes y devuelve la mejor.
    ///
    /// Solo se conserva la información de `multipv=1` (`parse_info`
    /// devuelve `None` para cualquier línea `info` con `multipv != 1`):
    /// con `multipv > 1` el motor recibe la opción, pero el resultado
    /// es el de la primera variante (ver `EngineAdapter::analyze`).
    fn analyze(&mut self, fen: &str, depth: u8, multipv: u8) -> Result<EvalInfo, EngineError> {
        // El FEN se valida (sintaxis) con el dominio (Task 2) antes de hablar
        // con el motor. No se exige legalidad completa: Stockfish acepta
        // posiciones como el mate en 1 del test.
        if !valid_fen(fen) {
            return Err(EngineError::InvalidFen(fen.to_string()));
        }
        // Si el proceso murió (p. ej. el SIGSEGV del FEN ilegal de la
        // Task 3), no se habla con un hijo muerto: el segundo análisis
        // da el mismo error tipado que el primero, no un Io roto.
        if let Ok(Some(estado)) = self.child.try_wait() {
            return Err(EngineError::Protocol(format!(
                "el motor terminó (estado: {estado})"
            )));
        }
        self.send(&format!("setoption name MultiPV value {multipv}"))?;
        self.send(&format!("position fen {fen}"))?;
        self.send(&format!("go depth {depth}"))?;
        let mut info = EvalInfo::default();
        let mut line = String::new();
        loop {
            line.clear();
            if self.stdout.read_line(&mut line)? == 0 {
                return Err(EngineError::Protocol(
                    "el motor cerró la salida".to_string(),
                ));
            }
            let line = line.trim();
            if let Some(rest) = line.strip_prefix("bestmove ") {
                let mv = rest.split_whitespace().next().unwrap_or("");
                if mv.is_empty() || mv == "(none)" {
                    return Err(EngineError::NoBestMove);
                }
                info.best_move = mv.to_string();
                return Ok(info);
            }
            if let Some(parsed) = parse_info(line, depth) {
                info = parsed;
            }
        }
    }

    fn best_move(&mut self, fen: &str) -> Result<String, EngineError> {
        Ok(self.analyze(fen, DEFAULT_DEPTH, 1)?.best_move)
    }

    fn stop(&mut self) {
        // Best effort: si el motor ya murió, no hay nada que hacer.
        let _ = self.send("stop");
        let _ = self.send("quit");
        let _ = self.child.wait();
    }
}

impl Drop for StockfishEngine {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

/// Parsea una línea `info` de la profundidad pedida (variante 1).
///
/// Devuelve `None` si no es una línea `info` con puntuación de esa
/// profundidad (p. ej. líneas `currmove` o `string`, o de otra profundidad).
fn parse_info(line: &str, depth: u8) -> Option<EvalInfo> {
    let tokens: Vec<&str> = line.split_whitespace().collect();
    if tokens.first() != Some(&"info") {
        return None;
    }
    let mut info_depth = None;
    let mut multipv = 1u8;
    let mut score_cp = None;
    let mut mate_in = None;
    let mut pv: Vec<String> = Vec::new();
    let mut i = 0;
    while i < tokens.len() {
        match tokens[i] {
            "depth" => info_depth = tokens.get(i + 1)?.parse().ok(),
            "multipv" => multipv = tokens.get(i + 1)?.parse().ok()?,
            "score" => match *tokens.get(i + 1)? {
                "cp" => score_cp = tokens.get(i + 2)?.parse().ok(),
                "mate" => mate_in = tokens.get(i + 2)?.parse().ok(),
                _ => return None,
            },
            "pv" => {
                pv = tokens[i + 1..].iter().map(|t| t.to_string()).collect();
                break;
            }
            _ => {}
        }
        i += 1;
    }
    if info_depth != Some(depth) || multipv != 1 {
        return None;
    }
    if score_cp.is_none() && mate_in.is_none() {
        return None;
    }
    Some(EvalInfo {
        score_cp,
        mate_in,
        best_move: String::new(),
        pv,
    })
}
