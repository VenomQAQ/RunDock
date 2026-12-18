import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  GitBranch,
  RefreshCw,
  ArrowDownLeft,
  ArrowUpRight,
  Plus,
  Minus,
  Undo2,
  Sparkles,
  Loader2,
  Cloud,
  Check,
  X,
  FileDiff,
  GitCommitHorizontal,
  Copy,
  ChevronRight,
  ChevronDown,
} from "lucide-react";
import type { GitFileChange, GitOverview } from "../types";
import { api } from "../api";
import { GitBranchDropdown } from "./GitBranchDropdown";

interface GitPanelProps {
  projectName: string;
  projectPath: string;
  overview: GitOverview | null;
  loading: boolean;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, kind?: "info" | "success" | "error") => void;
}

function getFileStatusBadge(file: GitFileChange, stagedView: boolean): { label: string; color: string } {
  if (file.untracked) return { label: "U", color: "#34D399" };
  const code = stagedView ? file.indexStatus : file.worktreeStatus;
  switch (code) {
    case "A":
      return { label: "A", color: "#34D399" };
    case "D":
      return { label: "D", color: "#F87171" };
    case "R":
      return { label: "R", color: "#A78BFA" };
    default:
      return { label: "M", color: "#38BDF8" };
  }
}

export const GitPanel: React.FC<GitPanelProps> = ({
  projectName,
  projectPath,
  overview,
  loading,
  onRefresh,
  onNotify,
}) => {
  const [commitMsg, setCommitMsg] = useState("");
  const [amend, setAmend] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [generatingMsg, setGeneratingMsg] = useState(false);
  const [syncing, setSyncing] = useState<string | null>(null);

  const [diffView, setDiffView] = useState<{
    filePath: string;
    staged: boolean;
    content: string;
    loading: boolean;
  } | null>(null);
  const [copiedHash, setCopiedHash] = useState<string | null>(null);
  const [untrackedExpanded, setUntrackedExpanded] = useState(false);

  // Resizable split pane state (left: changes & commit, right: graph & diff)
  const MIN_LEFT_WIDTH = 280;
  const MIN_RIGHT_WIDTH = 320;
  const DEFAULT_LEFT_WIDTH = 350;
  const splitContainerRef = useRef<HTMLDivElement | null>(null);
  const [leftWidth, setLeftWidth] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem("rundock.gitLeftWidth"));
      if (Number.isFinite(saved) && saved >= MIN_LEFT_WIDTH) return saved;
    } catch {
      // ignore
    }
    return DEFAULT_LEFT_WIDTH;
  });
  const [resizing, setResizing] = useState(false);

  useEffect(() => {
    if (!resizing) return;
    const onMove = (e: MouseEvent) => {
      const container = splitContainerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const maxLeft = Math.max(MIN_LEFT_WIDTH, rect.width - MIN_RIGHT_WIDTH - 12);
      const next = Math.min(maxLeft, Math.max(MIN_LEFT_WIDTH, e.clientX - rect.left));
      setLeftWidth(Math.round(next));
    };
    const onUp = () => {
      setResizing(false);
    };
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [resizing]);

  useEffect(() => {
    try {
      localStorage.setItem("rundock.gitLeftWidth", String(leftWidth));
    } catch {
      // ignore
    }
  }, [leftWidth]);

  const stagedFiles = useMemo(
    () => (overview?.changes ?? []).filter((c) => c.staged),
    [overview?.changes]
  );
  const trackedUnstagedFiles = useMemo(
    () => (overview?.changes ?? []).filter((c) => c.unstaged && !c.untracked),
    [overview?.changes]
  );
  const untrackedFiles = useMemo(
    () => (overview?.changes ?? []).filter((c) => c.untracked),
    [overview?.changes]
  );

  const totalCommitCount =
    stagedFiles.length > 0 ? stagedFiles.length : trackedUnstagedFiles.length;

  if (!overview || !overview.isRepo) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
        <GitBranch className="mb-3 h-8 w-8 opacity-30" style={{ color: "var(--text-muted)" }} />
        <p className="text-[14px] font-medium" style={{ color: "var(--text-secondary)" }}>
          当前项目目录不是 Git 仓库
        </p>
        <p className="mt-1 text-[12px]" style={{ color: "var(--text-muted)" }}>
          {projectPath}
        </p>
      </div>
    );
  }

  const handleSync = async (label: string, fn: () => Promise<string>) => {
    setSyncing(label);
    try {
      await fn();
      await onRefresh();
      onNotify(`${label}成功`, "success");
    } catch (err) {
      onNotify(`${label}失败: ${err}`, "error");
    } finally {
      setSyncing(null);
    }
  };

  const handleStage = async (files: string[]) => {
    try {
      await api.gitStage(projectPath, files);
      await onRefresh();
    } catch (err) {
      onNotify(`暂存失败: ${err}`, "error");
    }
  };

  const handleUnstage = async (files: string[]) => {
    try {
      await api.gitUnstage(projectPath, files);
      await onRefresh();
    } catch (err) {
      onNotify(`取消暂存失败: ${err}`, "error");
    }
  };

  const handleDiscard = async (file: GitFileChange) => {
    try {
      await api.gitDiscard(projectPath, file.path, file.untracked);
      if (diffView?.filePath === file.path) setDiffView(null);
      await onRefresh();
      onNotify(`已撤销 ${file.path} 的修改`, "info");
    } catch (err) {
      onNotify(`撤销失败: ${err}`, "error");
    }
  };

  const handleOpenDiff = async (filePath: string, staged: boolean) => {
    setDiffView({ filePath, staged, content: "", loading: true });
    try {
      const diff = await api.gitDiff(projectPath, filePath, staged);
      setDiffView({ filePath, staged, content: diff, loading: false });
    } catch (err) {
      setDiffView({ filePath, staged, content: `获取差异失败: ${err}`, loading: false });
    }
  };

  const handleToggleAmend = (checked: boolean) => {
    setAmend(checked);
    if (checked && !commitMsg.trim() && overview.lastCommitMessage) {
      setCommitMsg(overview.lastCommitMessage);
    }
  };

  const handleGenerateAiCommit = async () => {
    setGeneratingMsg(true);
    try {
      const msg = await api.gitGenerateCommitMessage(projectPath);
      setCommitMsg(msg);
      onNotify("AI 已生成提交说明", "success");
    } catch (err) {
      onNotify(`AI 生成失败: ${err}`, "error");
    } finally {
      setGeneratingMsg(false);
    }
  };

  const handleCommit = async (pushAfter: boolean) => {
    if (!commitMsg.trim()) {
      onNotify("请先输入提交说明", "info");
      return;
    }
    setSubmitting(true);
    try {
      await api.gitCommit(projectPath, commitMsg, amend, pushAfter);
      setCommitMsg("");
      setAmend(false);
      setDiffView(null);
      await onRefresh();
      onNotify(pushAfter ? "提交并推送成功" : "代码提交成功", "success");
    } catch (err) {
      onNotify(`提交失败: ${err}`, "error");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div ref={splitContainerRef} className="flex min-h-0 flex-1 overflow-hidden">
      {/* Left Column: Branch + Changes + Commit Box (Screenshot 2 Style) */}
      <section
        className="flex min-h-0 shrink-0 flex-col overflow-hidden rounded-xl border"
        style={{
          width: `${leftWidth}px`,
          minWidth: `${MIN_LEFT_WIDTH}px`,
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-subtle)",
          boxShadow: "var(--shadow-card)",
        }}
      >
        {/* Top Branch & Sync Toolbar */}
        <div
          className="flex shrink-0 items-center justify-between gap-2 border-b px-3 py-2.5"
          style={{ borderColor: "var(--border-subtle)" }}
        >
          <GitBranchDropdown
            projectPath={projectPath}
            overview={overview}
            onRefresh={onRefresh}
            onNotify={onNotify}
          />
          <button
            type="button"
            disabled={loading || !!syncing}
            onClick={onRefresh}
            className="flex h-7 w-7 items-center justify-center rounded-lg border transition-colors hover:bg-[var(--bg-surface-hover)]"
            style={{ borderColor: "var(--border-subtle)", color: "var(--text-secondary)" }}
            title="刷新 Git 状态"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>

        {/* Changes List */}
        <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
          {overview.changes.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center py-8 text-center">
              <Check className="mb-2 h-6 w-6 opacity-40" style={{ color: "var(--status-running)" }} />
              <p className="text-[12.5px] font-medium" style={{ color: "var(--text-secondary)" }}>
                工作区干净，暂无未提交更改
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {/* Staged Changes */}
              {stagedFiles.length > 0 && (
                <div>
                  <div className="mb-1 flex items-center justify-between px-1.5 text-[11px] font-medium">
                    <span style={{ color: "var(--text-secondary)" }}>
                      已暂存更改 ({stagedFiles.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => handleUnstage([])}
                      className="rounded px-1.5 py-0.5 text-[10.5px] transition-colors hover:bg-[var(--bg-surface-hover)]"
                      style={{ color: "var(--text-muted)" }}
                    >
                      全部取消暂存
                    </button>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    {stagedFiles.map((file) => {
                      const badge = getFileStatusBadge(file, true);
                      const fileName = file.path.split("/").pop() ?? file.path;
                      const dirPath = file.path.includes("/")
                        ? file.path.slice(0, file.path.lastIndexOf("/"))
                        : "";
                      return (
                        <div
                          key={`staged-${file.path}`}
                          onClick={() => handleOpenDiff(file.path, true)}
                          className="group flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-1.5 transition-colors hover:bg-[var(--bg-surface-hover)]"
                          style={{
                            backgroundColor:
                              diffView?.filePath === file.path && diffView.staged
                                ? "var(--accent-soft)"
                                : "transparent",
                          }}
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <span
                              className="font-mono-code w-3.5 shrink-0 text-center text-[11px] font-bold"
                              style={{ color: badge.color }}
                            >
                              {badge.label}
                            </span>
                            <span
                              className="truncate text-[12px] font-medium"
                              style={{ color: "var(--text-primary)" }}
                            >
                              {fileName}
                            </span>
                            {dirPath && (
                              <span
                                className="truncate text-[10.5px]"
                                style={{ color: "var(--text-muted)" }}
                              >
                                {dirPath}
                              </span>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleUnstage([file.path]);
                            }}
                            className="rounded p-1 opacity-0 transition-opacity hover:bg-[var(--bg-surface)] group-hover:opacity-100"
                            style={{ color: "var(--text-secondary)" }}
                            title="取消暂存"
                          >
                            <Minus className="h-3 w-3" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Clean tracked state notice when only untracked files exist */}
              {stagedFiles.length === 0 && trackedUnstagedFiles.length === 0 && untrackedFiles.length > 0 && (
                <div
                  className="flex items-center gap-2 rounded-lg border px-2.5 py-2 text-[11.5px]"
                  style={{
                    borderColor: "var(--border-subtle)",
                    backgroundColor: "var(--bg-input)",
                    color: "var(--text-secondary)",
                  }}
                >
                  <Check className="h-3.5 w-3.5 shrink-0" style={{ color: "var(--status-running)" }} />
                  <span>当前分支无已跟踪文件改动</span>
                </div>
              )}

              {/* Tracked Unstaged Changes */}
              {trackedUnstagedFiles.length > 0 && (
                <div>
                  <div className="mb-1 flex items-center justify-between px-1.5 text-[11px] font-medium">
                    <span style={{ color: "var(--text-secondary)" }}>
                      更改 ({trackedUnstagedFiles.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => handleStage(trackedUnstagedFiles.map((f) => f.path))}
                      className="rounded px-1.5 py-0.5 text-[10.5px] transition-colors hover:bg-[var(--bg-surface-hover)]"
                      style={{ color: "var(--accent-text)" }}
                    >
                      全部暂存
                    </button>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    {trackedUnstagedFiles.map((file) => {
                      const badge = getFileStatusBadge(file, false);
                      const fileName = file.path.split("/").pop() ?? file.path;
                      const dirPath = file.path.includes("/")
                        ? file.path.slice(0, file.path.lastIndexOf("/"))
                        : "";
                      return (
                        <div
                          key={`unstaged-${file.path}`}
                          onClick={() => handleOpenDiff(file.path, false)}
                          className="group flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-1.5 transition-colors hover:bg-[var(--bg-surface-hover)]"
                          style={{
                            backgroundColor:
                              diffView?.filePath === file.path && !diffView.staged
                                ? "var(--accent-soft)"
                                : "transparent",
                          }}
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <span
                              className="font-mono-code w-3.5 shrink-0 text-center text-[11px] font-bold"
                              style={{ color: badge.color }}
                            >
                              {badge.label}
                            </span>
                            <span
                              className="truncate text-[12px] font-medium"
                              style={{ color: "var(--text-primary)" }}
                            >
                              {fileName}
                            </span>
                            {dirPath && (
                              <span
                                className="truncate text-[10.5px]"
                                style={{ color: "var(--text-muted)" }}
                              >
                                {dirPath}
                              </span>
                            )}
                          </div>
                          <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDiscard(file);
                              }}
                              className="rounded p-1 hover:bg-rose-500/15 hover:text-rose-400"
                              style={{ color: "var(--text-muted)" }}
                              title="撤销修改"
                            >
                              <Undo2 className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleStage([file.path]);
                              }}
                              className="rounded p-1 hover:bg-[var(--bg-surface)]"
                              style={{ color: "var(--accent-text)" }}
                              title="暂存此文件"
                            >
                              <Plus className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Untracked Files (Collapsible, collapsed by default) */}
              {untrackedFiles.length > 0 && (
                <div>
                  <div className="mb-1 flex items-center justify-between px-1 text-[11px] font-medium">
                    <button
                      type="button"
                      onClick={() => setUntrackedExpanded((v) => !v)}
                      className="flex items-center gap-1 rounded px-1 py-0.5 transition-colors hover:bg-[var(--bg-surface-hover)]"
                      style={{ color: "var(--text-muted)" }}
                    >
                      {untrackedExpanded ? (
                        <ChevronDown className="h-3 w-3" />
                      ) : (
                        <ChevronRight className="h-3 w-3" />
                      )}
                      <span>未跟踪的文件 ({untrackedFiles.length})</span>
                    </button>
                    {untrackedExpanded && (
                      <button
                        type="button"
                        onClick={() => handleStage(untrackedFiles.map((f) => f.path))}
                        className="rounded px-1.5 py-0.5 text-[10.5px] transition-colors hover:bg-[var(--bg-surface-hover)]"
                        style={{ color: "var(--accent-text)" }}
                      >
                        暂存全部
                      </button>
                    )}
                  </div>
                  {untrackedExpanded && (
                    <div className="flex flex-col gap-0.5">
                      {untrackedFiles.map((file) => {
                        const badge = getFileStatusBadge(file, false);
                        const trimmedPath = file.path.replace(/\/$/, "");
                        const fileName = trimmedPath.split("/").pop() ?? file.path;
                        const dirPath = trimmedPath.includes("/")
                          ? trimmedPath.slice(0, trimmedPath.lastIndexOf("/"))
                          : "";
                        const isDir = file.path.endsWith("/");
                        return (
                          <div
                            key={`untracked-${file.path}`}
                            onClick={() => !isDir && handleOpenDiff(file.path, false)}
                            className={`group flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 transition-colors hover:bg-[var(--bg-surface-hover)] ${
                              isDir ? "cursor-default" : "cursor-pointer"
                            }`}
                            style={{
                              backgroundColor:
                                diffView?.filePath === file.path && !diffView.staged
                                  ? "var(--accent-soft)"
                                  : "transparent",
                            }}
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              <span
                                className="font-mono-code w-3.5 shrink-0 text-center text-[11px] font-bold"
                                style={{ color: badge.color }}
                              >
                                {badge.label}
                              </span>
                              <span
                                className="truncate text-[12px] font-medium"
                                style={{ color: "var(--text-primary)" }}
                              >
                                {fileName}
                                {isDir ? "/" : ""}
                              </span>
                              {dirPath && (
                                <span
                                  className="truncate text-[10.5px]"
                                  style={{ color: "var(--text-muted)" }}
                                >
                                  {dirPath}
                                </span>
                              )}
                            </div>
                            <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDiscard(file);
                                }}
                                className="rounded p-1 hover:bg-rose-500/15 hover:text-rose-400"
                                style={{ color: "var(--text-muted)" }}
                                title="删除未跟踪文件"
                              >
                                <Undo2 className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleStage([file.path]);
                                }}
                                className="rounded p-1 hover:bg-[var(--bg-surface)]"
                                style={{ color: "var(--accent-text)" }}
                                title="暂存此文件"
                              >
                                <Plus className="h-3 w-3" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Bottom Commit Box (Screenshot 2 Style) */}
        <div
          className="flex shrink-0 flex-col gap-2 border-t p-3"
          style={{
            borderColor: "var(--border-subtle)",
            backgroundColor: "var(--bg-input)",
          }}
        >
          <div className="flex items-center justify-between">
            <label
              className="flex cursor-pointer items-center gap-1.5 text-[11.5px] select-none"
              style={{ color: "var(--text-secondary)" }}
            >
              <input
                type="checkbox"
                checked={amend}
                onChange={(e) => handleToggleAmend(e.target.checked)}
                className="h-3.5 w-3.5 rounded accent-[var(--accent)]"
              />
              <span>修改上次提交</span>
            </label>

            <button
              type="button"
              disabled={generatingMsg || overview.changes.length === 0}
              onClick={handleGenerateAiCommit}
              className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium transition-colors hover:bg-[var(--accent-soft)] disabled:opacity-40"
              style={{ color: "var(--accent-text)" }}
              title="使用配置的 AI 根据当前代码变更自动生成提交说明"
            >
              {generatingMsg ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Sparkles className="h-3 w-3" />
              )}
              <span>{generatingMsg ? "生成中…" : "AI 写提交说明"}</span>
            </button>
          </div>

          <textarea
            rows={4}
            value={commitMsg}
            onChange={(e) => setCommitMsg(e.target.value)}
            placeholder="输入提交信息（如 feat: 优化某功能）…"
            className="w-full resize-none rounded-lg border p-2.5 text-[12px] leading-relaxed outline-none focus:border-[var(--border-accent)]"
            style={{
              backgroundColor: "var(--bg-surface)",
              borderColor: "var(--border-subtle)",
              color: "var(--text-primary)",
            }}
          />

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={submitting || (!amend && totalCommitCount === 0)}
              onClick={() => handleCommit(false)}
              className="btn-primary flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg px-3 text-[12px] font-medium disabled:opacity-45"
            >
              {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>
                {amend
                  ? "更新上次提交"
                  : totalCommitCount > 0
                    ? `提交 ${totalCommitCount} 个文件`
                    : "提交"}
              </span>
            </button>
            <button
              type="button"
              disabled={submitting || (!amend && totalCommitCount === 0)}
              onClick={() => handleCommit(true)}
              className="flex h-8 items-center justify-center gap-1 rounded-lg border px-3 text-[12px] font-medium transition-colors hover:bg-[var(--bg-surface-hover)] disabled:opacity-45"
              style={{
                backgroundColor: "var(--bg-surface)",
                borderColor: "var(--border-strong)",
                color: "var(--text-primary)",
              }}
            >
              <span>提交并推送</span>
            </button>
          </div>
        </div>
      </section>

      {/* Drag Resize Handle */}
      <div
        role="separator"
        aria-orientation="vertical"
        title="拖拽调整宽度（双击恢复默认）"
        onMouseDown={(e) => {
          e.preventDefault();
          setResizing(true);
        }}
        onDoubleClick={() => setLeftWidth(DEFAULT_LEFT_WIDTH)}
        className="group relative flex w-3.5 shrink-0 cursor-col-resize items-center justify-center select-none"
      >
        <div
          className="h-12 w-[3px] rounded-full transition-all duration-150 group-hover:h-20"
          style={{
            backgroundColor: resizing ? "var(--accent)" : "var(--border-strong)",
            opacity: resizing ? 1 : 0.45,
          }}
        />
      </div>

      {/* Right Column: Git Commit Graph (Screenshot 3 Style) OR File Diff Viewer */}
      <section
        className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border"
        style={{
          minWidth: `${MIN_RIGHT_WIDTH}px`,
          backgroundColor: "var(--bg-console)",
          borderColor: "var(--border-subtle)",
        }}
      >
        {/* Top Graph Toolbar (matching Screenshot 3) */}
        <div
          className="flex shrink-0 items-center justify-between gap-2 border-b px-3.5 py-2"
          style={{
            borderColor: "rgba(148, 163, 184, 0.12)",
            backgroundColor: "rgba(15, 23, 42, 0.65)",
          }}
        >
          <div className="flex min-w-0 items-center gap-2">
            {diffView ? (
              <>
                <FileDiff className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                <span className="font-mono-code truncate text-[12px] font-medium text-slate-200">
                  {diffView.filePath}
                </span>
                <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10.5px] text-slate-400">
                  {diffView.staged ? "已暂存" : "工作区"}
                </span>
              </>
            ) : (
              <>
                <GitCommitHorizontal className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                <span className="text-[11.5px] font-semibold tracking-wider text-slate-300">
                  GRAPH
                </span>
                <span className="rounded bg-slate-800/80 px-1.5 py-0.5 text-[11px] text-slate-400">
                  {projectName}
                </span>
              </>
            )}
          </div>

          <div className="flex items-center gap-1">
            {diffView ? (
              <button
                type="button"
                onClick={() => setDiffView(null)}
                className="flex h-6 items-center gap-1 rounded-md border border-slate-700/60 px-2 text-[11px] text-slate-300 transition-colors hover:bg-slate-800"
              >
                <X className="h-3 w-3" />
                <span>返回 Graph</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={!!syncing}
                  onClick={() => handleSync("Fetch", () => api.gitFetch(projectPath))}
                  className="flex h-6 items-center gap-1 rounded-md px-2 text-[11px] text-slate-400 transition-colors hover:bg-slate-800 hover:text-slate-100 disabled:opacity-40"
                  title="获取远程更新 (Fetch)"
                >
                  <RefreshCw className={`h-3 w-3 ${syncing === "Fetch" ? "animate-spin" : ""}`} />
                  <span>Fetch</span>
                </button>
                <button
                  type="button"
                  disabled={!!syncing}
                  onClick={() => handleSync("Pull", () => api.gitPull(projectPath))}
                  className="flex h-6 items-center gap-1 rounded-md px-2 text-[11px] text-slate-400 transition-colors hover:bg-slate-800 hover:text-slate-100 disabled:opacity-40"
                  title="拉取 (Pull)"
                >
                  <ArrowDownLeft className="h-3 w-3" />
                  <span>Pull</span>
                </button>
                <button
                  type="button"
                  disabled={!!syncing}
                  onClick={() => handleSync("Push", () => api.gitPush(projectPath))}
                  className="flex h-6 items-center gap-1 rounded-md px-2 text-[11px] text-slate-400 transition-colors hover:bg-slate-800 hover:text-slate-100 disabled:opacity-40"
                  title="推送 (Push)"
                >
                  <ArrowUpRight className="h-3 w-3" />
                  <span>Push</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Body: Diff or SVG Commit Graph */}
        {diffView ? (
          <div className="font-mono-code min-h-0 flex-1 overflow-auto p-3 text-[12px] leading-[20px]">
            {diffView.loading ? (
              <div className="flex h-full items-center justify-center text-slate-500">
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                加载差异中…
              </div>
            ) : (
              diffView.content.split("\n").map((line, idx) => {
                const isAdd = line.startsWith("+") && !line.startsWith("+++");
                const isDel = line.startsWith("-") && !line.startsWith("---");
                const isHunk = line.startsWith("@@");
                return (
                  <div
                    key={idx}
                    className="whitespace-pre-wrap break-all px-2"
                    style={{
                      backgroundColor: isAdd
                        ? "rgba(52, 211, 153, 0.12)"
                        : isDel
                          ? "rgba(248, 113, 113, 0.12)"
                          : isHunk
                            ? "rgba(56, 189, 248, 0.10)"
                            : "transparent",
                      color: isAdd
                        ? "#6EE7B7"
                        : isDel
                          ? "#FCA5A5"
                          : isHunk
                            ? "#7DD3FC"
                            : "#CBD5E1",
                    }}
                  >
                    {line || " "}
                  </div>
                );
              })
            )}
          </div>
        ) : (
          <div className="min-h-0 flex-1 overflow-y-auto px-2 py-1.5">
            {overview.commits.length === 0 ? (
              <div className="flex h-full items-center justify-center text-[12.5px] text-slate-500">
                暂无提交记录
              </div>
            ) : (
              <div className="flex flex-col">
                {overview.commits.map((commit, idx) => {
                  const isHead = idx === 0;
                  const isLast = idx === overview.commits.length - 1;
                  const headBranchRef = commit.refs.find((r) => r.startsWith("HEAD -> "));
                  const localBranchName = headBranchRef
                    ? headBranchRef.replace("HEAD -> ", "")
                    : null;
                  const hasRemoteRef = commit.refs.some((r) => r.startsWith("origin/"));
                  const otherRefs = commit.refs.filter(
                    (r) => !r.startsWith("HEAD -> ") && !r.startsWith("origin/")
                  );

                  return (
                    <div
                      key={commit.hash}
                      className="group flex h-[30px] items-center gap-2 rounded-md px-2 transition-colors hover:bg-white/[0.04]"
                    >
                      {/* SVG Graph Rail & Node (matching Screenshot 3) */}
                      <svg
                        width="16"
                        height="30"
                        viewBox="0 0 16 30"
                        className="shrink-0"
                        aria-hidden="true"
                      >
                        {!isHead && (
                          <line
                            x1="8"
                            y1="0"
                            x2="8"
                            y2="11"
                            stroke="#38BDF8"
                            strokeWidth="1.6"
                            strokeOpacity="0.65"
                          />
                        )}
                        {!isLast && (
                          <line
                            x1="8"
                            y1="19"
                            x2="8"
                            y2="30"
                            stroke="#38BDF8"
                            strokeWidth="1.6"
                            strokeOpacity="0.65"
                          />
                        )}
                        {isHead ? (
                          <circle
                            cx="8"
                            cy="15"
                            r="4.2"
                            fill="#080A0E"
                            stroke="#38BDF8"
                            strokeWidth="2.2"
                          />
                        ) : (
                          <circle cx="8" cy="15" r="3.4" fill="#60A5FA" />
                        )}
                      </svg>

                      {/* Subject + Author */}
                      <div className="flex min-w-0 flex-1 items-center gap-2">
                        <span
                          className={`truncate text-[12.5px] ${
                            isHead ? "font-medium text-slate-100" : "text-slate-300"
                          }`}
                          title={commit.subject}
                        >
                          {commit.subject}
                        </span>
                        <span className="shrink-0 text-[11px] text-slate-500">
                          {commit.author}
                        </span>
                      </div>

                      {/* Right Ref Pills & Hash */}
                      <div className="flex shrink-0 items-center gap-1.5">
                        {localBranchName && (
                          <span className="inline-flex max-w-[150px] items-center gap-1 truncate rounded-full bg-sky-500/20 px-2 py-0.5 text-[10.5px] font-medium text-sky-300 ring-1 ring-sky-400/35">
                            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-sky-400" />
                            <span className="truncate">{localBranchName}</span>
                          </span>
                        )}
                        {otherRefs.slice(0, 1).map((r) => (
                          <span
                            key={r}
                            className="max-w-[100px] truncate rounded-full bg-indigo-500/20 px-2 py-0.5 text-[10.5px] text-indigo-300"
                          >
                            {r}
                          </span>
                        ))}
                        {hasRemoteRef && (
                          <span
                            className="flex h-5 w-5 items-center justify-center rounded-full bg-violet-500/25 text-violet-300"
                            title="已同步到远程分支"
                          >
                            <Cloud className="h-3 w-3" />
                          </span>
                        )}
                        <span className="hidden text-[10.5px] text-slate-500 xl:inline">
                          {commit.relativeDate}
                        </span>
                        <button
                          type="button"
                          onClick={async () => {
                            await navigator.clipboard.writeText(commit.shortHash);
                            setCopiedHash(commit.shortHash);
                            setTimeout(() => setCopiedHash(null), 1200);
                          }}
                          className="font-mono-code inline-flex items-center gap-1 rounded px-1 py-0.5 text-[10.5px] text-slate-500 opacity-70 transition-colors hover:bg-slate-800 hover:text-slate-200 group-hover:opacity-100"
                          title="复制提交哈希"
                        >
                          {copiedHash === commit.shortHash ? (
                            <Check className="h-2.5 w-2.5 text-emerald-400" />
                          ) : (
                            <Copy className="h-2.5 w-2.5 opacity-0 group-hover:opacity-100" />
                          )}
                          <span>{commit.shortHash}</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
};
