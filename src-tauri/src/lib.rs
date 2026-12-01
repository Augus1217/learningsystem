// lib.rs — Tauri 2 標準入口（實際建構在這裡）
// main.rs 會呼叫 lib::run()，避免重複宣告。

mod models;
mod ai;
mod ai_client;
mod storage;
mod timeutil;
mod commands;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            commands::get_data,
            commands::save_data,
            commands::export_data,
            commands::export_data_with_plugins,
            commands::read_text_file,
            commands::preview_import,
            commands::import_data,
            commands::current_data_path,
            commands::storage_info,
            commands::fetch_timetable,
            commands::add_question,
            commands::update_question,
            commands::delete_question,
            commands::add_subject,
            commands::update_subject,
            commands::delete_subject,
            commands::add_error_cause,
            commands::add_tag,
            commands::get_ai_settings,
            commands::save_ai_settings,
            commands::list_ollama_models,
            commands::ocr_image,
            commands::grade_answer,
            commands::pick_pdf,
            commands::pick_save_json,
            commands::pick_open_json,
            commands::import_textbook,
            commands::delete_textbook,
            commands::analyze_weakness,
            commands::generate_drills,
            commands::update_drill,
            commands::delete_drill,
            commands::delete_weakness_report,
        ])
        .run(tauri::generate_context!())
        .expect("啟動 Tauri 應用失敗");
}