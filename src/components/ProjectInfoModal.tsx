import React, { useState } from "react";
import { X, FolderPen, RotateCcw } from "lucide-react";
import type { Project } from "../types";

interface ProjectInfoModalProps {
  project: Project;
  onSave: (name: string, notes: string | null) => void;
  onClose: () => void;
}

export const ProjectInfoModal: React.FC<ProjectInfoModalProps> = ({
  project,
  onSave,
  onClose,
}) => {
  const folderName = project.path.split("/").filter(Boolean).pop() ?? project.name;
  const [name, setName] = useState(project.name);
  const [notes, setNotes] = useState(project.notes ?? "");

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) return;
    onSave(trimmedName, notes.trim() || null);
  };

  return (
    <div className="glass-backdrop fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="glass-modal w-full max-w-[460px] rounded-2xl border p-5"
        style={{
          borderColor: "var(--border-glass)",
          boxShadow: "var(--shadow-modal)",
        }}
      >
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div
              className="flex h-7 w-7 items-center justify-center rounded-lg"
              style={{ backgroundColor: "var(--accent-soft)", color: "var(--accent-text)" }}
            >
              <FolderPen className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-[14.5px] font-semibold" style={{ color: "var(--text-primary)" }}>
                编辑项目信息
              </h3>
              <p
                className="font-mono-code max-w-[310px] truncate text-[11px]"
                style={{ color: "var(--text-muted)" }}
                title={project.path}
              >
                {project.path}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 transition-colors hover:bg-[var(--bg-surface-hover)]"
            style={{ color: "var(--text-secondary)" }}
            title="关闭"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-3.5">
          <div>
            <div className="mb-1 flex items-center justify-between">
              <label
                className="text-[12px] font-medium"
                style={{ color: "var(--text-secondary)" }}
              >
                项目名称 *
              </label>
              {name.trim() !== folderName && (
                <button
                  type="button"
                  onClick={() => setName(folderName)}
                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium transition-colors hover:bg-[var(--accent-soft)]"
                  style={{ color: "var(--accent-text)" }}
                  title={`恢复为文件夹名：${folderName}`}
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>使用文件夹名 ({folderName})</span>
                </button>
              )}
            </div>
            <input
              autoFocus
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="输入项目显示名称"
              className="h-9 w-full rounded-lg border px-3 text-[13px] outline-none focus:border-[var(--border-accent)]"
              style={{
                backgroundColor: "var(--bg-input)",
                borderColor: "var(--border-subtle)",
                color: "var(--text-primary)",
              }}
            />
          </div>

          <div>
            <label
              className="mb-1 block text-[12px] font-medium"
              style={{ color: "var(--text-secondary)" }}
            >
              项目备注
            </label>
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="如：微前端主基座、需先启动 base 再启动子应用、测试账号等…"
              className="w-full resize-none rounded-lg border p-2.5 text-[12.5px] leading-relaxed outline-none focus:border-[var(--border-accent)]"
              style={{
                backgroundColor: "var(--bg-input)",
                borderColor: "var(--border-subtle)",
                color: "var(--text-primary)",
              }}
            />
          </div>

          <div className="mt-1 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-8 rounded-lg border px-3.5 text-[12.5px] font-medium transition-colors hover:bg-[var(--bg-surface-hover)]"
              style={{ borderColor: "var(--border-subtle)", color: "var(--text-secondary)" }}
            >
              取消
            </button>
            <button
              type="submit"
              className="btn-primary h-8 rounded-lg px-4 text-[12.5px] font-medium"
            >
              保存
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
