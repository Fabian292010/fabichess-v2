//! Punto de entrada de la app Tauri de FabiChess v2.

mod commands;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(commands::GameState::default())
        .invoke_handler(tauri::generate_handler![
            commands::new_game,
            commands::legal_moves,
            commands::make_move,
            commands::analyze_position,
            commands::best_move,
            commands::import_pgn,
            commands::classify_move,
            commands::accuracy,
            commands::narrate,
            commands::book_move,
            commands::check_solution,
            commands::get_plan_day,
            commands::save_progress,
            commands::load_progress,
        ])
        .run(tauri::generate_context!())
        .expect("error al arrancar FabiChess v2");
}
