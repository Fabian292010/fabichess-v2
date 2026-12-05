//! Punto de entrada de la app Tauri de FabiChess v2.

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("error al arrancar FabiChess v2");
}
