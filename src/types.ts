export type CommandKind = "run" | "build";

export interface EnvVar {
  key: string;
  value: string;
}

export interface EnvFileEntry {
  fileName: string;
  fullPath: string;
  matched: boolean;
  vars: EnvVar[];
}

export interface ProjectCommand {
  id: string;
  name: string;
  kind: CommandKind;
  command: string;
  cwd?: string | null;
  env: EnvVar[];
  port?: number | null;
  description?: string | null;
}

export interface ProjectCategory {
  id: string;
  name: string;
  collapsed: boolean;
}

export interface ProjectOrderItem {
  id: string;
  categoryId?: string | null;
}

export interface Project {
  id: string;
  name: string;
  path: string;
  categoryId?: string | null;
  parentId?: string | null;
  techStack: string[];
  packageManager?: string | null;
  commands: ProjectCommand[];
  notes?: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface AiConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  timeoutSecs: number;
}

export interface AppStore {
  version: number;
  categories: ProjectCategory[];
  projects: Project[];
  aiConfig: AiConfig;
  theme: "dark" | "light";
}

export type ProcessStatus = "running" | "stopping" | "exited" | "failed";

export interface RunningTaskInfo {
  taskKey: string;
  projectId: string;
  commandId: string;
  commandName: string;
  kind: CommandKind;
  pid?: number | null;
  status: ProcessStatus;
  startedAt: number;
  endedAt?: number | null;
  exitCode?: number | null;
  detectedPorts: number[];
  expectedPort?: number | null;
}

export interface LogLine {
  seq: number;
  ts: number;
  stream: "stdout" | "stderr" | "system";
  text: string;
}

export interface LogBatchEvent {
  taskKey: string;
  projectId: string;
  commandId: string;
  lines: LogLine[];
}

export interface AiSubprojectCandidate {
  name: string;
  path: string;
  techStack: string[];
  packageManager?: string | null;
  notes?: string | null;
  commands: ProjectCommand[];
}

export interface AiScanResult {
  name?: string | null;
  techStack: string[];
  packageManager?: string | null;
  notes?: string | null;
  commands: ProjectCommand[];
  subprojects?: AiSubprojectCandidate[];
}

export interface AppStateSnapshot {
  store: AppStore;
  tasks: RunningTaskInfo[];
}

export interface GitBranch {
  name: string;
  isCurrent: boolean;
  isRemote: boolean;
  lastCommitDate: string;
  upstream?: string | null;
}

export interface GitFileChange {
  path: string;
  indexStatus: string;
  worktreeStatus: string;
  staged: boolean;
  unstaged: boolean;
  untracked: boolean;
}

export interface GitCommit {
  hash: string;
  shortHash: string;
  parents: string[];
  subject: string;
  author: string;
  relativeDate: string;
  refs: string[];
}

export interface GitOverview {
  isRepo: boolean;
  currentBranch: string;
  detached: boolean;
  ahead: number;
  behind: number;
  localBranches: GitBranch[];
  remoteBranches: GitBranch[];
  changes: GitFileChange[];
  commits: GitCommit[];
  lastCommitMessage?: string | null;
}

export function makeTaskKey(projectId: string, commandId: string): string {
  return `${projectId}:${commandId}`;
}
