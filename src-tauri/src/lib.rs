//! Jot keeps its data in the webview's local storage; the Rust side only opens the window.

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("error while running Jot");
}
