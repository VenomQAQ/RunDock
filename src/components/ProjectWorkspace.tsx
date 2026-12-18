import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Play,
  Square,
  RotateCw,
  Plus,
  Sparkles,
  RefreshCw,
  FolderOpen,
  TerminalSquare,
  Trash2,
  Pencil,
  ExternalLink,
  Package,
  Loader2,
  Globe,
  ChevronDown,
  ChevronRight,
  Search,
  Check,
  FileCode2,
  Copy,
  GitBranch as GitBranchIcon,
  Terminal as TerminalIcon,
  Layers,
  ArrowUpRight,
} from "lucide-react";
import {
  makeTaskKey,
  type CommandKind,
  type EnvFileEntry,
  type GitOverview,
  type LogLine,
  type Project,
  type ProjectCommand,
  type RunningTaskInfo,
} from "../types";
import { api } from "../api";
import { LogConsole, type ConsoleMode } from "./LogConsole";
import { GitBranchDropdown } from "./GitBranchDropdown";
import { GitPanel } from "./GitPanel";

interface ProjectWorkspaceProps {
  project: Project;
  parentProject?: Project | null;
  subProjects: Project[];
  selectedCommandMap: Record<string, string>;
  selectedCommandId: string | null;
  consoleMode: ConsoleMode;
  onConsoleModeChange: (mode: ConsoleMode) => void;
  tasks: Record<string, RunningTaskInfo>;
  logs: LogLine[];
  aiScanning: boolean;
  localScanning: boolean;
  onSelectProject: (projectId: string) => void;
  onAddSubproject: () => void;
  onStartSubproject: (subProjectId: string) => void;
  onStopSubproject: (subProjectId: string) => void;
  onStartAllSubprojects: () => void;
  onStopAllSubprojects: () => void;
  onSelectCommand: (cmdId: string) => void;
  onStartCommand: (cmdId: string) => void;
  onStopCommand: (cmdId: string) => void;
  onRestartCommand: (cmdId: string) => void;
  onAddCommand: (kind: CommandKind) => void;
  onEditCommand: (cmd: ProjectCommand) => void;
  onDeleteCommand: (cmdId: string) => void;
  onAiScan: () => void;
  onLocalRescan: () => void;
  onEditProjectInfo: () => void;
  onDeleteProject: () => void;
  onOpenFinder: () => void;
  onOpenTerminal: () => void;
  onOpenPort: (port: number) => void;
  onClearLogs: () => void;
  onSendStdin: (input: string) => Promise<void>;
  onRunShellCommand: (cmd: string) => Promise<void>;
  onStopShell: () => Promise<void>;
  onNotify: (msg: string, kind?: "info" | "success" | "error") => void;
}

interface EnvBadgeStyle {
  char: string;
  bg: string;
  fg: string;
}

function getEnvBadge(name: string, command: string): EnvBadgeStyle {
  const s = `${name} ${command}`.toLowerCase();
  if (s.includes("test") || s.includes("qa") || s.includes("测试")) {
    return { char: "测", bg: "rgba(139, 92, 246, 0.14)", fg: "#8B5CF6" };
  }
  if (s.includes("uat") || s.includes("pre") || s.includes("stag") || s.includes("预发")) {
    return { char: "预", bg: "rgba(20, 184, 166, 0.14)", fg: "#0D9488" };
  }
  if (
    s.includes("prod") ||
    s.includes("master") ||
    s.includes("release") ||
    s.includes("生产") ||
    s.includes("正式")
  ) {
    return { char: "生", bg: "rgba(99, 102, 241, 0.14)", fg: "#6366F1" };
  }
  if (s.includes("local") || s.includes("本地")) {
    return { char: "本", bg: "rgba(6, 182, 212, 0.14)", fg: "#0891B2" };
  }
  if (s.includes("dev") || s.includes("开发") || s.includes("serve") || s.includes("start")) {
    return { char: "开", bg: "rgba(14, 165, 233, 0.14)", fg: "#0284C7" };
  }
  if (s.includes("sit")) {
    return { char: "集", bg: "rgba(59, 130, 246, 0.14)", fg: "#2563EB" };
  }
  return { char: "环", bg: "rgba(100, 116, 139, 0.14)", fg: "#64748B" };
}

export const ProjectWorkspace: React.FC<ProjectWorkspaceProps> = ({
  project,
  parentProject,
  subProjects,
  selectedCommandMap,
  selectedCommandId,
  consoleMode,
  onConsoleModeChange,
  tasks,
  logs,
  aiScanning,
  localScanning,
  onSelectProject,
  onAddSubproject,
  onStartSubproject,
  onStopSubproject,
  onStartAllSubprojects,
  onStopAllSubprojects,
  onSelectCommand,
  onStartCommand,
  onStopCommand,
  onRestartCommand,
  onAddCommand,
  onEditCommand,
  onDeleteCommand,
  onAiScan,
  onLocalRescan,
  onEditProjectInfo,
  onDeleteProject,
  onOpenFinder,
  onOpenTerminal,
  onOpenPort,
  onClearLogs,
  onSendStdin,
  onRunShellCommand,
  onStopShell,
  onNotify,
}) => {
  const runCommands = useMemo(
    () => project.commands.filter((c) => c.kind === "run"),
    [project.commands]
  );
  const buildCommands = useMemo(
    () => project.commands.filter((c) => c.kind === "build"),
    [project.commands]
  );

  // Active tab follows selected command's kind, or defaults to "run" (or "build" if no run commands)
  const selectedCmdObj = project.commands.find((c) => c.id === selectedCommandId) ?? null;
  const [activeTab, setActiveTab] = useState<CommandKind>(
    selectedCmdObj?.kind ?? (runCommands.length > 0 ? "run" : "build")
  );
  const [lastSelectedByTab, setLastSelectedByTab] = useState<
    Record<string, Partial<Record<CommandKind, string>>>
  >({});

  // Dropdown state for Apifox-style environment picker
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerSearch, setPickerSearch] = useState("");
  const pickerRef = useRef<HTMLDivElement | null>(null);
  const pickerInputRef = useRef<HTMLInputElement | null>(null);

  // Workspace view: "run" (Run/Build + Console) vs "git" (Git Branch + Commit + Graph)
  const [workspaceView, setWorkspaceView] = useState<"run" | "git">("run");
  const [gitOverview, setGitOverview] = useState<GitOverview | null>(null);
  const [gitLoading, setGitLoading] = useState(false);
  const [switchingProject, setSwitchingProject] = useState(false);
  const gitReqIdRef = useRef(0);

  // Brief crisp loading transition whenever switching between projects / sub-modules
  useEffect(() => {
    setSwitchingProject(true);
    const timer = window.setTimeout(() => {
      setSwitchingProject(false);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [project.id]);

  const refreshGit = React.useCallback(async () => {
    const reqId = ++gitReqIdRef.current;
    const targetPath = project.path;
    setGitLoading(true);
    try {
      const data = await api.gitGetOverview(targetPath);
      if (gitReqIdRef.current === reqId) {
        setGitOverview(data);
      }
    } catch {
      if (gitReqIdRef.current === reqId) {
        setGitOverview(null);
      }
    } finally {
      if (gitReqIdRef.current === reqId) {
        setGitLoading(false);
      }
    }
  }, [project.path]);

  useEffect(() => {
    setGitOverview(null);
    refreshGit();
  }, [refreshGit]);

  // Auto-refresh git status when window regains focus so external git operations stay in sync
  useEffect(() => {
    const onFocus = () => {
      refreshGit();
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [refreshGit]);

  // Env files preview state
  const [envFiles, setEnvFiles] = useState<EnvFileEntry[]>([]);
  const [selectedEnvFileName, setSelectedEnvFileName] = useState<string | null>(null);
  const [envExpanded, setEnvExpanded] = useState(true);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Sync activeTab when project changes or external selection changes
  useEffect(() => {
    setPickerOpen(false);
    setPickerSearch("");
    if (selectedCmdObj) {
      setActiveTab(selectedCmdObj.kind);
    } else if (runCommands.length > 0) {
      setActiveTab("run");
    } else if (buildCommands.length > 0) {
      setActiveTab("build");
    } else {
      setActiveTab("run");
    }
  }, [project.id, selectedCmdObj?.id, runCommands.length, buildCommands.length]);

  // Close environment picker on outside click
  useEffect(() => {
    if (!pickerOpen) return;
    const onDown = (e: MouseEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) {
        setPickerOpen(false);
      }
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [pickerOpen]);

  useEffect(() => {
    if (pickerOpen) {
      setTimeout(() => pickerInputRef.current?.focus(), 20);
    }
  }, [pickerOpen]);

  const tabCommands = activeTab === "run" ? runCommands : buildCommands;

  const activeCommand: ProjectCommand | null = useMemo(() => {
    if (selectedCmdObj && selectedCmdObj.kind === activeTab) return selectedCmdObj;
    const rememberedId = lastSelectedByTab[project.id]?.[activeTab];
    if (rememberedId) {
      const found = tabCommands.find((c) => c.id === rememberedId);
      if (found) return found;
    }
    return tabCommands[0] ?? null;
  }, [selectedCmdObj, activeTab, lastSelectedByTab, project.id, tabCommands]);

  const handleSwitchTab = (kind: CommandKind) => {
    setActiveTab(kind);
    setPickerOpen(false);
    const list = kind === "run" ? runCommands : buildCommands;
    const rememberedId = lastSelectedByTab[project.id]?.[kind];
    const target = list.find((c) => c.id === rememberedId) ?? list[0];
    if (target) {
      onSelectCommand(target.id);
    }
  };

  const handleChooseCommand = (cmd: ProjectCommand) => {
    setLastSelectedByTab((prev) => ({
      ...prev,
      [project.id]: { ...prev[project.id], [cmd.kind]: cmd.id },
    }));
    onSelectCommand(cmd.id);
    setPickerOpen(false);
    setPickerSearch("");
  };

  // Load matching .env files whenever activeCommand changes
  useEffect(() => {
    if (!activeCommand) {
      setEnvFiles([]);
      setSelectedEnvFileName(null);
      return;
    }
    let cancelled = false;
    api
      .getProjectEnvFiles(
        project.path,
        activeCommand.cwd,
        activeCommand.name,
        activeCommand.command
      )
      .then((files) => {
        if (cancelled) return;
        setEnvFiles(files);
        if (files.length > 0) {
          setSelectedEnvFileName(files[0].fileName);
        } else {
          setSelectedEnvFileName(null);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setEnvFiles([]);
          setSelectedEnvFileName(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [project.path, activeCommand?.id, activeCommand?.command, activeCommand?.cwd, activeCommand?.name]);

  const activeTaskKey = activeCommand ? makeTaskKey(project.id, activeCommand.id) : null;
  const activeTask = activeTaskKey ? tasks[activeTaskKey] : undefined;
  const shellTask = tasks[makeTaskKey(project.id, "__shell__")];
  const isRunning = activeTask?.status === "running";
  const isStopping = activeTask?.status === "stopping";
  const isFailed = activeTask?.status === "failed";

  const livePorts = activeTask?.detectedPorts ?? [];
  const displayPort = livePorts[0] ?? activeCommand?.port ?? null;
  const portIsLive = livePorts.length > 0 && isRunning;

  const hasRunningRun = runCommands.some(
    (c) => tasks[makeTaskKey(project.id, c.id)]?.status === "running"
  );
  const hasRunningBuild = buildCommands.some(
    (c) => tasks[makeTaskKey(project.id, c.id)]?.status === "running"
  );

  const filteredPickerCommands = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    if (!q) return tabCommands;
    return tabCommands.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.command.toLowerCase().includes(q) ||
        (c.port && String(c.port).includes(q))
    );
  }, [tabCommands, pickerSearch]);

  const activeEnvFile =
    envFiles.find((f) => f.fileName === selectedEnvFileName) ?? envFiles[0] ?? null;

  const customEnvVars = activeCommand?.env ?? [];
  const hasAnyEnvPanel = envFiles.length > 0 || customEnvVars.length > 0;

  const handleCopyValue = async (key: string, val: string) => {
    await navigator.clipboard.writeText(val);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1300);
  };

  const activeBadge = activeCommand ? getEnvBadge(activeCommand.name, activeCommand.command) : null;

  return (
    <main className="surface-canvas flex min-w-0 flex-1 flex-col overflow-hidden">
      {/* Top Drag Strip + Project Header */}
      <header
        data-tauri-drag-region
        className="relative flex shrink-0 flex-col gap-2 border-b px-5 pb-3 pt-4"
        style={{ borderColor: "var(--border-subtle)" }}
      >
        {(switchingProject || gitLoading) && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] overflow-hidden">
            <div
              className="animate-workspace-progress h-full w-1/3 rounded-full"
              style={{ backgroundColor: "var(--accent)" }}
            />
          </div>
        )}
        {/* Row 1: Project Title + Primary Right Actions */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            {parentProject && (
              <div className="flex shrink-0 items-center gap-1 text-[13px]">
                <button
                  type="button"
                  onClick={() => onSelectProject(parentProject.id)}
                  className="max-w-[140px] truncate rounded-md px-1.5 py-0.5 font-medium transition-colors hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
                  style={{ color: "var(--text-muted)" }}
                  title={`返回父项目：${parentProject.name}`}
                >
                  {parentProject.name}
                </button>
                <span style={{ color: "var(--text-muted)", opacity: 0.5 }}>/</span>
              </div>
            )}
            <h1
              className="truncate text-[17.5px] font-semibold tracking-tight"
              style={{ color: "var(--text-primary)" }}
              title={project.name}
            >
              {project.name}
            </h1>
            <button
              type="button"
              onClick={onEditProjectInfo}
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md transition-colors hover:bg-[var(--bg-surface-hover)]"
              style={{ color: "var(--text-muted)" }}
              title="编辑项目名称与备注"
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
            {project.packageManager && (
              <span
                className="font-mono-code shrink-0 whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] font-medium"
                style={{
                  backgroundColor: "var(--accent-soft)",
                  color: "var(--accent-text)",
                }}
              >
                {project.packageManager}
              </span>
            )}
            <div className="hidden items-center gap-1 overflow-hidden xl:flex">
              {project.techStack.slice(0, 3).map((tag) => (
                <span
                  key={tag}
                  className="shrink-0 whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px]"
                  style={{
                    backgroundColor: "var(--bg-surface)",
                    border: "1px solid var(--border-subtle)",
                    color: "var(--text-secondary)",
                  }}
                >
                  {tag}
                </span>
              ))}
            </div>
          </div>

          {/* Right Header Actions */}
          <div className="flex shrink-0 items-center gap-1.5">
            {/* Workspace View Switcher: Run & Terminal vs Git */}
            <div
              className="flex h-8 items-center rounded-lg p-0.5 text-[12px] font-medium"
              style={{ backgroundColor: "var(--bg-segment)" }}
            >
              <button
                type="button"
                onClick={() => setWorkspaceView("run")}
                className="flex h-7 items-center gap-1.5 whitespace-nowrap rounded-[6px] px-2.5 transition-all"
                style={{
                  backgroundColor:
                    workspaceView === "run" ? "var(--bg-segment-active)" : "transparent",
                  color: workspaceView === "run" ? "var(--text-primary)" : "var(--text-secondary)",
                  boxShadow: workspaceView === "run" ? "var(--shadow-card)" : "none",
                }}
              >
                <TerminalIcon className="h-3.5 w-3.5" />
                <span>运行</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setWorkspaceView("git");
                  refreshGit();
                }}
                className="flex h-7 items-center gap-1.5 whitespace-nowrap rounded-[6px] px-2.5 transition-all"
                style={{
                  backgroundColor:
                    workspaceView === "git" ? "var(--bg-segment-active)" : "transparent",
                  color: workspaceView === "git" ? "var(--text-primary)" : "var(--text-secondary)",
                  boxShadow: workspaceView === "git" ? "var(--shadow-card)" : "none",
                }}
              >
                <GitBranchIcon className="h-3.5 w-3.5" />
                <span>Git</span>
                {(() => {
                  if (!gitOverview?.isRepo) return null;
                  const trackedCount = gitOverview.changes.filter((c) => !c.untracked).length;
                  const untrackedCount = gitOverview.changes.length - trackedCount;
                  if (trackedCount > 0) {
                    return (
                      <span
                        className="tabular-nums rounded-full px-1.5 text-[10px] font-semibold"
                        style={{
                          backgroundColor: "var(--accent-soft)",
                          color: "var(--accent-text)",
                        }}
                        title={
                          untrackedCount > 0
                            ? `${trackedCount} 个已跟踪改动，${untrackedCount} 个未跟踪文件`
                            : `${trackedCount} 个未提交改动`
                        }
                      >
                        {trackedCount}
                      </span>
                    );
                  }
                  if (untrackedCount > 0) {
                    return (
                      <span
                        className="h-1.5 w-1.5 rounded-full"
                        style={{ backgroundColor: "var(--text-muted)", opacity: 0.65 }}
                        title={`当前分支干净，另有 ${untrackedCount} 个未跟踪文件`}
                      />
                    );
                  }
                  return null;
                })()}
              </button>
            </div>

            <div
              className="mx-0.5 h-4 w-px shrink-0"
              style={{ backgroundColor: "var(--border-subtle)" }}
            />

            <button
              onClick={onLocalRescan}
              disabled={localScanning}
              className="flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 text-[12px] font-medium transition-colors hover:bg-[var(--bg-surface-hover)] disabled:opacity-50"
              style={{
                backgroundColor: "var(--bg-surface)",
                borderColor: "var(--border-subtle)",
                color: "var(--text-secondary)",
              }}
              title="快速重新读取 package.json / Cargo.toml 等本地配置"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${localScanning ? "animate-spin" : ""}`} />
              <span>本地探测</span>
            </button>

            <button
              onClick={onAiScan}
              disabled={aiScanning}
              className="btn-accent-soft flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-[12px] font-medium disabled:opacity-60"
              title="调用 AI 深度分析项目结构，补全各环境运行/打包命令与端口"
            >
              {aiScanning ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              <span>{aiScanning ? "AI 分析中…" : "AI 扫描完善"}</span>
            </button>

            <button
              onClick={onDeleteProject}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border transition-colors hover:border-rose-500/45 hover:bg-rose-500/12"
              style={{
                backgroundColor: "var(--bg-surface)",
                borderColor: "var(--border-subtle)",
                color: "var(--status-danger)",
              }}
              title="从列表移除此项目（不会删除本地文件）"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Row 2: Git Branch Pill + Path + Quick Open */}
        <div
          className="flex min-w-0 items-center gap-2.5 text-[12px]"
          style={{ color: "var(--text-muted)" }}
        >
          {gitOverview?.isRepo && (
            <div className="shrink-0">
              <GitBranchDropdown
                projectPath={project.path}
                overview={gitOverview}
                onRefresh={refreshGit}
                onNotify={onNotify}
              />
            </div>
          )}
          <span className="font-mono-code min-w-0 flex-1 truncate" title={project.path}>
            {project.path}
          </span>
          {!project.parentId && (
            <button
              type="button"
              onClick={onAddSubproject}
              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded px-1.5 py-0.5 transition-colors hover:bg-[var(--bg-surface-hover)] hover:text-[var(--accent-text)]"
              title="为前后端一体或多服务项目添加独立子模块"
            >
              <Layers className="h-3 w-3" />
              <span>+ 子模块</span>
            </button>
          )}
          <button
            onClick={onOpenFinder}
            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded px-1.5 py-0.5 transition-colors hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
            title="在 Finder 中打开"
          >
            <FolderOpen className="h-3 w-3" />
            <span>Finder</span>
          </button>
          <button
            onClick={onOpenTerminal}
            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded px-1.5 py-0.5 transition-colors hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
            title="在终端中打开"
          >
            <TerminalSquare className="h-3 w-3" />
            <span>终端</span>
          </button>
        </div>

        {/* Row 3 (optional): Project Notes */}
        {project.notes && (
          <button
            type="button"
            onClick={onEditProjectInfo}
            className="-mt-0.5 flex max-w-full items-center gap-1.5 rounded-md px-1.5 py-0.5 text-left text-[12px] transition-colors hover:bg-[var(--bg-surface-hover)]"
            style={{ color: "var(--text-secondary)" }}
            title="点击编辑备注"
          >
            <span className="truncate">{project.notes}</span>
          </button>
        )}
      </header>

      {/* Main Content Area */}
      <div
        className={`relative flex min-h-0 flex-1 flex-col gap-3 overflow-hidden p-5 pt-3.5 transition-opacity duration-200 ${
          switchingProject ? "opacity-55" : "opacity-100"
        }`}
      >
        {switchingProject && (
          <div className="pointer-events-none absolute right-5 top-3.5 z-20 flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium shadow-sm backdrop-blur-md"
            style={{
              backgroundColor: "var(--bg-glass-popover)",
              borderColor: "var(--border-subtle)",
              color: "var(--text-secondary)",
            }}
          >
            <Loader2 className="h-3 w-3 animate-spin" style={{ color: "var(--accent)" }} />
            <span>切换中…</span>
          </div>
        )}
        {workspaceView === "git" ? (
          <GitPanel
            projectName={project.name}
            projectPath={project.path}
            overview={gitOverview}
            loading={gitLoading}
            onRefresh={refreshGit}
            onNotify={onNotify}
          />
        ) : (
        <>
        {/* Multi-module Subprojects Panel (shown on parent project when sub-modules exist) */}
        {subProjects.length > 0 && (() => {
          const runningSubsCount = subProjects.filter((sub) =>
            Object.values(tasks).some(
              (t) =>
                t.projectId === sub.id && (t.status === "running" || t.status === "stopping")
            )
          ).length;
          const anyRunnable = subProjects.some((sub) => sub.commands.length > 0);
          const getRelPath = (subPath: string) => {
            const base = project.path.replace(/\/+$/, "");
            if (subPath === base) return ".";
            if (subPath.startsWith(`${base}/`)) return subPath.slice(base.length + 1);
            return subPath;
          };

          return (
            <section
              className="flex shrink-0 flex-col rounded-xl border"
              style={{
                backgroundColor: "var(--bg-surface)",
                borderColor: "var(--border-subtle)",
                boxShadow: "var(--shadow-card)",
              }}
            >
              <div className="flex items-center justify-between gap-2 px-3.5 py-2">
                <div className="flex items-center gap-2">
                  <Layers className="h-3.5 w-3.5" style={{ color: "var(--accent-text)" }} />
                  <span
                    className="text-[12.5px] font-semibold"
                    style={{ color: "var(--text-primary)" }}
                  >
                    子模块 ({subProjects.length})
                  </span>
                  {runningSubsCount > 0 && (
                    <span
                      className="tabular-nums rounded-full px-2 py-0.5 text-[10.5px] font-medium"
                      style={{
                        backgroundColor: "var(--status-running-soft)",
                        color: "var(--status-running)",
                      }}
                    >
                      {runningSubsCount} 运行中
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  {runningSubsCount > 0 && (
                    <button
                      type="button"
                      onClick={onStopAllSubprojects}
                      className="flex h-7 items-center gap-1 rounded-lg px-2.5 text-[11.5px] font-medium transition-opacity hover:opacity-90"
                      style={{
                        backgroundColor: "var(--status-danger-soft)",
                        color: "var(--status-danger)",
                      }}
                    >
                      <Square className="h-2.5 w-2.5 fill-current" />
                      <span>全部停止</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={!anyRunnable}
                    onClick={onStartAllSubprojects}
                    className="btn-primary flex h-7 items-center gap-1.5 rounded-lg px-3 text-[11.5px] font-medium disabled:opacity-45"
                    title="并发启动所有子模块的默认运行命令"
                  >
                    <Play className="h-3 w-3 fill-current" />
                    <span>一键运行全部</span>
                  </button>
                  <button
                    type="button"
                    onClick={onAddSubproject}
                    className="flex h-7 items-center gap-1 rounded-lg border px-2 text-[11.5px] font-medium transition-colors hover:bg-[var(--bg-surface-hover)]"
                    style={{
                      borderColor: "var(--border-subtle)",
                      color: "var(--text-secondary)",
                    }}
                    title="继续添加子模块"
                  >
                    <Plus className="h-3 w-3" />
                    <span>添加</span>
                  </button>
                </div>
              </div>

              <div
                className="divide-y border-t"
                style={{ borderColor: "var(--border-subtle)" }}
              >
                {subProjects.map((sub) => {
                  const subTasks = Object.values(tasks).filter(
                    (t) =>
                      t.projectId === sub.id &&
                      (t.status === "running" || t.status === "stopping")
                  );
                  const subRunning = subTasks.length > 0;
                  const rememberedId = selectedCommandMap[sub.id];
                  const activeSubCmd =
                    sub.commands.find((c) => c.id === rememberedId) ??
                    sub.commands.find((c) => c.kind === "run") ??
                    sub.commands[0];
                  const livePort =
                    subTasks.flatMap((t) => t.detectedPorts)[0] ??
                    subTasks.find((t) => t.expectedPort)?.expectedPort ??
                    activeSubCmd?.port;

                  return (
                    <div
                      key={sub.id}
                      onClick={() => onSelectProject(sub.id)}
                      className="flex cursor-pointer items-center justify-between gap-3 px-3.5 py-2 transition-colors hover:bg-[var(--bg-surface-hover)]"
                      style={{ borderColor: "var(--border-subtle)" }}
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-2.5">
                        <span
                          className={`h-2 w-2 shrink-0 rounded-full ${
                            subRunning ? "animate-pulse-dot" : ""
                          }`}
                          style={{
                            backgroundColor: subRunning
                              ? "var(--status-running)"
                              : "var(--status-idle)",
                            opacity: subRunning ? 1 : 0.45,
                          }}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span
                              className="truncate text-[12.5px] font-medium"
                              style={{ color: "var(--text-primary)" }}
                            >
                              {sub.name}
                            </span>
                            <span
                              className="font-mono-code truncate text-[11px]"
                              style={{ color: "var(--text-muted)" }}
                            >
                              {getRelPath(sub.path)}
                            </span>
                          </div>
                          {activeSubCmd && (
                            <div className="mt-0.5 flex items-center gap-1.5 text-[11px]">
                              <span
                                className="shrink-0 rounded px-1 py-0.2 text-[10px] font-medium"
                                style={{
                                  backgroundColor:
                                    activeSubCmd.kind === "run"
                                      ? "var(--accent-soft)"
                                      : "var(--status-build-soft)",
                                  color:
                                    activeSubCmd.kind === "run"
                                      ? "var(--accent-text)"
                                      : "var(--status-build)",
                                }}
                              >
                                {activeSubCmd.name}
                              </span>
                              <span
                                className="font-mono-code truncate"
                                style={{ color: "var(--text-muted)" }}
                              >
                                $ {activeSubCmd.command}
                              </span>
                            </div>
                          )}
                        </div>
                      </div>

                      <div
                        className="flex shrink-0 items-center gap-1.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {livePort && (
                          <button
                            type="button"
                            onClick={() => onOpenPort(livePort)}
                            className="font-mono-code inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] transition-opacity hover:opacity-85"
                            style={{
                              backgroundColor: subRunning
                                ? "var(--status-running-soft)"
                                : "var(--bg-input)",
                              borderColor: subRunning
                                ? "rgba(52, 211, 153, 0.35)"
                                : "var(--border-subtle)",
                              color: subRunning
                                ? "var(--status-running)"
                                : "var(--text-muted)",
                            }}
                            title={`在浏览器打开 :${livePort}`}
                          >
                            :{livePort}
                            <ExternalLink className="h-2.5 w-2.5 opacity-70" />
                          </button>
                        )}
                        {subRunning ? (
                          <button
                            type="button"
                            onClick={() => onStopSubproject(sub.id)}
                            className="flex h-7 items-center gap-1 rounded-md px-2.5 text-[11.5px] font-medium transition-opacity hover:opacity-90"
                            style={{
                              backgroundColor: "var(--status-danger-soft)",
                              color: "var(--status-danger)",
                            }}
                          >
                            <Square className="h-2.5 w-2.5 fill-current" />
                            <span>停止</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={!activeSubCmd}
                            onClick={() => onStartSubproject(sub.id)}
                            className="flex h-7 items-center gap-1 rounded-md border px-2.5 text-[11.5px] font-medium transition-colors hover:bg-[var(--bg-surface)] disabled:opacity-40"
                            style={{
                              borderColor: "var(--border-subtle)",
                              color: "var(--text-primary)",
                            }}
                            title={
                              activeSubCmd
                                ? `运行 ${activeSubCmd.name}`
                                : "请先进入子模块配置命令"
                            }
                          >
                            <Play className="h-2.5 w-2.5 fill-current" />
                            <span>运行</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onSelectProject(sub.id)}
                          className="flex h-7 w-7 items-center justify-center rounded-md transition-colors hover:bg-[var(--bg-surface)]"
                          style={{ color: "var(--text-muted)" }}
                          title="进入子模块查看日志与配置"
                        >
                          <ArrowUpRight className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })()}

        {/* Unified Command & Environment Control Card (flat hairline-divided, no nested cards) */}
        <section
          className="flex shrink-0 flex-col rounded-xl border"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border-subtle)",
            boxShadow: "var(--shadow-card)",
          }}
        >
          <div className="flex flex-wrap items-center gap-2 px-3.5 py-2.5">
            {/* Run / Build Segmented Tabs */}
            <div
              className="flex h-8 shrink-0 items-center rounded-lg p-0.5 text-[12px] font-medium"
              style={{ backgroundColor: "var(--bg-segment)" }}
            >
              <button
                type="button"
                onClick={() => handleSwitchTab("run")}
                className="flex h-7 items-center gap-1.5 rounded-[6px] px-3 transition-all"
                style={{
                  backgroundColor:
                    activeTab === "run" ? "var(--bg-segment-active)" : "transparent",
                  color: activeTab === "run" ? "var(--text-primary)" : "var(--text-secondary)",
                  boxShadow: activeTab === "run" ? "var(--shadow-card)" : "none",
                }}
              >
                {hasRunningRun ? (
                  <span
                    className="h-1.5 w-1.5 rounded-full animate-pulse-dot"
                    style={{ backgroundColor: "var(--status-running)" }}
                  />
                ) : (
                  <Play className="h-3 w-3 opacity-75" />
                )}
                <span>运行</span>
                <span className="tabular-nums text-[11px] opacity-65">{runCommands.length}</span>
              </button>

              <button
                type="button"
                onClick={() => handleSwitchTab("build")}
                className="flex h-7 items-center gap-1.5 rounded-[6px] px-3 transition-all"
                style={{
                  backgroundColor:
                    activeTab === "build" ? "var(--bg-segment-active)" : "transparent",
                  color: activeTab === "build" ? "var(--text-primary)" : "var(--text-secondary)",
                  boxShadow: activeTab === "build" ? "var(--shadow-card)" : "none",
                }}
              >
                {hasRunningBuild ? (
                  <span
                    className="h-1.5 w-1.5 rounded-full animate-pulse-dot"
                    style={{ backgroundColor: "var(--status-build)" }}
                  />
                ) : (
                  <Package className="h-3 w-3 opacity-75" />
                )}
                <span>打包</span>
                <span className="tabular-nums text-[11px] opacity-65">{buildCommands.length}</span>
              </button>
            </div>

            {/* Apifox-style Environment Dropdown Selector */}
            <div ref={pickerRef} className="relative min-w-[230px] flex-1 max-w-[380px]">
              {activeCommand && activeBadge ? (
                <button
                  type="button"
                  onClick={() => setPickerOpen((v) => !v)}
                  className="flex h-8 w-full items-center justify-between gap-2 rounded-lg border px-2.5 text-left transition-colors hover:border-[var(--border-accent)]"
                  style={{
                    backgroundColor: "var(--bg-input)",
                    borderColor: pickerOpen ? "var(--border-accent)" : "var(--border-subtle)",
                  }}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className="flex h-5 w-5 shrink-0 items-center justify-center rounded-[5px] text-[11px] font-semibold"
                      style={{ backgroundColor: activeBadge.bg, color: activeBadge.fg }}
                    >
                      {activeBadge.char}
                    </span>
                    <span
                      className="truncate text-[12.5px] font-medium"
                      style={{ color: "var(--text-primary)" }}
                    >
                      {activeCommand.name}
                    </span>
                    {(isRunning || isFailed) && (
                      <span
                        className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                          isRunning ? "animate-pulse-dot" : ""
                        }`}
                        style={{
                          backgroundColor: isRunning
                            ? activeTab === "run"
                              ? "var(--status-running)"
                              : "var(--status-build)"
                            : "var(--status-danger)",
                        }}
                      />
                    )}
                  </div>
                  <ChevronDown
                    className={`h-3.5 w-3.5 shrink-0 transition-transform ${
                      pickerOpen ? "rotate-180" : ""
                    }`}
                    style={{ color: "var(--text-muted)" }}
                  />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onAddCommand(activeTab)}
                  className="flex h-8 w-full items-center justify-between gap-2 rounded-lg border border-dashed px-3 text-[12px] transition-colors hover:border-[var(--border-accent)]"
                  style={{
                    backgroundColor: "var(--bg-input)",
                    borderColor: "var(--border-strong)",
                    color: "var(--text-muted)",
                  }}
                >
                  <span>
                    {activeTab === "run" ? "暂无运行环境，点击新增…" : "暂无打包命令，点击新增…"}
                  </span>
                  <Plus className="h-3.5 w-3.5" />
                </button>
              )}

              {/* Dropdown Popover */}
              {pickerOpen && (
                <div
                  className="glass-popover absolute left-0 top-[38px] z-30 flex w-[340px] max-w-[85vw] flex-col overflow-hidden rounded-xl border shadow-xl"
                  style={{ borderColor: "var(--border-strong)" }}
                >
                  {/* Search inside dropdown */}
                  <div
                    className="flex items-center gap-2 border-b px-3 py-2"
                    style={{ borderColor: "var(--border-subtle)" }}
                  >
                    <Search className="h-3.5 w-3.5 shrink-0" style={{ color: "var(--text-muted)" }} />
                    <input
                      ref={pickerInputRef}
                      type="text"
                      value={pickerSearch}
                      onChange={(e) => setPickerSearch(e.target.value)}
                      placeholder={
                        activeTab === "run" ? "搜索运行环境或命令…" : "搜索打包环境或命令…"
                      }
                      className="w-full bg-transparent text-[12px] outline-none placeholder:text-[var(--text-muted)]"
                      style={{ color: "var(--text-primary)" }}
                    />
                  </div>

                  {/* Environment Options */}
                  <div className="max-h-[260px] overflow-y-auto p-1.5">
                    {filteredPickerCommands.length === 0 ? (
                      <div
                        className="py-6 text-center text-[12px]"
                        style={{ color: "var(--text-muted)" }}
                      >
                        没有匹配的环境
                      </div>
                    ) : (
                      filteredPickerCommands.map((cmd) => {
                        const badge = getEnvBadge(cmd.name, cmd.command);
                        const isSelected = activeCommand?.id === cmd.id;
                        const cmdTask = tasks[makeTaskKey(project.id, cmd.id)];
                        const cmdRunning = cmdTask?.status === "running";
                        const cmdPort = cmdTask?.detectedPorts?.[0] ?? cmd.port;

                        return (
                          <button
                            key={cmd.id}
                            type="button"
                            onClick={() => handleChooseCommand(cmd)}
                            className="flex w-full items-center justify-between gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-[var(--bg-surface-hover)]"
                            style={{
                              backgroundColor: isSelected ? "var(--accent-soft)" : "transparent",
                            }}
                          >
                            <div className="flex min-w-0 flex-1 items-center gap-2.5">
                              <span
                                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[11.5px] font-semibold"
                                style={{ backgroundColor: badge.bg, color: badge.fg }}
                              >
                                {badge.char}
                              </span>
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5">
                                  <span
                                    className="truncate text-[12.5px] font-medium"
                                    style={{
                                      color: isSelected
                                        ? "var(--accent-text)"
                                        : "var(--text-primary)",
                                    }}
                                  >
                                    {cmd.name}
                                  </span>
                                  {cmdRunning && (
                                    <span
                                      className="h-1.5 w-1.5 shrink-0 rounded-full animate-pulse-dot"
                                      style={{
                                        backgroundColor:
                                          cmd.kind === "run"
                                            ? "var(--status-running)"
                                            : "var(--status-build)",
                                      }}
                                    />
                                  )}
                                </div>
                                <div
                                  className="font-mono-code truncate text-[11px]"
                                  style={{ color: "var(--text-muted)" }}
                                >
                                  {cmd.command}
                                </div>
                              </div>
                            </div>

                            <div className="flex shrink-0 items-center gap-1.5">
                              {cmdPort && (
                                <span
                                  className="font-mono-code rounded px-1.5 py-0.5 text-[10.5px]"
                                  style={{
                                    backgroundColor: cmdRunning
                                      ? "var(--status-running-soft)"
                                      : "var(--bg-input)",
                                    color: cmdRunning
                                      ? "var(--status-running)"
                                      : "var(--text-muted)",
                                  }}
                                >
                                  :{cmdPort}
                                </span>
                              )}
                              {isSelected && (
                                <Check
                                  className="h-3.5 w-3.5"
                                  style={{ color: "var(--accent-text)" }}
                                />
                              )}
                            </div>
                          </button>
                        );
                      })
                    )}
                  </div>

                  {/* Dropdown Footer Action */}
                  <div
                    className="border-t p-1.5"
                    style={{ borderColor: "var(--border-subtle)" }}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setPickerOpen(false);
                        onAddCommand(activeTab);
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-[12px] font-medium transition-colors hover:bg-[var(--bg-surface-hover)]"
                      style={{ color: "var(--accent-text)" }}
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>
                        {activeTab === "run" ? "新增运行环境" : "新增打包命令"}
                      </span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Primary Execute / Stop / Restart Controls */}
            {activeCommand && (
              <div className="flex shrink-0 items-center gap-1.5">
                {isRunning || isStopping ? (
                  <>
                    <button
                      type="button"
                      disabled={isStopping}
                      onClick={() => onRestartCommand(activeCommand.id)}
                      className="flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[12px] font-medium transition-colors hover:bg-[var(--bg-surface-hover)] disabled:opacity-40"
                      style={{
                        borderColor: "var(--border-subtle)",
                        color: "var(--text-primary)",
                      }}
                      title="重启当前环境"
                    >
                      <RotateCw className="h-3.5 w-3.5" />
                      <span>重启</span>
                    </button>
                    <button
                      type="button"
                      disabled={isStopping}
                      onClick={() => onStopCommand(activeCommand.id)}
                      className="flex h-8 items-center gap-1.5 rounded-lg px-3.5 text-[12px] font-medium transition-opacity hover:opacity-90 disabled:opacity-50"
                      style={{
                        backgroundColor: "var(--status-danger-soft)",
                        color: "var(--status-danger)",
                      }}
                    >
                      {isStopping ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Square className="h-3 w-3 fill-current" />
                      )}
                      <span>{isStopping ? "停止中…" : "停止"}</span>
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => onStartCommand(activeCommand.id)}
                    className="btn-primary flex h-8 items-center gap-1.5 rounded-lg px-3.5 text-[12px] font-medium"
                  >
                    {activeTab === "run" ? (
                      <Play className="h-3 w-3 fill-current" />
                    ) : (
                      <Package className="h-3.5 w-3.5" />
                    )}
                    <span>{activeTab === "run" ? "运行" : "开始打包"}</span>
                  </button>
                )}

                {displayPort && (
                  <button
                    type="button"
                    onClick={() => onOpenPort(displayPort)}
                    title={
                      portIsLive
                        ? `端口 ${displayPort} 正在监听，点击在浏览器打开`
                        : `预期端口 ${displayPort}，点击尝试打开`
                    }
                    className="font-mono-code inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-[11.5px] font-medium transition-opacity hover:opacity-85"
                    style={{
                      backgroundColor: portIsLive
                        ? "var(--status-running-soft)"
                        : "var(--bg-input)",
                      borderColor: portIsLive
                        ? "rgba(52, 211, 153, 0.35)"
                        : "var(--border-subtle)",
                      color: portIsLive ? "var(--status-running)" : "var(--text-secondary)",
                    }}
                  >
                    <Globe className="h-3 w-3" />
                    :{displayPort}
                    <ExternalLink className="h-2.5 w-2.5 opacity-70" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => onEditCommand(activeCommand)}
                  className="flex h-8 w-8 items-center justify-center rounded-lg border transition-colors hover:bg-[var(--bg-surface-hover)]"
                  style={{
                    borderColor: "var(--border-subtle)",
                    color: "var(--text-secondary)",
                  }}
                  title="编辑当前环境命令"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteCommand(activeCommand.id)}
                  className="flex h-8 w-8 items-center justify-center rounded-lg border transition-colors hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-400"
                  style={{
                    borderColor: "var(--border-subtle)",
                    color: "var(--text-muted)",
                  }}
                  title="删除当前环境命令"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>

          {/* Selected Command Preview Strip (flush hairline-divided band) */}
          {activeCommand && (
            <div
              className={`flex items-center justify-between gap-3 border-t px-3.5 py-1.5 text-[11.5px] ${
                hasAnyEnvPanel ? "" : "rounded-b-xl"
              }`}
              style={{
                borderColor: "var(--border-subtle)",
                backgroundColor: "var(--bg-input)",
              }}
            >
              <div className="flex min-w-0 items-center gap-2">
                <span
                  className="font-mono-code shrink-0 select-none text-[10.5px] opacity-75"
                  style={{ color: "var(--text-muted)" }}
                >
                  CMD
                </span>
                <code
                  className="font-mono-code truncate"
                  style={{ color: "var(--text-primary)" }}
                  title={activeCommand.command}
                >
                  $ {activeCommand.command}
                </code>
                {activeCommand.cwd && (
                  <span
                    className="font-mono-code shrink-0 rounded px-1.5 py-0.5 text-[10.5px]"
                    style={{
                      backgroundColor: "var(--bg-surface)",
                      color: "var(--text-secondary)",
                    }}
                  >
                    cwd: {activeCommand.cwd}
                  </span>
                )}
              </div>
              {activeCommand.description && (
                <span
                  className="hidden truncate text-[11px] sm:inline"
                  style={{ color: "var(--text-muted)" }}
                >
                  {activeCommand.description}
                </span>
              )}
            </div>
          )}

          {/* Matched .env Configuration Viewer (flush hairline-divided section, no nested border box) */}
          {activeCommand && hasAnyEnvPanel && (
            <div
              className="border-t"
              style={{
                borderColor: "var(--border-subtle)",
              }}
            >
              <div
                className="flex items-center justify-between gap-2 px-3.5 py-1.5"
                style={{
                  borderBottom: envExpanded ? "1px solid var(--border-subtle)" : "none",
                }}
              >
                <div className="flex min-w-0 items-center gap-1.5 overflow-x-auto">
                  <button
                    type="button"
                    onClick={() => setEnvExpanded((v) => !v)}
                    className="flex shrink-0 items-center gap-1 text-[11.5px] font-medium transition-colors hover:text-[var(--text-primary)]"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    {envExpanded ? (
                      <ChevronDown className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5" />
                    )}
                    <FileCode2 className="h-3.5 w-3.5" style={{ color: "var(--accent-text)" }} />
                    <span>环境配置</span>
                  </button>

                  {/* File Tabs */}
                  <div className="ml-1 flex items-center gap-1">
                    {envFiles.map((ef) => {
                      const active = activeEnvFile?.fileName === ef.fileName;
                      return (
                        <button
                          key={ef.fileName}
                          type="button"
                          onClick={() => {
                            setSelectedEnvFileName(ef.fileName);
                            setEnvExpanded(true);
                          }}
                          className="font-mono-code inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5 text-[11px] transition-colors"
                          style={{
                            backgroundColor: active
                              ? "var(--accent-soft)"
                              : "transparent",
                            color: active ? "var(--accent-text)" : "var(--text-muted)",
                          }}
                        >
                          <span>{ef.fileName}</span>
                          {ef.matched && (
                            <span
                              className="h-1.5 w-1.5 rounded-full"
                              style={{ backgroundColor: "var(--status-running)" }}
                              title="已自动匹配当前环境"
                            />
                          )}
                        </button>
                      );
                    })}
                    {customEnvVars.length > 0 && (
                      <span
                        className="rounded-md px-1.5 py-0.5 text-[10.5px]"
                        style={{
                          backgroundColor: "var(--status-build-soft)",
                          color: "var(--status-build)",
                        }}
                      >
                        +{customEnvVars.length} 附加变量
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {envExpanded && (
                <div className="max-h-[126px] overflow-y-auto px-3.5 py-2">
                  {customEnvVars.length > 0 && (
                    <div className="mb-1.5 flex flex-col gap-1">
                      {customEnvVars.map((ev, i) => (
                        <div
                          key={`custom-${i}`}
                          className="font-mono-code group/row flex items-center justify-between gap-2 rounded px-1.5 py-0.5 text-[11.5px] hover:bg-[var(--bg-surface-hover)]"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <span
                              className="shrink-0 rounded px-1 text-[10px]"
                              style={{
                                backgroundColor: "var(--status-build-soft)",
                                color: "var(--status-build)",
                              }}
                            >
                              覆盖
                            </span>
                            <span className="shrink-0 font-medium" style={{ color: "var(--accent-text)" }}>
                              {ev.key}
                            </span>
                            <span style={{ color: "var(--text-muted)" }}>=</span>
                            <span className="truncate" style={{ color: "var(--text-primary)" }}>
                              {ev.value}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleCopyValue(`c-${ev.key}`, ev.value)}
                            className="shrink-0 rounded p-0.5 opacity-0 transition-opacity hover:bg-[var(--bg-surface)] group-hover/row:opacity-100"
                            style={{ color: "var(--text-muted)" }}
                            title="复制值"
                          >
                            {copiedKey === `c-${ev.key}` ? (
                              <Check className="h-3 w-3 text-emerald-500" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {activeEnvFile && activeEnvFile.vars.length > 0 ? (
                    <div className="flex flex-col gap-0.5">
                      {activeEnvFile.vars.map((ev, idx) => (
                        <div
                          key={`${activeEnvFile.fileName}-${ev.key}-${idx}`}
                          className="font-mono-code group/row flex items-center justify-between gap-2 rounded px-1.5 py-0.5 text-[11.5px] hover:bg-[var(--bg-surface-hover)]"
                        >
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span
                              className="shrink-0 font-medium"
                              style={{ color: "var(--text-secondary)" }}
                            >
                              {ev.key}
                            </span>
                            <span style={{ color: "var(--text-muted)" }}>=</span>
                            <span
                              className="truncate"
                              style={{ color: "var(--text-primary)" }}
                              title={ev.value}
                            >
                              {ev.value}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleCopyValue(`${ev.key}-${idx}`, ev.value)}
                            className="shrink-0 rounded p-0.5 opacity-0 transition-opacity hover:bg-[var(--bg-surface)] group-hover/row:opacity-100"
                            style={{ color: "var(--text-muted)" }}
                            title="复制值"
                          >
                            {copiedKey === `${ev.key}-${idx}` ? (
                              <Check className="h-3 w-3 text-emerald-500" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    customEnvVars.length === 0 && (
                      <div className="py-2 text-center text-[11.5px]" style={{ color: "var(--text-muted)" }}>
                        该 .env 文件为空
                      </div>
                    )
                  )}
                </div>
              )}
            </div>
          )}
        </section>

        {/* Live Virtualized Console + Interactive Shell */}
        <LogConsole
          key={`${consoleMode}:${consoleMode === "shell" ? project.id : activeTaskKey ?? "empty"}`}
          mode={consoleMode}
          onModeChange={onConsoleModeChange}
          logs={logs}
          task={activeTask}
          shellTask={shellTask}
          commandName={activeCommand?.name}
          projectPath={project.path}
          onClear={onClearLogs}
          onSendStdin={onSendStdin}
          onRunShellCommand={onRunShellCommand}
          onStopShell={onStopShell}
        />
        </>
        )}
      </div>
    </main>
  );
};
