import React, { useState } from "react";
import { X, Sparkles, Check, Play, Package, Layers } from "lucide-react";
import type { AiScanResult, AiSubprojectCandidate, ProjectCommand } from "../types";

interface AiScanPreviewModalProps {
  projectName: string;
  allowSubprojects?: boolean;
  result: AiScanResult;
  sourceLabel: string;
  onApply: (
    mode: "merge" | "replace",
    selectedCommands: ProjectCommand[],
    selectedSubprojects: AiSubprojectCandidate[],
    result: AiScanResult
  ) => void;
  onClose: () => void;
}

export const AiScanPreviewModal: React.FC<AiScanPreviewModalProps> = ({
  projectName,
  allowSubprojects = true,
  result,
  sourceLabel,
  onApply,
  onClose,
}) => {
  const detectedSubs = allowSubprojects ? result.subprojects ?? [] : [];
  const [selectedIds, setSelectedIds] = useState<Set<string>>(
    () => new Set(result.commands.map((c) => c.id))
  );
  const [selectedSubPaths, setSelectedSubPaths] = useState<Set<string>>(
    () => new Set(detectedSubs.map((s) => s.path))
  );
  const [mode, setMode] = useState<"merge" | "replace">("merge");

  const toggleId = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSubPath = (subPath: string) => {
    setSelectedSubPaths((prev) => {
      const next = new Set(prev);
      if (next.has(subPath)) next.delete(subPath);
      else next.add(subPath);
      return next;
    });
  };

  const handleConfirm = () => {
    const chosen = result.commands.filter((c) => selectedIds.has(c.id));
    const chosenSubs = detectedSubs.filter((s) => selectedSubPaths.has(s.path));
    onApply(mode, chosen, chosenSubs, result);
  };

  return (
    <div className="glass-backdrop fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="glass-modal flex max-h-[82vh] w-full max-w-[600px] flex-col rounded-2xl border p-5"
        style={{
          borderColor: "var(--border-glass)",
          boxShadow: "var(--shadow-modal)",
        }}
      >
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div
              className="flex h-7 w-7 items-center justify-center rounded-lg"
              style={{ backgroundColor: "var(--accent-soft)", color: "var(--accent)" }}
            >
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-[14.5px] font-semibold" style={{ color: "var(--text-primary)" }}>
                {sourceLabel}完成 · {projectName}
              </h3>
              <p className="text-[11.5px]" style={{ color: "var(--text-muted)" }}>
                请勾选需要导入的命令并选择合并方式
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1 hover:bg-[var(--bg-surface-hover)]"
            style={{ color: "var(--text-secondary)" }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Summary Tags */}
        <div
          className="mb-3 rounded-xl border p-3 text-[12px]"
          style={{ backgroundColor: "var(--bg-input)", borderColor: "var(--border-subtle)" }}
        >
          <div className="flex flex-wrap items-center gap-1.5">
            {result.packageManager && (
              <span
                className="font-mono-code rounded px-2 py-0.5 text-[11px] font-medium"
                style={{ backgroundColor: "var(--accent-soft)", color: "var(--accent-text)" }}
              >
                PM: {result.packageManager}
              </span>
            )}
            {result.techStack.map((t) => (
              <span
                key={t}
                className="rounded px-2 py-0.5 text-[11px]"
                style={{
                  backgroundColor: "var(--bg-surface-active)",
                  color: "var(--text-secondary)",
                }}
              >
                {t}
              </span>
            ))}
          </div>
          {result.notes && (
            <p className="mt-2 leading-relaxed" style={{ color: "var(--text-secondary)" }}>
              {result.notes}
            </p>
          )}
        </div>

        {/* Command & Subproject Checklist */}
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1">
          {detectedSubs.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between px-0.5 text-[11.5px] font-medium">
                <span className="flex items-center gap-1.5" style={{ color: "var(--accent-text)" }}>
                  <Layers className="h-3.5 w-3.5" />
                  检测到多模块 / 前后端一体结构（勾选后自动创建或更新子模块）
                </span>
                <span className="tabular-nums" style={{ color: "var(--text-muted)" }}>
                  {selectedSubPaths.size}/{detectedSubs.length}
                </span>
              </div>
              {detectedSubs.map((sub) => {
                const checked = selectedSubPaths.has(sub.path);
                return (
                  <button
                    key={sub.path}
                    type="button"
                    onClick={() => toggleSubPath(sub.path)}
                    className="flex w-full items-start gap-3 rounded-xl border p-3 text-left transition-all"
                    style={{
                      backgroundColor: checked ? "var(--bg-surface-active)" : "var(--bg-input)",
                      borderColor: checked ? "var(--border-accent)" : "var(--border-subtle)",
                    }}
                  >
                    <div
                      className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border"
                      style={{
                        backgroundColor: checked ? "var(--accent)" : "transparent",
                        borderColor: checked ? "var(--accent)" : "var(--border-strong)",
                        color: "#0b0d11",
                      }}
                    >
                      {checked && <Check className="h-3 w-3" strokeWidth={3} />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <span
                            className="truncate text-[13px] font-semibold"
                            style={{ color: "var(--text-primary)" }}
                          >
                            {sub.name}
                          </span>
                          <span
                            className="font-mono-code truncate rounded px-1.5 py-0.5 text-[10.5px]"
                            style={{
                              backgroundColor: "var(--bg-surface)",
                              color: "var(--text-secondary)",
                            }}
                          >
                            {sub.path}
                          </span>
                        </div>
                        <span
                          className="tabular-nums shrink-0 text-[11px]"
                          style={{ color: "var(--text-muted)" }}
                        >
                          {sub.commands.length} 条命令
                        </span>
                      </div>
                      {sub.commands.length > 0 && (
                        <div
                          className="font-mono-code mt-1 truncate text-[11px]"
                          style={{ color: "var(--text-secondary)" }}
                        >
                          {sub.commands.map((c) => c.command).slice(0, 2).join("  ·  ")}
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {result.commands.length === 0 && detectedSubs.length === 0 ? (
            <p className="py-8 text-center text-[12.5px]" style={{ color: "var(--text-muted)" }}>
              未扫描到可执行命令
            </p>
          ) : result.commands.length > 0 ? (
            <div className="flex flex-col gap-2">
              {detectedSubs.length > 0 && (
                <div
                  className="px-0.5 text-[11.5px] font-medium"
                  style={{ color: "var(--text-muted)" }}
                >
                  根项目命令（可选）
                </div>
              )}
              {result.commands.map((cmd) => {
                const checked = selectedIds.has(cmd.id);
                return (
                  <button
                    key={cmd.id}
                    type="button"
                    onClick={() => toggleId(cmd.id)}
                    className="flex w-full items-start gap-3 rounded-xl border p-3 text-left transition-all"
                    style={{
                      backgroundColor: checked ? "var(--bg-surface-active)" : "var(--bg-input)",
                      borderColor: checked ? "var(--border-accent)" : "var(--border-subtle)",
                    }}
                  >
                    <div
                      className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border"
                      style={{
                        backgroundColor: checked ? "var(--accent)" : "transparent",
                        borderColor: checked ? "var(--accent)" : "var(--border-strong)",
                        color: "#0b0d11",
                      }}
                    >
                      {checked && <Check className="h-3 w-3" strokeWidth={3} />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span
                          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] font-medium"
                          style={{
                            backgroundColor:
                              cmd.kind === "run"
                                ? "var(--status-running-soft)"
                                : "var(--status-build-soft)",
                            color:
                              cmd.kind === "run"
                                ? "var(--status-running)"
                                : "var(--status-build)",
                          }}
                        >
                          {cmd.kind === "run" ? (
                            <Play className="h-2.5 w-2.5" />
                          ) : (
                            <Package className="h-2.5 w-2.5" />
                          )}
                          {cmd.kind === "run" ? "RUN" : "BUILD"}
                        </span>
                        <span
                          className="truncate text-[13px] font-medium"
                          style={{ color: "var(--text-primary)" }}
                        >
                          {cmd.name}
                        </span>
                        {cmd.port && (
                          <span
                            className="font-mono-code rounded px-1.5 py-0.5 text-[10.5px]"
                            style={{
                              backgroundColor: "var(--bg-surface)",
                              color: "var(--accent-text)",
                            }}
                          >
                            :{cmd.port}
                          </span>
                        )}
                      </div>
                      <div
                        className="font-mono-code mt-1 truncate text-[11.5px]"
                        style={{ color: "var(--text-secondary)" }}
                      >
                        $ {cmd.command}
                        {cmd.cwd ? `  (in ${cmd.cwd})` : ""}
                      </div>
                      {cmd.description && (
                        <div className="mt-0.5 text-[11px]" style={{ color: "var(--text-muted)" }}>
                          {cmd.description}
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>

        {/* Footer */}
        <div
          className="mt-4 flex items-center justify-between border-t pt-3.5"
          style={{ borderColor: "var(--border-subtle)" }}
        >
          <div className="flex items-center gap-2 text-[12px]">
            <button
              type="button"
              onClick={() => setMode("merge")}
              className="rounded-lg border px-2.5 py-1 font-medium transition-colors"
              style={{
                backgroundColor: mode === "merge" ? "var(--accent-soft)" : "transparent",
                borderColor: mode === "merge" ? "var(--border-accent)" : "var(--border-subtle)",
                color: mode === "merge" ? "var(--accent-text)" : "var(--text-secondary)",
              }}
            >
              增量合并（保留已有）
            </button>
            <button
              type="button"
              onClick={() => setMode("replace")}
              className="rounded-lg border px-2.5 py-1 font-medium transition-colors"
              style={{
                backgroundColor: mode === "replace" ? "var(--status-danger-soft)" : "transparent",
                borderColor:
                  mode === "replace" ? "var(--status-danger)" : "var(--border-subtle)",
                color: mode === "replace" ? "var(--status-danger)" : "var(--text-secondary)",
              }}
            >
              覆盖全部命令
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-8 rounded-lg border px-3.5 text-[12.5px] font-medium hover:bg-[var(--bg-surface-hover)]"
              style={{ borderColor: "var(--border-subtle)", color: "var(--text-secondary)" }}
            >
              取消
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              className="btn-primary h-8 rounded-lg px-4 text-[12.5px] font-medium transition-opacity hover:opacity-90"
            >
              应用 ({selectedIds.size + selectedSubPaths.size})
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
