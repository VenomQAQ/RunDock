use crate::git::{self, GitOverview};
use crate::models::{
    AiConfig, AiScanResult, AppStateSnapshot, AppStore, EnvFileEntry, EnvVar, LogLine, Project,
    ProjectCategory, ProjectOrderItem, RunningTaskInfo, make_task_key,
};
use crate::port::check_ports_listening;
use crate::process::ProcessManager;
use crate::scanner::{
    fetch_ai_models as scanner_fetch_ai_models, scan_project_local, scan_project_with_ai,
    test_ai_connection,
};
use crate::storage::save_store;
use chrono::Utc;
use std::collections::HashMap;
use std::path::Path;
use std::process::Command;
use std::sync::Arc;
use tauri::{AppHandle, Manager, State, Theme};
use tokio::sync::RwLock;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// Strip Windows `\\?\` verbatim path prefix returned by `std::fs::canonicalize`
/// so stored paths remain clean and compatible with `cmd.exe`, Git, and Node tools.
fn normalize_canonical_path(path: String) -> String {
    #[cfg(target_os = "windows")]
    {
        if let Some(unc) = path.strip_prefix(r"\\?\UNC\") {
            return format!(r"\\{}", unc);
        }
        if let Some(stripped) = path.strip_prefix(r"\\?\") {
            return stripped.to_string();
        }
    }
    path
}

pub struct AppState {
    pub store: Arc<RwLock<AppStore>>,
    pub processes: ProcessManager,
}

#[tauri::command]
pub async fn get_app_state(state: State<'_, AppState>) -> Result<AppStateSnapshot, String> {
    let store = state.store.read().await.clone();
    let tasks = state.processes.list_tasks().await;
    Ok(AppStateSnapshot { store, tasks })
}

#[tauri::command]
pub async fn import_projects(
    paths: Vec<String>,
    category_id: Option<String>,
    state: State<'_, AppState>,
) -> Result<Vec<Project>, String> {
    let mut store = state.store.write().await;
    let mut added = Vec::new();

    for raw_path in paths {
        let canonical = normalize_canonical_path(
            std::fs::canonicalize(&raw_path)
                .map(|p| p.to_string_lossy().to_string())
                .unwrap_or(raw_path),
        );

        #[cfg(target_os = "windows")]
        let already_exists = store
            .projects
            .iter()
            .any(|p| p.path.eq_ignore_ascii_case(&canonical));
        #[cfg(not(target_os = "windows"))]
        let already_exists = store.projects.iter().any(|p| p.path == canonical);

        if already_exists {
            continue;
        }

        if let Ok(mut proj) = scan_project_local(&canonical) {
            proj.category_id = category_id.clone();
            store.projects.push(proj.clone());
            added.push(proj);
        }
    }

    save_store(&store)?;
    Ok(added)
}

#[tauri::command]
pub async fn save_categories_and_order(
    categories: Vec<ProjectCategory>,
    project_orders: Vec<ProjectOrderItem>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let mut store = state.store.write().await;
    store.categories = categories;

    // Reorder projects according to project_orders and update their category_id
    let mut existing_map: HashMap<String, Project> = store
        .projects
        .drain(..)
        .map(|p| (p.id.clone(), p))
        .collect();

    let mut reordered = Vec::with_capacity(existing_map.len());
    for item in project_orders {
        if let Some(mut proj) = existing_map.remove(&item.id) {
            proj.category_id = item.category_id;
            reordered.push(proj);
        }
    }
    // Keep any remaining projects that weren't in the order list
    for (_, proj) in existing_map {
        reordered.push(proj);
    }
    // Sync child subprojects' category_id to match their parent project
    let parent_cat_map: HashMap<String, Option<String>> = reordered
        .iter()
        .filter(|p| p.parent_id.is_none())
        .map(|p| (p.id.clone(), p.category_id.clone()))
        .collect();
    for proj in &mut reordered {
        if let Some(pid) = &proj.parent_id {
            if let Some(cat) = parent_cat_map.get(pid) {
                proj.category_id = cat.clone();
            }
        }
    }
    store.projects = reordered;

    save_store(&store)?;
    Ok(())
}

#[tauri::command]
pub async fn create_subproject(
    parent_id: String,
    name: String,
    path: String,
    state: State<'_, AppState>,
) -> Result<Project, String> {
    let (parent_path, parent_category_id) = {
        let store = state.store.read().await;
        let parent = store
            .projects
            .iter()
            .find(|p| p.id == parent_id)
            .ok_or_else(|| "父项目不存在".to_string())?;
        if parent.parent_id.is_some() {
            return Err("子模块下不支持再嵌套子模块".to_string());
        }
        (parent.path.clone(), parent.category_id.clone())
    };

    let raw = path.trim();
    let resolved = if raw.is_empty() {
        std::path::PathBuf::from(&parent_path)
    } else {
        let p = std::path::PathBuf::from(raw);
        if p.is_absolute() {
            p
        } else {
            std::path::PathBuf::from(&parent_path).join(p)
        }
    };

    let resolved_str = normalize_canonical_path(
        std::fs::canonicalize(&resolved)
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_else(|_| resolved.to_string_lossy().to_string()),
    );
    let mut sub = scan_project_local(&resolved_str)?;
    let trimmed_name = name.trim();
    if !trimmed_name.is_empty() {
        sub.name = trimmed_name.to_string();
    }
    sub.parent_id = Some(parent_id);
    sub.category_id = parent_category_id;

    let mut store = state.store.write().await;
    store.projects.push(sub.clone());
    save_store(&store)?;
    Ok(sub)
}

#[tauri::command]
pub async fn update_project(
    mut project: Project,
    state: State<'_, AppState>,
) -> Result<Project, String> {
    project.updated_at = Utc::now().timestamp_millis();
    let mut store = state.store.write().await;
    if let Some(existing) = store.projects.iter_mut().find(|p| p.id == project.id) {
        *existing = project.clone();
    } else {
        return Err("项目不存在".to_string());
    }
    save_store(&store)?;
    Ok(project)
}

#[tauri::command]
pub async fn delete_project(
    project_id: String,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<(), String> {
    // Also collect any child subprojects to stop and remove cleanly
    let ids_to_remove: Vec<String> = {
        let store = state.store.read().await;
        let mut ids = vec![project_id.clone()];
        for p in &store.projects {
            if p.parent_id.as_deref() == Some(project_id.as_str()) {
                ids.push(p.id.clone());
            }
        }
        ids
    };

    for id in &ids_to_remove {
        state.processes.stop_project_commands(&app, id).await;
    }

    let mut store = state.store.write().await;
    store.projects.retain(|p| !ids_to_remove.contains(&p.id));
    save_store(&store)?;
    Ok(())
}

#[tauri::command]
pub async fn rescan_project_local(
    project_id: String,
    state: State<'_, AppState>,
) -> Result<AiScanResult, String> {
    let path = {
        let store = state.store.read().await;
        store
            .projects
            .iter()
            .find(|p| p.id == project_id)
            .map(|p| p.path.clone())
            .ok_or_else(|| "项目不存在".to_string())?
    };

    let scanned = scan_project_local(&path)?;
    Ok(AiScanResult {
        name: Some(scanned.name),
        tech_stack: scanned.tech_stack,
        package_manager: scanned.package_manager,
        notes: scanned.notes,
        commands: scanned.commands,
        subprojects: Vec::new(),
    })
}

#[tauri::command]
pub async fn scan_project_ai(
    project_id: String,
    state: State<'_, AppState>,
) -> Result<AiScanResult, String> {
    let (path, ai_config) = {
        let store = state.store.read().await;
        let project = store
            .projects
            .iter()
            .find(|p| p.id == project_id)
            .ok_or_else(|| "项目不存在".to_string())?;
        (project.path.clone(), store.ai_config.clone())
    };

    scan_project_with_ai(&path, &ai_config).await
}

#[tauri::command]
pub async fn save_ai_config(
    config: AiConfig,
    state: State<'_, AppState>,
) -> Result<AiConfig, String> {
    let mut store = state.store.write().await;
    store.ai_config = config.clone();
    save_store(&store)?;
    Ok(config)
}

#[tauri::command]
pub async fn test_ai_config(config: AiConfig) -> Result<String, String> {
    test_ai_connection(&config).await
}

#[tauri::command]
pub async fn fetch_ai_models(config: AiConfig) -> Result<Vec<String>, String> {
    scanner_fetch_ai_models(&config).await
}

#[tauri::command]
pub async fn set_theme(
    theme: String,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<String, String> {
    let normalized = if theme == "light" { "light" } else { "dark" }.to_string();
    let mut store = state.store.write().await;
    store.theme = normalized.clone();
    save_store(&store)?;
    if let Some(window) = app.get_webview_window("main") {
        let native_theme = if normalized == "light" {
            Theme::Light
        } else {
            Theme::Dark
        };
        let _ = window.set_theme(Some(native_theme));
        #[cfg(target_os = "windows")]
        {
            let _ = window_vibrancy::apply_mica(&window, Some(normalized != "light"));
        }
    }
    Ok(normalized)
}

#[tauri::command]
pub async fn start_command(
    project_id: String,
    command_id: String,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<RunningTaskInfo, String> {
    let (project, command) = {
        let store = state.store.read().await;
        let project = store
            .projects
            .iter()
            .find(|p| p.id == project_id)
            .cloned()
            .ok_or_else(|| "项目不存在".to_string())?;
        let command = project
            .commands
            .iter()
            .find(|c| c.id == command_id)
            .cloned()
            .ok_or_else(|| "命令不存在".to_string())?;
        (project, command)
    };

    state.processes.start_command(app, &project, &command).await
}

#[tauri::command]
pub async fn stop_command(
    project_id: String,
    command_id: String,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let key = make_task_key(&project_id, &command_id);
    state.processes.stop_command(&app, &key).await
}

#[tauri::command]
pub async fn restart_command(
    project_id: String,
    command_id: String,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<RunningTaskInfo, String> {
    let key = make_task_key(&project_id, &command_id);
    state.processes.stop_command(&app, &key).await?;
    start_command(project_id, command_id, app, state).await
}

#[tauri::command]
pub async fn stop_all_commands(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    state.processes.stop_all(&app).await;
    Ok(())
}

#[tauri::command]
pub async fn get_running_tasks(
    state: State<'_, AppState>,
) -> Result<Vec<RunningTaskInfo>, String> {
    Ok(state.processes.list_tasks().await)
}

#[tauri::command]
pub async fn get_task_logs(
    project_id: String,
    command_id: String,
    state: State<'_, AppState>,
) -> Result<Vec<LogLine>, String> {
    let key = make_task_key(&project_id, &command_id);
    Ok(state.processes.get_logs(&key).await)
}

#[tauri::command]
pub async fn clear_task_logs(
    project_id: String,
    command_id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let key = make_task_key(&project_id, &command_id);
    state.processes.clear_logs(&key).await;
    Ok(())
}

#[tauri::command]
pub async fn write_process_stdin(
    project_id: String,
    command_id: String,
    input: String,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<(), String> {
    state
        .processes
        .write_stdin(&app, &project_id, &command_id, &input)
        .await
}

#[tauri::command]
pub async fn run_project_shell(
    project_id: String,
    work_dir: String,
    command: String,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<RunningTaskInfo, String> {
    state
        .processes
        .run_project_shell_command(app, &project_id, &work_dir, &command)
        .await
}

#[tauri::command]
pub async fn git_get_overview(path: String) -> Result<GitOverview, String> {
    git::get_overview(&path).await
}

#[tauri::command]
pub async fn git_checkout(path: String, branch: String, is_remote: bool) -> Result<String, String> {
    git::checkout_branch(&path, &branch, is_remote).await
}

#[tauri::command]
pub async fn git_create_branch(path: String, name: String) -> Result<String, String> {
    git::create_branch(&path, &name).await
}

#[tauri::command]
pub async fn git_delete_branch(path: String, name: String, force: bool) -> Result<String, String> {
    git::delete_branch(&path, &name, force).await
}

#[tauri::command]
pub async fn git_pull(path: String) -> Result<String, String> {
    git::pull(&path).await
}

#[tauri::command]
pub async fn git_push(path: String) -> Result<String, String> {
    git::push(&path).await
}

#[tauri::command]
pub async fn git_fetch(path: String) -> Result<String, String> {
    git::fetch(&path).await
}

#[tauri::command]
pub async fn git_stage(path: String, files: Vec<String>) -> Result<(), String> {
    git::stage_files(&path, files).await
}

#[tauri::command]
pub async fn git_unstage(path: String, files: Vec<String>) -> Result<(), String> {
    git::unstage_files(&path, files).await
}

#[tauri::command]
pub async fn git_discard(path: String, file_path: String, untracked: bool) -> Result<(), String> {
    git::discard_file(&path, &file_path, untracked).await
}

#[tauri::command]
pub async fn git_commit(
    path: String,
    message: String,
    amend: bool,
    push_after: bool,
) -> Result<String, String> {
    git::commit(&path, &message, amend, push_after).await
}

#[tauri::command]
pub async fn git_diff(path: String, file_path: String, staged: bool) -> Result<String, String> {
    git::get_file_diff(&path, &file_path, staged).await
}

#[tauri::command]
pub async fn git_generate_commit_message(
    path: String,
    state: State<'_, AppState>,
) -> Result<String, String> {
    let ai_config = state.store.read().await.ai_config.clone();
    git::generate_commit_message(&path, &ai_config).await
}

#[tauri::command]
pub async fn check_ports(ports: Vec<u16>) -> Result<HashMap<u16, bool>, String> {
    let res = tokio::task::spawn_blocking(move || check_ports_listening(&ports))
        .await
        .map_err(|e| format!("端口检测任务失败: {}", e))?;
    Ok(res)
}

#[tauri::command]
pub fn open_in_finder(path: String) -> Result<(), String> {
    if !Path::new(&path).exists() {
        return Err("路径不存在".to_string());
    }
    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg(&path)
            .spawn()
            .map_err(|e| format!("打开 Finder 失败: {}", e))?;
    }
    #[cfg(target_os = "windows")]
    {
        let normalized = path.replace('/', "\\");
        Command::new("explorer")
            .arg(&normalized)
            .spawn()
            .map_err(|e| format!("打开资源管理器失败: {}", e))?;
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        Command::new("xdg-open")
            .arg(&path)
            .spawn()
            .map_err(|e| format!("打开文件管理器失败: {}", e))?;
    }
    Ok(())
}

#[tauri::command]
pub fn open_in_terminal(path: String) -> Result<(), String> {
    if !Path::new(&path).exists() {
        return Err("路径不存在".to_string());
    }
    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .args(["-a", "Terminal", &path])
            .spawn()
            .map_err(|e| format!("打开终端失败: {}", e))?;
    }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        let normalized = path.replace('/', "\\");
        // Prefer Windows Terminal if installed; fall back to PowerShell / cmd
        let wt_res = Command::new("wt.exe").args(["-d", &normalized]).spawn();
        if wt_res.is_err() {
            Command::new("cmd")
                .args(["/C", "start", "", "/D", &normalized, "powershell.exe", "-NoExit"])
                .creation_flags(CREATE_NO_WINDOW)
                .spawn()
                .or_else(|_| {
                    Command::new("cmd")
                        .args(["/C", "start", "", "/D", &normalized, "cmd.exe"])
                        .creation_flags(CREATE_NO_WINDOW)
                        .spawn()
                })
                .map_err(|e| format!("打开终端失败: {}", e))?;
        }
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        Command::new("x-terminal-emulator")
            .current_dir(&path)
            .spawn()
            .map_err(|e| format!("打开终端失败: {}", e))?;
    }
    Ok(())
}

#[tauri::command]
pub fn open_url(url: String) -> Result<(), String> {
    if !url.starts_with("http://") && !url.starts_with("https://") {
        return Err("仅支持打开 http/https 链接".to_string());
    }
    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg(&url)
            .spawn()
            .map_err(|e| format!("打开浏览器失败: {}", e))?;
    }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        Command::new("rundll32")
            .args(["url.dll,FileProtocolHandler", &url])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| format!("打开浏览器失败: {}", e))?;
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        Command::new("xdg-open")
            .arg(&url)
            .spawn()
            .map_err(|e| format!("打开浏览器失败: {}", e))?;
    }
    Ok(())
}

#[tauri::command]
pub fn get_project_env_files(
    project_path: String,
    cwd: Option<String>,
    command_name: String,
    command_str: String,
) -> Result<Vec<EnvFileEntry>, String> {
    let mut dir = std::path::PathBuf::from(&project_path);
    if let Some(sub) = cwd {
        let trimmed = sub.trim();
        if !trimmed.is_empty() {
            dir = dir.join(trimmed);
        }
    }
    if !dir.exists() || !dir.is_dir() {
        return Ok(Vec::new());
    }

    let env_tokens = extract_env_tokens(&command_name, &command_str);
    let mut entries: Vec<EnvFileEntry> = Vec::new();

    if let Ok(read_dir) = std::fs::read_dir(&dir) {
        for entry in read_dir.flatten() {
            let fname = entry.file_name().to_string_lossy().to_string();
            if !fname.starts_with(".env") {
                continue;
            }
            let fpath = entry.path();
            if !fpath.is_file() {
                continue;
            }
            let Ok(content) = std::fs::read_to_string(&fpath) else {
                continue;
            };
            let vars = parse_env_content(&content);
            let matched = is_env_file_matched(&fname, &env_tokens);
            entries.push(EnvFileEntry {
                file_name: fname,
                full_path: fpath.to_string_lossy().to_string(),
                matched,
                vars,
            });
        }
    }

    // Sort: matched first (specific before base .env), then alphabetical
    entries.sort_by(|a, b| {
        let score = |e: &EnvFileEntry| -> (u8, usize, String) {
            let rank = if e.matched && e.file_name != ".env" {
                0
            } else if e.matched {
                1
            } else if e.file_name == ".env" {
                2
            } else {
                3
            };
            (rank, e.file_name.len(), e.file_name.clone())
        };
        score(a).cmp(&score(b))
    });

    Ok(entries)
}

fn extract_env_tokens(name: &str, cmd: &str) -> Vec<String> {
    let combined = format!("{} {}", name.to_lowercase(), cmd.to_lowercase());
    let mut tokens = Vec::new();

    // Extract explicit --mode xxx or --env xxx
    let parts: Vec<&str> = combined.split_whitespace().collect();
    for i in 0..parts.len() {
        if (parts[i] == "--mode" || parts[i] == "-m" || parts[i] == "--env") && i + 1 < parts.len() {
            let val = parts[i + 1].trim_matches(|c| c == '"' || c == '\'');
            if !val.is_empty() {
                tokens.push(val.to_string());
            }
        }
        if let Some(val) = parts[i].strip_prefix("--mode=") {
            tokens.push(val.trim_matches(|c| c == '"' || c == '\'').to_string());
        }
        // Extract colon suffix like build:uat / dev:test / start:master
        if let Some((_, suffix)) = parts[i].split_once(':') {
            let clean = suffix.trim_matches(|c: char| !c.is_alphanumeric() && c != '-' && c != '_');
            if !clean.is_empty() {
                tokens.push(clean.to_string());
            }
        }
    }

    let known = [
        ("uat", vec!["uat"]),
        ("test", vec!["test", "testing", "qa"]),
        ("sit", vec!["sit"]),
        ("pre", vec!["pre", "preview", "staging", "stage"]),
        ("staging", vec!["staging", "stage", "pre"]),
        ("master", vec!["master", "prod", "production"]),
        ("prod", vec!["prod", "production", "master"]),
        ("production", vec!["production", "prod"]),
        ("dev", vec!["dev", "development", "local"]),
        ("development", vec!["development", "dev", "local"]),
        ("local", vec!["local", "development", "dev"]),
    ];

    for (kw, aliases) in known {
        let has_kw = combined.contains(&format!(":{}", kw))
            || combined.contains(&format!("-{}", kw))
            || combined.contains(&format!("({})", kw))
            || parts.iter().any(|p| *p == kw);
        if has_kw {
            for a in aliases {
                if !tokens.iter().any(|t| t == a) {
                    tokens.push(a.to_string());
                }
            }
        }
    }

    if tokens.is_empty() && (combined.contains("build") || combined.contains("release")) {
        tokens.push("production".to_string());
        tokens.push("prod".to_string());
    }

    tokens
}

fn is_env_file_matched(file_name: &str, tokens: &[String]) -> bool {
    if file_name == ".env" {
        return true;
    }
    let lower = file_name.to_lowercase();
    let suffix = lower.trim_start_matches(".env.");
    if suffix == lower {
        return false;
    }
    tokens.iter().any(|t| {
        suffix == t
            || suffix == format!("{}.local", t)
            || suffix.starts_with(&format!("{}.", t))
    })
}

fn parse_env_content(content: &str) -> Vec<EnvVar> {
    let mut vars = Vec::new();
    for line in content.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        let cleaned = trimmed.strip_prefix("export ").unwrap_or(trimmed);
        if let Some((k, v)) = cleaned.split_once('=') {
            let key = k.trim().to_string();
            let mut val = v.trim().to_string();
            if (val.starts_with('"') && val.ends_with('"') && val.len() >= 2)
                || (val.starts_with('\'') && val.ends_with('\'') && val.len() >= 2)
            {
                val = val[1..val.len() - 1].to_string();
            }
            if !key.is_empty() {
                vars.push(EnvVar { key, value: val });
            }
        }
    }
    vars
}
