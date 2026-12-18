import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import type {
  AiConfig,
  AiScanResult,
  AppStateSnapshot,
  EnvFileEntry,
  GitOverview,
  LogBatchEvent,
  LogLine,
  Project,
  ProjectCategory,
  ProjectOrderItem,
  RunningTaskInfo,
} from "./types";

export const api = {
  getAppState: () => invoke<AppStateSnapshot>("get_app_state"),

  selectProjectFolders: async (): Promise<string[]> => {
    const selected = await open({
      directory: true,
      multiple: true,
      title: "选择要导入的项目文件夹（可多选）",
    });
    if (!selected) return [];
    return Array.isArray(selected) ? selected : [selected];
  },

  importProjects: (paths: string[], categoryId?: string | null) =>
    invoke<Project[]>("import_projects", { paths, categoryId: categoryId ?? null }),

  selectSubprojectFolder: async (defaultPath?: string): Promise<string | null> => {
    const selected = await open({
      directory: true,
      multiple: false,
      defaultPath,
      title: "选择子模块所在目录",
    });
    if (!selected) return null;
    return Array.isArray(selected) ? selected[0] ?? null : selected;
  },

  createSubproject: (parentId: string, name: string, path: string) =>
    invoke<Project>("create_subproject", { parentId, name, path }),

  saveCategoriesAndOrder: (
    categories: ProjectCategory[],
    projectOrders: ProjectOrderItem[]
  ) => invoke<void>("save_categories_and_order", { categories, projectOrders }),

  updateProject: (project: Project) =>
    invoke<Project>("update_project", { project }),

  deleteProject: (projectId: string) =>
    invoke<void>("delete_project", { projectId }),

  rescanProjectLocal: (projectId: string) =>
    invoke<AiScanResult>("rescan_project_local", { projectId }),

  scanProjectAi: (projectId: string) =>
    invoke<AiScanResult>("scan_project_ai", { projectId }),

  saveAiConfig: (config: AiConfig) =>
    invoke<AiConfig>("save_ai_config", { config }),

  testAiConfig: (config: AiConfig) =>
    invoke<string>("test_ai_config", { config }),

  fetchAiModels: (config: AiConfig) =>
    invoke<string[]>("fetch_ai_models", { config }),

  setTheme: (theme: "dark" | "light") =>
    invoke<string>("set_theme", { theme }),

  startCommand: (projectId: string, commandId: string) =>
    invoke<RunningTaskInfo>("start_command", { projectId, commandId }),

  stopCommand: (projectId: string, commandId: string) =>
    invoke<void>("stop_command", { projectId, commandId }),

  restartCommand: (projectId: string, commandId: string) =>
    invoke<RunningTaskInfo>("restart_command", { projectId, commandId }),

  stopAllCommands: () => invoke<void>("stop_all_commands"),

  getRunningTasks: () => invoke<RunningTaskInfo[]>("get_running_tasks"),

  getTaskLogs: (projectId: string, commandId: string) =>
    invoke<LogLine[]>("get_task_logs", { projectId, commandId }),

  clearTaskLogs: (projectId: string, commandId: string) =>
    invoke<void>("clear_task_logs", { projectId, commandId }),

  writeProcessStdin: (projectId: string, commandId: string, input: string) =>
    invoke<void>("write_process_stdin", { projectId, commandId, input }),

  runProjectShell: (projectId: string, workDir: string, command: string) =>
    invoke<RunningTaskInfo>("run_project_shell", { projectId, workDir, command }),

  gitGetOverview: (path: string) => invoke<GitOverview>("git_get_overview", { path }),

  gitCheckout: (path: string, branch: string, isRemote: boolean) =>
    invoke<string>("git_checkout", { path, branch, isRemote }),

  gitCreateBranch: (path: string, name: string) =>
    invoke<string>("git_create_branch", { path, name }),

  gitDeleteBranch: (path: string, name: string, force: boolean) =>
    invoke<string>("git_delete_branch", { path, name, force }),

  gitPull: (path: string) => invoke<string>("git_pull", { path }),

  gitPush: (path: string) => invoke<string>("git_push", { path }),

  gitFetch: (path: string) => invoke<string>("git_fetch", { path }),

  gitStage: (path: string, files: string[]) => invoke<void>("git_stage", { path, files }),

  gitUnstage: (path: string, files: string[]) => invoke<void>("git_unstage", { path, files }),

  gitDiscard: (path: string, filePath: string, untracked: boolean) =>
    invoke<void>("git_discard", { path, filePath, untracked }),

  gitCommit: (path: string, message: string, amend: boolean, pushAfter: boolean) =>
    invoke<string>("git_commit", { path, message, amend, pushAfter }),

  gitDiff: (path: string, filePath: string, staged: boolean) =>
    invoke<string>("git_diff", { path, filePath, staged }),

  gitGenerateCommitMessage: (path: string) =>
    invoke<string>("git_generate_commit_message", { path }),

  checkPorts: (ports: number[]) =>
    invoke<Record<number, boolean>>("check_ports", { ports }),

  openInFinder: (path: string) => invoke<void>("open_in_finder", { path }),

  openInTerminal: (path: string) => invoke<void>("open_in_terminal", { path }),

  openUrl: (url: string) => invoke<void>("open_url", { url }),

  getProjectEnvFiles: (
    projectPath: string,
    cwd: string | null | undefined,
    commandName: string,
    commandStr: string
  ) =>
    invoke<EnvFileEntry[]>("get_project_env_files", {
      projectPath,
      cwd: cwd ?? null,
      commandName,
      commandStr,
    }),

  onTaskStatus: (cb: (info: RunningTaskInfo) => void): Promise<UnlistenFn> =>
    listen<RunningTaskInfo>("task-status", (e) => cb(e.payload)),

  onTaskLogBatch: (cb: (batch: LogBatchEvent) => void): Promise<UnlistenFn> =>
    listen<LogBatchEvent>("task-log-batch", (e) => cb(e.payload)),
};
