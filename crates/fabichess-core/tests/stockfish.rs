use fabichess_core::engine::{EngineAdapter, EngineError};
use fabichess_core::stockfish::StockfishEngine;

// Mate en 1 legal: dama en e7, rey blanco en g6, rey negro en g8.
// Dg7# (e7g7), protegida por el rey.
// NOTA: el FEN del plan (`6k1/5Q2/6K1/... w - - 0 1`, dama en f7) pone al
// rey negro en jaque con el blanco por mover: una posición imposible en
// partida real, y Stockfish 17.1 muere con SIGSEGV al analizarla (ver
// `posicion_ilegal_el_motor_muere_y_da_error_tipado`). Se usa la variante
// legal equivalente, que prueba lo mismo: mate en 1 a profundidad 13.
const MATE_EN_1: &str = "6k1/4Q3/6K1/8/8/8/8/8 w - - 0 1";

#[test]
fn stockfish_encuentra_mate_en_1() {
    let mut engine = StockfishEngine::spawn().unwrap();
    let info = engine.analyze(MATE_EN_1, 13, 1).unwrap();
    assert_eq!(info.mate_in, Some(1));
}

#[test]
fn sidecar_ausente_da_error_con_reintento() {
    let err = StockfishEngine::spawn_from("/no/existe/stockfish").unwrap_err();
    assert!(matches!(err, EngineError::SpawnFailed { .. }));
}

#[test]
fn fen_sintacticamente_invalido_da_error_tipado() {
    // M-10: `analyze` rechaza el FEN antes de hablar con el motor.
    let mut engine = StockfishEngine::spawn().unwrap();
    let err = engine.analyze("no-es-un-fen", 13, 1).unwrap_err();
    assert!(
        matches!(err, EngineError::InvalidFen(_)),
        "FEN inválido: {err:?}"
    );
}

#[test]
fn best_move_devuelve_el_mate() {
    let mut engine = StockfishEngine::spawn().unwrap();
    assert_eq!(engine.best_move(MATE_EN_1).unwrap(), "e7g7");
}

#[test]
#[cfg(unix)]
fn handshake_contra_hijo_muerto_da_error_tipado() {
    // `/bin/true` sale al instante y cierra su salida: el handshake
    // habla con un hijo muerto. Da el error tipado de protocolo,
    // igual que `analyze()`/`send()`.
    let err = StockfishEngine::spawn_from("/bin/true").unwrap_err();
    assert!(
        matches!(err, EngineError::Protocol(_)),
        "handshake contra hijo muerto: {err:?}"
    );
}

#[test]
#[cfg(unix)]
fn handshake_en_la_ventana_de_volcado_da_error_tipado() {
    // Hijo que lee una línea, cierra su stdout y sigue vivo 5 s: es
    // la ventana de volcado de núcleo (tuberías cerradas, `try_wait()`
    // aún ve vivo al hijo). Antes daba el `HandshakeFailed` pelado;
    // ahora da el error tipado de protocolo, igual que
    // `analyze()`/`send()`. Al fallar el handshake la instancia se
    // destruye y mata al hijo, así que el `sleep` nunca se agota.
    use std::os::unix::fs::PermissionsExt;
    let ruta =
        std::env::temp_dir().join(format!("fabichess-hijo-muerto-{}.sh", std::process::id()));
    std::fs::write(&ruta, "#!/bin/sh\nread linea\nexec 1>&-\nsleep 5\n").unwrap();
    std::fs::set_permissions(&ruta, std::fs::Permissions::from_mode(0o755)).unwrap();
    let err = StockfishEngine::spawn_from(&ruta).unwrap_err();
    let _ = std::fs::remove_file(&ruta);
    assert!(
        matches!(err, EngineError::Protocol(_)),
        "handshake en la ventana de volcado: {err:?}"
    );
}

#[test]
fn posicion_ilegal_el_motor_muere_y_da_error_tipado() {
    // El FEN del plan: el bando que NO mueve está en jaque. Stockfish 17.1
    // (AVX2 y SSE41-popcnt) muere con SIGSEGV al buscar en él. El
    // adaptador no debe colgarse: devuelve un error tipado.
    let mut engine = StockfishEngine::spawn().unwrap();
    let err = engine
        .analyze("6k1/5Q2/6K1/8/8/8/8/8 w - - 0 1", 13, 1)
        .unwrap_err();
    assert!(matches!(err, EngineError::Protocol(_)));
    // La instancia está muerta: un segundo análisis da el mismo error
    // tipado (el motor terminó), no un Io roto por hablar con un hijo
    // muerto.
    let err2 = engine.analyze(MATE_EN_1, 13, 1).unwrap_err();
    assert!(
        matches!(err2, EngineError::Protocol(_)),
        "segundo análisis tras la muerte del motor: {err2:?}"
    );
}
