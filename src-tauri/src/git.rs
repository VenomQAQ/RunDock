use crate::models::AiConfig;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::HashMap;
use std::path::Path;
use std::sync::{Arc, OnceLock};
use std::time::Duration;
use tokio::process::Command;
use tokio::sync::Mutex;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitBranch {
    pub name: String,
    pub is_current: bool,
    pub is_remote: bool,
    pub last_commit_date: String,
    pub upstream: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitFileChange {
    pub path: String,
    pub index_status: String,
    pub worktree_status: String,
    pub staged: bool,
    pub unstaged: bool,
    pub untracked: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitCommit {
    pub hash: String,
    pub short_hash: String,
    pub parents: Vec<String>,
    pub subject: String,
    pub author: String,
    pub relative_date: String,
    pub refs: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitOverview {
    pub is_repo: bool,
    pub current_branch: String,
    pub detached: bool,
    pub ahead: u32,
    pub behind: u32,
    pub local_branches: Vec<GitBranch>,
    pub remote_branches: Vec<GitBranch>,
    pub changes: Vec<GitFileChange>,
    pub commits: Vec<GitCommit>,
    pub last_commit_message: Option<String>,
}

fn repo_locks() -> &'static Mutex<HashMap<String, Arc<Mutex<()>>>> {
    static LOCKS: OnceLock<Mutex<HashMap<String, Arc<Mutex<()>>>>> = OnceLock::new();
    LOCKS.get_or_init(|| Mutex::new(HashMap::new()))
}

async fn get_repo_lock(path: &str) -> Arc<Mutex<()>> {
    let mut map = repo_locks().lock().await;
    map.entry(path.to_string())
        .or_insert_with(|| Arc::new(Mutex::new(())))
        .clone()
}

/// Read-only git command with `--no-optional-locks` so it NEVER creates `.git/index.lock`.
async fn run_git_readonly(path: &str, args: &[&str]) -> Result<String, String> {
    let mut full_args = Vec::with_capacity(args.len() + 1);
    full_args.push("--no-optional-locks");
    full_args.extend_from_slice(args);
    exec_git_raw(path, &full_args).await
}

/// Mutating git command serialized per-repo with automatic brief retry on transient `index.lock`.
async fn run_git_write(path: &str, args: &[&str]) -> Result<String, String> {
    let lock = get_repo_lock(path).await;
    let _guard = lock.lock().await;

    let mut last_err = String::new();
    for attempt in 0..4 {
        match exec_git_raw(path, args).await {
            Ok(out) => return Ok(out),
            Err(err) => {
                if err.contains("index.lock") && attempt < 3 {
                    last_err = err;
                    tokio::time::sleep(Duration::from_millis(250)).await;
                    continue;
                }
                return Err(err);
            }
        }
    }
    Err(last_err)
}

async fn exec_git_raw(path: &str, args: &[&str]) -> Result<String, String> {
    let dir = Path::new(path);
    if !dir.exists() {
        return Err(format!("目录不存在: {}", path));
    }
    let mut cmd = Command::new("git");
    cmd.args(args)
        .current_dir(dir)
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GCM_INTERACTIVE", "never")
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped());

    #[cfg(target_os = "windows")]
    cmd.creation_flags(0x0800_0000);

    let child = cmd.spawn().map_err(|e| format!("执行 git 失败: {}", e))?;
    let output = match tokio::time::timeout(Duration::from_secs(30), child.wait_with_output()).await
    {
        Ok(Ok(out)) => out,
        Ok(Err(e)) => return Err(format!("读取 git 输出失败: {}", e)),
        Err(_) => return Err("Git 操作超时（30秒），请检查网络或认证配置".to_string()),
    };

    let stdout = String::from_utf8_lossy(&output.stdout).to_string();
    let stderr = String::from_utf8_lossy(&output.stderr).to_string();
    if output.status.success() {
        Ok(stdout)
    } else {
        let msg = if !stderr.trim().is_empty() {
            stderr.trim().to_string()
        } else if !stdout.trim().is_empty() {
            stdout.trim().to_string()
        } else {
            format!("git 命令失败 (code: {:?})", output.status.code())
        };
        Err(msg)
    }
}

pub async fn get_overview(path: &str) -> Result<GitOverview, String> {
    let check = run_git_readonly(path, &["rev-parse", "--is-inside-work-tree"]).await;
    if check.is_err() || check.unwrap_or_default().trim() != "true" {
        return Ok(GitOverview {
            is_repo: false,
            current_branch: String::new(),
            detached: false,
            ahead: 0,
            behind: 0,
            local_branches: Vec::new(),
            remote_branches: Vec::new(),
            changes: Vec::new(),
            commits: Vec::new(),
            last_commit_message: None,
        });
    }

    // 1. Current branch & ahead/behind
    let branch_out = run_git_readonly(path, &["symbolic-ref", "--short", "HEAD"]).await;
    let (current_branch, detached) = match branch_out {
        Ok(b) if !b.trim().is_empty() => (b.trim().to_string(), false),
        _ => {
            let short = run_git_readonly(path, &["rev-parse", "--short", "HEAD"])
                .await
                .unwrap_or_else(|_| "HEAD".into());
            (short.trim().to_string(), true)
        }
    };

    let mut ahead = 0u32;
    let mut behind = 0u32;
    if !detached {
        if let Ok(ab) =
            run_git_readonly(path, &["rev-list", "--left-right", "--count", "HEAD...@{u}"]).await
        {
            let parts: Vec<&str> = ab.split_whitespace().collect();
            if parts.len() == 2 {
                ahead = parts[0].parse().unwrap_or(0);
                behind = parts[1].parse().unwrap_or(0);
            }
        }
    }

    // 2. Local & remote branches
    let local_raw = run_git_readonly(
        path,
        &[
            "for-each-ref",
            "--sort=-committerdate",
            "--format=%(refname:short)%09%(HEAD)%09%(committerdate:short)%09%(upstream:short)",
            "refs/heads",
        ],
    )
    .await
    .unwrap_or_default();

    let mut local_branches = Vec::new();
    for line in local_raw.lines() {
        let cols: Vec<&str> = line.split('\t').collect();
        if cols.is_empty() || cols[0].trim().is_empty() {
            continue;
        }
        let name = cols[0].trim().to_string();
        let is_current = cols.get(1).map(|s| s.trim() == "*").unwrap_or(false);
        let last_commit_date = cols.get(2).map(|s| s.trim().to_string()).unwrap_or_default();
        let upstream = cols
            .get(3)
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        local_branches.push(GitBranch {
            name,
            is_current,
            is_remote: false,
            last_commit_date,
            upstream,
        });
    }

    let remote_raw = run_git_readonly(
        path,
        &[
            "for-each-ref",
            "--sort=-committerdate",
            "--format=%(refname:short)%09%(committerdate:short)",
            "refs/remotes",
        ],
    )
    .await
    .unwrap_or_default();

    let mut remote_branches = Vec::new();
    for line in remote_raw.lines() {
        let cols: Vec<&str> = line.split('\t').collect();
        if cols.is_empty() || cols[0].trim().is_empty() {
            continue;
        }
        let name = cols[0].trim().to_string();
        if name.ends_with("/HEAD") || !name.contains('/') {
            continue;
        }
        let last_commit_date = cols.get(1).map(|s| s.trim().to_string()).unwrap_or_default();
        remote_branches.push(GitBranch {
            name,
            is_current: false,
            is_remote: true,
            last_commit_date,
            upstream: None,
        });
    }

    // 3. Working tree status (read-only, never locks index)
    let status_raw = run_git_readonly(
        path,
        &[
            "-c",
            "core.quotepath=false",
            "status",
            "--porcelain=v1",
            "--untracked-files=normal",
        ],
    )
    .await
    .unwrap_or_default();

    let mut changes = Vec::new();
    for line in status_raw.lines() {
        if line.len() < 4 {
            continue;
        }
        let bytes = line.as_bytes();
        let x = bytes[0] as char;
        let y = bytes[1] as char;
        let file_path = line[3..].trim().trim_matches('"').to_string();
        let untracked = x == '?' && y == '?';
        let staged = !untracked && x != ' ';
        let unstaged = untracked || y != ' ';
        changes.push(GitFileChange {
            path: file_path,
            index_status: x.to_string(),
            worktree_status: y.to_string(),
            staged,
            unstaged,
            untracked,
        });
    }

    // 4. Commit graph history (latest 60 commits)
    let log_raw = run_git_readonly(
        path,
        &[
            "log",
            "-n",
            "60",
            "--date=relative",
            "--pretty=format:%H%x1f%h%x1f%P%x1f%s%x1f%an%x1f%cd%x1f%D",
        ],
    )
    .await
    .unwrap_or_default();

    let mut commits = Vec::new();
    for line in log_raw.lines() {
        let cols: Vec<&str> = line.split('\x1f').collect();
        if cols.len() < 7 {
            continue;
        }
        let parents = cols[2]
            .split_whitespace()
            .filter(|s| !s.is_empty())
            .map(|s| s.to_string())
            .collect();
        let refs = cols[6]
            .split(',')
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .collect();
        commits.push(GitCommit {
            hash: cols[0].to_string(),
            short_hash: cols[1].to_string(),
            parents,
            subject: cols[3].to_string(),
            author: cols[4].to_string(),
            relative_date: cols[5].to_string(),
            refs,
        });
    }

    let last_commit_message = run_git_readonly(path, &["log", "-1", "--pretty=%B"])
        .await
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    Ok(GitOverview {
        is_repo: true,
        current_branch,
        detached,
        ahead,
        behind,
        local_branches,
        remote_branches,
        changes,
        commits,
        last_commit_message,
    })
}

pub async fn checkout_branch(path: &str, branch: &str, is_remote: bool) -> Result<String, String> {
    if is_remote {
        let local_name = branch
            .split_once('/')
            .map(|(_, rest)| rest)
            .unwrap_or(branch);
        let exists = run_git_readonly(
            path,
            &["show-ref", "--verify", &format!("refs/heads/{}", local_name)],
        )
        .await
        .is_ok();
        if exists {
            run_git_write(path, &["checkout", local_name]).await
        } else {
            run_git_write(path, &["checkout", "-b", local_name, "--track", branch]).await
        }
    } else {
        run_git_write(path, &["checkout", branch]).await
    }
}

pub async fn create_branch(path: &str, name: &str) -> Result<String, String> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err("分支名称不能为空".to_string());
    }
    run_git_write(path, &["checkout", "-b", trimmed]).await
}

pub async fn delete_branch(path: &str, name: &str, force: bool) -> Result<String, String> {
    let flag = if force { "-D" } else { "-d" };
    run_git_write(path, &["branch", flag, name]).await
}

async fn resolve_default_remote(path: &str) -> Result<String, String> {
    let remotes_raw = run_git_readonly(path, &["remote"])
        .await
        .unwrap_or_default();
    let remotes: Vec<&str> = remotes_raw
        .lines()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .collect();
    if remotes.is_empty() {
        return Err("当前仓库尚未配置远程仓库 (remote)".to_string());
    }
    if remotes.contains(&"origin") {
        Ok("origin".to_string())
    } else {
        Ok(remotes[0].to_string())
    }
}

pub async fn pull(path: &str) -> Result<String, String> {
    match run_git_write(path, &["pull"]).await {
        Ok(out) => Ok(out),
        Err(err) => {
            if err.contains("no tracking information")
                || err.contains("set-upstream")
                || err.contains("no upstream")
            {
                let branch = run_git_readonly(path, &["symbolic-ref", "--short", "HEAD"])
                    .await
                    .map(|s| s.trim().to_string())
                    .unwrap_or_default();
                if branch.is_empty() {
                    return Err("当前处于游离 HEAD 状态，请先切换到具体分支后再拉取".to_string());
                }
                let remote = resolve_default_remote(path).await?;
                match run_git_write(path, &["pull", &remote, &branch]).await {
                    Ok(out) => {
                        // Automatically bind upstream tracking so future pull/push and ahead/behind work seamlessly
                        let upstream = format!("{}/{}", remote, branch);
                        let _ = run_git_write(
                            path,
                            &["branch", "--set-upstream-to", &upstream, &branch],
                        )
                        .await;
                        Ok(out)
                    }
                    Err(pull_err) => {
                        if pull_err.contains("couldn't find remote ref") {
                            Err(format!(
                                "远程 {} 上不存在分支「{}」，请先执行推送 (Push) 创建远程分支",
                                remote, branch
                            ))
                        } else {
                            Err(pull_err)
                        }
                    }
                }
            } else {
                Err(err)
            }
        }
    }
}

pub async fn push(path: &str) -> Result<String, String> {
    match run_git_write(path, &["push"]).await {
        Ok(out) => Ok(out),
        Err(err) => {
            if err.contains("has no upstream branch") || err.contains("set-upstream") {
                let remote = resolve_default_remote(path).await?;
                run_git_write(path, &["push", "-u", &remote, "HEAD"]).await
            } else {
                Err(err)
            }
        }
    }
}

pub async fn fetch(path: &str) -> Result<String, String> {
    run_git_write(path, &["fetch", "--all", "--prune"]).await
}

pub async fn stage_files(path: &str, files: Vec<String>) -> Result<(), String> {
    if files.is_empty() {
        run_git_write(path, &["add", "-A"]).await?;
    } else {
        let mut args = vec!["add", "--"];
        let refs: Vec<&str> = files.iter().map(|s| s.as_str()).collect();
        args.extend(refs);
        run_git_write(path, &args).await?;
    }
    Ok(())
}

pub async fn unstage_files(path: &str, files: Vec<String>) -> Result<(), String> {
    if files.is_empty() {
        run_git_write(path, &["reset", "HEAD"]).await?;
    } else {
        let mut args = vec!["reset", "HEAD", "--"];
        let refs: Vec<&str> = files.iter().map(|s| s.as_str()).collect();
        args.extend(refs);
        run_git_write(path, &args).await?;
    }
    Ok(())
}

pub async fn discard_file(path: &str, file_path: &str, untracked: bool) -> Result<(), String> {
    if untracked {
        run_git_write(path, &["clean", "-fd", "--", file_path]).await?;
    } else {
        run_git_write(path, &["checkout", "--", file_path]).await?;
    }
    Ok(())
}

pub async fn commit(
    path: &str,
    message: &str,
    amend: bool,
    push_after: bool,
) -> Result<String, String> {
    let trimmed = message.trim();
    if trimmed.is_empty() {
        return Err("请填写提交说明 (Commit Message)".to_string());
    }
    if !amend {
        let staged_check = run_git_readonly(path, &["diff", "--cached", "--name-only"])
            .await
            .unwrap_or_default();
        if staged_check.trim().is_empty() {
            run_git_write(path, &["add", "-u"]).await?;
        }
    }

    let mut args = vec!["commit"];
    if amend {
        args.push("--amend");
    }
    args.push("-m");
    args.push(trimmed);

    let out = run_git_write(path, &args).await?;
    if push_after {
        push(path).await?;
    }
    Ok(out)
}

pub async fn get_file_diff(path: &str, file_path: &str, staged: bool) -> Result<String, String> {
    let diff = if staged {
        run_git_readonly(path, &["diff", "--cached", "--", file_path]).await?
    } else {
        run_git_readonly(path, &["diff", "--", file_path]).await?
    };
    if !diff.trim().is_empty() {
        return Ok(diff);
    }
    let full = Path::new(path).join(file_path);
    if full.is_file() {
        if let Ok(content) = std::fs::read_to_string(&full) {
            let preview: String = content
                .lines()
                .take(120)
                .map(|l| format!("+ {}", l))
                .collect::<Vec<_>>()
                .join("\n");
            return Ok(format!("+++ {} (新文件)\n{}", file_path, preview));
        }
    }
    Ok("（暂无差异内容）".to_string())
}

pub async fn generate_commit_message(path: &str, ai_config: &AiConfig) -> Result<String, String> {
    if ai_config.base_url.trim().is_empty() || ai_config.model.trim().is_empty() {
        return Err("请先在左下角「AI 设置」中配置 Base URL 和模型".to_string());
    }

    let mut diff = run_git_readonly(path, &["diff", "--cached"])
        .await
        .unwrap_or_default();
    if diff.trim().is_empty() {
        diff = run_git_readonly(path, &["diff"]).await.unwrap_or_default();
    }
    let status = run_git_readonly(path, &["status", "--short"])
        .await
        .unwrap_or_default();
    if diff.trim().is_empty() && status.trim().is_empty() {
        return Err("当前工作区没有需要提交的变更".to_string());
    }

    let truncated_diff = if diff.len() > 10_000 {
        let mut end = 10_000;
        while end > 0 && !diff.is_char_boundary(end) {
            end -= 1;
        }
        format!("{}\n... (diff truncated)", &diff[..end])
    } else {
        diff
    };

    let endpoint = format!("{}/chat/completions", ai_config.base_url.trim_end_matches('/'));
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(ai_config.timeout_secs.max(20)))
        .build()
        .map_err(|e| format!("初始化 HTTP 客户端失败: {}", e))?;

    let prompt = format!(
        "根据以下 git status 和 git diff，生成一条清晰、准确的中文 Conventional Commit 提交信息（例如 feat: ... / fix: ... / refactor: ...）。\n要求：第一行不超过 60 字，如果改动较多可空一行后附简短说明；只输出提交信息本身，不要包裹 markdown 代码块。\n\n## git status\n{}\n\n## git diff\n{}",
        status, truncated_diff
    );

    let mut req = client.post(&endpoint).json(&json!({
        "model": ai_config.model.trim(),
        "temperature": 0.2,
        "messages": [
            { "role": "user", "content": prompt }
        ]
    }));
    if !ai_config.api_key.trim().is_empty() {
        req = req.bearer_auth(ai_config.api_key.trim());
    }

    let resp = req.send().await.map_err(|e| format!("请求 AI 失败: {}", e))?;
    let code = resp.status();
    let body = resp.text().await.unwrap_or_default();
    if !code.is_success() {
        return Err(format!("AI 接口返回 HTTP {}", code.as_u16()));
    }
    let v: Value = serde_json::from_str(&body).map_err(|e| format!("解析 AI 响应失败: {}", e))?;
    let content = v
        .pointer("/choices/0/message/content")
        .and_then(|c| c.as_str())
        .ok_or_else(|| "AI 响应为空".to_string())?;
    Ok(content
        .trim()
        .trim_start_matches("```")
        .trim_end_matches("```")
        .trim()
        .to_string())
}
