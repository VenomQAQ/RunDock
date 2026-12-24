import React, { useEffect } from "react";
import { X, Terminal, Sparkles, Keyboard, CheckCircle2, CircleDot, Wrench } from "lucide-react";
import { RunDockLogo } from "./RunDockLogo";
import { formatShortcut, modKey } from "../utils/platform";

interface HelpModalProps {
  onClose: () => void;
}

const LANGUAGE_SUPPORT: Array<{
  lang: string;
  localScan: "full" | "basic" | "manual";
  localLabel: string;
  aiScan: string;
  note: string;
}> = [
  {
    lang: "Node.js / 前端",
    localScan: "full",
    localLabel: "完善支持",
    aiScan: "读取 package.json、Vite/Vue/Next/Nuxt 等配置",
    note: "自动识别 npm / pnpm / yarn / bun、端口及 .env 配置",
  },
  {
    lang: "Rust",
    localScan: "full",
    localLabel: "自动探测",
    aiScan: "读取 Cargo.toml / tauri.conf.json",
    note: "自动生成 cargo run 与 cargo build --release",
  },
  {
    lang: "Go",
    localScan: "full",
    localLabel: "自动探测",
    aiScan: "读取 go.mod",
    note: "自动生成 go run . 与 go build",
  },
  {
    lang: "Python",
    localScan: "basic",
    localLabel: "基础支持",
    aiScan: "读取 pyproject.toml",
    note: "自动识别 manage.py / main.py；FastAPI、Flask 或虚拟环境建议手动微调命令",
  },
  {
    lang: "Java / PHP 等",
    localScan: "manual",
    localLabel: "手动 / AI",
    aiScan: "读取 pom.xml / build.gradle / composer.json，并支持前后端一体自动拆分子模块",
    note: "底层完全支持运行与编译，支持 AI 扫描自动配置或在下拉菜单手动新增命令",
  },
];

export const HelpModal: React.FC<HelpModalProps> = ({ onClose }) => {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div
      className="glass-backdrop fixed inset-0 z-50 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="glass-modal flex max-h-[84vh] w-full max-w-[660px] flex-col overflow-hidden rounded-2xl border"
        style={{
          borderColor: "var(--border-glass)",
          boxShadow: "var(--shadow-modal)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="flex shrink-0 items-center justify-between border-b px-5 py-3.5"
          style={{ borderColor: "var(--border-subtle)" }}
        >
          <div className="flex items-center gap-2.5">
            <RunDockLogo className="h-6 w-6 shrink-0" />
            <div>
              <h2
                className="text-[14px] font-semibold tracking-tight"
                style={{ color: "var(--text-primary)" }}
              >
                RunDock 使用说明
              </h2>
              <p className="text-[11.5px]" style={{ color: "var(--text-muted)" }}>
                本地项目启动、编译、日志与 Git 工作台
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-7 w-7 items-center justify-center rounded-lg transition-colors hover:bg-[var(--bg-surface-hover)]"
            style={{ color: "var(--text-secondary)" }}
            title="关闭 (Esc)"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4 text-[12.5px] leading-relaxed">
          {/* Section 1: Quick Start */}
          <section className="space-y-2.5">
            <div className="flex items-center gap-1.5">
              <Terminal className="h-3.5 w-3.5" style={{ color: "var(--accent-text)" }} />
              <h3 className="text-[12.5px] font-semibold" style={{ color: "var(--text-primary)" }}>
                快速上手
              </h3>
            </div>
            <div
              className="grid grid-cols-1 gap-2 sm:grid-cols-3"
              style={{ color: "var(--text-secondary)" }}
            >
              <div
                className="rounded-xl border px-3 py-2.5"
                style={{
                  borderColor: "var(--border-subtle)",
                  backgroundColor: "var(--bg-input)",
                }}
              >
                <div className="mb-1 text-[12px] font-semibold" style={{ color: "var(--text-primary)" }}>
                  1. 批量导入项目
                </div>
                <p className="text-[11.5px] leading-relaxed">
                  点击左上角导入按钮选择项目文件夹，可拖拽分组排序，仅存轻量元数据，不占后台内存。
                </p>
              </div>
              <div
                className="rounded-xl border px-3 py-2.5"
                style={{
                  borderColor: "var(--border-subtle)",
                  backgroundColor: "var(--bg-input)",
                }}
              >
                <div className="mb-1 text-[12px] font-semibold" style={{ color: "var(--text-primary)" }}>
                  2. 切换环境并运行
                </div>
                <p className="text-[11.5px] leading-relaxed">
                  在运行 / 打包中选好环境点击运行，自动预览匹配到的 .env 配置、检测端口并实时输出日志。
                </p>
              </div>
              <div
                className="rounded-xl border px-3 py-2.5"
                style={{
                  borderColor: "var(--border-subtle)",
                  backgroundColor: "var(--bg-input)",
                }}
              >
                <div className="mb-1 text-[12px] font-semibold" style={{ color: "var(--text-primary)" }}>
                  3. Git 与交互终端
                </div>
                <p className="text-[11.5px] leading-relaxed">
                  顶部切换 Git 视图可切分支、查看提交图谱与提交代码；底部可直接输入任意 Shell 命令。
                </p>
              </div>
            </div>
          </section>

          {/* Section 2: Language & Scan Support */}
          <section
            className="space-y-2.5 border-t pt-4"
            style={{ borderColor: "var(--border-subtle)" }}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5" style={{ color: "var(--accent-text)" }} />
                <h3 className="text-[12.5px] font-semibold" style={{ color: "var(--text-primary)" }}>
                  多语言与「本地探测 / AI 扫描」支持情况
                </h3>
              </div>
            </div>

            <p className="text-[12px]" style={{ color: "var(--text-secondary)" }}>
              <strong style={{ color: "var(--text-primary)" }}>运行与编译不限语言：</strong>
              底层通过本机 Shell（macOS 使用登录 zsh，Windows 使用 cmd.exe）执行命令，只要本机已安装对应环境，Java（Maven/Gradle）、Python（uvicorn/uv/conda）、PHP（artisan/composer）、Go、Rust 等均可手动添加命令运行与打包。
            </p>

            <div
              className="overflow-hidden rounded-xl border"
              style={{
                borderColor: "var(--border-subtle)",
                backgroundColor: "var(--bg-surface)",
              }}
            >
              <table className="w-full border-collapse text-left text-[12px]">
                <thead>
                  <tr
                    className="border-b text-[11px]"
                    style={{
                      borderColor: "var(--border-subtle)",
                      backgroundColor: "var(--bg-input)",
                      color: "var(--text-muted)",
                    }}
                  >
                    <th className="w-[122px] px-3.5 py-2.5 font-semibold">语言 / 生态</th>
                    <th className="w-[104px] px-3 py-2.5 font-semibold">本地探测</th>
                    <th className="px-3.5 py-2.5 font-semibold">说明与 AI 扫描范围</th>
                  </tr>
                </thead>
                <tbody>
                  {LANGUAGE_SUPPORT.map((row, idx) => (
                    <tr
                      key={row.lang}
                      className="transition-colors hover:bg-[var(--bg-surface-hover)]"
                      style={{
                        borderTop: idx > 0 ? "1px solid var(--border-subtle)" : undefined,
                      }}
                    >
                      <td
                        className="whitespace-nowrap px-3.5 py-2.5 font-medium align-top"
                        style={{ color: "var(--text-primary)" }}
                      >
                        {row.lang}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 align-top">
                        {row.localScan === "full" ? (
                          <span
                            className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium"
                            style={{
                              backgroundColor: "var(--status-running-soft)",
                              color: "var(--status-running)",
                            }}
                          >
                            <CheckCircle2 className="h-3 w-3" />
                            {row.localLabel}
                          </span>
                        ) : row.localScan === "basic" ? (
                          <span
                            className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium"
                            style={{
                              backgroundColor: "var(--accent-soft)",
                              color: "var(--accent-text)",
                            }}
                          >
                            <CircleDot className="h-3 w-3" />
                            {row.localLabel}
                          </span>
                        ) : (
                          <span
                            className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium"
                            style={{
                              backgroundColor: "var(--bg-segment)",
                              color: "var(--text-secondary)",
                            }}
                          >
                            <Wrench className="h-3 w-3" />
                            {row.localLabel}
                          </span>
                        )}
                      </td>
                      <td className="px-3.5 py-2.5 align-top" style={{ color: "var(--text-secondary)" }}>
                        <div className="leading-snug">{row.note}</div>
                        <div
                          className="mt-1 text-[11px] leading-snug"
                          style={{ color: "var(--text-muted)" }}
                        >
                          AI 扫描：{row.aiScan}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Section 3: Shortcuts & Tips */}
          <section
            className="space-y-2.5 border-t pt-4"
            style={{ borderColor: "var(--border-subtle)" }}
          >
            <div className="flex items-center gap-1.5">
              <Keyboard className="h-3.5 w-3.5" style={{ color: "var(--accent-text)" }} />
              <h3 className="text-[12.5px] font-semibold" style={{ color: "var(--text-primary)" }}>
                常用快捷键与技巧
              </h3>
            </div>
            <div
              className="grid grid-cols-1 gap-2 sm:grid-cols-2"
              style={{ color: "var(--text-secondary)" }}
            >
              {[
                { keys: [formatShortcut("K")], desc: "快速聚焦并搜索项目" },
                { keys: [`${modKey} + 单击`], desc: "在浏览器打开日志链接" },
                { keys: ["拖选 / 悬停"], desc: "划选复制日志，悬停快捷复制链接" },
                { keys: ["↑ / ↓", "Ctrl+C"], desc: "交互终端切历史命令或中断执行" },
              ].map((item) => (
                <div
                  key={item.desc}
                  className="flex items-center justify-between gap-2.5 rounded-lg border px-3 py-2 text-[11.5px]"
                  style={{
                    borderColor: "var(--border-subtle)",
                    backgroundColor: "var(--bg-surface)",
                  }}
                >
                  <span className="min-w-0 truncate" style={{ color: "var(--text-secondary)" }}>
                    {item.desc}
                  </span>
                  <div className="flex shrink-0 items-center gap-1">
                    {item.keys.map((k) => (
                      <kbd
                        key={k}
                        className="font-mono-code whitespace-nowrap rounded border px-1.5 py-0.5 text-[10.5px]"
                        style={{
                          borderColor: "var(--border-strong)",
                          backgroundColor: "var(--bg-input)",
                          color: "var(--text-primary)",
                        }}
                      >
                        {k}
                      </kbd>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>

        {/* Footer */}
        <div
          className="flex shrink-0 items-center justify-between border-t px-5 py-2.5 text-[11.5px]"
          style={{
            borderColor: "var(--border-subtle)",
            backgroundColor: "var(--bg-input)",
            color: "var(--text-muted)",
          }}
        >
          <span>退出 RunDock 时会自动清理所有由它启动的子进程</span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border px-3 py-1 text-[12px] font-medium transition-colors hover:bg-[var(--bg-surface-hover)]"
            style={{
              backgroundColor: "var(--bg-surface)",
              borderColor: "var(--border-subtle)",
              color: "var(--text-primary)",
            }}
          >
            知道了
          </button>
        </div>
      </div>
    </div>
  );
};
