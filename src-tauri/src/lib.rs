mod commands;
mod git;
mod models;
mod port;
mod process;
mod scanner;
mod storage;

use commands::AppState;
use process::ProcessManager;
use std::sync::Arc;
use storage::load_store;
use tauri::{Manager, RunEvent, Theme, WindowEvent};
use tokio::sync::RwLock;
#[cfg(target_os = "macos")]
use window_vibrancy::{NSVisualEffectMaterial, apply_vibrancy};
#[cfg(target_os = "windows")]
use window_vibrancy::apply_mica;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let initial_store = load_store();
    let initial_theme = initial_store.theme.clone();
    let process_manager = ProcessManager::new();
    let app_state = AppState {
        store: Arc::new(RwLock::new(initial_store)),
        processes: process_manager.clone(),
    };

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(app_state)
        .setup(move |app| {
            if let Some(window) = app.get_webview_window("main") {
                let native_theme = if initial_theme == "light" {
                    Theme::Light
                } else {
                    Theme::Dark
                };
                let _ = window.set_theme(Some(native_theme));
                #[cfg(target_os = "macos")]
                {
                    let _ = apply_vibrancy(&window, NSVisualEffectMaterial::Sidebar, None, Some(12.0));
                }
                #[cfg(target_os = "windows")]
                {
                    let _ = apply_mica(&window, Some(initial_theme != "light"));
                }
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_app_state,
            commands::import_projects,
            commands::create_subproject,
            commands::save_categories_and_order,
            commands::update_project,
            commands::delete_project,
            commands::rescan_project_local,
            commands::scan_project_ai,
            commands::save_ai_config,
            commands::test_ai_config,
            commands::fetch_ai_models,
            commands::set_theme,
            commands::start_command,
            commands::stop_command,
            commands::restart_command,
            commands::stop_all_commands,
            commands::get_running_tasks,
            commands::get_task_logs,
            commands::clear_task_logs,
            commands::write_process_stdin,
            commands::run_project_shell,
            commands::check_ports,
            commands::open_in_finder,
            commands::open_in_terminal,
            commands::open_url,
            commands::get_project_env_files,
            commands::git_get_overview,
            commands::git_checkout,
            commands::git_create_branch,
            commands::git_delete_branch,
            commands::git_pull,
            commands::git_push,
            commands::git_fetch,
            commands::git_stage,
            commands::git_unstage,
            commands::git_discard,
            commands::git_commit,
            commands::git_diff,
            commands::git_generate_commit_message,
        ])
        .on_window_event(move |window, event| {
            if let WindowEvent::CloseRequested { .. } = event {
                let state = window.state::<AppState>();
                state.processes.stop_all_sync();
            }
        })
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    let pm_for_exit = process_manager;
    app.run(move |_app_handle, event| match event {
        RunEvent::ExitRequested { .. } | RunEvent::Exit => {
            pm_for_exit.stop_all_sync();
        }
        _ => {}
    });
}
