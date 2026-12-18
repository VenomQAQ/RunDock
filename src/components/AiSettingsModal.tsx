import React, { useMemo, useState } from "react";
import {
  X,
  Sparkles,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  RefreshCw,
  ChevronDown,
  Check,
  Search,
} from "lucide-react";
import type { AiConfig } from "../types";
import { api } from "../api";

interface AiSettingsModalProps {
  config: AiConfig;
  onSave: (config: AiConfig) => Promise<void>;
  onClose: () => void;
}

const PRESETS = [
  {
    label: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    model: "gpt-4o-mini",
  },
  {
    label: "DeepSeek",
    baseUrl: "https://api.deepseek.com/v1",
    model: "deepseek-chat",
  },
  {
    label: "通义千问",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    model: "qwen-plus",
  },
  {
    label: "本地 Ollama",
    baseUrl: "http://localhost:11434/v1",
    model: "qwen2.5-coder:7b",
  },
];

export const AiSettingsModal: React.FC<AiSettingsModalProps> = ({
  config,
  onSave,
  onClose,
}) => {
  const [baseUrl, setBaseUrl] = useState(config.baseUrl);
  const [apiKey, setApiKey] = useState(config.apiKey);
  const [model, setModel] = useState(config.model);
  const [timeoutSecs, setTimeoutSecs] = useState(config.timeoutSecs || 60);
  const [showKey, setShowKey] = useState(false);

  const [testing, setTesting] = useState(false);
  const [fetchingModels, setFetchingModels] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; msg: string } | null>(null);

  const [models, setModels] = useState<string[]>([]);
  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  const [modelFilter, setModelFilter] = useState("");

  const filteredModels = useMemo(() => {
    const q = modelFilter.trim().toLowerCase();
    if (!q) return models;
    return models.filter((m) => m.toLowerCase().includes(q));
  }, [models, modelFilter]);

  const currentPayload = (): AiConfig => ({
    baseUrl: baseUrl.trim(),
    apiKey: apiKey.trim(),
    model: model.trim(),
    timeoutSecs: Number(timeoutSecs) || 60,
  });

  const handleFetchModels = async () => {
    setFetchingModels(true);
    setTestResult(null);
    try {
      const list = await api.fetchAiModels(currentPayload());
      setModels(list);
      setModelFilter("");
      setModelPickerOpen(true);
      setTestResult({ ok: true, msg: `已获取 ${list.length} 个可用模型` });
    } catch (err) {
      setTestResult({ ok: false, msg: String(err) });
    } finally {
      setFetchingModels(false);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const msg = await api.testAiConfig(currentPayload());
      setTestResult({ ok: true, msg });
    } catch (err) {
      setTestResult({ ok: false, msg: String(err) });
    } finally {
      setTesting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave(currentPayload());
      onClose();
    } finally {
      setSaving(false);
    }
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
          <div className="flex items-center gap-2.5">
            <div
              className="flex h-7 w-7 items-center justify-center rounded-lg"
              style={{ backgroundColor: "var(--accent-soft)", color: "var(--accent-text)" }}
            >
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-[14.5px] font-semibold" style={{ color: "var(--text-primary)" }}>
                AI 项目扫描配置
              </h3>
              <p className="text-[11.5px]" style={{ color: "var(--text-muted)" }}>
                支持所有 OpenAI 兼容协议接口（本地仅存配置文件）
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

        {/* Presets */}
        <div className="mb-4 flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-[11.5px]" style={{ color: "var(--text-muted)" }}>
            快捷填充：
          </span>
          {PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => {
                setBaseUrl(p.baseUrl);
                setModel(p.model);
                setModels([]);
                setModelPickerOpen(false);
                setTestResult(null);
              }}
              className="rounded-md border px-2 py-1 text-[11.5px] font-medium transition-colors hover:border-[var(--border-accent)]"
              style={{
                backgroundColor: "var(--bg-input)",
                borderColor: "var(--border-subtle)",
                color: "var(--text-secondary)",
              }}
            >
              {p.label}
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-3.5">
          <div>
            <label
              className="mb-1 block text-[12px] font-medium"
              style={{ color: "var(--text-secondary)" }}
            >
              Base URL
            </label>
            <input
              type="text"
              required
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder="https://api.openai.com/v1"
              className="font-mono-code h-9 w-full rounded-lg border px-3 text-[12.5px] outline-none focus:border-[var(--border-accent)]"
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
              API Key（本地 Ollama 可留空）
            </label>
            <div
              className="flex h-9 items-center rounded-lg border pr-2 focus-within:border-[var(--border-accent)]"
              style={{
                backgroundColor: "var(--bg-input)",
                borderColor: "var(--border-subtle)",
              }}
            >
              <input
                type={showKey ? "text" : "password"}
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="sk-..."
                className="font-mono-code h-full flex-1 bg-transparent px-3 text-[12.5px] outline-none"
                style={{ color: "var(--text-primary)" }}
              />
              <button
                type="button"
                onClick={() => setShowKey((v) => !v)}
                className="rounded p-1 hover:bg-[var(--bg-surface-hover)]"
                style={{ color: "var(--text-muted)" }}
              >
                {showKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
            </div>
          </div>

          {/* Model + Auto Fetch + Timeout */}
          <div className="grid grid-cols-3 gap-3">
            <div className="relative col-span-2">
              <div className="mb-1 flex items-center justify-between">
                <label
                  className="text-[12px] font-medium"
                  style={{ color: "var(--text-secondary)" }}
                >
                  模型名称 (Model)
                </label>
                <button
                  type="button"
                  onClick={handleFetchModels}
                  disabled={fetchingModels}
                  className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium transition-colors hover:bg-[var(--accent-soft)] disabled:opacity-50"
                  style={{ color: "var(--accent-text)" }}
                  title="从当前 Base URL 自动拉取可用模型列表"
                >
                  {fetchingModels ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3 w-3" />
                  )}
                  <span>{fetchingModels ? "获取中…" : "自动获取模型"}</span>
                </button>
              </div>

              <div
                className="flex h-9 items-center rounded-lg border pr-1.5 focus-within:border-[var(--border-accent)]"
                style={{
                  backgroundColor: "var(--bg-input)",
                  borderColor: "var(--border-subtle)",
                }}
              >
                <input
                  type="text"
                  required
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  placeholder="gpt-4o-mini / deepseek-chat"
                  className="font-mono-code h-full min-w-0 flex-1 bg-transparent px-3 text-[12.5px] outline-none"
                  style={{ color: "var(--text-primary)" }}
                />
                {models.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setModelPickerOpen((v) => !v)}
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded hover:bg-[var(--bg-surface-hover)]"
                    style={{ color: "var(--text-secondary)" }}
                    title="展开已获取的模型列表"
                  >
                    <ChevronDown
                      className={`h-3.5 w-3.5 transition-transform ${
                        modelPickerOpen ? "rotate-180" : ""
                      }`}
                    />
                  </button>
                )}
              </div>

              {/* Fetched Models Dropdown */}
              {modelPickerOpen && models.length > 0 && (
                <div
                  className="glass-popover absolute left-0 right-0 top-[66px] z-20 flex max-h-[210px] flex-col overflow-hidden rounded-xl border shadow-xl"
                  style={{ borderColor: "var(--border-strong)" }}
                >
                  <div
                    className="flex items-center gap-1.5 border-b px-2.5 py-1.5"
                    style={{ borderColor: "var(--border-subtle)" }}
                  >
                    <Search className="h-3 w-3 shrink-0" style={{ color: "var(--text-muted)" }} />
                    <input
                      type="text"
                      value={modelFilter}
                      onChange={(e) => setModelFilter(e.target.value)}
                      placeholder={`筛选 ${models.length} 个模型…`}
                      className="w-full bg-transparent text-[11.5px] outline-none placeholder:text-[var(--text-muted)]"
                      style={{ color: "var(--text-primary)" }}
                    />
                    <button
                      type="button"
                      onClick={() => setModelPickerOpen(false)}
                      className="rounded p-0.5 hover:bg-[var(--bg-surface-hover)]"
                      style={{ color: "var(--text-muted)" }}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                  <div className="flex-1 overflow-y-auto p-1">
                    {filteredModels.length === 0 ? (
                      <div
                        className="py-4 text-center text-[11.5px]"
                        style={{ color: "var(--text-muted)" }}
                      >
                        没有匹配的模型
                      </div>
                    ) : (
                      filteredModels.map((m) => {
                        const isActive = m === model;
                        return (
                          <button
                            key={m}
                            type="button"
                            onClick={() => {
                              setModel(m);
                              setModelPickerOpen(false);
                            }}
                            className="font-mono-code flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12px] transition-colors hover:bg-[var(--bg-surface-hover)]"
                            style={{
                              backgroundColor: isActive ? "var(--accent-soft)" : "transparent",
                              color: isActive ? "var(--accent-text)" : "var(--text-primary)",
                            }}
                          >
                            <span className="truncate">{m}</span>
                            {isActive && <Check className="h-3.5 w-3.5 shrink-0" />}
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>

            <div>
              <label
                className="mb-1 block text-[12px] font-medium"
                style={{ color: "var(--text-secondary)" }}
              >
                超时 (秒)
              </label>
              <input
                type="number"
                min={15}
                max={300}
                value={timeoutSecs}
                onChange={(e) => setTimeoutSecs(Number(e.target.value))}
                className="font-mono-code h-9 w-full rounded-lg border px-3 text-[12.5px] outline-none focus:border-[var(--border-accent)]"
                style={{
                  backgroundColor: "var(--bg-input)",
                  borderColor: "var(--border-subtle)",
                  color: "var(--text-primary)",
                }}
              />
            </div>
          </div>

          {testResult && (
            <div
              className="flex items-start gap-2 rounded-lg border px-3 py-2 text-[12px]"
              style={{
                backgroundColor: testResult.ok
                  ? "var(--status-running-soft)"
                  : "var(--status-danger-soft)",
                borderColor: testResult.ok ? "var(--status-running)" : "var(--status-danger)",
                color: testResult.ok ? "var(--status-running)" : "var(--status-danger)",
              }}
            >
              {testResult.ok ? (
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              ) : (
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              )}
              <span className="break-all">{testResult.msg}</span>
            </div>
          )}

          <div className="mt-2 flex items-center justify-between">
            <button
              type="button"
              onClick={handleTest}
              disabled={testing}
              className="flex h-8 items-center gap-1.5 rounded-lg border px-3 text-[12.5px] font-medium transition-colors hover:bg-[var(--bg-surface-hover)] disabled:opacity-50"
              style={{ borderColor: "var(--border-strong)", color: "var(--text-primary)" }}
            >
              {testing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              测试连接
            </button>

            <div className="flex items-center gap-2">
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
                disabled={saving}
                className="btn-primary h-8 rounded-lg px-4 text-[12.5px] font-medium transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                {saving ? "保存中…" : "保存配置"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
