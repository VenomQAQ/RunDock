import React, { useState } from "react";
import { X, Plus, Trash2, Play, Package } from "lucide-react";
import type { CommandKind, EnvVar, ProjectCommand } from "../types";

interface CommandEditorModalProps {
  initial?: ProjectCommand | null;
  defaultKind?: CommandKind;
  onSave: (cmd: ProjectCommand) => void;
  onClose: () => void;
}

export const CommandEditorModal: React.FC<CommandEditorModalProps> = ({
  initial,
  defaultKind = "run",
  onSave,
  onClose,
}) => {
  const [name, setName] = useState(initial?.name ?? "");
  const [kind, setKind] = useState<CommandKind>(initial?.kind ?? defaultKind);
  const [command, setCommand] = useState(initial?.command ?? "");
  const [cwd, setCwd] = useState(initial?.cwd ?? "");
  const [port, setPort] = useState(initial?.port ? String(initial.port) : "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [envVars, setEnvVars] = useState<EnvVar[]>(initial?.env ?? []);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !command.trim()) return;
    const parsedPort = port.trim() ? Number(port.trim()) : null;
    onSave({
      id: initial?.id ?? crypto.randomUUID(),
      name: name.trim(),
      kind,
      command: command.trim(),
      cwd: cwd.trim() || null,
      port: parsedPort && Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort <= 65535 ? parsedPort : null,
      description: description.trim() || null,
      env: envVars.filter((v) => v.key.trim().length > 0),
    });
  };

  return (
    <div className="glass-backdrop fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="glass-modal w-full max-w-[520px] rounded-2xl border p-5"
        style={{
          borderColor: "var(--border-glass)",
          boxShadow: "var(--shadow-modal)",
        }}
      >
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-[15px] font-semibold" style={{ color: "var(--text-primary)" }}>
            {initial ? "编辑环境命令" : "新增环境命令"}
          </h3>
          <button
            onClick={onClose}
            className="rounded-lg p-1 hover:bg-[var(--bg-surface-hover)]"
            style={{ color: "var(--text-secondary)" }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-3.5">
          {/* Type Switcher */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setKind("run")}
              className="flex items-center justify-center gap-2 rounded-lg border py-2 text-[12.5px] font-medium transition-all"
              style={{
                backgroundColor: kind === "run" ? "var(--status-running-soft)" : "var(--bg-input)",
                borderColor: kind === "run" ? "var(--status-running)" : "var(--border-subtle)",
                color: kind === "run" ? "var(--status-running)" : "var(--text-secondary)",
              }}
            >
              <Play className="h-3.5 w-3.5" />
              运行服务 (Run)
            </button>
            <button
              type="button"
              onClick={() => setKind("build")}
              className="flex items-center justify-center gap-2 rounded-lg border py-2 text-[12.5px] font-medium transition-all"
              style={{
                backgroundColor: kind === "build" ? "var(--status-build-soft)" : "var(--bg-input)",
                borderColor: kind === "build" ? "var(--status-build)" : "var(--border-subtle)",
                color: kind === "build" ? "var(--status-build)" : "var(--text-secondary)",
              }}
            >
              <Package className="h-3.5 w-3.5" />
              打包构建 (Build)
            </button>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2">
              <label className="mb-1 block text-[12px] font-medium" style={{ color: "var(--text-secondary)" }}>
                名称 / 环境 *
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="如：开发环境 (dev) / 测试打包"
                className="h-9 w-full rounded-lg border px-3 text-[13px] outline-none focus:border-[var(--border-accent)]"
                style={{
                  backgroundColor: "var(--bg-input)",
                  borderColor: "var(--border-subtle)",
                  color: "var(--text-primary)",
                }}
              />
            </div>

            <div>
              <label className="mb-1 block text-[12px] font-medium" style={{ color: "var(--text-secondary)" }}>
                预期端口
              </label>
              <input
                type="number"
                min={1}
                max={65535}
                value={port}
                onChange={(e) => setPort(e.target.value)}
                placeholder="如 5173"
                className="font-mono-code h-9 w-full rounded-lg border px-3 text-[13px] outline-none focus:border-[var(--border-accent)]"
                style={{
                  backgroundColor: "var(--bg-input)",
                  borderColor: "var(--border-subtle)",
                  color: "var(--text-primary)",
                }}
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[12px] font-medium" style={{ color: "var(--text-secondary)" }}>
              执行命令 *
            </label>
            <input
              type="text"
              required
              value={command}
              onChange={(e) => setCommand(e.target.value)}
              placeholder="如：pnpm dev --port 5173 或 cargo build --release"
              className="font-mono-code h-9 w-full rounded-lg border px-3 text-[12.5px] outline-none focus:border-[var(--border-accent)]"
              style={{
                backgroundColor: "var(--bg-input)",
                borderColor: "var(--border-subtle)",
                color: "var(--text-primary)",
              }}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-[12px] font-medium" style={{ color: "var(--text-secondary)" }}>
                相对子目录（可选，适配 Monorepo）
              </label>
              <input
                type="text"
                value={cwd}
                onChange={(e) => setCwd(e.target.value)}
                placeholder="如：apps/web"
                className="font-mono-code h-9 w-full rounded-lg border px-3 text-[12.5px] outline-none focus:border-[var(--border-accent)]"
                style={{
                  backgroundColor: "var(--bg-input)",
                  borderColor: "var(--border-subtle)",
                  color: "var(--text-primary)",
                }}
              />
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-medium" style={{ color: "var(--text-secondary)" }}>
                备注说明（可选）
              </label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="如：连接测试环境 API"
                className="h-9 w-full rounded-lg border px-3 text-[12.5px] outline-none focus:border-[var(--border-accent)]"
                style={{
                  backgroundColor: "var(--bg-input)",
                  borderColor: "var(--border-subtle)",
                  color: "var(--text-primary)",
                }}
              />
            </div>
          </div>

          {/* Env Vars */}
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="text-[12px] font-medium" style={{ color: "var(--text-secondary)" }}>
                附加环境变量
              </label>
              <button
                type="button"
                onClick={() => setEnvVars((prev) => [...prev, { key: "", value: "" }])}
                className="flex items-center gap-1 rounded-md px-2 py-0.5 text-[11.5px] font-medium transition-colors hover:bg-[var(--bg-surface-hover)]"
                style={{ color: "var(--accent-text)" }}
              >
                <Plus className="h-3 w-3" />
                添加变量
              </button>
            </div>
            {envVars.length > 0 && (
              <div className="flex max-h-32 flex-col gap-1.5 overflow-y-auto pr-1">
                {envVars.map((ev, idx) => (
                  <div key={idx} className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={ev.key}
                      onChange={(e) =>
                        setEnvVars((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, key: e.target.value } : item))
                        )
                      }
                      placeholder="KEY"
                      className="font-mono-code h-8 w-36 rounded-md border px-2 text-[12px] outline-none focus:border-[var(--border-accent)]"
                      style={{
                        backgroundColor: "var(--bg-input)",
                        borderColor: "var(--border-subtle)",
                        color: "var(--text-primary)",
                      }}
                    />
                    <span style={{ color: "var(--text-muted)" }}>=</span>
                    <input
                      type="text"
                      value={ev.value}
                      onChange={(e) =>
                        setEnvVars((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, value: e.target.value } : item
                          )
                        )
                      }
                      placeholder="VALUE"
                      className="font-mono-code h-8 flex-1 rounded-md border px-2 text-[12px] outline-none focus:border-[var(--border-accent)]"
                      style={{
                        backgroundColor: "var(--bg-input)",
                        borderColor: "var(--border-subtle)",
                        color: "var(--text-primary)",
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => setEnvVars((prev) => prev.filter((_, i) => i !== idx))}
                      className="rounded p-1.5 hover:bg-[var(--bg-surface-hover)]"
                      style={{ color: "var(--text-muted)" }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="mt-2 flex items-center justify-end gap-2">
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
              className="btn-primary h-8 rounded-lg px-4 text-[12.5px] font-medium transition-opacity hover:opacity-90"
            >
              保存命令
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
