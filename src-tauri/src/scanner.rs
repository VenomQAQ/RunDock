use crate::models::{
    AiConfig, AiScanResult, AiSubprojectCandidate, CommandKind, EnvVar, Project, ProjectCommand,
};
use chrono::Utc;
use regex::Regex;
use serde::Deserialize;
use serde_json::{Value, json};
use std::collections::BTreeMap;
use std::fs;
use std::path::Path;
use std::time::Duration;
use uuid::Uuid;

const IGNORED_DIRS: &[&str] = &[
    "node_modules",
    ".git",
    "target",
    "dist",
    "build",
    ".next",
    ".nuxt",
    ".output",
    ".venv",
    "venv",
    "__pycache__",
    "vendor",
    ".idea",
    ".vscode",
    "coverage",
    ".turbo",
    ".cache",
];

/// Fast, zero-network local static scanner for immediate usability when importing projects.
pub fn scan_project_local(path_str: &str) -> Result<Project, String> {
    let path = Path::new(path_str);
    if !path.exists() || !path.is_dir() {
        return Err(format!("路径不存在或不是目录: {}", path_str));
    }

    let dir_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("Untitled")
        .to_string();

    let mut tech_stack: Vec<String> = Vec::new();
    let mut package_manager: Option<String> = None;
    let mut commands: Vec<ProjectCommand> = Vec::new();
    let project_name = dir_name;

    // 1. Node.js / JS / TS detection
    let pkg_path = path.join("package.json");
    if pkg_path.exists() {
        let pm = detect_node_pm(path);
        package_manager = Some(pm.clone());

        if let Ok(content) = fs::read_to_string(&pkg_path) {
            if let Ok(pkg) = serde_json::from_str::<Value>(&content) {
                detect_js_stack(&pkg, &mut tech_stack);
                let inferred_default_port = infer_default_port(path, &tech_stack);

                if let Some(scripts) = pkg.get("scripts").and_then(|v| v.as_object()) {
                    for (script_name, script_val) in scripts {
                        let Some(script_body) = script_val.as_str() else {
                            continue;
                        };
                        let lower = script_name.to_lowercase();
                        let kind = if is_run_script(&lower, script_body) {
                            Some(CommandKind::Run)
                        } else if is_build_script(&lower) {
                            Some(CommandKind::Build)
                        } else {
                            None
                        };

                        if let Some(kind) = kind {
                            let port = if kind == CommandKind::Run {
                                extract_port_from_script(script_body).or(inferred_default_port)
                            } else {
                                None
                            };
                            let run_prefix = match pm.as_str() {
                                "pnpm" => format!("pnpm {}", script_name),
                                "yarn" => format!("yarn {}", script_name),
                                "bun" => format!("bun run {}", script_name),
                                _ => format!("npm run {}", script_name),
                            };
                            commands.push(ProjectCommand {
                                id: Uuid::new_v4().to_string(),
                                name: prettify_script_name(script_name, &kind),
                                kind,
                                command: run_prefix,
                                cwd: None,
                                env: Vec::new(),
                                port,
                                description: Some(script_body.to_string()),
                            });
                        }
                    }
                }
            }
        }
    }

    // 2. Rust detection
    let cargo_path = path.join("Cargo.toml");
    if cargo_path.exists() {
        push_unique(&mut tech_stack, "Rust");
        if package_manager.is_none() {
            package_manager = Some("cargo".to_string());
        }
        commands.push(ProjectCommand {
            id: Uuid::new_v4().to_string(),
            name: "Cargo Run".to_string(),
            kind: CommandKind::Run,
            command: "cargo run".to_string(),
            cwd: None,
            env: Vec::new(),
            port: None,
            description: Some("运行 Rust 项目".to_string()),
        });
        commands.push(ProjectCommand {
            id: Uuid::new_v4().to_string(),
            name: "Cargo Build (Release)".to_string(),
            kind: CommandKind::Build,
            command: "cargo build --release".to_string(),
            cwd: None,
            env: Vec::new(),
            port: None,
            description: Some("构建 Release 版本".to_string()),
        });
    }

    // 3. Go detection
    if path.join("go.mod").exists() {
        push_unique(&mut tech_stack, "Go");
        if package_manager.is_none() {
            package_manager = Some("go".to_string());
        }
        commands.push(ProjectCommand {
            id: Uuid::new_v4().to_string(),
            name: "Go Run".to_string(),
            kind: CommandKind::Run,
            command: "go run .".to_string(),
            cwd: None,
            env: Vec::new(),
            port: None,
            description: Some("运行 Go 服务".to_string()),
        });
        #[cfg(target_os = "windows")]
        let go_build_cmd = "go build -o bin/app.exe .".to_string();
        #[cfg(not(target_os = "windows"))]
        let go_build_cmd = "go build -o bin/app .".to_string();
        commands.push(ProjectCommand {
            id: Uuid::new_v4().to_string(),
            name: "Go Build".to_string(),
            kind: CommandKind::Build,
            command: go_build_cmd,
            cwd: None,
            env: Vec::new(),
            port: None,
            description: Some("编译 Go 二进制".to_string()),
        });
    }

    // 4. Python detection
    if path.join("pyproject.toml").exists() || path.join("requirements.txt").exists() {
        push_unique(&mut tech_stack, "Python");
        if path.join("uv.lock").exists() && package_manager.is_none() {
            package_manager = Some("uv".to_string());
        } else if package_manager.is_none() {
            package_manager = Some("python".to_string());
        }
        #[cfg(target_os = "windows")]
        let py_bin = "python";
        #[cfg(not(target_os = "windows"))]
        let py_bin = "python3";

        if path.join("manage.py").exists() {
            push_unique(&mut tech_stack, "Django");
            commands.push(ProjectCommand {
                id: Uuid::new_v4().to_string(),
                name: "Django Dev".to_string(),
                kind: CommandKind::Run,
                command: format!("{} manage.py runserver", py_bin),
                cwd: None,
                env: Vec::new(),
                port: Some(8000),
                description: Some("启动 Django 开发服务器".to_string()),
            });
        } else if path.join("main.py").exists() {
            commands.push(ProjectCommand {
                id: Uuid::new_v4().to_string(),
                name: "Run main.py".to_string(),
                kind: CommandKind::Run,
                command: format!("{} main.py", py_bin),
                cwd: None,
                env: Vec::new(),
                port: None,
                description: None,
            });
        }
    }

    // 5. Tauri sub-project hint
    if path.join("src-tauri").exists() {
        push_unique(&mut tech_stack, "Tauri");
    }

    // Sort: Run commands first, then Build commands
    commands.sort_by_key(|c| match c.kind {
        CommandKind::Run => 0,
        CommandKind::Build => 1,
    });

    let now = Utc::now().timestamp_millis();
    Ok(Project {
        id: Uuid::new_v4().to_string(),
        name: project_name,
        path: path_str.to_string(),
        category_id: None,
        parent_id: None,
        tech_stack,
        package_manager,
        commands,
        notes: None,
        created_at: now,
        updated_at: now,
    })
}

fn detect_node_pm(path: &Path) -> String {
    if path.join("pnpm-lock.yaml").exists() {
        "pnpm".to_string()
    } else if path.join("bun.lock").exists() || path.join("bun.lockb").exists() {
        "bun".to_string()
    } else if path.join("yarn.lock").exists() {
        "yarn".to_string()
    } else {
        "npm".to_string()
    }
}

fn detect_js_stack(pkg: &Value, stack: &mut Vec<String>) {
    let mut deps = Vec::new();
    for field in ["dependencies", "devDependencies"] {
        if let Some(obj) = pkg.get(field).and_then(|v| v.as_object()) {
            for k in obj.keys() {
                deps.push(k.as_str());
            }
        }
    }
    let has = |name: &str| deps.iter().any(|d| *d == name || d.starts_with(&format!("{}/", name)));

    if has("next") {
        push_unique(stack, "Next.js");
    }
    if has("nuxt") {
        push_unique(stack, "Nuxt");
    }
    if has("vite") {
        push_unique(stack, "Vite");
    }
    if has("react") {
        push_unique(stack, "React");
    }
    if has("vue") {
        push_unique(stack, "Vue");
    }
    if has("svelte") {
        push_unique(stack, "Svelte");
    }
    if has("@nestjs/core") {
        push_unique(stack, "NestJS");
    }
    if has("express") {
        push_unique(stack, "Express");
    }
    if has("hono") {
        push_unique(stack, "Hono");
    }
    if has("electron") {
        push_unique(stack, "Electron");
    }
    if has("@tauri-apps/api") || has("@tauri-apps/cli") {
        push_unique(stack, "Tauri");
    }
    if has("typescript") {
        push_unique(stack, "TypeScript");
    }
    if stack.is_empty() {
        push_unique(stack, "Node.js");
    }
}

fn is_run_script(name: &str, body: &str) -> bool {
    let run_prefixes = [
        "dev", "start", "serve", "preview", "watch", "tauri:dev", "run", "local", "debug",
    ];
    if run_prefixes
        .iter()
        .any(|p| name == *p || name.starts_with(&format!("{}:", p)) || name.starts_with(&format!("{}-", p)))
    {
        return true;
    }
    let b = body.to_lowercase();
    b.contains("vite ") || b == "vite" || b.contains("next dev") || b.contains("nuxt dev")
}

fn is_build_script(name: &str) -> bool {
    let build_prefixes = [
        "build",
        "bundle",
        "compile",
        "dist",
        "package",
        "release",
        "tauri:build",
        "typecheck",
        "lint",
    ];
    build_prefixes
        .iter()
        .any(|p| name == *p || name.starts_with(&format!("{}:", p)) || name.starts_with(&format!("{}-", p)))
}

fn prettify_script_name(script: &str, kind: &CommandKind) -> String {
    match script {
        "dev" => "开发运行 (dev)".to_string(),
        "start" => "启动服务 (start)".to_string(),
        "serve" => "本地服务 (serve)".to_string(),
        "preview" => "预览构建 (preview)".to_string(),
        "build" => "生产打包 (build)".to_string(),
        _ => match kind {
            CommandKind::Run => format!("运行 ({})", script),
            CommandKind::Build => format!("打包 ({})", script),
        },
    }
}

fn extract_port_from_script(body: &str) -> Option<u16> {
    let re = Regex::new(r"(?:--port|-p|PORT=)\s*=?\s*(\d{2,5})").ok()?;
    re.captures(body)
        .and_then(|c| c.get(1))
        .and_then(|m| m.as_str().parse::<u16>().ok())
}

fn infer_default_port(path: &Path, stack: &[String]) -> Option<u16> {
    // Try vite.config.* port: XXXX
    for name in ["vite.config.ts", "vite.config.js", "vite.config.mts"] {
        let p = path.join(name);
        if let Ok(text) = fs::read_to_string(p) {
            if let Ok(re) = Regex::new(r"port\s*:\s*(\d{2,5})") {
                if let Some(port) = re
                    .captures(&text)
                    .and_then(|c| c.get(1))
                    .and_then(|m| m.as_str().parse::<u16>().ok())
                {
                    return Some(port);
                }
            }
        }
    }
    // Try .env / .env.local PORT=XXXX
    for name in [".env.local", ".env", ".env.development"] {
        let p = path.join(name);
        if let Ok(text) = fs::read_to_string(p) {
            if let Ok(re) = Regex::new(r"(?m)^(?:VITE_)?PORT\s*=\s*(\d{2,5})") {
                if let Some(port) = re
                    .captures(&text)
                    .and_then(|c| c.get(1))
                    .and_then(|m| m.as_str().parse::<u16>().ok())
                {
                    return Some(port);
                }
            }
        }
    }
    if stack.iter().any(|s| s == "Vite") {
        Some(5173)
    } else if stack.iter().any(|s| s == "Next.js" || s == "Nuxt" || s == "React") {
        Some(3000)
    } else {
        None
    }
}

fn push_unique(vec: &mut Vec<String>, item: &str) {
    if !vec.iter().any(|x| x == item) {
        vec.push(item.to_string());
    }
}

// ============================================================
// AI Deep Scanner (OpenAI-compatible API)
// ============================================================

fn build_project_context(path: &Path) -> String {
    let mut sections: Vec<String> = Vec::new();
    let mut total_bytes = 0usize;
    const MAX_TOTAL_BYTES: usize = 24_000;
    const MAX_FILE_BYTES: usize = 6_000;

    // 1. Shallow 2-level directory tree
    let mut tree_lines = Vec::new();
    if let Ok(entries) = fs::read_dir(path) {
        let mut names: Vec<_> = entries.filter_map(|e| e.ok()).collect();
        names.sort_by_key(|e| e.file_name());
        for entry in names.into_iter().take(60) {
            let fname = entry.file_name().to_string_lossy().to_string();
            if IGNORED_DIRS.contains(&fname.as_str()) {
                continue;
            }
            let is_dir = entry.file_type().map(|t| t.is_dir()).unwrap_or(false);
            if is_dir {
                tree_lines.push(format!("{}/", fname));
                if let Ok(sub_entries) = fs::read_dir(entry.path()) {
                    let mut sub_names: Vec<_> = sub_entries.filter_map(|e| e.ok()).collect();
                    sub_names.sort_by_key(|e| e.file_name());
                    for sub in sub_names.into_iter().take(20) {
                        let sname = sub.file_name().to_string_lossy().to_string();
                        if IGNORED_DIRS.contains(&sname.as_str()) {
                            continue;
                        }
                        let sub_dir = sub.file_type().map(|t| t.is_dir()).unwrap_or(false);
                        tree_lines.push(format!("  {}{}", sname, if sub_dir { "/" } else { "" }));
                    }
                }
            } else {
                tree_lines.push(fname);
            }
        }
    }
    sections.push(format!("## 目录结构 (2层)\n{}", tree_lines.join("\n")));

    // 2. Key config files
    let key_files = [
        "package.json",
        "pnpm-workspace.yaml",
        "vite.config.ts",
        "vite.config.js",
        "next.config.ts",
        "next.config.mjs",
        "next.config.js",
        "nuxt.config.ts",
        "vue.config.js",
        "webpack.config.js",
        "Cargo.toml",
        "src-tauri/tauri.conf.json",
        "go.mod",
        "pyproject.toml",
        "requirements.txt",
        "pom.xml",
        "build.gradle",
        "build.gradle.kts",
        "composer.json",
        "Makefile",
        "docker-compose.yml",
        "docker-compose.yaml",
        "README.md",
    ];

    for rel in key_files {
        if total_bytes >= MAX_TOTAL_BYTES {
            break;
        }
        let fpath = path.join(rel);
        if !fpath.is_file() {
            continue;
        }
        if let Ok(content) = fs::read_to_string(&fpath) {
            let truncated = truncate_str(&content, MAX_FILE_BYTES);
            total_bytes += truncated.len();
            sections.push(format!("## 文件: {}\n```\n{}\n```", rel, truncated));
        }
    }

    // 2b. Inspect 1-2 level subdirectories for full-stack / monorepo manifests
    let sub_manifests = [
        "package.json",
        "pom.xml",
        "build.gradle",
        "build.gradle.kts",
        "pyproject.toml",
        "requirements.txt",
        "go.mod",
        "Cargo.toml",
        "composer.json",
    ];
    if let Ok(entries) = fs::read_dir(path) {
        let mut sub_dirs: Vec<std::path::PathBuf> = entries
            .flatten()
            .map(|e| e.path())
            .filter(|p| {
                p.is_dir()
                    && p.file_name()
                        .and_then(|n| n.to_str())
                        .map(|n| !n.starts_with('.') && !IGNORED_DIRS.contains(&n))
                        .unwrap_or(false)
            })
            .collect();
        sub_dirs.sort();

        let mut candidate_dirs: Vec<std::path::PathBuf> = Vec::new();
        for d in sub_dirs {
            candidate_dirs.push(d.clone());
            if let Ok(nested) = fs::read_dir(&d) {
                let mut children: Vec<std::path::PathBuf> = nested
                    .flatten()
                    .map(|e| e.path())
                    .filter(|p| {
                        p.is_dir()
                            && p.file_name()
                                .and_then(|n| n.to_str())
                                .map(|n| !n.starts_with('.') && !IGNORED_DIRS.contains(&n))
                                .unwrap_or(false)
                    })
                    .collect();
                children.sort();
                candidate_dirs.extend(children.into_iter().take(6));
            }
        }

        for dir in candidate_dirs {
            if total_bytes >= MAX_TOTAL_BYTES {
                break;
            }
            for manifest in sub_manifests {
                if total_bytes >= MAX_TOTAL_BYTES {
                    break;
                }
                let fpath = dir.join(manifest);
                if !fpath.is_file() {
                    continue;
                }
                if let Ok(rel_path) = fpath.strip_prefix(path) {
                    if let Ok(content) = fs::read_to_string(&fpath) {
                        let truncated = truncate_str(&content, 3000);
                        total_bytes += truncated.len();
                        sections.push(format!(
                            "## 子目录文件: {}\n```\n{}\n```",
                            rel_path.display(),
                            truncated
                        ));
                    }
                }
            }
        }
    }

    // 3. Sanitized env files (only keys, and safe non-secret PORT/HOST values)
    let env_files = [".env.example", ".env.development", ".env.production", ".env.local", ".env"];
    let mut env_summary = BTreeMap::new();
    for rel in env_files {
        let fpath = path.join(rel);
        if !fpath.is_file() {
            continue;
        }
        if let Ok(content) = fs::read_to_string(&fpath) {
            let mut safe_lines = Vec::new();
            for line in content.lines().take(60) {
                let trimmed = line.trim();
                if trimmed.is_empty() || trimmed.starts_with('#') {
                    continue;
                }
                if let Some((k, v)) = trimmed.split_once('=') {
                    let key_upper = k.trim().to_uppercase();
                    if key_upper.contains("PORT")
                        || key_upper.contains("HOST")
                        || key_upper == "NODE_ENV"
                        || key_upper == "APP_ENV"
                    {
                        safe_lines.push(format!("{}={}", k.trim(), v.trim()));
                    } else {
                        safe_lines.push(format!("{}=<REDACTED>", k.trim()));
                    }
                }
            }
            if !safe_lines.is_empty() {
                env_summary.insert(rel, safe_lines.join("\n"));
            }
        }
    }
    if !env_summary.is_empty() {
        let mut block = String::from("## 环境变量文件（敏感值已脱敏）\n");
        for (fname, content) in env_summary {
            block.push_str(&format!("### {}\n{}\n", fname, content));
        }
        sections.push(block);
    }

    sections.join("\n\n")
}

fn truncate_str(s: &str, max_bytes: usize) -> String {
    if s.len() <= max_bytes {
        return s.to_string();
    }
    let mut end = max_bytes;
    while end > 0 && !s.is_char_boundary(end) {
        end -= 1;
    }
    format!("{}\n... (truncated)", &s[..end])
}

#[derive(Debug, Deserialize)]
struct RawAiSubproject {
    name: String,
    path: String,
    #[serde(default)]
    tech_stack: Vec<String>,
    package_manager: Option<String>,
    notes: Option<String>,
    #[serde(default)]
    commands: Vec<RawAiCommand>,
}

#[derive(Debug, Deserialize)]
struct RawAiResponse {
    name: Option<String>,
    #[serde(default)]
    tech_stack: Vec<String>,
    package_manager: Option<String>,
    notes: Option<String>,
    #[serde(default)]
    commands: Vec<RawAiCommand>,
    #[serde(default)]
    subprojects: Vec<RawAiSubproject>,
}

#[derive(Debug, Deserialize)]
struct RawAiCommand {
    name: String,
    kind: String,
    command: String,
    #[serde(default)]
    cwd: Option<String>,
    #[serde(default)]
    env: Vec<EnvVar>,
    #[serde(default)]
    port: Option<u16>,
    #[serde(default)]
    description: Option<String>,
}

pub async fn scan_project_with_ai(
    path_str: &str,
    ai_config: &AiConfig,
) -> Result<AiScanResult, String> {
    if ai_config.base_url.trim().is_empty() {
        return Err("请先在 AI 设置中填写 Base URL".to_string());
    }
    if ai_config.model.trim().is_empty() {
        return Err("请先在 AI 设置中填写模型名称 (Model)".to_string());
    }

    let path = Path::new(path_str);
    if !path.exists() || !path.is_dir() {
        return Err(format!("项目目录不存在: {}", path_str));
    }

    let context = build_project_context(path);

    let system_prompt = r#"你是一个资深全栈工程师，负责分析本地代码项目的配置文件，提取准确的项目运行命令、打包命令、不同环境配置、端口信息以及前后端一体/多模块子项目结构。
你必须严格只返回一个 JSON 对象，不要包含任何额外的解释文字。JSON Schema 如下：
{
  "name": "项目显示名称",
  "tech_stack": ["Vue", "Spring Boot", "TypeScript"],
  "package_manager": "pnpm",
  "notes": "一句话简述项目定位或运行注意事项",
  "commands": [
    {
      "name": "环境或命令的清晰中文/简短名称，如 开发环境 (dev) / 测试打包 (build:test)",
      "kind": "run" 或 "build",
      "command": "完整可执行命令，如 pnpm dev 或 cargo build --release",
      "cwd": null 或 "相对子目录（仅 monorepo 子项目需要）",
      "env": [{"key": "NODE_ENV", "value": "development"}],
      "port": 5173 或 null,
      "description": "简短说明"
    }
  ],
  "subprojects": [
    {
      "name": "子模块简短中文名称，如 前端 (web) / 后端 (backend)",
      "path": "相对于项目根目录的子目录路径，如 frontend/web 或 backend",
      "tech_stack": ["Vue", "Vite"],
      "package_manager": "pnpm",
      "notes": "一句话说明该子模块职责",
      "commands": [
        {
          "name": "开发环境 (dev)",
          "kind": "run",
          "command": "pnpm dev",
          "cwd": null,
          "env": [],
          "port": 5173,
          "description": "启动前端开发服务"
        }
      ]
    }
  ]
}
规则：
1. 如果该项目是前后端一体或 Monorepo 多服务项目（存在多个独立可运行的子目录，如 frontend/ + backend/），请务必在 "subprojects" 中拆分为对应子模块，每个子模块填好相对 "path" 和该子目录内直接可执行的 "commands"（子模块内命令的 cwd 填 null）。
2. 如果是普通的单模块项目，"subprojects" 返回空数组 []，所有命令放在顶层 "commands" 中。
3. 尽量覆盖常用的运行环境（dev/staging/prod/preview 等）和打包命令（build/package 等）。
4. 根据 lock 文件或构建文件准确选择工具链（pnpm/bun/yarn/npm/mvn/gradle/cargo/go/uv/python/composer 等）。
5. 尽可能推断出每个 run 命令对应的端口号；不确定则填 null。
6. 只返回合法 JSON。"#;

    let user_prompt = format!(
        "请分析以下项目（路径: {}），输出结构化 JSON：\n\n{}",
        path_str, context
    );

    let endpoint = format!("{}/chat/completions", ai_config.base_url.trim_end_matches('/'));
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(ai_config.timeout_secs.max(15)))
        .build()
        .map_err(|e| format!("初始化 HTTP 客户端失败: {}", e))?;

    let mut req = client.post(&endpoint).json(&json!({
        "model": ai_config.model.trim(),
        "temperature": 0.1,
        "messages": [
            { "role": "system", "content": system_prompt },
            { "role": "user", "content": user_prompt }
        ]
    }));

    if !ai_config.api_key.trim().is_empty() {
        req = req.bearer_auth(ai_config.api_key.trim());
    }

    let resp = req
        .send()
        .await
        .map_err(|e| format!("请求 AI 接口失败: {}", e))?;

    let status = resp.status();
    let body_text = resp
        .text()
        .await
        .map_err(|e| format!("读取 AI 响应失败: {}", e))?;

    if !status.is_success() {
        return Err(format!(
            "AI 接口返回错误 ({}): {}",
            status.as_u16(),
            truncate_str(&body_text, 400)
        ));
    }

    let v: Value = serde_json::from_str(&body_text)
        .map_err(|e| format!("解析 AI 响应外层 JSON 失败: {}", e))?;
    let content = v
        .pointer("/choices/0/message/content")
        .and_then(|c| c.as_str())
        .ok_or_else(|| "AI 响应中缺少 choices[0].message.content".to_string())?;

    let json_str = extract_json_block(content);
    let parsed: RawAiResponse = serde_json::from_str(&json_str).map_err(|e| {
        format!(
            "解析 AI 返回的结构化 JSON 失败: {}。原始输出片段: {}",
            e,
            truncate_str(content, 300)
        )
    })?;

    let map_cmd = |c: RawAiCommand, clear_cwd: bool| ProjectCommand {
        id: Uuid::new_v4().to_string(),
        name: c.name,
        kind: if c.kind.eq_ignore_ascii_case("build") {
            CommandKind::Build
        } else {
            CommandKind::Run
        },
        command: c.command,
        cwd: if clear_cwd {
            None
        } else {
            c.cwd.filter(|s| !s.trim().is_empty())
        },
        env: c.env,
        port: c.port,
        description: c.description,
    };

    let commands: Vec<ProjectCommand> = parsed
        .commands
        .into_iter()
        .filter(|c| !c.command.trim().is_empty())
        .map(|c| map_cmd(c, false))
        .collect();

    let mut subprojects: Vec<AiSubprojectCandidate> = parsed
        .subprojects
        .into_iter()
        .filter(|sp| !sp.path.trim().is_empty())
        .filter_map(|sp| {
            let rel = sp.path.trim().trim_start_matches("./").trim_end_matches('/').to_string();
            if rel.is_empty() || rel == "." {
                return None;
            }
            if !path.join(&rel).is_dir() {
                return None;
            }
            let sub_cmds: Vec<ProjectCommand> = sp
                .commands
                .into_iter()
                .filter(|c| !c.command.trim().is_empty())
                .map(|c| map_cmd(c, true))
                .collect();
            Some(AiSubprojectCandidate {
                name: if sp.name.trim().is_empty() {
                    rel.split('/').last().unwrap_or(&rel).to_string()
                } else {
                    sp.name.trim().to_string()
                },
                path: rel,
                tech_stack: sp.tech_stack,
                package_manager: sp.package_manager,
                notes: sp.notes,
                commands: sub_cmds,
            })
        })
        .collect();

    // Smart fallback: if AI didn't populate `subprojects` explicitly, but returned commands
    // spanning >= 2 distinct existing subdirectories via `cwd`, auto-group them into subprojects!
    if subprojects.is_empty() {
        let mut by_cwd: BTreeMap<String, Vec<ProjectCommand>> = BTreeMap::new();
        for cmd in &commands {
            if let Some(cwd) = &cmd.cwd {
                let rel = cwd.trim().trim_start_matches("./").trim_end_matches('/').to_string();
                if !rel.is_empty() && rel != "." && path.join(&rel).is_dir() {
                    let mut cloned = cmd.clone();
                    cloned.cwd = None;
                    by_cwd.entry(rel).or_default().push(cloned);
                }
            }
        }
        if by_cwd.len() >= 2 {
            for (rel, sub_cmds) in by_cwd {
                let base_name = rel.split('/').last().unwrap_or(&rel);
                let lower = rel.to_lowercase();
                let label = if lower.contains("front") || lower.contains("web") || lower.contains("client") {
                    format!("前端 ({})", base_name)
                } else if lower.contains("back") || lower.contains("server") || lower.contains("api") {
                    format!("后端 ({})", base_name)
                } else {
                    base_name.to_string()
                };
                subprojects.push(AiSubprojectCandidate {
                    name: label,
                    path: rel,
                    tech_stack: Vec::new(),
                    package_manager: None,
                    notes: None,
                    commands: sub_cmds,
                });
            }
        }
    }

    Ok(AiScanResult {
        name: parsed.name,
        tech_stack: parsed.tech_stack,
        package_manager: parsed.package_manager,
        notes: parsed.notes,
        commands,
        subprojects,
    })
}

pub async fn test_ai_connection(ai_config: &AiConfig) -> Result<String, String> {
    if ai_config.base_url.trim().is_empty() || ai_config.model.trim().is_empty() {
        return Err("请填写完整的 Base URL 和 Model".to_string());
    }
    let endpoint = format!("{}/chat/completions", ai_config.base_url.trim_end_matches('/'));
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(20))
        .build()
        .map_err(|e| format!("初始化 HTTP 客户端失败: {}", e))?;

    let mut req = client.post(&endpoint).json(&json!({
        "model": ai_config.model.trim(),
        "max_tokens": 16,
        "messages": [
            { "role": "user", "content": "Reply with OK" }
        ]
    }));
    if !ai_config.api_key.trim().is_empty() {
        req = req.bearer_auth(ai_config.api_key.trim());
    }

    let resp = req
        .send()
        .await
        .map_err(|e| format!("连接失败: {}", e))?;
    let status = resp.status();
    let text = resp.text().await.unwrap_or_default();
    if !status.is_success() {
        return Err(format!(
            "接口返回 HTTP {}: {}",
            status.as_u16(),
            truncate_str(&text, 240)
        ));
    }
    Ok(format!("连接成功 ({})", ai_config.model.trim()))
}

pub async fn fetch_ai_models(ai_config: &AiConfig) -> Result<Vec<String>, String> {
    if ai_config.base_url.trim().is_empty() {
        return Err("请先填写 Base URL".to_string());
    }
    let endpoint = format!("{}/models", ai_config.base_url.trim_end_matches('/'));
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(20))
        .build()
        .map_err(|e| format!("初始化 HTTP 客户端失败: {}", e))?;

    let mut req = client.get(&endpoint);
    if !ai_config.api_key.trim().is_empty() {
        req = req.bearer_auth(ai_config.api_key.trim());
    }

    let resp = req
        .send()
        .await
        .map_err(|e| format!("获取模型列表失败: {}", e))?;
    let status = resp.status();
    let text = resp
        .text()
        .await
        .map_err(|e| format!("读取响应失败: {}", e))?;

    if !status.is_success() {
        return Err(format!(
            "接口返回 HTTP {}: {}",
            status.as_u16(),
            truncate_str(&text, 240)
        ));
    }

    let v: Value = serde_json::from_str(&text)
        .map_err(|e| format!("解析模型列表 JSON 失败: {}", e))?;

    let mut models: Vec<String> = Vec::new();
    // Standard OpenAI format: { "data": [{ "id": "gpt-4o" }, ...] }
    if let Some(arr) = v.get("data").and_then(|d| d.as_array()) {
        for item in arr {
            if let Some(id) = item.get("id").and_then(|s| s.as_str()) {
                let s = id.trim();
                if !s.is_empty() && !models.iter().any(|m| m == s) {
                    models.push(s.to_string());
                }
            }
        }
    }
    // Fallback Ollama / alternative format: { "models": [{ "name": "..." }] }
    if models.is_empty() {
        if let Some(arr) = v.get("models").and_then(|d| d.as_array()) {
            for item in arr {
                if let Some(name) = item
                    .get("id")
                    .or_else(|| item.get("name"))
                    .and_then(|s| s.as_str())
                {
                    let s = name.trim();
                    if !s.is_empty() && !models.iter().any(|m| m == s) {
                        models.push(s.to_string());
                    }
                }
            }
        }
    }

    models.sort();
    if models.is_empty() {
        return Err("接口返回成功，但未解析到可用模型".to_string());
    }
    Ok(models)
}

fn extract_json_block(raw: &str) -> String {
    let trimmed = raw.trim();
    if let Some(start) = trimmed.find("```json") {
        let rest = &trimmed[start + 7..];
        if let Some(end) = rest.find("```") {
            return rest[..end].trim().to_string();
        }
    }
    if let Some(start) = trimmed.find("```") {
        let rest = &trimmed[start + 3..];
        if let Some(end) = rest.find("```") {
            return rest[..end].trim().to_string();
        }
    }
    if let (Some(start), Some(end)) = (trimmed.find('{'), trimmed.rfind('}')) {
        if end > start {
            return trimmed[start..=end].to_string();
        }
    }
    trimmed.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scans_current_workspace_accurately() {
        let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .unwrap();
        let proj = scan_project_local(root.to_str().unwrap()).expect("scan should succeed");
        assert_eq!(proj.package_manager.as_deref(), Some("pnpm"));
        assert!(proj.tech_stack.contains(&"Vite".to_string()));
        assert!(proj.tech_stack.contains(&"React".to_string()));
        assert!(proj.tech_stack.contains(&"Tauri".to_string()));
        let dev_cmd = proj.commands.iter().find(|c| c.command == "pnpm dev");
        assert!(dev_cmd.is_some());
        assert_eq!(dev_cmd.unwrap().port, Some(1420));
    }
}
