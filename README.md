<div align="center">
  <img src="src-tauri/icons/icon-1024.png" alt="RunDock Logo" width="96" height="96" />
  <h1>RunDock</h1>
  <p><strong>轻量、高性能的本地多项目启动、编译、日志与 Git 桌面工作台</strong></p>
  <p>基于 Tauri 2 + React 19 + Rust 构建 · 支持 macOS 与 Windows</p>
  <p>
    <strong>简体中文</strong> · <a href="./README.en.md">English</a> · <a href="https://github.com/VenomQAQ/RunDock/releases">下载安装包 (Releases)</a>
  </p>
  <br />
  <img src="docs/screenshot.png" alt="RunDock Screenshot" width="920" />
</div>

---

## 为什么做 RunDock？

日常同时维护十几个甚至几十个前端、后端、前后端一体（Monorepo）项目时，经常需要反复打开终端 `cd`、查端口、翻 `.env`、切分支、杀进程。  
**RunDock** 把这些高频动作收拢到一个轻量原生桌面端里：

- **极低开销**：导入 20+ 项目仅保存轻量元数据，不常驻后台扫描，退出软件自动清理所有由它启动的子进程树。
- **前后端一体 / 多模块（子模块）支持**：父项目下可直接挂接 `前端`、`后端` 等子模块，各自独立路径、独立命令、独立 `.env` 与独立日志，并支持 **一键运行全部 / 全部停止**。
- **内置 Git 工作台**：分支切换/新建/删除、Pull/Push/Fetch、提交图谱（Graph）、文件 Diff、暂存/撤销、未跟踪文件折叠管理，以及 **AI 一键写 Commit Message**。
- **高效日志与交互终端**：虚拟滚动流畅承载数千行 ANSI 彩色日志，支持划选复制、**`⌘ + 单击` 直接打开网址**（VS Code 终端同款）、悬停一键复制链接，底部内置交互式 Shell 终端。
- **AI 深度扫描（可选）**：接入任意 OpenAI 兼容接口，一键识别复杂项目的运行/打包命令、端口号，并自动拆解前后端一体项目的子模块结构。

---

## 支持的语言与主流框架

### 1. 底层运行与编译：不限语言
RunDock 底层通过本机登录 Shell（`zsh -l -c`）在目标目录执行命令，并做独立进程组管理、实时日志流与端口探测。  
因此**只要本机已安装对应运行环境**，任意主流语言和框架都支持运行与打包编译，包括但不限于：

- **前端 / Node.js**：Vue 2/3、Vue CLI、Vite、React、Next.js、Nuxt、Svelte、Angular、Electron、Tauri、NestJS、Express、Fastify（支持 `npm` / `pnpm` / `yarn` / `bun`）
- **Java / Kotlin**：Spring Boot、Maven（`mvn` / `./mvnw`）、Gradle（`gradle` / `./gradlew`）
- **Python**：Django、FastAPI（`uvicorn`）、Flask、uv / Poetry / Conda / `.venv`
- **Go**：Gin、Echo、Fiber、标准 `go run` / `go build`
- **Rust**：Cargo / Tauri / Actix / Axum
- **PHP**：Laravel（`php artisan serve`）、ThinkPHP、Composer、内置 PHP Server
- **其他**：Docker Compose、Makefile、Ruby、.NET 等一切命令行可启动的项目

### 2. 「本地一键探测」与「AI 深度扫描」支持矩阵

| 语言 / 生态 | 本地静态探测（零网络） | AI 深度扫描（读取核心配置） | 说明 |
| :--- | :--- | :--- | :--- |
| **Node.js / 主流前端** | 完善支持 | 完善支持（`package.json`、`vite/vue/next/nuxt/webpack` 配置、`.env.*`） | 自动识别包管理器、多环境运行/打包脚本、预期端口与 `.env` 匹配预览 |
| **Rust** | 自动探测 | 支持（`Cargo.toml`、`tauri.conf.json`） | 自动生成 `cargo run` 与 `cargo build --release` |
| **Go** | 自动探测 | 支持（`go.mod`） | 自动生成 `go run .` 与 `go build` |
| **Python** | 基础支持 | 支持（`pyproject.toml`、`requirements.txt`） | 本地自动识别 `manage.py`（Django）/ `main.py`；FastAPI / Flask / 虚拟环境推荐 AI 扫描或手动微调 |
| **Java / PHP 等** | 手动配置 | 支持（`pom.xml`、`build.gradle`、`build.gradle.kts`、`composer.json`） | 导入后可用 AI 扫描自动提取命令，或在下拉菜单手动添加 |
| **前后端一体 / Monorepo** | 手动添加子模块 | **自动探测并拆分子模块** | 自动扫描 1~2 级子目录配置文件，一键创建「前端 / 后端」子模块 |

---

## 操作指南

### 1. 导入与分组管理
1. 点击侧边栏顶部 **导入按钮**（或按 `⌘ I`），可一次多选多个本地项目文件夹导入。
2. 点击筛选栏右侧 **`+`** 新建分类，支持**拖拽排序**与跨分类拖拽。
3. 顶部支持按关键词搜索（`⌘ K`）或一键筛选「运行中」的项目。

### 2. 运行、打包与 `.env` 预览
1. 在工作区命令栏切换 **运行 / 打包**，从下拉菜单选择具体环境（如 `开发环境 (dev)`、`测试打包` 等）。
2. 点击 **运行** 启动服务；启动后会自动探测监听端口并显示绿色端口胶囊（如 `:5173`），点击即可在浏览器打开。
3. 选中命令后下方会自动匹配并展示对应的 `.env.*` 环境变量，支持一键复制变量值。
4. 点击编辑按钮（铅笔图标）可随时修改命令、工作子目录（`cwd`）、端口和附加环境变量。

### 3. 前后端一体 / 多模块项目（子模块）
- **方式 A（AI 自动拆分）**：配置好 AI 接口后，在父项目顶部点击 **AI 扫描完善**，若检测到多目录结构（如 `frontend/` + `backend/`），勾选后点击「应用」即可自动创建对应子模块并写入各自命令。
- **方式 B（纯手动配置）**：在侧边栏父项目悬停点击 `+`，或在父项目路径栏点击 **`+ 子模块`**，选择子目录（如 `frontend/web`、`backend`）即可创建独立子模块，并自动执行一次本地探测。
- **一键联调**：选中父项目时，顶部「子模块」面板会同步展示每个子模块当前选中的命令与端口，支持 **一键运行全部**、**全部停止**，也可以单独启停或点进某个子模块查看独立日志。

### 4. 日志控制台与交互终端
- **划选复制**：日志区支持直接鼠标拖选文本并按 `⌘ C` 复制。
- **VS Code 同款打开链接**：按住 **`⌘`（或 `Ctrl`）+ 单击** 日志中的 `http://` / `https://` 链接可直接用默认浏览器打开；鼠标悬停在链接上也会弹出快捷「打开 / 复制」浮条。
- **过滤与排错**：支持关键词实时过滤、仅看错误输出（`stderr`）、开关时间戳、自动滚底和一键复制全部日志。
- **交互终端**：切到「交互终端」标签或直接在底部输入框敲命令（如 `pnpm i`、`git status`、`mvn clean`）回车即可在当前项目目录执行，支持 `↑ / ↓` 历史命令与 `Ctrl+C` 中断。

### 5. 内置 Git 工作台
- 点击工作区右上角切换到 **Git** 视图：
  - 顶部下拉可搜索/切换本地与远程分支、新建/删除分支、执行 Pull / Push / Fetch。
  - 左侧将「已暂存更改」「更改（已跟踪文件）」与「未跟踪的文件（默认折叠）」清晰分开，点击文件即可查看 Diff。
  - 支持输入 Commit Message 或点击 **AI 写提交说明**，一键提交或提交并推送。
  - 右侧实时渲染可视化提交历史图谱（Graph）。

### 6. AI 扫描配置（可选）
点击侧边栏左下角 **齿轮图标** 打开 AI 设置，填写任意兼容 OpenAI Chat Completions 格式的接口信息即可启用（支持测试连接与自动拉取模型列表）：
- `Base URL`（例如 `https://api.openai.com/v1`、DeepSeek、硅基流动、本地 Ollama / LM Studio 等）
- `API Key`
- `Model`

---

## 常用快捷键

| 快捷键 | 功能 |
| :--- | :--- |
| `⌘ K` | 快速聚焦并搜索项目 |
| `⌘ I` | 导入本地项目文件夹 |
| `⌘ + 单击`（日志链接） | 在默认浏览器中打开日志里的网址 |
| `↑` / `↓`（底部输入框） | 切换交互终端历史命令 |
| `Ctrl + C`（底部输入框） | 中断正在运行的交互终端命令 |

---

## 下载与安装

- **macOS (Apple Silicon)**：前往 [Releases](https://github.com/VenomQAQ/RunDock/releases) 下载 `RunDock_*_aarch64.dmg`，双击后将 `RunDock.app` 拖入「应用程序（Applications）」即可。
- **Windows (x64)**：前往 [Releases](https://github.com/VenomQAQ/RunDock/releases) 下载 `RunDock_*_x64-setup.exe` 或 `RunDock_*_x64_en-US.msi` 双击安装即可。

> **macOS 安装提示**：因开源个人构建暂未配置 Apple 开发者公证，从浏览器或微信下载 `.dmg` 后首次打开如提示「已损坏，无法打开」，请将 `RunDock.app` 拖入 `/Applications` 后在终端执行一次：
> ```bash
> xattr -cr /Applications/RunDock.app
> ```
> 清除系统隔离属性后即可正常打开。

---

## 本地开发与打包

### 环境要求
- **Node.js** >= 18 + **pnpm**
- **Rust** 工具链（`rustup` / `cargo`）
- **macOS** Xcode Command Line Tools

### 运行开发模式
```bash
pnpm install
pnpm tauri dev
```

### 打包桌面应用（`.app` / `.dmg`）
```bash
pnpm tauri build
```
打包产物默认输出在：
- `src-tauri/target/release/bundle/macos/RunDock.app`
- `src-tauri/target/release/bundle/dmg/RunDock_*.dmg`

> **macOS 安装提示**：如果从网络或微信等渠道传输未公证的 `.dmg` / `.app` 并提示「已损坏，无法打开」，请先将 `RunDock.app` 拖入 `/Applications`，然后在终端执行：
> ```bash
> xattr -cr /Applications/RunDock.app
> ```
> 清除系统隔离属性后即可正常打开。

---

## 技术栈

- **桌面容器与后端**：[Tauri 2](https://v2.tauri.app/) · Rust · Tokio · `window-vibrancy`
- **前端界面**：React 19 · TypeScript · Vite 6 · Tailwind CSS 4 · `@tanstack/react-virtual` · `@dnd-kit` · `lucide-react`

---

## License

[MIT](./LICENSE)
