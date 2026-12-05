//! Tests de `puzzles.rs`: veredicto de la solución.
//!
//! Convención de la solución (ver `puzzles.rs`): la solución es la
//! secuencia SAN completa; las jugadas del usuario van en los índices
//! pares y las respuestas del rival en los impares. `check_solution`
//! verifica solo las jugadas del usuario.

use fabichess_core::puzzles::{check_solution, Puzzle, PuzzleVerdict};

fn puzzle_qg1() -> Puzzle {
    Puzzle {
        id: "qg-1".into(),
        fen: "r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 0 1".into(),
        solution: vec!["Nxe5".into()],
        themes: vec!["sacrificio".into()],
        rating: 900,
    }
}

#[test]
fn solucion_correcta_gana() {
    let p = puzzle_qg1();
    assert_eq!(check_solution(&p, &["Nxe5"]), PuzzleVerdict::Solved);
    assert_eq!(check_solution(&p, &["d4"]), PuzzleVerdict::Failed);
}

#[test]
fn solucion_de_varias_jugadas_progresa_por_jugada_de_usuario() {
    let p = Puzzle {
        id: "horquilla".into(),
        fen: "6k1/5ppp/8/3q1N2/8/8/8/6K1 w - - 0 1".into(),
        solution: vec!["Ne7+".into(), "Kf8".into(), "Nxd5".into()],
        themes: vec!["horquilla".into()],
        rating: 900,
    };
    // Primera jugada correcta, falta la segunda: en curso.
    assert_eq!(check_solution(&p, &["Ne7+"]), PuzzleVerdict::InProgress);
    // Las dos jugadas del usuario correctas: resuelto.
    assert_eq!(
        check_solution(&p, &["Ne7+", "Nxd5"]),
        PuzzleVerdict::Solved
    );
    // Segunda jugada de usuario distinta: fallo (la respuesta del rival
    // no la juega el usuario, no forma parte de `moves`).
    assert_eq!(
        check_solution(&p, &["Ne7+", "Qxg7"]),
        PuzzleVerdict::Failed
    );
    // La respuesta del rival jugada como si fuera del usuario: fallo.
    assert_eq!(
        check_solution(&p, &["Ne7+", "Kf8"]),
        PuzzleVerdict::Failed
    );
}

#[test]
fn sin_jugadas_esta_en_curso_y_de_mas_es_fallo() {
    let p = puzzle_qg1();
    assert_eq!(check_solution(&p, &[] as &[&str]), PuzzleVerdict::InProgress);
    assert_eq!(
        check_solution(&p, &["Nxe5", "d4"]),
        PuzzleVerdict::Failed
    );
}

#[test]
fn puzzle_sin_solucion_nunca_se_resuelve() {
    // M-7: con la solución vacía no hay jugadas que verificar; sin la
    // guardia, `check_solution(&p, &[])` daba `Solved` por construcción.
    let p = Puzzle {
        id: "vacio".into(),
        fen: "8/8/8/8/8/8/8/8 w - - 0 1".into(),
        solution: vec![],
        themes: vec![],
        rating: 900,
    };
    assert_eq!(check_solution(&p, &[] as &[&str]), PuzzleVerdict::Failed);
    assert_eq!(check_solution(&p, &["e4"]), PuzzleVerdict::Failed);
}
