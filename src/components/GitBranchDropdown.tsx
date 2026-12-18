import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  GitBranch as GitBranchIcon,
  ChevronDown,
  ChevronRight,
  Search,
  ArrowDownLeft,
  ArrowUpRight,
  RefreshCw,
  Plus,
  Check,
  Cloud,
  Trash2,
  Loader2,
} from "lucide-react";
import type { GitOverview } from "../types";
import { api } from "../api";

interface GitBranchDropdownProps {
  projectPath: string;
  overview: GitOverview;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, kind?: "info" | "success" | "error") => void;
}

export const GitBranchDropdown: React.FC<GitBranchDropdownProps> = ({
  projectPath,
  overview,
  onRefresh,
  onNotify,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [localExpanded, setLocalExpanded] = useState(true);
  const [remoteExpanded, setRemoteExpanded] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [inlineError, setInlineError] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setTimeout(() => inputRef.current?.focus(), 20);
    const onDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [open]);

  const trimmedQuery = query.trim();
  const qLower = trimmedQuery.toLowerCase();

  const filteredLocal = useMemo(
    () =>
      overview.localBranches.filter((b) =>
        qLower ? b.name.toLowerCase().includes(qLower) : true
      ),
    [overview.localBranches, qLower]
  );

  const filteredRemote = useMemo(
    () =>
      overview.remoteBranches.filter((b) =>
        qLower ? b.name.toLowerCase().includes(qLower) : true
      ),
    [overview.remoteBranches, qLower]
  );

  const exactBranchExists = overview.localBranches.some((b) => b.name === trimmedQuery);

  const runAction = async (
    label: string,
    fn: () => Promise<unknown>,
    successMsg: string
  ): Promise<boolean> => {
    setBusyAction(label);
    setInlineError(null);
    try {
      await fn();
      await onRefresh();
      onNotify(successMsg, "success");
      return true;
    } catch (err) {
      const errMsg = String(err);
      const friendly =
        errMsg.includes("Your local changes") || errMsg.includes("overwritten by checkout")
          ? "工作区有未提交的本地修改，请先提交或撤销后再切换分支"
          : errMsg;
      setInlineError(friendly);
      onNotify(`${label}失败: ${friendly}`, "error");
      return false;
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div ref={containerRef} className="no-drag relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex h-7 items-center gap-1.5 rounded-lg border px-2.5 text-[12px] font-medium transition-colors hover:border-[var(--border-accent)]"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: open ? "var(--border-accent)" : "var(--border-subtle)",
          color: "var(--text-primary)",
        }}
        title="切换或管理 Git 分支"
      >
        {busyAction ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" style={{ color: "var(--accent)" }} />
        ) : (
          <GitBranchIcon className="h-3.5 w-3.5 shrink-0" style={{ color: "var(--accent-text)" }} />
        )}
        <span className="max-w-[170px] truncate">{overview.currentBranch}</span>
        {(overview.ahead > 0 || overview.behind > 0) && (
          <span
            className="font-mono-code rounded px-1 text-[10.5px]"
            style={{ backgroundColor: "var(--accent-soft)", color: "var(--accent-text)" }}
          >
            {overview.ahead > 0 ? `↑${overview.ahead}` : ""}
            {overview.behind > 0 ? `↓${overview.behind}` : ""}
          </span>
        )}
        <ChevronDown
          className={`h-3 w-3 shrink-0 transition-transform ${open ? "rotate-180" : ""}`}
          style={{ color: "var(--text-muted)" }}
        />
      </button>

      {open && (
        <div
          className="glass-popover no-drag absolute left-0 top-[34px] z-50 flex w-[320px] flex-col overflow-hidden rounded-xl border shadow-2xl"
          style={{ borderColor: "var(--border-strong)" }}
        >
          {/* Busy or Inline Error Banner */}
          {busyAction && (
            <div
              className="flex items-center gap-2 border-b px-3 py-1.5 text-[11.5px] font-medium"
              style={{
                backgroundColor: "var(--accent-soft)",
                borderColor: "var(--border-subtle)",
                color: "var(--accent-text)",
              }}
            >
              <Loader2 className="h-3 w-3 animate-spin shrink-0" />
              <span>正在{busyAction}…</span>
            </div>
          )}
          {inlineError && !busyAction && (
            <div
              className="border-b px-3 py-2 text-[11.5px] leading-snug"
              style={{
                backgroundColor: "var(--status-danger-soft)",
                borderColor: "var(--border-subtle)",
                color: "var(--status-danger)",
              }}
            >
              {inlineError}
            </div>
          )}
          {/* Search or Create Branch */}
          <div
            className="border-b p-2"
            style={{ borderColor: "var(--border-subtle)" }}
          >
            <div
              className="flex h-8 items-center gap-2 rounded-lg border px-2.5 focus-within:border-[var(--border-accent)]"
              style={{
                backgroundColor: "var(--bg-input)",
                borderColor: "var(--border-subtle)",
              }}
            >
              <Search className="h-3.5 w-3.5 shrink-0" style={{ color: "var(--text-muted)" }} />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && trimmedQuery && !exactBranchExists) {
                    runAction(
                      "新建分支",
                      () => api.gitCreateBranch(projectPath, trimmedQuery),
                      `已创建并切换到分支 ${trimmedQuery}`
                    ).then(() => {
                      setQuery("");
                      setOpen(false);
                    });
                  }
                }}
                placeholder="搜索或输入新分支名回车创建…"
                className="w-full bg-transparent text-[12px] outline-none placeholder:text-[var(--text-muted)]"
                style={{ color: "var(--text-primary)" }}
              />
            </div>
          </div>

          <div className="max-h-[380px] overflow-y-auto p-1.5">
            {/* Quick Create Option when typing */}
            {trimmedQuery && !exactBranchExists && (
              <button
                type="button"
                disabled={!!busyAction}
                onClick={async () => {
                  await runAction(
                    "新建分支",
                    () => api.gitCreateBranch(projectPath, trimmedQuery),
                    `已创建并切换到分支 ${trimmedQuery}`
                  );
                  setQuery("");
                  setOpen(false);
                }}
                className="mb-1 flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12px] font-medium transition-colors hover:bg-[var(--bg-surface-hover)]"
                style={{ color: "var(--accent-text)", backgroundColor: "var(--accent-soft)" }}
              >
                <Plus className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">新建并切换分支「{trimmedQuery}」</span>
              </button>
            )}

            {/* Quick Git Actions (matching Screenshot 2) */}
            {!trimmedQuery && (
              <div
                className="mb-1.5 flex flex-col gap-0.5 border-b pb-1.5"
                style={{ borderColor: "var(--border-subtle)" }}
              >
                <button
                  type="button"
                  disabled={!!busyAction}
                  onClick={() =>
                    runAction("拉取", () => api.gitPull(projectPath), "拉取 (Pull) 完成")
                  }
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[12.5px] transition-colors hover:bg-[var(--bg-surface-hover)] disabled:opacity-50"
                  style={{ color: "var(--text-primary)" }}
                >
                  <ArrowDownLeft className="h-3.5 w-3.5" style={{ color: "var(--text-secondary)" }} />
                  <span>拉取 (Pull)</span>
                </button>
                <button
                  type="button"
                  disabled={!!busyAction}
                  onClick={() =>
                    runAction("推送", () => api.gitPush(projectPath), "推送 (Push) 完成")
                  }
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[12.5px] transition-colors hover:bg-[var(--bg-surface-hover)] disabled:opacity-50"
                  style={{ color: "var(--text-primary)" }}
                >
                  <ArrowUpRight className="h-3.5 w-3.5" style={{ color: "var(--text-secondary)" }} />
                  <span>推送 (Push)</span>
                </button>
                <button
                  type="button"
                  disabled={!!busyAction}
                  onClick={() =>
                    runAction("获取", () => api.gitFetch(projectPath), "已同步远程分支 (Fetch)")
                  }
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[12.5px] transition-colors hover:bg-[var(--bg-surface-hover)] disabled:opacity-50"
                  style={{ color: "var(--text-primary)" }}
                >
                  <RefreshCw className="h-3.5 w-3.5" style={{ color: "var(--text-secondary)" }} />
                  <span>获取远程 (Fetch)</span>
                </button>
              </div>
            )}

            {/* Local Branches */}
            <div className="mb-1">
              <button
                type="button"
                onClick={() => setLocalExpanded((v) => !v)}
                className="flex w-full items-center justify-between px-2 py-1 text-[11.5px] font-medium"
                style={{ color: "var(--text-muted)" }}
              >
                <span className="flex items-center gap-1">
                  <ChevronRight
                    className={`h-3 w-3 transition-transform ${localExpanded ? "rotate-90" : ""}`}
                  />
                  本地分支
                </span>
                <span className="tabular-nums rounded-full bg-[var(--bg-segment)] px-1.5 text-[10.5px]">
                  {filteredLocal.length}
                </span>
              </button>

              {localExpanded && (
                <div className="flex flex-col gap-0.5">
                  {filteredLocal.map((branch) => (
                    <div
                      key={branch.name}
                      onClick={async () => {
                        if (busyAction || branch.isCurrent) return;
                        const ok = await runAction(
                          `切换到 ${branch.name}`,
                          () => api.gitCheckout(projectPath, branch.name, false),
                          `已切换到分支 ${branch.name}`
                        );
                        if (ok) setOpen(false);
                      }}
                      className={`group flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 transition-colors ${
                        branch.isCurrent
                          ? "cursor-default"
                          : "cursor-pointer hover:bg-[var(--bg-surface-hover)]"
                      }`}
                      style={{
                        backgroundColor: branch.isCurrent ? "var(--accent-soft)" : "transparent",
                      }}
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-2 text-left">
                        {branch.isCurrent ? (
                          <Check className="h-3.5 w-3.5 shrink-0" style={{ color: "var(--accent-text)" }} />
                        ) : (
                          <GitBranchIcon
                            className="h-3.5 w-3.5 shrink-0 opacity-60"
                            style={{ color: "var(--text-secondary)" }}
                          />
                        )}
                        <span
                          className="truncate text-[12.5px]"
                          style={{
                            color: branch.isCurrent ? "var(--accent-text)" : "var(--text-primary)",
                            fontWeight: branch.isCurrent ? 600 : 400,
                          }}
                        >
                          {branch.name}
                        </span>
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        <span
                          className="tabular-nums text-[10.5px]"
                          style={{ color: "var(--text-muted)" }}
                        >
                          {branch.lastCommitDate.slice(5)}
                        </span>
                        {!branch.isCurrent && (
                          <button
                            type="button"
                            disabled={!!busyAction}
                            onClick={(e) => {
                              e.stopPropagation();
                              runAction(
                                "删除分支",
                                () => api.gitDeleteBranch(projectPath, branch.name, false),
                                `已删除本地分支 ${branch.name}`
                              );
                            }}
                            className="rounded p-1 opacity-0 transition-opacity hover:bg-rose-500/15 hover:text-rose-400 group-hover:opacity-100"
                            style={{ color: "var(--text-muted)" }}
                            title={`删除本地分支 ${branch.name}`}
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Remote Branches */}
            {filteredRemote.length > 0 && (
              <div
                className="border-t pt-1"
                style={{ borderColor: "var(--border-subtle)" }}
              >
                <button
                  type="button"
                  onClick={() => setRemoteExpanded((v) => !v)}
                  className="flex w-full items-center justify-between px-2 py-1 text-[11.5px] font-medium"
                  style={{ color: "var(--text-muted)" }}
                >
                  <span className="flex items-center gap-1">
                    <ChevronRight
                      className={`h-3 w-3 transition-transform ${remoteExpanded ? "rotate-90" : ""}`}
                    />
                    远程分支
                  </span>
                  <span className="tabular-nums rounded-full bg-[var(--bg-segment)] px-1.5 text-[10.5px]">
                    {filteredRemote.length}
                  </span>
                </button>

                {remoteExpanded && (
                  <div className="flex flex-col gap-0.5">
                    {filteredRemote.map((branch) => (
                      <button
                        key={branch.name}
                        type="button"
                        disabled={!!busyAction}
                        onClick={async () => {
                          const ok = await runAction(
                            `检出 ${branch.name}`,
                            () => api.gitCheckout(projectPath, branch.name, true),
                            `已检出远程分支 ${branch.name}`
                          );
                          if (ok) setOpen(false);
                        }}
                        className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-[var(--bg-surface-hover)]"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <Cloud
                            className="h-3.5 w-3.5 shrink-0 opacity-65"
                            style={{ color: "var(--text-secondary)" }}
                          />
                          <span
                            className="truncate text-[12px]"
                            style={{ color: "var(--text-primary)" }}
                          >
                            {branch.name}
                          </span>
                        </div>
                        <span
                          className="tabular-nums shrink-0 text-[10.5px]"
                          style={{ color: "var(--text-muted)" }}
                        >
                          {branch.lastCommitDate.slice(5)}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
