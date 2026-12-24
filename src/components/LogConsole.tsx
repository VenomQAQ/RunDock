import React, { useEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  Search,
  Trash2,
  Copy,
  Check,
  ArrowDownToLine,
  Clock,
  AlertCircle,
  Terminal as TerminalIcon,
  CornerDownLeft,
  Square,
  ChevronRight,
  ExternalLink,
} from "lucide-react";
import type { LogLine, RunningTaskInfo } from "../types";
import { parseAnsiWithLinks, stripAnsi } from "../utils/ansi";
import { api } from "../api";
import { modKey } from "../utils/platform";

export type ConsoleMode = "task" | "shell";

interface LogConsoleProps {
  mode: ConsoleMode;
  onModeChange: (mode: ConsoleMode) => void;
  logs: LogLine[];
  task?: RunningTaskInfo;
  shellTask?: RunningTaskInfo;
  commandName?: string;
  projectPath: string;
  onClear: () => void;
  onSendStdin: (input: string) => Promise<void>;
  onRunShellCommand: (cmd: string) => Promise<void>;
  onStopShell: () => Promise<void>;
}

function formatTime(ts: number): string {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const ss = String(d.getSeconds()).padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
}

export const LogConsole: React.FC<LogConsoleProps> = ({
  mode,
  onModeChange,
  logs,
  task,
  shellTask,
  commandName,
  projectPath,
  onClear,
  onSendStdin,
  onRunShellCommand,
  onStopShell,
}) => {
  const parentRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [search, setSearch] = useState("");
  const [onlyErrors, setOnlyErrors] = useState(false);
  const [showTime, setShowTime] = useState(false);
  const [autoScroll, setAutoScroll] = useState(true);
  const [copied, setCopied] = useState(false);

  // VS Code-style Cmd/Ctrl+Click link state & hover popover
  const [modKeyDown, setModKeyDown] = useState(false);
  const [hoveredLink, setHoveredLink] = useState<{
    url: string;
    x: number;
    y: number;
  } | null>(null);
  const [copiedLink, setCopiedLink] = useState<string | null>(null);
  const hoverCloseTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey) setModKeyDown(true);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (!e.metaKey && !e.ctrlKey) setModKeyDown(false);
    };
    const onBlur = () => {
      setModKeyDown(false);
      setHoveredLink(null);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, []);

  const cancelHoverClose = () => {
    if (hoverCloseTimerRef.current !== null) {
      window.clearTimeout(hoverCloseTimerRef.current);
      hoverCloseTimerRef.current = null;
    }
  };

  const scheduleHoverClose = () => {
    cancelHoverClose();
    hoverCloseTimerRef.current = window.setTimeout(() => {
      setHoveredLink(null);
    }, 180);
  };

  const handleOpenLink = (url: string) => {
    api.openUrl(url).catch(() => {});
  };

  const handleCopyLink = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(url);
      setTimeout(() => setCopiedLink((cur) => (cur === url ? null : cur)), 1400);
    } catch {
      // ignore
    }
  };

  // Command input & history
  const [cmdInput, setCmdInput] = useState("");
  const [history, setHistory] = useState<string[]>([]);
  const [historyIdx, setHistoryIdx] = useState<number>(-1);

  const currentTask = mode === "shell" ? shellTask : task;
  const isCurrentRunning = currentTask?.status === "running";
  const isShellRunning = shellTask?.status === "running";
  const isTaskRunning = task?.status === "running";

  const errorCount = useMemo(
    () => logs.filter((l) => l.stream === "stderr").length,
    [logs]
  );

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((l) => {
      if (onlyErrors && l.stream !== "stderr") return false;
      if (!q) return true;
      return stripAnsi(l.text).toLowerCase().includes(q);
    });
  }, [logs, search, onlyErrors]);

  const virtualizer = useVirtualizer({
    count: filteredLogs.length,
    getScrollElement: () => parentRef.current,
    getItemKey: (index) => {
      const line = filteredLogs[index];
      return line ? `${line.ts}-${line.seq}-${index}` : index;
    },
    estimateSize: () => 21,
    overscan: 24,
  });

  // Reset virtualizer measurements whenever the run changes, filters toggle, or container resizes
  const runSignature =
    filteredLogs.length > 0 ? `${filteredLogs[0].ts}-${filteredLogs[0].seq}` : "empty";

  useEffect(() => {
    virtualizer.measure();
    if (filteredLogs.length === 0) {
      setAutoScroll(true);
    }
  }, [runSignature, showTime, search, onlyErrors, virtualizer]);

  useEffect(() => {
    const el = parentRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      virtualizer.measure();
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [virtualizer]);

  useEffect(() => {
    if (autoScroll && filteredLogs.length > 0) {
      virtualizer.scrollToIndex(filteredLogs.length - 1, { align: "end" });
    }
  }, [filteredLogs.length, autoScroll, virtualizer]);

  const handleScroll = () => {
    const el = parentRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (distanceFromBottom > 48 && autoScroll) {
      setAutoScroll(false);
    } else if (distanceFromBottom <= 16 && !autoScroll) {
      setAutoScroll(true);
    }
  };

  const handleCopyAll = async () => {
    const text = filteredLogs.map((l) => stripAnsi(l.text)).join("\n");
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const handleSubmitInput = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = cmdInput;
    const trimmed = raw.trim();
    if (!trimmed) return;

    setCmdInput("");
    setHistoryIdx(-1);
    setHistory((prev) => (prev[0] === trimmed ? prev : [trimmed, ...prev].slice(0, 60)));

    if (trimmed === "clear" || trimmed === "cls") {
      onClear();
      return;
    }

    if (mode === "task" && isTaskRunning) {
      await onSendStdin(raw);
      return;
    }

    if (mode === "shell" && isShellRunning) {
      await onSendStdin(raw);
      return;
    }

    // Run as a shell command in project directory (auto-switch to shell tab if currently on task tab)
    if (mode !== "shell") {
      onModeChange("shell");
    }
    await onRunShellCommand(trimmed);
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowUp") {
      e.preventDefault();
      if (history.length === 0) return;
      const next = Math.min(historyIdx + 1, history.length - 1);
      setHistoryIdx(next);
      setCmdInput(history[next]);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      if (historyIdx <= 0) {
        setHistoryIdx(-1);
        setCmdInput("");
      } else {
        const next = historyIdx - 1;
        setHistoryIdx(next);
        setCmdInput(history[next]);
      }
    } else if (e.ctrlKey && e.key.toLowerCase() === "c" && mode === "shell" && isShellRunning) {
      e.preventDefault();
      onStopShell();
    }
  };

  const folderName = projectPath.split("/").filter(Boolean).pop() ?? "project";

  return (
    <div
      className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border"
      style={{
        backgroundColor: "var(--bg-console)",
        borderColor: "var(--border-subtle)",
      }}
    >
      {/* Console Toolbar */}
      <div
        className="flex shrink-0 items-center justify-between gap-2 border-b px-3 py-1.5"
        style={{
          borderColor: "rgba(148, 163, 184, 0.12)",
          backgroundColor: "rgba(15, 23, 42, 0.65)",
        }}
      >
        <div className="flex min-w-0 items-center gap-2">
          {/* Task Logs / Interactive Shell Tabs */}
          <div className="flex items-center rounded-md bg-slate-900/80 p-0.5 text-[11.5px] font-medium">
            <button
              type="button"
              onClick={() => onModeChange("task")}
              className="flex items-center gap-1.5 rounded px-2 py-0.5 transition-colors"
              style={{
                backgroundColor: mode === "task" ? "rgba(51, 65, 85, 0.85)" : "transparent",
                color: mode === "task" ? "#F1F5F9" : "#94A3B8",
              }}
            >
              {isTaskRunning && (
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse-dot" />
              )}
              <span className="max-w-[140px] truncate">
                {commandName ? `日志 · ${commandName}` : "运行日志"}
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                onModeChange("shell");
                setTimeout(() => inputRef.current?.focus(), 20);
              }}
              className="flex items-center gap-1.5 rounded px-2 py-0.5 transition-colors"
              style={{
                backgroundColor: mode === "shell" ? "rgba(51, 65, 85, 0.85)" : "transparent",
                color: mode === "shell" ? "#F1F5F9" : "#94A3B8",
              }}
            >
              {isShellRunning ? (
                <span className="h-1.5 w-1.5 rounded-full bg-sky-400 animate-pulse-dot" />
              ) : (
                <TerminalIcon className="h-3 w-3 opacity-75" />
              )}
              <span>交互终端</span>
            </button>
          </div>

          <span className="tabular-nums rounded bg-slate-800/80 px-1.5 py-0.5 text-[10.5px] text-slate-400">
            {filteredLogs.length} 行
          </span>
          {currentTask?.status === "failed" && (
            <span className="rounded bg-rose-500/15 px-1.5 py-0.5 text-[10.5px] font-medium text-rose-400">
              退出码 {currentTask.exitCode ?? "?"}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {/* Search Input */}
          <div className="relative flex items-center rounded-md border border-slate-700/60 bg-slate-900/70 focus-within:border-sky-400/60">
            <Search className="ml-2 h-3 w-3 text-slate-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="过滤日志…"
              className="h-6 w-32 bg-transparent px-1.5 text-[11.5px] text-slate-200 outline-none placeholder:text-slate-500"
            />
          </div>

          {/* Only stderr */}
          <button
            onClick={() => setOnlyErrors((v) => !v)}
            className="flex h-6 items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition-colors"
            style={{
              backgroundColor: onlyErrors ? "rgba(248, 113, 113, 0.16)" : "transparent",
              borderColor: onlyErrors ? "rgba(248, 113, 113, 0.4)" : "rgba(148, 163, 184, 0.16)",
              color: onlyErrors ? "#FCA5A5" : "#94A3B8",
            }}
            title="仅显示错误输出 (stderr)"
          >
            <AlertCircle className="h-3 w-3" />
            <span className="tabular-nums">{errorCount}</span>
          </button>

          {/* Toggle Timestamp */}
          <button
            onClick={() => setShowTime((v) => !v)}
            className="flex h-6 w-6 items-center justify-center rounded-md border transition-colors"
            style={{
              backgroundColor: showTime ? "rgba(56, 189, 248, 0.14)" : "transparent",
              borderColor: showTime ? "rgba(56, 189, 248, 0.4)" : "rgba(148, 163, 184, 0.16)",
              color: showTime ? "#7DD3FC" : "#94A3B8",
            }}
            title="显示/隐藏时间戳"
          >
            <Clock className="h-3 w-3" />
          </button>

          {/* Auto Scroll */}
          <button
            onClick={() => {
              setAutoScroll(true);
              if (filteredLogs.length > 0) {
                virtualizer.scrollToIndex(filteredLogs.length - 1, { align: "end" });
              }
            }}
            className="flex h-6 w-6 items-center justify-center rounded-md border transition-colors"
            style={{
              backgroundColor: autoScroll ? "rgba(56, 189, 248, 0.14)" : "transparent",
              borderColor: autoScroll ? "rgba(56, 189, 248, 0.4)" : "rgba(148, 163, 184, 0.16)",
              color: autoScroll ? "#7DD3FC" : "#94A3B8",
            }}
            title={autoScroll ? "已开启自动滚底" : "点击恢复自动滚底"}
          >
            <ArrowDownToLine className="h-3 w-3" />
          </button>

          {/* Copy */}
          <button
            onClick={handleCopyAll}
            disabled={filteredLogs.length === 0}
            className="flex h-6 w-6 items-center justify-center rounded-md border border-slate-700/50 text-slate-400 transition-colors hover:bg-slate-800 hover:text-slate-200 disabled:opacity-40"
            title="复制当前日志"
          >
            {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
          </button>

          {/* Clear */}
          <button
            onClick={onClear}
            disabled={logs.length === 0}
            className="flex h-6 w-6 items-center justify-center rounded-md border border-slate-700/50 text-slate-400 transition-colors hover:bg-slate-800 hover:text-rose-400 disabled:opacity-40"
            title="清空控制台"
          >
            <Trash2 className="h-3 w-3" />
          </button>
        </div>
      </div>

      {/* Virtualized Log Body */}
      <div
        ref={parentRef}
        onScroll={() => {
          handleScroll();
          if (hoveredLink) setHoveredLink(null);
        }}
        className="font-mono-code relative min-h-0 flex-1 select-text cursor-text overflow-auto px-3 py-2 text-[12px] leading-[21px] text-slate-300"
        style={{ contain: "layout paint", isolation: "isolate" }}
      >
        {filteredLogs.length === 0 ? (
          <div
            onClick={() => inputRef.current?.focus()}
            className="flex h-full flex-col items-center justify-center gap-1 text-slate-500"
          >
            <p className="text-[12.5px]">
              {logs.length === 0
                ? mode === "shell"
                  ? `在下方直接输入命令回车即可在 ${folderName} 目录执行`
                  : "点击上方运行/打包，或在下方直接输入命令执行"
                : "当前过滤条件下没有匹配的日志"}
            </p>
            {logs.length === 0 && mode === "shell" && (
              <p className="text-[11px] text-slate-600">
                支持 ↑ / ↓ 历史命令、Ctrl+C 中断、clear 清屏
              </p>
            )}
          </div>
        ) : (
          <div
            style={{
              height: `${virtualizer.getTotalSize()}px`,
              width: "100%",
              position: "relative",
            }}
          >
            {virtualizer.getVirtualItems().map((vItem) => {
              const line = filteredLogs[vItem.index];
              const runs = parseAnsiWithLinks(line.text);
              const isSystem = line.stream === "system";
              const isStderr = line.stream === "stderr";

              return (
                <div
                  key={vItem.key}
                  data-index={vItem.index}
                  ref={virtualizer.measureElement}
                  style={{
                    position: "absolute",
                    top: `${vItem.start}px`,
                    left: 0,
                    width: "100%",
                  }}
                  className={`flex gap-2.5 whitespace-pre-wrap break-all px-1 hover:bg-white/[0.03] ${
                    isSystem
                      ? "text-sky-400/90"
                      : isStderr
                        ? "text-rose-300/90"
                        : "text-slate-200/95"
                  }`}
                >
                  {showTime && (
                    <span className="shrink-0 select-none text-[11px] text-slate-600">
                      {formatTime(line.ts)}
                    </span>
                  )}
                  <span className="min-w-0 flex-1 select-text">
                    {runs.map((run, runIdx) => {
                      const content = run.segments.map((seg, segIdx) => (
                        <span
                          key={segIdx}
                          style={{
                            color: seg.color,
                            fontWeight: seg.bold ? 600 : undefined,
                            opacity: seg.dim ? 0.65 : undefined,
                          }}
                        >
                          {seg.text}
                        </span>
                      ));

                      if (!run.url) {
                        return <React.Fragment key={runIdx}>{content}</React.Fragment>;
                      }

                      const url = run.url;
                      return (
                        <a
                          key={runIdx}
                          href={url}
                          onClick={(e) => {
                            e.preventDefault();
                            if (e.metaKey || e.ctrlKey) {
                              e.stopPropagation();
                              handleOpenLink(url);
                            }
                          }}
                          onMouseEnter={(e) => {
                            cancelHoverClose();
                            const rect = e.currentTarget.getBoundingClientRect();
                            setHoveredLink({
                              url,
                              x: Math.min(rect.left, window.innerWidth - 280),
                              y: Math.max(8, rect.top - 34),
                            });
                          }}
                          onMouseLeave={scheduleHoverClose}
                          className={`rounded-xs underline decoration-sky-400/45 underline-offset-2 transition-colors hover:bg-sky-400/12 hover:decoration-sky-300 ${
                            modKeyDown ? "cursor-pointer decoration-sky-300" : "cursor-text"
                          }`}
                          title={`按住 ${modKey} 并单击在浏览器中打开`}
                        >
                          {content}
                        </a>
                      );
                    })}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* VS Code-style Floating Link Action Tooltip */}
      {hoveredLink && (
        <div
          onMouseEnter={cancelHoverClose}
          onMouseLeave={scheduleHoverClose}
          className="fixed z-50 flex select-none items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] shadow-xl backdrop-blur-md"
          style={{
            left: `${hoveredLink.x}px`,
            top: `${hoveredLink.y}px`,
            backgroundColor: "rgba(15, 23, 42, 0.94)",
            borderColor: "rgba(148, 163, 184, 0.25)",
            color: "#CBD5E1",
          }}
        >
          <span className="text-[10.5px] text-slate-400">{modKey} + 单击</span>
          <button
            type="button"
            onClick={() => handleOpenLink(hoveredLink.url)}
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-medium text-sky-300 transition-colors hover:bg-sky-500/20"
          >
            <ExternalLink className="h-3 w-3" />
            <span>打开</span>
          </button>
          <span className="h-3 w-px bg-slate-700" />
          <button
            type="button"
            onClick={() => handleCopyLink(hoveredLink.url)}
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-medium text-slate-200 transition-colors hover:bg-white/10"
          >
            {copiedLink === hoveredLink.url ? (
              <>
                <Check className="h-3 w-3 text-emerald-400" />
                <span className="text-emerald-300">已复制</span>
              </>
            ) : (
              <>
                <Copy className="h-3 w-3" />
                <span>复制</span>
              </>
            )}
          </button>
        </div>
      )}

      {/* Interactive Command / Stdin Input Bar */}
      <form
        onSubmit={handleSubmitInput}
        className="flex shrink-0 items-center gap-2 border-t px-3 py-1.5"
        style={{
          borderColor: "rgba(148, 163, 184, 0.14)",
          backgroundColor: "rgba(10, 14, 22, 0.92)",
        }}
      >
        <div className="font-mono-code flex shrink-0 items-center gap-1 text-[11.5px] text-sky-400">
          <span className="max-w-[110px] truncate text-slate-400">{folderName}</span>
          <ChevronRight className="h-3.5 w-3.5" />
        </div>

        <input
          ref={inputRef}
          type="text"
          value={cmdInput}
          onChange={(e) => setCmdInput(e.target.value)}
          onKeyDown={handleInputKeyDown}
          placeholder={
            mode === "task" && isTaskRunning
              ? "向当前运行中的进程发送输入 (stdin) 并回车…"
              : isShellRunning
                ? "命令运行中，可输入 stdin 或点击右侧中断…"
                : "输入任意命令回车执行（如 npm i / git status / ls）…"
          }
          className="font-mono-code h-7 flex-1 bg-transparent text-[12px] text-slate-100 outline-none placeholder:text-slate-500"
        />

        {mode === "shell" && isShellRunning && (
          <button
            type="button"
            onClick={onStopShell}
            className="flex h-6 items-center gap-1 rounded bg-rose-500/20 px-2 text-[11px] font-medium text-rose-300 transition-colors hover:bg-rose-500/30"
            title="中断当前终端命令 (Ctrl+C)"
          >
            <Square className="h-2.5 w-2.5 fill-current" />
            <span>中断</span>
          </button>
        )}

        <button
          type="submit"
          disabled={!cmdInput.trim()}
          className="flex h-6 items-center gap-1 rounded bg-sky-500/20 px-2 text-[11px] font-medium text-sky-300 transition-colors hover:bg-sky-500/30 disabled:opacity-35"
          title="执行 (Enter)"
        >
          <CornerDownLeft className="h-3 w-3" />
          <span>{isCurrentRunning ? "发送" : "执行"}</span>
        </button>
      </form>
    </div>
  );
};
