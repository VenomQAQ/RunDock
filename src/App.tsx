import React, { useCallback, useEffect, useRef, useState } from "react";
import { FolderPlus, Sparkles, Terminal, AlertTriangle } from "lucide-react";
import { api } from "./api";
import {
  makeTaskKey,
  type AiConfig,
  type AiScanResult,
  type AiSubprojectCandidate,
  type CommandKind,
  type LogLine,
  type Project,
  type ProjectCategory,
  type ProjectCommand,
  type RunningTaskInfo,
} from "./types";
import { Sidebar } from "./components/Sidebar";
import { ProjectWorkspace } from "./components/ProjectWorkspace";
import type { ConsoleMode } from "./components/LogConsole";
import { CommandEditorModal } from "./components/CommandEditorModal";
import { AiSettingsModal } from "./components/AiSettingsModal";
import { AiScanPreviewModal } from "./components/AiScanPreviewModal";
import { ProjectInfoModal } from "./components/ProjectInfoModal";
import { HelpModal } from "./components/HelpModal";
import { SubprojectModal } from "./components/SubprojectModal";
import {
  normalizeSlashes,
  pathsEqual,
  platformName,
  stripTrailingSlashes,
} from "./utils/platform";

const MAX_CLIENT_LOG_LINES = 5000;

interface ToastState {
  id: number;
  kind: "info" | "success" | "error";
  message: string;
}

export const App: React.FC = () => {
  const [categories, setCategories] = useState<ProjectCategory[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [aiConfig, setAiConfig] = useState<AiConfig>({
    baseUrl: "https://api.openai.com/v1",
    apiKey: "",
    model: "gpt-4o-mini",
    timeoutSecs: 60,
  });
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [tasks, setTasks] = useState<Record<string, RunningTaskInfo>>({});

  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [selectedCommandMap, setSelectedCommandMap] = useState<Record<string, string>>({});
  const [consoleMode, setConsoleMode] = useState<ConsoleMode>("task");
  const [logs, setLogs] = useState<LogLine[]>([]);

  const [searchQuery, setSearchQuery] = useState("");
  const [filterMode, setFilterMode] = useState<"all" | "running">("all");

  const [showAiSettings, setShowAiSettings] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [subprojectParentId, setSubprojectParentId] = useState<string | null>(null);
  const [confirmDeleteProject, setConfirmDeleteProject] = useState<Project | null>(null);
  const [editingProjectInfo, setEditingProjectInfo] = useState(false);
  const [editorState, setEditorState] = useState<{
    open: boolean;
    initial: ProjectCommand | null;
    defaultKind: CommandKind;
  }>({ open: false, initial: null, defaultKind: "run" });

  const [scanPreview, setScanPreview] = useState<{
    projectId: string;
    projectName: string;
    result: AiScanResult;
    sourceLabel: string;
  } | null>(null);

  const [aiScanning, setAiScanning] = useState(false);
  const [localScanning, setLocalScanning] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const activeTaskKeyRef = useRef<string | null>(null);

  const showToast = useCallback((message: string, kind: "info" | "success" | "error" = "info") => {
    const id = Date.now();
    setToast({ id, kind, message });
    setTimeout(() => {
      setToast((prev) => (prev?.id === id ? null : prev));
    }, 3400);
  }, []);

  const selectedProject = projects.find((p) => p.id === selectedProjectId) ?? null;
  const activeCommandId = selectedProject
    ? selectedCommandMap[selectedProject.id] ?? selectedProject.commands[0]?.id ?? null
    : null;
  const effectiveConsoleCommandId =
    consoleMode === "shell" ? "__shell__" : activeCommandId;
  const activeTaskKey =
    selectedProject && effectiveConsoleCommandId
      ? makeTaskKey(selectedProject.id, effectiveConsoleCommandId)
      : null;

  useEffect(() => {
    activeTaskKeyRef.current = activeTaskKey;
  }, [activeTaskKey]);

  // Apply theme & platform attributes to document
  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    document.documentElement.setAttribute("data-platform", platformName);
  }, [theme]);

  // Initial load & Tauri event subscriptions
  useEffect(() => {
    let unlistenStatus: (() => void) | null = null;
    let unlistenLogs: (() => void) | null = null;

    api
      .getAppState()
      .then((snapshot) => {
        setCategories(snapshot.store.categories ?? []);
        setProjects(snapshot.store.projects);
        setAiConfig(snapshot.store.aiConfig);
        setTheme(snapshot.store.theme === "light" ? "light" : "dark");
        if (snapshot.store.projects.length > 0) {
          setSelectedProjectId(snapshot.store.projects[0].id);
        }
        const taskMap: Record<string, RunningTaskInfo> = {};
        for (const t of snapshot.tasks) {
          taskMap[t.taskKey] = t;
        }
        setTasks(taskMap);
      })
      .catch((err) => {
        showToast(`加载本地状态失败: ${err}`, "error");
      });

    api.onTaskStatus((info) => {
      setTasks((prev) => ({ ...prev, [info.taskKey]: info }));
    }).then((fn) => {
      unlistenStatus = fn;
    });

    api.onTaskLogBatch((batch) => {
      if (batch.taskKey !== activeTaskKeyRef.current) return;
      if (batch.lines.length === 0) return;
      setLogs((prev) => {
        // A batch starting at seq === 1 indicates a fresh task run — replace previous logs cleanly
        if (batch.lines[0].seq === 1) {
          return batch.lines;
        }
        // Deduplicate against already-loaded seqs (e.g., if getTaskLogs raced with live batches)
        const lastSeq = prev.length > 0 ? prev[prev.length - 1].seq : 0;
        const fresh = batch.lines.filter((l) => l.seq > lastSeq);
        if (fresh.length === 0) return prev;
        const merged = prev.concat(fresh);
        if (merged.length > MAX_CLIENT_LOG_LINES) {
          return merged.slice(merged.length - MAX_CLIENT_LOG_LINES);
        }
        return merged;
      });
    }).then((fn) => {
      unlistenLogs = fn;
    });

    return () => {
      unlistenStatus?.();
      unlistenLogs?.();
    };
  }, [showToast]);

  // Fetch buffered logs whenever active project/command/consoleMode changes
  useEffect(() => {
    if (!selectedProject || !effectiveConsoleCommandId) {
      setLogs([]);
      return;
    }
    let cancelled = false;
    api
      .getTaskLogs(selectedProject.id, effectiveConsoleCommandId)
      .then((lines) => {
        if (!cancelled) setLogs(lines);
      })
      .catch(() => {
        if (!cancelled) setLogs([]);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedProject?.id, effectiveConsoleCommandId]);

  // Import Projects (multi-folder, optionally into a specific category)
  const handleImportProjects = useCallback(
    async (categoryId?: string | null) => {
      try {
        const paths = await api.selectProjectFolders();
        if (paths.length === 0) return;
        const added = await api.importProjects(paths, categoryId ?? null);
        if (added.length === 0) {
          showToast("所选项目已存在于列表中", "info");
          return;
        }
        setProjects((prev) => [...prev, ...added]);
        setSelectedProjectId(added[0].id);
        showToast(`成功导入 ${added.length} 个项目`, "success");
      } catch (err) {
        showToast(`导入失败: ${err}`, "error");
      }
    },
    [showToast]
  );

  const handleUpdateLayout = useCallback(
    async (nextCategories: ProjectCategory[], nextProjects: Project[]) => {
      setCategories(nextCategories);
      setProjects(nextProjects);
      try {
        await api.saveCategoriesAndOrder(
          nextCategories,
          nextProjects.map((p) => ({ id: p.id, categoryId: p.categoryId ?? null }))
        );
      } catch (err) {
        showToast(`保存排序与分类失败: ${err}`, "error");
      }
    },
    [showToast]
  );

  // Keyboard shortcuts (Cmd+K search, Cmd+I import)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "i") {
        e.preventDefault();
        handleImportProjects();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleImportProjects]);

  const handleToggleTheme = async () => {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    try {
      await api.setTheme(next);
    } catch {
      // ignore
    }
  };

  const handleSaveProject = async (updated: Project) => {
    try {
      const saved = await api.updateProject(updated);
      setProjects((prev) => prev.map((p) => (p.id === saved.id ? saved : p)));
    } catch (err) {
      showToast(`保存项目失败: ${err}`, "error");
    }
  };

  const handleDeleteProject = () => {
    if (!selectedProject) return;
    setConfirmDeleteProject(selectedProject);
  };

  const handleConfirmDeleteProject = async () => {
    const target = confirmDeleteProject;
    if (!target) return;
    const id = target.id;
    const name = target.name;
    const parentId = target.parentId ?? null;
    setConfirmDeleteProject(null);
    try {
      await api.deleteProject(id);
      setProjects((prev) => {
        const next = prev.filter((p) => p.id !== id && p.parentId !== id);
        if (parentId && next.some((p) => p.id === parentId)) {
          setSelectedProjectId(parentId);
        } else {
          setSelectedProjectId(next[0]?.id ?? null);
        }
        return next;
      });
      showToast(`已移除「${name}」`, "info");
    } catch (err) {
      showToast(`移除失败: ${err}`, "error");
    }
  };

  const handleCreateSubproject = async (parentId: string, name: string, path: string) => {
    const created = await api.createSubproject(parentId, name, path);
    setProjects((prev) => [...prev, created]);
    setSubprojectParentId(null);
    setSelectedProjectId(created.id);
    showToast(
      `已创建子模块「${created.name}」（探测到 ${created.commands.length} 条命令）`,
      "success"
    );
  };

  const handleStartSubproject = async (subId: string) => {
    const sub = projects.find((p) => p.id === subId);
    if (!sub) return;
    const rememberedId = selectedCommandMap[sub.id];
    const targetCmd =
      sub.commands.find((c) => c.id === rememberedId) ??
      sub.commands.find((c) => c.kind === "run") ??
      sub.commands[0];
    if (!targetCmd) {
      showToast(`子模块「${sub.name}」暂无可执行命令，请先配置`, "info");
      return;
    }
    try {
      const info = await api.startCommand(sub.id, targetCmd.id);
      setTasks((prev) => ({ ...prev, [info.taskKey]: info }));
    } catch (err) {
      showToast(`启动「${sub.name}」失败: ${err}`, "error");
    }
  };

  const handleStopSubproject = async (subId: string) => {
    const running = Object.values(tasks).filter(
      (t) => t.projectId === subId && (t.status === "running" || t.status === "stopping")
    );
    await Promise.all(running.map((t) => api.stopCommand(t.projectId, t.commandId).catch(() => {})));
  };

  const handleStartAllSubprojects = async (parentId: string) => {
    const subs = projects.filter((p) => p.parentId === parentId);
    let started = 0;
    for (const sub of subs) {
      const alreadyRunning = Object.values(tasks).some(
        (t) => t.projectId === sub.id && (t.status === "running" || t.status === "stopping")
      );
      if (alreadyRunning) continue;
      const rememberedId = selectedCommandMap[sub.id];
      const targetCmd =
        sub.commands.find((c) => c.id === rememberedId) ??
        sub.commands.find((c) => c.kind === "run") ??
        sub.commands[0];
      if (!targetCmd) continue;
      try {
        const info = await api.startCommand(sub.id, targetCmd.id);
        setTasks((prev) => ({ ...prev, [info.taskKey]: info }));
        started++;
      } catch (err) {
        showToast(`启动「${sub.name}」失败: ${err}`, "error");
      }
    }
    if (started > 0) {
      showToast(`已启动 ${started} 个子模块服务`, "success");
    }
  };

  const handleStopAllSubprojects = async (parentId: string) => {
    const subIds = new Set(projects.filter((p) => p.parentId === parentId).map((p) => p.id));
    const running = Object.values(tasks).filter(
      (t) => subIds.has(t.projectId) && (t.status === "running" || t.status === "stopping")
    );
    await Promise.all(running.map((t) => api.stopCommand(t.projectId, t.commandId).catch(() => {})));
    if (running.length > 0) {
      showToast(`已停止 ${running.length} 个子模块服务`, "info");
    }
  };

  const handleSaveCommand = async (cmd: ProjectCommand) => {
    if (!selectedProject) return;
    const exists = selectedProject.commands.some((c) => c.id === cmd.id);
    const nextCommands = exists
      ? selectedProject.commands.map((c) => (c.id === cmd.id ? cmd : c))
      : [...selectedProject.commands, cmd];
    await handleSaveProject({ ...selectedProject, commands: nextCommands });
    setSelectedCommandMap((prev) => ({ ...prev, [selectedProject.id]: cmd.id }));
    setEditorState({ open: false, initial: null, defaultKind: "run" });
    showToast(exists ? "命令已更新" : "命令已添加", "success");
  };

  const handleDeleteCommand = async (cmdId: string) => {
    if (!selectedProject) return;
    const key = makeTaskKey(selectedProject.id, cmdId);
    if (tasks[key]?.status === "running") {
      await api.stopCommand(selectedProject.id, cmdId);
    }
    const nextCommands = selectedProject.commands.filter((c) => c.id !== cmdId);
    await handleSaveProject({ ...selectedProject, commands: nextCommands });
    showToast("命令已删除", "info");
  };

  const handleStartCommand = async (cmdId: string) => {
    if (!selectedProject) return;
    setConsoleMode("task");
    setSelectedCommandMap((prev) => ({ ...prev, [selectedProject.id]: cmdId }));
    setLogs([]);
    try {
      const info = await api.startCommand(selectedProject.id, cmdId);
      setTasks((prev) => ({ ...prev, [info.taskKey]: info }));
    } catch (err) {
      showToast(`启动失败: ${err}`, "error");
    }
  };

  const handleStopCommand = async (cmdId: string) => {
    if (!selectedProject) return;
    try {
      await api.stopCommand(selectedProject.id, cmdId);
    } catch (err) {
      showToast(`停止失败: ${err}`, "error");
    }
  };

  const handleRestartCommand = async (cmdId: string) => {
    if (!selectedProject) return;
    setLogs([]);
    try {
      const info = await api.restartCommand(selectedProject.id, cmdId);
      setTasks((prev) => ({ ...prev, [info.taskKey]: info }));
    } catch (err) {
      showToast(`重启失败: ${err}`, "error");
    }
  };

  const handleStopAll = async () => {
    try {
      await api.stopAllCommands();
      showToast("已停止所有运行中的项目", "info");
    } catch (err) {
      showToast(`停止失败: ${err}`, "error");
    }
  };

  const handleLocalRescan = async () => {
    if (!selectedProject) return;
    setLocalScanning(true);
    try {
      const result = await api.rescanProjectLocal(selectedProject.id);
      setScanPreview({
        projectId: selectedProject.id,
        projectName: selectedProject.name,
        result,
        sourceLabel: "本地探测",
      });
    } catch (err) {
      showToast(`本地探测失败: ${err}`, "error");
    } finally {
      setLocalScanning(false);
    }
  };

  const handleAiScan = async () => {
    if (!selectedProject) return;
    if (!aiConfig.baseUrl.trim() || !aiConfig.model.trim()) {
      showToast("请先配置 AI 接口信息", "info");
      setShowAiSettings(true);
      return;
    }
    setAiScanning(true);
    try {
      const result = await api.scanProjectAi(selectedProject.id);
      setScanPreview({
        projectId: selectedProject.id,
        projectName: selectedProject.name,
        result,
        sourceLabel: "AI 深度扫描",
      });
    } catch (err) {
      showToast(`AI 扫描失败: ${err}`, "error");
    } finally {
      setAiScanning(false);
    }
  };

  const handleApplyScanResult = async (
    mode: "merge" | "replace",
    selectedCommands: ProjectCommand[],
    selectedSubprojects: AiSubprojectCandidate[],
    result: AiScanResult
  ) => {
    if (!scanPreview) return;
    const target = projects.find((p) => p.id === scanPreview.projectId);
    if (!target) return;

    let nextCommands: ProjectCommand[];
    if (mode === "replace") {
      nextCommands = selectedCommands;
    } else {
      const existingCmdSet = new Set(
        target.commands.map((c) => `${c.kind}:${c.command.trim()}:${c.cwd ?? ""}`)
      );
      const uniqueNew = selectedCommands.filter(
        (c) => !existingCmdSet.has(`${c.kind}:${c.command.trim()}:${c.cwd ?? ""}`)
      );
      nextCommands = [...target.commands, ...uniqueNew];
    }

    const mergedStack = Array.from(new Set([...target.techStack, ...result.techStack]));
    await handleSaveProject({
      ...target,
      name: target.name || result.name || target.name,
      techStack: mergedStack.length > 0 ? mergedStack : result.techStack,
      packageManager: result.packageManager ?? target.packageManager,
      notes: result.notes ?? target.notes,
      commands: nextCommands,
    });

    // Auto-create or update detected subprojects for top-level projects
    let subCreatedOrUpdated = 0;
    if (!target.parentId && selectedSubprojects.length > 0) {
      const normalizedParent = stripTrailingSlashes(normalizeSlashes(target.path));
      const existingSubs = projects.filter((p) => p.parentId === target.id);

      for (const cand of selectedSubprojects) {
        const rel = stripTrailingSlashes(normalizeSlashes(cand.path).replace(/^\.\/+/, ""));
        const expectedFullPath = `${normalizedParent}/${rel}`;
        const existing = existingSubs.find((s) => pathsEqual(s.path, expectedFullPath));

        try {
          if (existing) {
            let subCmds: ProjectCommand[];
            if (mode === "replace") {
              subCmds = cand.commands;
            } else {
              const set = new Set(
                existing.commands.map((c) => `${c.kind}:${c.command.trim()}:${c.cwd ?? ""}`)
              );
              const fresh = cand.commands.filter(
                (c) => !set.has(`${c.kind}:${c.command.trim()}:${c.cwd ?? ""}`)
              );
              subCmds = [...existing.commands, ...fresh];
            }
            const updatedSub: Project = {
              ...existing,
              name: existing.name || cand.name,
              techStack: Array.from(new Set([...existing.techStack, ...cand.techStack])),
              packageManager: cand.packageManager ?? existing.packageManager,
              notes: cand.notes ?? existing.notes,
              commands: subCmds,
            };
            const saved = await api.updateProject(updatedSub);
            setProjects((prev) => prev.map((p) => (p.id === saved.id ? saved : p)));
            subCreatedOrUpdated++;
          } else {
            const created = await api.createSubproject(target.id, cand.name, rel);
            const enriched: Project = {
              ...created,
              techStack: Array.from(new Set([...created.techStack, ...cand.techStack])),
              packageManager: cand.packageManager ?? created.packageManager,
              notes: cand.notes ?? created.notes,
              commands: cand.commands.length > 0 ? cand.commands : created.commands,
            };
            const saved = await api.updateProject(enriched);
            setProjects((prev) => [...prev, saved]);
            subCreatedOrUpdated++;
          }
        } catch {
          // Skip invalid subdirectory silently
        }
      }
    }

    setScanPreview(null);
    if (subCreatedOrUpdated > 0) {
      showToast(`已应用配置，并自动配置了 ${subCreatedOrUpdated} 个子模块`, "success");
    } else {
      showToast("项目运行配置已更新", "success");
    }
  };

  return (
    <div className="flex h-screen w-screen overflow-hidden">
      <Sidebar
        categories={categories}
        projects={projects}
        selectedProjectId={selectedProjectId}
        tasks={tasks}
        searchQuery={searchQuery}
        filterMode={filterMode}
        theme={theme}
        searchInputRef={searchInputRef}
        onSearchChange={setSearchQuery}
        onFilterModeChange={setFilterMode}
        onSelectProject={setSelectedProjectId}
        onImportProjects={handleImportProjects}
        onUpdateLayout={handleUpdateLayout}
        onAddSubproject={(parentId) => setSubprojectParentId(parentId)}
        onOpenAiSettings={() => setShowAiSettings(true)}
        onOpenHelp={() => setShowHelp(true)}
        onToggleTheme={handleToggleTheme}
        onStopAll={handleStopAll}
      />

      {selectedProject ? (
        <ProjectWorkspace
          project={selectedProject}
          parentProject={
            selectedProject.parentId
              ? projects.find((p) => p.id === selectedProject.parentId) ?? null
              : null
          }
          subProjects={projects.filter((p) => p.parentId === selectedProject.id)}
          selectedCommandMap={selectedCommandMap}
          selectedCommandId={activeCommandId}
          consoleMode={consoleMode}
          onConsoleModeChange={setConsoleMode}
          tasks={tasks}
          logs={logs}
          aiScanning={aiScanning}
          localScanning={localScanning}
          onSelectProject={setSelectedProjectId}
          onAddSubproject={() => setSubprojectParentId(selectedProject.id)}
          onStartSubproject={handleStartSubproject}
          onStopSubproject={handleStopSubproject}
          onStartAllSubprojects={() => handleStartAllSubprojects(selectedProject.id)}
          onStopAllSubprojects={() => handleStopAllSubprojects(selectedProject.id)}
          onSelectCommand={(cmdId) => {
            setConsoleMode("task");
            setSelectedCommandMap((prev) => ({ ...prev, [selectedProject.id]: cmdId }));
          }}
          onStartCommand={handleStartCommand}
          onStopCommand={handleStopCommand}
          onRestartCommand={handleRestartCommand}
          onAddCommand={(kind) =>
            setEditorState({ open: true, initial: null, defaultKind: kind })
          }
          onEditCommand={(cmd) =>
            setEditorState({ open: true, initial: cmd, defaultKind: cmd.kind })
          }
          onDeleteCommand={handleDeleteCommand}
          onAiScan={handleAiScan}
          onLocalRescan={handleLocalRescan}
          onEditProjectInfo={() => setEditingProjectInfo(true)}
          onDeleteProject={handleDeleteProject}
          onOpenFinder={() => api.openInFinder(selectedProject.path)}
          onOpenTerminal={() => api.openInTerminal(selectedProject.path)}
          onOpenPort={(port) => api.openUrl(`http://localhost:${port}`)}
          onClearLogs={() => {
            if (effectiveConsoleCommandId) {
              api.clearTaskLogs(selectedProject.id, effectiveConsoleCommandId);
              setLogs([]);
            }
          }}
          onSendStdin={async (input) => {
            if (!effectiveConsoleCommandId) return;
            try {
              await api.writeProcessStdin(selectedProject.id, effectiveConsoleCommandId, input);
            } catch (err) {
              showToast(`输入失败: ${err}`, "error");
            }
          }}
          onRunShellCommand={async (cmd) => {
            try {
              const info = await api.runProjectShell(
                selectedProject.id,
                selectedProject.path,
                cmd
              );
              setTasks((prev) => ({ ...prev, [info.taskKey]: info }));
            } catch (err) {
              showToast(`执行失败: ${err}`, "error");
            }
          }}
          onStopShell={async () => {
            try {
              await api.stopCommand(selectedProject.id, "__shell__");
            } catch (err) {
              showToast(`中断失败: ${err}`, "error");
            }
          }}
          onNotify={showToast}
        />
      ) : (
        <main
          data-tauri-drag-region
          className="surface-canvas flex flex-1 flex-col items-center justify-center p-8 text-center"
        >
          <div
            className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border"
            style={{
              backgroundColor: "var(--bg-surface)",
              borderColor: "var(--border-subtle)",
              color: "var(--accent)",
              boxShadow: "var(--shadow-card)",
            }}
          >
            <Terminal className="h-6 w-6" />
          </div>
          <h2
            className="text-[18px] font-semibold tracking-tight"
            style={{ color: "var(--text-primary)" }}
          >
            集中管理你的所有本地项目
          </h2>
          <p
            className="mt-2 max-w-[400px] text-[13px] leading-relaxed"
            style={{ color: "var(--text-secondary)" }}
          >
            一次批量导入 20+ 项目仅存轻量元数据，零常驻内存负担。自动识别启动/打包命令与端口，退出软件自动清理全部子进程。
          </p>
          <div className="mt-6 flex items-center gap-2.5">
            <button
              onClick={() => handleImportProjects(null)}
              className="btn-primary flex h-9 items-center gap-2 rounded-lg px-4 text-[13px] font-medium"
            >
              <FolderPlus className="h-4 w-4" />
              批量导入项目文件夹
            </button>
            <button
              onClick={() => setShowAiSettings(true)}
              className="flex h-9 items-center gap-2 rounded-lg border px-4 text-[13px] font-medium transition-colors hover:bg-[var(--bg-surface-hover)]"
              style={{
                backgroundColor: "var(--bg-surface)",
                borderColor: "var(--border-subtle)",
                color: "var(--text-primary)",
                boxShadow: "var(--shadow-card)",
              }}
            >
              <Sparkles className="h-4 w-4" style={{ color: "var(--accent)" }} />
              配置 AI 扫描
            </button>
          </div>
        </main>
      )}

      {/* Modals */}
      {editorState.open && (
        <CommandEditorModal
          initial={editorState.initial}
          defaultKind={editorState.defaultKind}
          onSave={handleSaveCommand}
          onClose={() => setEditorState({ open: false, initial: null, defaultKind: "run" })}
        />
      )}

      {showAiSettings && (
        <AiSettingsModal
          config={aiConfig}
          onSave={async (cfg) => {
            const saved = await api.saveAiConfig(cfg);
            setAiConfig(saved);
            showToast("AI 配置已保存", "success");
          }}
          onClose={() => setShowAiSettings(false)}
        />
      )}

      {scanPreview && (
        <AiScanPreviewModal
          projectName={scanPreview.projectName}
          allowSubprojects={!projects.find((p) => p.id === scanPreview.projectId)?.parentId}
          result={scanPreview.result}
          sourceLabel={scanPreview.sourceLabel}
          onApply={handleApplyScanResult}
          onClose={() => setScanPreview(null)}
        />
      )}

      {editingProjectInfo && selectedProject && (
        <ProjectInfoModal
          project={selectedProject}
          onSave={async (name, notes) => {
            await handleSaveProject({ ...selectedProject, name, notes });
            setEditingProjectInfo(false);
            showToast("项目信息已更新", "success");
          }}
          onClose={() => setEditingProjectInfo(false)}
        />
      )}

      {showHelp && <HelpModal onClose={() => setShowHelp(false)} />}

      {subprojectParentId &&
        (() => {
          const parent = projects.find((p) => p.id === subprojectParentId);
          if (!parent) return null;
          return (
            <SubprojectModal
              parentProject={parent}
              onCreate={(name, path) => handleCreateSubproject(parent.id, name, path)}
              onClose={() => setSubprojectParentId(null)}
            />
          );
        })()}

      {confirmDeleteProject && (() => {
        const childCount = projects.filter((p) => p.parentId === confirmDeleteProject.id).length;
        return (
          <div
            className="glass-backdrop fixed inset-0 z-50 flex items-center justify-center p-4"
            onClick={() => setConfirmDeleteProject(null)}
          >
            <div
              className="glass-modal w-full max-w-[400px] rounded-2xl border p-5"
              style={{
                borderColor: "var(--border-glass)",
                boxShadow: "var(--shadow-modal)",
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start gap-3">
                <div
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
                  style={{
                    backgroundColor: "var(--status-danger-soft)",
                    color: "var(--status-danger)",
                  }}
                >
                  <AlertTriangle className="h-4.5 w-4.5" />
                </div>
                <div className="min-w-0 flex-1">
                  <h3
                    className="text-[14.5px] font-semibold"
                    style={{ color: "var(--text-primary)" }}
                  >
                    确认移除「{confirmDeleteProject.name}」？
                  </h3>
                  <p
                    className="mt-1.5 text-[12.5px] leading-relaxed"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    仅从 RunDock 列表中移除配置，不会删除本地磁盘文件。
                    {childCount > 0 && (
                      <span className="mt-1 block" style={{ color: "var(--status-danger)" }}>
                        同时会停止并移除其下的 {childCount} 个子模块配置。
                      </span>
                    )}
                  </p>
                </div>
              </div>
              <div className="mt-5 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmDeleteProject(null)}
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
                  type="button"
                  onClick={handleConfirmDeleteProject}
                  className="h-8 rounded-lg px-3.5 text-[12px] font-medium text-white transition-opacity hover:opacity-90"
                  style={{ backgroundColor: "var(--status-danger)" }}
                >
                  确认移除
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Subtle Bottom-Right Toast */}
      {toast && (
        <div
          className="glass-popover fixed bottom-4 right-4 z-50 max-w-[460px] rounded-xl border px-3.5 py-2 text-[12.5px] font-medium leading-relaxed shadow-lg break-words"
          style={{
            borderColor:
              toast.kind === "error"
                ? "var(--status-danger)"
                : toast.kind === "success"
                  ? "var(--status-running)"
                  : "var(--border-strong)",
            color:
              toast.kind === "error"
                ? "var(--status-danger)"
                : toast.kind === "success"
                  ? "var(--status-running)"
                  : "var(--text-primary)",
          }}
        >
          {toast.message}
        </div>
      )}
    </div>
  );
};
