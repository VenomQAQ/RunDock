use crate::models::{
    CommandKind, LogBatchEvent, LogLine, ProcessStatus, Project, ProjectCommand, RunningTaskInfo,
    make_task_key,
};
use crate::port::extract_ports_from_line;
use chrono::Utc;
use std::collections::{HashMap, VecDeque};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::Arc;
use std::time::Duration;
use tauri::{AppHandle, Emitter};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::Command;
use tokio::sync::{RwLock, mpsc};

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// Build a cross-platform shell command configured for ANSI colors, developer tool PATHs,
/// hidden console window on Windows, and dedicated process session on Unix.
fn build_shell_command(work_dir: &Path, command_str: &str) -> Command {
    #[cfg(unix)]
    let mut cmd = {
        let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".to_string());
        let mut c = Command::new(&shell);
        c.arg("-l").arg("-c").arg(command_str);

        let home = std::env::var("HOME").unwrap_or_default();
        let current_path = std::env::var("PATH").unwrap_or_default();
        let fallback_paths = format!(
            "{}/.cargo/bin:/opt/homebrew/bin:/usr/local/bin:{}/.volta/bin:{}/.fnm/current/bin:{}",
            home, home, home, current_path
        );
        c.env("PATH", fallback_paths);

        unsafe {
            c.pre_exec(|| {
                libc::setsid();
                Ok(())
            });
        }
        c
    };

    #[cfg(target_os = "windows")]
    let mut cmd = {
        let comspec = std::env::var("COMSPEC").unwrap_or_else(|_| "cmd.exe".to_string());
        let mut c = Command::new(&comspec);
        // /D disables AutoRun registry commands; /C runs the command and exits.
        // raw_arg passes the user command verbatim without extra Rust quote escaping.
        c.arg("/D").arg("/C").raw_arg(command_str);
        c.creation_flags(CREATE_NO_WINDOW);

        let user_profile = std::env::var("USERPROFILE").unwrap_or_default();
        let current_path = std::env::var("PATH").unwrap_or_default();
        if !user_profile.is_empty() {
            let extra = format!(
                "{}\\.cargo\\bin;{}\\.volta\\bin;{}",
                user_profile, user_profile, current_path
            );
            c.env("PATH", extra);
        }
        c.env("PYTHONUTF8", "1");
        c.env("PYTHONIOENCODING", "utf-8");
        c
    };

    cmd.current_dir(work_dir)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .stdin(Stdio::piped())
        .env("FORCE_COLOR", "1")
        .env("CLICOLOR_FORCE", "1")
        .env("TERM", "xterm-256color");

    cmd
}

const MAX_LOG_LINES: usize = 5000;
const BATCH_INTERVAL_MS: u64 = 50;
const BATCH_MAX_LINES: usize = 120;

struct TaskRecord {
    info: RunningTaskInfo,
    logs: VecDeque<LogLine>,
    next_seq: u64,
    stdin_tx: Option<mpsc::Sender<String>>,
}

#[derive(Clone, Default)]
pub struct ProcessManager {
    tasks: Arc<RwLock<HashMap<String, TaskRecord>>>,
}

impl ProcessManager {
    pub fn new() -> Self {
        Self {
            tasks: Arc::new(RwLock::new(HashMap::new())),
        }
    }

    pub async fn list_tasks(&self) -> Vec<RunningTaskInfo> {
        let map = self.tasks.read().await;
        map.values().map(|r| r.info.clone()).collect()
    }

    pub async fn get_logs(&self, task_key: &str) -> Vec<LogLine> {
        let map = self.tasks.read().await;
        map.get(task_key)
            .map(|r| r.logs.iter().cloned().collect())
            .unwrap_or_default()
    }

    pub async fn clear_logs(&self, task_key: &str) {
        let mut map = self.tasks.write().await;
        if let Some(rec) = map.get_mut(task_key) {
            rec.logs.clear();
        }
    }

    pub async fn write_stdin(
        &self,
        app: &AppHandle,
        project_id: &str,
        command_id: &str,
        input: &str,
    ) -> Result<(), String> {
        let task_key = make_task_key(project_id, command_id);
        let (tx, echo_line) = {
            let mut map = self.tasks.write().await;
            let rec = map
                .get_mut(&task_key)
                .ok_or_else(|| "当前没有正在运行的进程".to_string())?;
            if rec.info.status != ProcessStatus::Running {
                return Err("进程已停止，无法输入".to_string());
            }
            let tx = rec
                .stdin_tx
                .clone()
                .ok_or_else(|| "该进程不支持标准输入".to_string())?;
            let seq = rec.next_seq;
            rec.next_seq += 1;
            let line = LogLine {
                seq,
                ts: Utc::now().timestamp_millis(),
                stream: "system".to_string(),
                text: format!("❯ {}", input.trim_end_matches(&['\r', '\n'][..])),
            };
            if rec.logs.len() >= MAX_LOG_LINES {
                rec.logs.pop_front();
            }
            rec.logs.push_back(line.clone());
            (tx, line)
        };

        let payload = if input.ends_with('\n') {
            input.to_string()
        } else {
            format!("{}\n", input)
        };
        tx.send(payload)
            .await
            .map_err(|_| "写入进程标准输入失败".to_string())?;

        let _ = app.emit(
            "task-log-batch",
            &LogBatchEvent {
                task_key,
                project_id: project_id.to_string(),
                command_id: command_id.to_string(),
                lines: vec![echo_line],
            },
        );
        Ok(())
    }

    pub async fn run_project_shell_command(
        &self,
        app: AppHandle,
        project_id: &str,
        work_dir: &str,
        command_str: &str,
    ) -> Result<RunningTaskInfo, String> {
        let cmd_id = "__shell__".to_string();
        let task_key = make_task_key(project_id, &cmd_id);

        // If a previous shell command is still running, stop it first or tell user
        {
            let map = self.tasks.read().await;
            if let Some(existing) = map.get(&task_key) {
                if existing.info.status == ProcessStatus::Running {
                    return Err("上一条终端命令仍在执行中，可按停止/Ctrl+C 中断后再输入".to_string());
                }
            }
        }

        let dir_path = PathBuf::from(work_dir);
        if !dir_path.exists() || !dir_path.is_dir() {
            return Err(format!("工作目录不存在: {}", work_dir));
        }

        let mut cmd = build_shell_command(&dir_path, command_str);

        let mut child = cmd
            .spawn()
            .map_err(|e| format!("执行终端命令失败: {}", e))?;

        let pid = child.id();
        let now = Utc::now().timestamp_millis();

        let (stdin_tx, mut stdin_rx) = mpsc::channel::<String>(64);
        if let Some(mut child_stdin) = child.stdin.take() {
            tokio::spawn(async move {
                while let Some(input) = stdin_rx.recv().await {
                    if child_stdin.write_all(input.as_bytes()).await.is_err() {
                        break;
                    }
                    let _ = child_stdin.flush().await;
                }
            });
        }

        let info = RunningTaskInfo {
            task_key: task_key.clone(),
            project_id: project_id.to_string(),
            command_id: cmd_id.clone(),
            command_name: "项目终端".to_string(),
            kind: CommandKind::Build,
            pid,
            status: ProcessStatus::Running,
            started_at: now,
            ended_at: None,
            exit_code: None,
            detected_ports: Vec::new(),
            expected_port: None,
        };

        // Append to existing shell log history rather than wiping previous commands
        let prompt_line = {
            let mut map = self.tasks.write().await;
            let rec = map.entry(task_key.clone()).or_insert_with(|| TaskRecord {
                info: info.clone(),
                logs: VecDeque::with_capacity(256),
                next_seq: 1,
                stdin_tx: None,
            });
            rec.info = info.clone();
            rec.stdin_tx = Some(stdin_tx);
            let seq = rec.next_seq;
            rec.next_seq += 1;
            let line = LogLine {
                seq,
                ts: now,
                stream: "system".to_string(),
                text: format!("$ {}", command_str),
            };
            if rec.logs.len() >= MAX_LOG_LINES {
                rec.logs.pop_front();
            }
            rec.logs.push_back(line.clone());
            line
        };

        let _ = app.emit("task-status", &info);
        let _ = app.emit(
            "task-log-batch",
            &LogBatchEvent {
                task_key: task_key.clone(),
                project_id: project_id.to_string(),
                command_id: cmd_id.clone(),
                lines: vec![prompt_line],
            },
        );

        let stdout = child.stdout.take();
        let stderr = child.stderr.take();
        let (tx, mut rx) = mpsc::channel::<(String, String)>(1024);

        if let Some(out) = stdout {
            let tx_out = tx.clone();
            tokio::spawn(async move {
                let mut reader = BufReader::new(out);
                let mut buf = Vec::with_capacity(512);
                loop {
                    buf.clear();
                    match reader.read_until(b'\n', &mut buf).await {
                        Ok(0) => break,
                        Ok(_) => {
                            let line = String::from_utf8_lossy(&buf)
                                .trim_end_matches(&['\r', '\n'][..])
                                .to_string();
                            if tx_out.send(("stdout".to_string(), line)).await.is_err() {
                                break;
                            }
                        }
                        Err(_) => break,
                    }
                }
            });
        }

        if let Some(err) = stderr {
            let tx_err = tx.clone();
            tokio::spawn(async move {
                let mut reader = BufReader::new(err);
                let mut buf = Vec::with_capacity(512);
                loop {
                    buf.clear();
                    match reader.read_until(b'\n', &mut buf).await {
                        Ok(0) => break,
                        Ok(_) => {
                            let line = String::from_utf8_lossy(&buf)
                                .trim_end_matches(&['\r', '\n'][..])
                                .to_string();
                            if tx_err.send(("stderr".to_string(), line)).await.is_err() {
                                break;
                            }
                        }
                        Err(_) => break,
                    }
                }
            });
        }
        drop(tx);

        let tasks_for_logs = self.tasks.clone();
        let app_for_logs = app.clone();
        let key_for_logs = task_key.clone();
        let proj_id_for_logs = project_id.to_string();
        let cmd_id_for_logs = cmd_id.clone();

        tokio::spawn(async move {
            let mut batch: Vec<LogLine> = Vec::with_capacity(BATCH_MAX_LINES);
            let mut interval = tokio::time::interval(Duration::from_millis(BATCH_INTERVAL_MS));
            interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);

            loop {
                tokio::select! {
                    maybe_msg = rx.recv() => {
                        match maybe_msg {
                            Some((stream, text)) => {
                                let ts = Utc::now().timestamp_millis();
                                let line = {
                                    let mut map = tasks_for_logs.write().await;
                                    if let Some(rec) = map.get_mut(&key_for_logs) {
                                        let seq = rec.next_seq;
                                        rec.next_seq += 1;
                                        let log_line = LogLine { seq, ts, stream, text };
                                        if rec.logs.len() >= MAX_LOG_LINES {
                                            rec.logs.pop_front();
                                        }
                                        rec.logs.push_back(log_line.clone());
                                        Some(log_line)
                                    } else {
                                        None
                                    }
                                };
                                if let Some(l) = line {
                                    batch.push(l);
                                    if batch.len() >= BATCH_MAX_LINES {
                                        let to_send = std::mem::take(&mut batch);
                                        let _ = app_for_logs.emit("task-log-batch", &LogBatchEvent {
                                            task_key: key_for_logs.clone(),
                                            project_id: proj_id_for_logs.clone(),
                                            command_id: cmd_id_for_logs.clone(),
                                            lines: to_send,
                                        });
                                    }
                                }
                            }
                            None => {
                                if !batch.is_empty() {
                                    let to_send = std::mem::take(&mut batch);
                                    let _ = app_for_logs.emit("task-log-batch", &LogBatchEvent {
                                        task_key: key_for_logs.clone(),
                                        project_id: proj_id_for_logs.clone(),
                                        command_id: cmd_id_for_logs.clone(),
                                        lines: to_send,
                                    });
                                }
                                break;
                            }
                        }
                    }
                    _ = interval.tick() => {
                        if !batch.is_empty() {
                            let to_send = std::mem::take(&mut batch);
                            let _ = app_for_logs.emit("task-log-batch", &LogBatchEvent {
                                task_key: key_for_logs.clone(),
                                project_id: proj_id_for_logs.clone(),
                                command_id: cmd_id_for_logs.clone(),
                                lines: to_send,
                            });
                        }
                    }
                }
            }
        });

        let tasks_for_wait = self.tasks.clone();
        let app_for_wait = app.clone();
        let key_for_wait = task_key.clone();
        let proj_id_for_wait = project_id.to_string();
        let cmd_id_for_wait = cmd_id.clone();

        tokio::spawn(async move {
            let status_res = child.wait().await;
            let ended_at = Utc::now().timestamp_millis();
            let (exit_code, final_status) = match status_res {
                Ok(exit_status) => {
                    let code = exit_status.code();
                    if exit_status.success() {
                        (code, ProcessStatus::Exited)
                    } else {
                        (code, ProcessStatus::Failed)
                    }
                }
                Err(_) => (None, ProcessStatus::Failed),
            };

            let (updated_info, end_line) = {
                let mut map = tasks_for_wait.write().await;
                if let Some(rec) = map.get_mut(&key_for_wait) {
                    if rec.info.pid == pid {
                        rec.info.status = final_status.clone();
                        rec.info.ended_at = Some(ended_at);
                        rec.info.exit_code = exit_code;
                        rec.stdin_tx = None;
                        let line = if final_status == ProcessStatus::Failed {
                            let seq = rec.next_seq;
                            rec.next_seq += 1;
                            let l = LogLine {
                                seq,
                                ts: ended_at,
                                stream: "stderr".to_string(),
                                text: format!(
                                    "✕ 命令退出 (code: {})",
                                    exit_code.map(|c| c.to_string()).unwrap_or_else(|| "signal".into())
                                ),
                            };
                            if rec.logs.len() >= MAX_LOG_LINES {
                                rec.logs.pop_front();
                            }
                            rec.logs.push_back(l.clone());
                            Some(l)
                        } else {
                            None
                        };
                        (Some(rec.info.clone()), line)
                    } else {
                        (None, None)
                    }
                } else {
                    (None, None)
                }
            };

            if let Some(line) = end_line {
                let _ = app_for_wait.emit(
                    "task-log-batch",
                    &LogBatchEvent {
                        task_key: key_for_wait,
                        project_id: proj_id_for_wait,
                        command_id: cmd_id_for_wait,
                        lines: vec![line],
                    },
                );
            }
            if let Some(info) = updated_info {
                let _ = app_for_wait.emit("task-status", &info);
            }
        });

        Ok(info)
    }

    pub async fn start_command(
        &self,
        app: AppHandle,
        project: &Project,
        command: &ProjectCommand,
    ) -> Result<RunningTaskInfo, String> {
        let task_key = make_task_key(&project.id, &command.id);

        // If already running, stop first or return error
        {
            let map = self.tasks.read().await;
            if let Some(existing) = map.get(&task_key) {
                if existing.info.status == ProcessStatus::Running {
                    return Err(format!("命令「{}」已在运行中", command.name));
                }
            }
        }

        let mut work_dir = PathBuf::from(&project.path);
        if let Some(sub) = &command.cwd {
            let trimmed = sub.trim();
            if !trimmed.is_empty() {
                work_dir = work_dir.join(trimmed);
            }
        }
        if !work_dir.exists() {
            return Err(format!("工作目录不存在: {}", work_dir.display()));
        }

        let mut cmd = build_shell_command(&work_dir, &command.command);

        for env_var in &command.env {
            let k = env_var.key.trim();
            if !k.is_empty() {
                cmd.env(k, &env_var.value);
            }
        }

        let mut child = cmd
            .spawn()
            .map_err(|e| format!("启动命令失败: {}", e))?;

        let pid = child.id();
        let now = Utc::now().timestamp_millis();

        let info = RunningTaskInfo {
            task_key: task_key.clone(),
            project_id: project.id.clone(),
            command_id: command.id.clone(),
            command_name: command.name.clone(),
            kind: command.kind.clone(),
            pid,
            status: ProcessStatus::Running,
            started_at: now,
            ended_at: None,
            exit_code: None,
            detected_ports: Vec::new(),
            expected_port: command.port,
        };

        let start_line = LogLine {
            seq: 1,
            ts: now,
            stream: "system".to_string(),
            text: format!(
                "▶ 启动 [{}]  $ {}  (cwd: {}, pid: {})",
                command.name,
                command.command,
                work_dir.display(),
                pid.map(|p| p.to_string()).unwrap_or_else(|| "-".into())
            ),
        };

        let (stdin_tx, mut stdin_rx) = mpsc::channel::<String>(64);
        if let Some(mut child_stdin) = child.stdin.take() {
            tokio::spawn(async move {
                while let Some(input) = stdin_rx.recv().await {
                    if child_stdin.write_all(input.as_bytes()).await.is_err() {
                        break;
                    }
                    let _ = child_stdin.flush().await;
                }
            });
        }

        {
            let mut map = self.tasks.write().await;
            let mut logs = VecDeque::with_capacity(256);
            logs.push_back(start_line.clone());
            map.insert(
                task_key.clone(),
                TaskRecord {
                    info: info.clone(),
                    logs,
                    next_seq: 2,
                    stdin_tx: Some(stdin_tx),
                },
            );
        }

        let _ = app.emit("task-status", &info);
        let _ = app.emit(
            "task-log-batch",
            &LogBatchEvent {
                task_key: task_key.clone(),
                project_id: project.id.clone(),
                command_id: command.id.clone(),
                lines: vec![start_line],
            },
        );

        let stdout = child.stdout.take();
        let stderr = child.stderr.take();
        let (tx, mut rx) = mpsc::channel::<(String, String)>(1024);

        if let Some(out) = stdout {
            let tx_out = tx.clone();
            tokio::spawn(async move {
                let mut reader = BufReader::new(out);
                let mut buf = Vec::with_capacity(512);
                loop {
                    buf.clear();
                    match reader.read_until(b'\n', &mut buf).await {
                        Ok(0) => break,
                        Ok(_) => {
                            let line = String::from_utf8_lossy(&buf)
                                .trim_end_matches(&['\r', '\n'][..])
                                .to_string();
                            if tx_out.send(("stdout".to_string(), line)).await.is_err() {
                                break;
                            }
                        }
                        Err(_) => break,
                    }
                }
            });
        }

        if let Some(err) = stderr {
            let tx_err = tx.clone();
            tokio::spawn(async move {
                let mut reader = BufReader::new(err);
                let mut buf = Vec::with_capacity(512);
                loop {
                    buf.clear();
                    match reader.read_until(b'\n', &mut buf).await {
                        Ok(0) => break,
                        Ok(_) => {
                            let line = String::from_utf8_lossy(&buf)
                                .trim_end_matches(&['\r', '\n'][..])
                                .to_string();
                            if tx_err.send(("stderr".to_string(), line)).await.is_err() {
                                break;
                            }
                        }
                        Err(_) => break,
                    }
                }
            });
        }
        drop(tx);

        // Log batching & port detection worker
        let tasks_for_logs = self.tasks.clone();
        let app_for_logs = app.clone();
        let key_for_logs = task_key.clone();
        let proj_id_for_logs = project.id.clone();
        let cmd_id_for_logs = command.id.clone();
        let is_run_cmd = command.kind == CommandKind::Run;

        tokio::spawn(async move {
            let mut batch: Vec<LogLine> = Vec::with_capacity(BATCH_MAX_LINES);
            let mut interval = tokio::time::interval(Duration::from_millis(BATCH_INTERVAL_MS));
            interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);

            loop {
                tokio::select! {
                    maybe_msg = rx.recv() => {
                        match maybe_msg {
                            Some((stream, text)) => {
                                let ts = Utc::now().timestamp_millis();
                                let ports = if is_run_cmd {
                                    extract_ports_from_line(&text)
                                } else {
                                    Vec::new()
                                };

                                let mut status_to_emit: Option<RunningTaskInfo> = None;
                                let line = {
                                    let mut map = tasks_for_logs.write().await;
                                    if let Some(rec) = map.get_mut(&key_for_logs) {
                                        let seq = rec.next_seq;
                                        rec.next_seq += 1;
                                        let log_line = LogLine { seq, ts, stream, text };
                                        if rec.logs.len() >= MAX_LOG_LINES {
                                            rec.logs.pop_front();
                                        }
                                        rec.logs.push_back(log_line.clone());

                                        if !ports.is_empty() {
                                            let mut changed = false;
                                            for p in ports {
                                                if !rec.info.detected_ports.contains(&p) {
                                                    rec.info.detected_ports.push(p);
                                                    changed = true;
                                                }
                                            }
                                            if changed {
                                                status_to_emit = Some(rec.info.clone());
                                            }
                                        }
                                        Some(log_line)
                                    } else {
                                        None
                                    }
                                };

                                if let Some(updated_info) = status_to_emit {
                                    let _ = app_for_logs.emit("task-status", &updated_info);
                                }

                                if let Some(l) = line {
                                    batch.push(l);
                                    if batch.len() >= BATCH_MAX_LINES {
                                        let to_send = std::mem::take(&mut batch);
                                        let _ = app_for_logs.emit("task-log-batch", &LogBatchEvent {
                                            task_key: key_for_logs.clone(),
                                            project_id: proj_id_for_logs.clone(),
                                            command_id: cmd_id_for_logs.clone(),
                                            lines: to_send,
                                        });
                                    }
                                }
                            }
                            None => {
                                if !batch.is_empty() {
                                    let to_send = std::mem::take(&mut batch);
                                    let _ = app_for_logs.emit("task-log-batch", &LogBatchEvent {
                                        task_key: key_for_logs.clone(),
                                        project_id: proj_id_for_logs.clone(),
                                        command_id: cmd_id_for_logs.clone(),
                                        lines: to_send,
                                    });
                                }
                                break;
                            }
                        }
                    }
                    _ = interval.tick() => {
                        if !batch.is_empty() {
                            let to_send = std::mem::take(&mut batch);
                            let _ = app_for_logs.emit("task-log-batch", &LogBatchEvent {
                                task_key: key_for_logs.clone(),
                                project_id: proj_id_for_logs.clone(),
                                command_id: cmd_id_for_logs.clone(),
                                lines: to_send,
                            });
                        }
                    }
                }
            }
        });

        // Process exit watcher
        let tasks_for_wait = self.tasks.clone();
        let app_for_wait = app.clone();
        let key_for_wait = task_key.clone();
        let proj_id_for_wait = project.id.clone();
        let cmd_id_for_wait = command.id.clone();

        tokio::spawn(async move {
            let status_res = child.wait().await;
            let ended_at = Utc::now().timestamp_millis();
            let (exit_code, final_status, summary_text) = match status_res {
                Ok(exit_status) => {
                    let code = exit_status.code();
                    let was_stopping = {
                        let map = tasks_for_wait.read().await;
                        map.get(&key_for_wait)
                            .map(|r| r.info.status == ProcessStatus::Stopping)
                            .unwrap_or(false)
                    };
                    if was_stopping || exit_status.success() {
                        (
                            code,
                            ProcessStatus::Exited,
                            format!(
                                "■ 进程已停止 (exit code: {})",
                                code.map(|c| c.to_string()).unwrap_or_else(|| "signal".into())
                            ),
                        )
                    } else {
                        (
                            code,
                            ProcessStatus::Failed,
                            format!(
                                "✕ 进程异常退出 (exit code: {})",
                                code.map(|c| c.to_string()).unwrap_or_else(|| "unknown".into())
                            ),
                        )
                    }
                }
                Err(e) => (
                    None,
                    ProcessStatus::Failed,
                    format!("✕ 等待进程退出失败: {}", e),
                ),
            };

            let (updated_info, end_line) = {
                let mut map = tasks_for_wait.write().await;
                if let Some(rec) = map.get_mut(&key_for_wait) {
                    // Guard against a newer run replacing this task_key
                    if rec.info.pid == pid {
                        rec.info.status = final_status;
                        rec.info.ended_at = Some(ended_at);
                        rec.info.exit_code = exit_code;
                        let seq = rec.next_seq;
                        rec.next_seq += 1;
                        let line = LogLine {
                            seq,
                            ts: ended_at,
                            stream: "system".to_string(),
                            text: summary_text,
                        };
                        if rec.logs.len() >= MAX_LOG_LINES {
                            rec.logs.pop_front();
                        }
                        rec.logs.push_back(line.clone());
                        (Some(rec.info.clone()), Some(line))
                    } else {
                        (None, None)
                    }
                } else {
                    (None, None)
                }
            };

            if let Some(line) = end_line {
                let _ = app_for_wait.emit(
                    "task-log-batch",
                    &LogBatchEvent {
                        task_key: key_for_wait,
                        project_id: proj_id_for_wait,
                        command_id: cmd_id_for_wait,
                        lines: vec![line],
                    },
                );
            }
            if let Some(info) = updated_info {
                let _ = app_for_wait.emit("task-status", &info);
            }
        });

        Ok(info)
    }

    pub async fn stop_command(&self, app: &AppHandle, task_key: &str) -> Result<(), String> {
        let pid_opt = {
            let mut map = self.tasks.write().await;
            if let Some(rec) = map.get_mut(task_key) {
                if rec.info.status == ProcessStatus::Running {
                    rec.info.status = ProcessStatus::Stopping;
                    let _ = app.emit("task-status", &rec.info);
                    rec.info.pid
                } else {
                    return Ok(());
                }
            } else {
                return Ok(());
            }
        };

        if let Some(pid) = pid_opt {
            kill_process_group_graceful(pid).await;
        }
        Ok(())
    }

    pub async fn stop_project_commands(&self, app: &AppHandle, project_id: &str) {
        let keys: Vec<String> = {
            let map = self.tasks.read().await;
            map.values()
                .filter(|r| {
                    r.info.project_id == project_id && r.info.status == ProcessStatus::Running
                })
                .map(|r| r.info.task_key.clone())
                .collect()
        };
        for key in keys {
            let _ = self.stop_command(app, &key).await;
        }
    }

    pub async fn stop_all(&self, app: &AppHandle) {
        let keys: Vec<String> = {
            let map = self.tasks.read().await;
            map.values()
                .filter(|r| r.info.status == ProcessStatus::Running)
                .map(|r| r.info.task_key.clone())
                .collect()
        };
        let mut handles = Vec::new();
        for key in keys {
            let mgr = self.clone();
            let app_clone = app.clone();
            handles.push(tokio::spawn(async move {
                let _ = mgr.stop_command(&app_clone, &key).await;
            }));
        }
        for h in handles {
            let _ = h.await;
        }
    }

    /// Synchronous cleanup used during application exit so zero child processes survive.
    pub fn stop_all_sync(&self) {
        let pids: Vec<u32> = match self.tasks.try_read() {
            Ok(map) => map
                .values()
                .filter(|r| {
                    r.info.status == ProcessStatus::Running
                        || r.info.status == ProcessStatus::Stopping
                })
                .filter_map(|r| r.info.pid)
                .collect(),
            Err(_) => {
                // Fallback blocking read on a short-lived path if locked
                let map = self.tasks.blocking_read();
                map.values()
                    .filter(|r| {
                        r.info.status == ProcessStatus::Running
                            || r.info.status == ProcessStatus::Stopping
                    })
                    .filter_map(|r| r.info.pid)
                    .collect()
            }
        };

        if pids.is_empty() {
            return;
        }

        #[cfg(unix)]
        {
            for &pid in &pids {
                unsafe {
                    libc::kill(-(pid as i32), libc::SIGTERM);
                }
            }
            let deadline = std::time::Instant::now() + Duration::from_millis(2000);
            while std::time::Instant::now() < deadline {
                let any_alive = pids.iter().any(|&pid| is_pgid_alive(pid));
                if !any_alive {
                    return;
                }
                std::thread::sleep(Duration::from_millis(50));
            }
            for &pid in &pids {
                if is_pgid_alive(pid) {
                    unsafe {
                        libc::kill(-(pid as i32), libc::SIGKILL);
                    }
                }
            }
        }
        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            for &pid in &pids {
                let _ = std::process::Command::new("taskkill")
                    .args(["/PID", &pid.to_string(), "/T", "/F"])
                    .creation_flags(CREATE_NO_WINDOW)
                    .stdin(Stdio::null())
                    .stdout(Stdio::null())
                    .stderr(Stdio::null())
                    .output();
            }
        }
    }
}

#[cfg(unix)]
fn is_pgid_alive(pid: u32) -> bool {
    unsafe {
        let res = libc::kill(-(pid as i32), 0);
        if res == 0 {
            return true;
        }
        // EPERM means the process group exists even if we lack permission
        std::io::Error::last_os_error().raw_os_error() == Some(libc::EPERM)
    }
}

#[cfg(unix)]
async fn kill_process_group_graceful(pid: u32) {
    unsafe {
        libc::kill(-(pid as i32), libc::SIGTERM);
    }
    for _ in 0..30 {
        if !is_pgid_alive(pid) {
            return;
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    if is_pgid_alive(pid) {
        unsafe {
            libc::kill(-(pid as i32), libc::SIGKILL);
        }
    }
}

#[cfg(target_os = "windows")]
async fn kill_process_group_graceful(pid: u32) {
    let _ = Command::new("taskkill")
        .args(["/PID", &pid.to_string(), "/T", "/F"])
        .creation_flags(CREATE_NO_WINDOW)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .output()
        .await;
}
