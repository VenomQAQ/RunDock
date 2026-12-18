<div align="center">
  <img src="src-tauri/icons/icon-1024.png" alt="RunDock Logo" width="96" height="96" />
  <h1>RunDock</h1>
  <p><strong>A lightweight, high-performance local workspace for running, building, logging, and managing Git across multiple projects</strong></p>
  <p>Built with Tauri 2 + React 19 + Rust · Currently supports macOS (Windows support planned)</p>
  <p>
    <a href="./README.md">简体中文</a> · <strong>English</strong> · <a href="https://github.com/VenomQAQ/RunDock/releases">Download Releases</a>
  </p>
  <br />
  <img src="docs/screenshot.png" alt="RunDock Screenshot" width="920" />
</div>

---

## Why RunDock?

When maintaining dozens of frontend, backend, and full-stack monorepo projects locally, developers constantly switch terminals, look up ports, inspect `.env` files, switch Git branches, and kill stray processes.  
**RunDock** unifies all of those daily workflows into one native, low-overhead desktop app:

- **Ultra-lightweight**: Importing 20+ projects stores only tiny metadata with zero background polling; quitting RunDock automatically cleans up every child process tree it started.
- **Full-Stack / Monorepo Sub-modules**: Attach `frontend`, `backend`, or any custom sub-modules under a parent project—each with its own working directory, run/build commands, `.env` preview, and isolated logs—plus **Run All / Stop All** from the parent view.
- **Built-in Git Workspace**: Search/switch/create/delete branches, Pull/Push/Fetch, visual Commit Graph, file diff viewer, stage/unstage/discard, collapsible Untracked Files, and **AI Commit Message generation**.
- **Fast Virtualized Console & Interactive Shell**: Smoothly renders thousands of ANSI-colored log lines with free text selection & copy, **VS Code-style `⌘ + Click` to open URLs**, hover quick-copy/open bar, and an inline interactive shell.
- **Optional AI Deep Scan**: Connect any OpenAI-compatible API to detect multi-environment run/build commands, ports, and automatically split full-stack monorepos into sub-modules.

---

## Supported Languages & Mainstream Frameworks

### 1. Running & Building: Any Language
Under the hood, RunDock executes commands via your local login shell (`zsh -l -c`) in the target directory with dedicated process-group isolation, live log streaming, and port detection.  
As long as the runtime/toolchain is installed on your machine, **any mainstream language or framework** works out of the box:

- **Frontend / Node.js**: Vue 2/3, Vue CLI, Vite, React, Next.js, Nuxt, Svelte, Angular, Electron, Tauri, NestJS, Express, Fastify (`npm` / `pnpm` / `yarn` / `bun`)
- **Java / Kotlin**: Spring Boot, Maven (`mvn` / `./mvnw`), Gradle (`gradle` / `./gradlew`)
- **Python**: Django, FastAPI (`uvicorn`), Flask, uv / Poetry / Conda / `.venv`
- **Go**: Gin, Echo, Fiber, `go run` / `go build`
- **Rust**: Cargo, Tauri, Actix, Axum
- **PHP**: Laravel (`php artisan serve`), ThinkPHP, Composer, built-in PHP server
- **Others**: Docker Compose, Makefile, Ruby, .NET, and any CLI-runnable project

### 2. Local Auto-Detection vs. AI Deep Scan Matrix

| Language / Ecosystem | Local Static Scan (Offline) | AI Deep Scan (Config Inspection) | Notes |
| :--- | :--- | :--- | :--- |
| **Node.js / Frontend** | Full support | Full (`package.json`, `vite/vue/next/nuxt/webpack`, `.env.*`) | Auto-detects package manager, dev/build scripts, ports, and `.env` matching |
| **Rust** | Supported | Supported (`Cargo.toml`, `tauri.conf.json`) | Auto-generates `cargo run` & `cargo build --release` |
| **Go** | Supported | Supported (`go.mod`) | Auto-generates `go run .` & `go build` |
| **Python** | Basic | Supported (`pyproject.toml`, `requirements.txt`) | Local scan detects `manage.py` (Django) & `main.py`; use AI scan or manual edit for FastAPI/Flask/venv |
| **Java / PHP / Others** | Manual config | Supported (`pom.xml`, `build.gradle`, `build.gradle.kts`, `composer.json`) | Use AI scan to auto-extract commands or add commands manually |
| **Full-Stack / Monorepo** | Manual sub-modules | **Auto-detects & creates sub-modules** | Scans 1–2 levels of subdirectories to split frontend/backend modules automatically |

---

## Usage Guide

### 1. Import & Organize Projects
1. Click the **Import** button in the top-left sidebar (or press `⌘ I`) to batch-import multiple project folders.
2. Click **`+`** next to the filter bar to create categories; drag and drop to reorder projects and move across categories.
3. Press `⌘ K` to search projects or filter by **Running** status.

### 2. Run, Build & `.env` Preview
1. Switch between **Run** and **Build** tabs, choose an environment from the dropdown, and click **Run**.
2. Active listening ports appear as green clickable pills (e.g. `:5173`) to open directly in your browser.
3. Matching `.env.*` files are automatically previewed below the command bar with one-click value copy.

### 3. Full-Stack / Monorepo Sub-modules
- **Via AI Scan**: Click **AI Scan** on a parent project. When multiple runnable subdirectories (e.g. `frontend/` + `backend/`) are detected, check the suggested sub-modules and click **Apply** to create/update them automatically.
- **Manual Setup**: Hover a parent project in the sidebar and click `+` (or click **`+ Sub-module`** in the workspace header), pick a subdirectory, and RunDock creates the sub-module and runs local detection immediately.
- **One-Click Start All**: Select the parent project to view all sub-modules with their currently selected command and port, and click **Run All** / **Stop All**.

### 4. Log Console & Interactive Terminal
- **Select & Copy**: Drag-select any log text and press `⌘ C` to copy.
- **VS Code-Style Link Opening**: Hold **`⌘` (or `Ctrl`) + Click** any `http://` / `https://` URL in logs to open it in your default browser, or hover any link for quick **Open / Copy** actions.
- **Interactive Shell**: Switch to the **Interactive Terminal** tab or type directly in the bottom input bar (`↑` / `↓` for history, `Ctrl+C` to interrupt).

### 5. Built-in Git Workspace
Switch to the **Git** tab in the top-right header to manage local & remote branches, Pull/Push/Fetch, inspect diffs, stage/unstage/discard changes, view the commit graph, or generate Commit Messages with AI.

### 6. AI Settings (Optional)
Click the **gear icon** at the bottom-left of the sidebar to configure any OpenAI-compatible Chat Completions endpoint (`Base URL`, `API Key`, `Model` — supports OpenAI, DeepSeek, Ollama, LM Studio, etc.).

---

## Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `⌘ K` | Focus project search |
| `⌘ I` | Import project folders |
| `⌘ + Click` (URL in logs) | Open URL in default browser |
| `↑` / `↓` (console input) | Cycle command history |
| `Ctrl + C` (console input) | Interrupt running shell command |

---

## Download & Installation

- **macOS (Apple Silicon)**: Download `RunDock_*_aarch64.dmg` from [Releases](https://github.com/VenomQAQ/RunDock/releases), open it, and drag `RunDock.app` into `/Applications`.
- **Windows**: Not yet supported in `v0.1.0` (current process-group management and Finder/Terminal launchers use macOS/Unix APIs). Windows support is planned for a future release.

> **macOS Gatekeeper Note**: Because community builds are not notarized with an Apple Developer ID yet, macOS may show *"RunDock is damaged and can't be opened"* for downloaded `.dmg` files. Drag `RunDock.app` to `/Applications` and run once in Terminal:
> ```bash
> xattr -cr /Applications/RunDock.app
> ```

---

## Local Development & Build

### Prerequisites
- **Node.js** >= 18 & **pnpm**
- **Rust** toolchain (`rustup` / `cargo`)
- **macOS** Xcode Command Line Tools

```bash
# Development
pnpm install
pnpm tauri dev

# Production bundle (.app & .dmg)
pnpm tauri build
```

---

## Tech Stack

- **Desktop & Backend**: [Tauri 2](https://v2.tauri.app/) · Rust · Tokio · `window-vibrancy`
- **Frontend**: React 19 · TypeScript · Vite 6 · Tailwind CSS 4 · `@tanstack/react-virtual` · `@dnd-kit` · `lucide-react`

---

## License

[MIT](./LICENSE)
