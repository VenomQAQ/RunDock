import React, { useEffect, useState } from "react";
import { X, FolderOpen, Layers, Loader2 } from "lucide-react";
import type { Project } from "../types";
import { api } from "../api";

interface SubprojectModalProps {
  parentProject: Project;
  onCreate: (name: string, path: string) => Promise<void>;
  onClose: () => void;
}

export const SubprojectModal: React.FC<SubprojectModalProps> = ({
  parentProject,
  onCreate,
  onClose,
}) => {
  const [name, setName] = useState("");
  const [subPath, setSubPath] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const handleBrowse = async () => {
    try {
      const picked = await api.selectSubprojectFolder(parentProject.path);
      if (!picked) return;

      // Convert to relative path if inside parentProject.path for cleaner display
      const normalizedParent = parentProject.path.replace(/\/+$/, "");
      let displayPath = picked;
      if (picked === normalizedParent) {
        displayPath = ".";
      } else if (picked.startsWith(`${normalizedParent}/`)) {
        displayPath = picked.slice(normalizedParent.length + 1);
      }
      setSubPath(displayPath);

      if (!name.trim()) {
        const base = picked.split("/").filter(Boolean).pop() ?? "";
        if (base) setName(base);
      }
      setError(null);
    } catch (err) {
      setError(String(err));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    const trimmedPath = subPath.trim();
    if (!trimmedName) {
      setError("请填写子模块名称（如：前端 / 后端）");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onCreate(trimmedName, trimmedPath || ".");
    } catch (err) {
      setError(String(err));
      setSaving(false);
    }
  };

  return (
    <div
      className="glass-backdrop fixed inset-0 z-50 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="glass-modal w-full max-w-[480px] rounded-2xl border p-5"
        style={{
          borderColor: "var(--border-glass)",
          boxShadow: "var(--shadow-modal)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div
              className="flex h-7 w-7 items-center justify-center rounded-lg"
              style={{ backgroundColor: "var(--accent-soft)", color: "var(--accent-text)" }}
            >
              <Layers className="h-3.5 w-3.5" />
            </div>
            <div>
              <h3 className="text-[14.5px] font-semibold" style={{ color: "var(--text-primary)" }}>
                添加子模块
              </h3>
              <p className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                归属于 {parentProject.name}，独立配置路径、运行命令与日志
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 hover:bg-[var(--bg-surface-hover)]"
            style={{ color: "var(--text-secondary)" }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-3.5">
          <div>
            <label
              className="mb-1 block text-[12px] font-medium"
              style={{ color: "var(--text-secondary)" }}
            >
              子模块目录（相对路径或绝对路径）
            </label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={subPath}
                onChange={(e) => {
                  setSubPath(e.target.value);
                  setError(null);
                }}
                placeholder="如 frontend/web 或 backend（留空则同父目录）"
                className="font-mono-code h-9 flex-1 rounded-lg border px-3 text-[12.5px] outline-none focus:border-[var(--border-accent)]"
                style={{
                  backgroundColor: "var(--bg-input)",
                  borderColor: "var(--border-subtle)",
                  color: "var(--text-primary)",
                }}
              />
              <button
                type="button"
                onClick={handleBrowse}
                className="flex h-9 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-[12px] font-medium transition-colors hover:bg-[var(--bg-surface-hover)]"
                style={{
                  backgroundColor: "var(--bg-surface)",
                  borderColor: "var(--border-subtle)",
                  color: "var(--text-primary)",
                }}
              >
                <FolderOpen className="h-3.5 w-3.5" />
                <span>选择目录</span>
              </button>
            </div>
            <p className="font-mono-code mt-1 truncate text-[10.5px]" style={{ color: "var(--text-muted)" }}>
              父目录：{parentProject.path}
            </p>
          </div>

          <div>
            <label
              className="mb-1 block text-[12px] font-medium"
              style={{ color: "var(--text-secondary)" }}
            >
              子模块名称 *
            </label>
            <input
              type="text"
              required
              autoFocus
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setError(null);
              }}
              placeholder="如：前端 (Web) / 后端 (API) / Worker"
              className="h-9 w-full rounded-lg border px-3 text-[13px] outline-none focus:border-[var(--border-accent)]"
              style={{
                backgroundColor: "var(--bg-input)",
                borderColor: "var(--border-subtle)",
                color: "var(--text-primary)",
              }}
            />
          </div>

          <div
            className="rounded-lg border px-3 py-2 text-[11.5px] leading-relaxed"
            style={{
              borderColor: "var(--border-subtle)",
              backgroundColor: "var(--bg-input)",
              color: "var(--text-secondary)",
            }}
          >
            创建后会自动对该子目录执行一次本地探测；你也可以随时手动增删命令或单独调用 AI 扫描。
          </div>

          {error && (
            <div className="rounded-lg bg-rose-500/12 px-3 py-2 text-[12px] text-rose-400">
              {error}
            </div>
          )}

          <div className="mt-1 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-8 rounded-lg border px-3.5 text-[12px] font-medium transition-colors hover:bg-[var(--bg-surface-hover)]"
              style={{
                backgroundColor: "var(--bg-surface)",
                borderColor: "var(--border-subtle)",
                color: "var(--text-secondary)",
              }}
            >
              取消
            </button>
            <button
              type="submit"
              disabled={saving || !name.trim()}
              className="btn-primary flex h-8 items-center gap-1.5 rounded-lg px-4 text-[12px] font-medium disabled:opacity-50"
            >
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>创建子模块</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
