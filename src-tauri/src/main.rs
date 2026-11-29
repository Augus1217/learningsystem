// main.rs — Tauri 應用入口，實際建構在 lib.rs。
// 用 cfg 避免在非桌面目標編譯時出錯。

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    learningsystem_lib::run();
}