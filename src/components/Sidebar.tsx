import React, { useMemo, useRef, useState } from "react";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  closestCenter,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
  defaultDropAnimationSideEffects,
  type DropAnimation,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  FolderPlus,
  Search,
  Settings,
  Sun,
  Moon,
  Square,
  Layers,
  X,
  ChevronRight,
  ChevronDown,
  Plus,
  Pencil,
  Trash2,
  Folder,
  FolderGit2,
  Check,
  HelpCircle,
} from "lucide-react";
import { RunDockLogo } from "./RunDockLogo";
import type { Project, ProjectCategory, RunningTaskInfo } from "../types";
import { formatShortcut, getRelativeSubPath as resolveRelSubPath, isMac } from "../utils/platform";

const UNCATEGORIZED_ID = "__uncategorized__";

interface SidebarProps {
  categories: ProjectCategory[];
  projects: Project[];
  selectedProjectId: string | null;
  tasks: Record<string, RunningTaskInfo>;
  searchQuery: string;
  filterMode: "all" | "running";
  theme: "dark" | "light";
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  onSearchChange: (q: string) => void;
  onFilterModeChange: (mode: "all" | "running") => void;
  onSelectProject: (id: string) => void;
  onImportProjects: (categoryId?: string | null) => void;
  onUpdateLayout: (nextCategories: ProjectCategory[], nextProjects: Project[]) => void;
  onAddSubproject: (parentId: string) => void;
  onOpenAiSettings: () => void;
  onOpenHelp: () => void;
  onToggleTheme: () => void;
  onStopAll: () => void;
}

interface ProjectRunningSummary {
  count: number;
  ports: number[];
  hasBuild: boolean;
  hasRun: boolean;
}

const dropAnimation: DropAnimation = {
  duration: 220,
  easing: "cubic-bezier(0.22, 1, 0.36, 1)",
  sideEffects: defaultDropAnimationSideEffects({
    styles: {
      active: { opacity: "0.35" },
    },
  }),
};

// ============================================================
// Sortable Project Row (supports optional 1-level sub-modules)
// ============================================================
interface SortableProjectRowProps {
  project: Project;
  subProjects: Project[];
  selectedProjectId: string | null;
  getProjectRunningInfo: (id: string) => ProjectRunningSummary;
  isSubCollapsed: boolean;
  onToggleSubCollapse: () => void;
  indented: boolean;
  disabled: boolean;
  onSelectProject: (id: string) => void;
  onAddSubproject: (parentId: string) => void;
}

const SortableProjectRow: React.FC<SortableProjectRowProps> = ({
  project,
  subProjects,
  selectedProjectId,
  getProjectRunningInfo,
  isSubCollapsed,
  onToggleSubCollapse,
  indented,
  disabled,
  onSelectProject,
  onAddSubproject,
}) => {
  const isSelected = project.id === selectedProjectId;
  const info = getProjectRunningInfo(project.id);
  const subRunningCount = subProjects.reduce(
    (sum, sub) => sum + getProjectRunningInfo(sub.id).count,
    0
  );
  const totalRunningCount = info.count + subRunningCount;
  const hasChildren = subProjects.length > 0;

  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: `proj:${project.id}`,
    data: { type: "project", projectId: project.id, categoryId: project.categoryId ?? null },
    disabled,
  });

  const outerStyle: React.CSSProperties = {
    transform: CSS.Translate.toString(transform),
    transition: transition ?? "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)",
    opacity: isDragging ? 0.28 : 1,
  };

  const rowStyle: React.CSSProperties = {
    backgroundColor: isSelected ? "var(--bg-surface-active)" : "transparent",
    borderColor: isSelected ? "var(--border-subtle)" : "transparent",
    boxShadow: isSelected ? "var(--shadow-card)" : "none",
  };

  const getRelativeSubPath = (subPath: string) =>
    resolveRelSubPath(project.path, subPath, 2);

  return (
    <div ref={setNodeRef} style={outerStyle} className="flex flex-col">
      <div
        style={rowStyle}
        {...attributes}
        {...listeners}
        onClick={() => onSelectProject(project.id)}
        className={`group flex w-full cursor-pointer flex-col gap-0.5 rounded-lg border py-1.5 pr-2 text-left transition-colors duration-150 hover:bg-[var(--bg-surface-hover)] ${
          indented ? "pl-3" : "pl-2.5"
        }`}
      >
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex min-w-0 items-center gap-2">
            {hasChildren && !isSubCollapsed ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleSubCollapse();
                }}
                onPointerDown={(e) => e.stopPropagation()}
                className="flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded transition-colors hover:bg-[var(--bg-surface)]"
                style={{ color: "var(--text-secondary)" }}
                title="收起子模块"
              >
                <ChevronDown className="h-3.5 w-3.5" />
              </button>
            ) : totalRunningCount > 0 ? (
              <span
                className="flex h-3.5 w-3.5 shrink-0 items-center justify-center"
                onClick={
                  hasChildren
                    ? (e) => {
                        e.stopPropagation();
                        onToggleSubCollapse();
                      }
                    : undefined
                }
              >
                <span
                  className="h-2 w-2 rounded-full animate-pulse-dot"
                  style={{
                    backgroundColor:
                      info.hasRun || subRunningCount > 0
                        ? "var(--status-running)"
                        : "var(--status-build)",
                  }}
                />
              </span>
            ) : hasChildren ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleSubCollapse();
                }}
                onPointerDown={(e) => e.stopPropagation()}
                className="flex h-3.5 w-3.5 shrink-0 items-center justify-center transition-opacity hover:opacity-80"
                style={{ color: "var(--accent-text)" }}
                title="展开子模块"
              >
                <Folder className="h-3.5 w-3.5" />
              </button>
            ) : (
              <Folder
                className="h-3.5 w-3.5 shrink-0 opacity-55"
                style={{ color: isSelected ? "var(--accent-text)" : "var(--text-secondary)" }}
              />
            )}
            <span
              className="truncate text-[12.5px] font-medium"
              style={{ color: "var(--text-primary)" }}
            >
              {project.name}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {info.ports.length > 0 && (
              <span
                className="font-mono-code shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium"
                style={{
                  backgroundColor: "var(--status-running-soft)",
                  color: "var(--status-running)",
                }}
              >
                :{info.ports[0]}
              </span>
            )}
            {hasChildren && subRunningCount > 0 && isSubCollapsed && (
              <span
                className="tabular-nums shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium"
                style={{
                  backgroundColor: "var(--status-running-soft)",
                  color: "var(--status-running)",
                }}
              >
                {subRunningCount} 运行
              </span>
            )}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onAddSubproject(project.id);
              }}
              onPointerDown={(e) => e.stopPropagation()}
              className="flex h-4 w-4 items-center justify-center rounded opacity-0 transition-opacity hover:bg-[var(--bg-surface)] group-hover:opacity-100"
              style={{ color: "var(--text-muted)" }}
              title="添加子模块（如前端 / 后端）"
            >
              <Plus className="h-3 w-3" />
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 pl-[22px] text-[10.5px]">
          <span
            className="truncate"
            style={{ color: "var(--text-muted)" }}
            title={project.notes || project.path}
          >
            {project.notes
              ? project.notes
              : project.techStack[0]
                ? `${project.techStack[0]}${project.packageManager ? ` · ${project.packageManager}` : ""}`
                : project.path.split("/").slice(-2).join("/")}
          </span>
          {!hasChildren && (
            <span className="tabular-nums shrink-0 opacity-80" style={{ color: "var(--text-muted)" }}>
              {project.commands.length} 命令
            </span>
          )}
        </div>
      </div>

      {/* Collapsed sub-modules indicator (clean standalone indented line like reference image) */}
      {hasChildren && isSubCollapsed && (
        <div className={`${indented ? "pl-[34px]" : "pl-[30px]"} pt-0.5 pb-1`}>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleSubCollapse();
            }}
            onPointerDown={(e) => e.stopPropagation()}
            className="tabular-nums text-[11px] transition-colors hover:text-[var(--accent-text)]"
            style={{ color: "var(--text-muted)" }}
            title="点击展开子模块"
          >
            {subProjects.length} 个子模块
          </button>
        </div>
      )}

      {/* Nested Sub-modules (cleanly aligned under parent title with subtle tree guide) */}
      {hasChildren && !isSubCollapsed && (
        <div
          className={`mt-0.5 flex flex-col gap-0.5 border-l pl-2 ${
            indented ? "ml-[18px]" : "ml-[16px]"
          }`}
          style={{ borderColor: "var(--border-subtle)" }}
        >
          {subProjects.map((sub) => {
            const subSelected = sub.id === selectedProjectId;
            const subInfo = getProjectRunningInfo(sub.id);
            const relPath = getRelativeSubPath(sub.path);
            return (
              <div
                key={sub.id}
                onClick={() => onSelectProject(sub.id)}
                style={{
                  backgroundColor: subSelected ? "var(--bg-surface-active)" : "transparent",
                  borderColor: subSelected ? "var(--border-subtle)" : "transparent",
                  boxShadow: subSelected ? "var(--shadow-card)" : "none",
                }}
                className="flex w-full cursor-pointer flex-col gap-0.5 rounded-lg border px-2 py-1 text-left transition-colors duration-150 hover:bg-[var(--bg-surface-hover)]"
              >
                <div className="flex items-center justify-between gap-1.5">
                  <div className="flex min-w-0 items-center gap-1.5">
                    {subInfo.count > 0 ? (
                      <span
                        className="h-1.5 w-1.5 shrink-0 rounded-full animate-pulse-dot"
                        style={{
                          backgroundColor: subInfo.hasRun
                            ? "var(--status-running)"
                            : "var(--status-build)",
                        }}
                      />
                    ) : (
                      <Layers
                        className="h-3 w-3 shrink-0 opacity-60"
                        style={{
                          color: subSelected ? "var(--accent-text)" : "var(--text-muted)",
                        }}
                      />
                    )}
                    <span
                      className="truncate text-[12px] font-medium"
                      style={{ color: "var(--text-primary)" }}
                    >
                      {sub.name}
                    </span>
                  </div>
                  {subInfo.ports.length > 0 && (
                    <span
                      className="font-mono-code shrink-0 rounded px-1 py-0.5 text-[9.5px] font-medium"
                      style={{
                        backgroundColor: "var(--status-running-soft)",
                        color: "var(--status-running)",
                      }}
                    >
                      :{subInfo.ports[0]}
                    </span>
                  )}
                </div>
                <div className="flex items-center justify-between gap-2 pl-[18px] text-[10px]">
                  <span
                    className="font-mono-code truncate"
                    style={{ color: "var(--text-muted)" }}
                    title={sub.path}
                  >
                    {relPath}
                  </span>
                  <span
                    className="tabular-nums shrink-0 opacity-75"
                    style={{ color: "var(--text-muted)" }}
                  >
                    {sub.commands.length} 命令
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

// ============================================================
// Sortable Category Section
// ============================================================
interface SortableCategorySectionProps {
  category: ProjectCategory;
  projects: Project[];
  childrenByParent: Map<string, Project[]>;
  collapsedParents: Record<string, boolean>;
  onToggleParentCollapse: (parentId: string) => void;
  selectedProjectId: string | null;
  getProjectRunningInfo: (id: string) => ProjectRunningSummary;
  dndDisabled: boolean;
  isDropHighlighted: boolean;
  isUncategorized?: boolean;
  onToggleCollapse: () => void;
  onRename: (newName: string) => void;
  onDelete: () => void;
  onImportInto: () => void;
  onSelectProject: (id: string) => void;
  onAddSubproject: (parentId: string) => void;
}

const SortableCategorySection: React.FC<SortableCategorySectionProps> = ({
  category,
  projects,
  childrenByParent,
  collapsedParents,
  onToggleParentCollapse,
  selectedProjectId,
  getProjectRunningInfo,
  dndDisabled,
  isDropHighlighted,
  isUncategorized = false,
  onToggleCollapse,
  onRename,
  onDelete,
  onImportInto,
  onSelectProject,
  onAddSubproject,
}) => {
  const [editing, setEditing] = useState(false);
  const [draftName, setDraftName] = useState(category.name);

  const sortable = useSortable({
    id: `cat:${category.id}`,
    data: { type: "category", categoryId: isUncategorized ? null : category.id },
    disabled: dndDisabled || isUncategorized,
  });

  const droppable = useDroppable({
    id: `drop:${category.id}`,
    data: { type: "category-drop", categoryId: isUncategorized ? null : category.id },
  });

  const style: React.CSSProperties = isUncategorized
    ? {}
    : {
        transform: CSS.Translate.toString(sortable.transform),
        transition: sortable.transition ?? "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)",
        opacity: sortable.isDragging ? 0.35 : 1,
      };

  const commitRename = () => {
    const trimmed = draftName.trim();
    if (trimmed && trimmed !== category.name) {
      onRename(trimmed);
    } else {
      setDraftName(category.name);
    }
    setEditing(false);
  };

  return (
    <div
      ref={(node) => {
        sortable.setNodeRef(node);
        droppable.setNodeRef(node);
      }}
      style={{
        ...style,
        borderColor: isDropHighlighted ? "var(--border-accent)" : "transparent",
        backgroundColor: isDropHighlighted ? "var(--accent-soft)" : "transparent",
      }}
      className="mb-1.5 rounded-xl border p-0.5 transition-colors duration-150"
    >
      {/* Category Header (like Codex / Linear / Arc tree) */}
      <div
        {...(!isUncategorized && !editing ? sortable.attributes : {})}
        {...(!isUncategorized && !editing ? sortable.listeners : {})}
        className="group/cat flex h-7 items-center justify-between gap-1 rounded-lg px-2 transition-colors hover:bg-[var(--bg-surface-hover)]"
      >
        {editing ? (
          <div className="flex flex-1 items-center gap-1" onClick={(e) => e.stopPropagation()}>
            <input
              autoFocus
              type="text"
              value={draftName}
              onChange={(e) => setDraftName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitRename();
                if (e.key === "Escape") {
                  setDraftName(category.name);
                  setEditing(false);
                }
              }}
              onBlur={commitRename}
              className="h-5 flex-1 rounded border px-1.5 text-[12px] outline-none"
              style={{
                backgroundColor: "var(--bg-input)",
                borderColor: "var(--border-accent)",
                color: "var(--text-primary)",
              }}
            />
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                commitRename();
              }}
              className="rounded p-0.5 text-emerald-500 hover:bg-[var(--bg-surface)]"
            >
              <Check className="h-3 w-3" />
            </button>
          </div>
        ) : (
          <>
            <button
              type="button"
              onClick={onToggleCollapse}
              className="flex min-w-0 flex-1 items-center gap-1 text-left"
            >
              <span
                className="truncate text-[12px] font-medium"
                style={{ color: "var(--text-secondary)" }}
              >
                {category.name}
              </span>
              <ChevronRight
                className={`h-3.5 w-3.5 shrink-0 transition-transform duration-150 ${
                  category.collapsed ? "" : "rotate-90"
                }`}
                style={{ color: "var(--text-muted)" }}
              />
              <span
                className="tabular-nums ml-0.5 text-[10.5px]"
                style={{ color: "var(--text-muted)" }}
              >
                {projects.length}
              </span>
            </button>

            <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover/cat:opacity-100">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onImportInto();
                }}
                className="flex h-5 w-5 items-center justify-center rounded hover:bg-[var(--bg-surface)]"
                style={{ color: "var(--text-secondary)" }}
                title={`导入项目到「${category.name}」`}
              >
                <Plus className="h-3 w-3" />
              </button>
              {!isUncategorized && (
                <>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setDraftName(category.name);
                      setEditing(true);
                    }}
                    className="flex h-5 w-5 items-center justify-center rounded hover:bg-[var(--bg-surface)]"
                    style={{ color: "var(--text-secondary)" }}
                    title="重命名分类"
                  >
                    <Pencil className="h-2.5 w-2.5" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDelete();
                    }}
                    className="flex h-5 w-5 items-center justify-center rounded hover:bg-rose-500/10 hover:text-rose-400"
                    style={{ color: "var(--text-muted)" }}
                    title="删除分类（项目会保留在未分类中）"
                  >
                    <Trash2 className="h-2.5 w-2.5" />
                  </button>
                </>
              )}
            </div>
          </>
        )}
      </div>

      {/* Category Children */}
      {!category.collapsed && (
        <SortableContext
          items={projects.map((p) => `proj:${p.id}`)}
          strategy={verticalListSortingStrategy}
        >
          <div className="mt-0.5 flex flex-col gap-0.5">
            {projects.length === 0 ? (
              <div
                className="mx-2 my-1 rounded-lg border border-dashed py-2 text-center text-[11px]"
                style={{
                  borderColor: "var(--border-subtle)",
                  color: "var(--text-muted)",
                }}
              >
                拖拽项目到此分类
              </div>
            ) : (
              projects.map((project) => (
                <SortableProjectRow
                  key={project.id}
                  project={project}
                  subProjects={childrenByParent.get(project.id) ?? []}
                  selectedProjectId={selectedProjectId}
                  getProjectRunningInfo={getProjectRunningInfo}
                  isSubCollapsed={!!collapsedParents[project.id]}
                  onToggleSubCollapse={() => onToggleParentCollapse(project.id)}
                  indented
                  disabled={dndDisabled}
                  onSelectProject={onSelectProject}
                  onAddSubproject={onAddSubproject}
                />
              ))
            )}
          </div>
        </SortableContext>
      )}
    </div>
  );
};

// ============================================================
// Main Sidebar
// ============================================================
export const Sidebar: React.FC<SidebarProps> = ({
  categories,
  projects,
  selectedProjectId,
  tasks,
  searchQuery,
  filterMode,
  theme,
  searchInputRef,
  onSearchChange,
  onFilterModeChange,
  onSelectProject,
  onImportProjects,
  onUpdateLayout,
  onAddSubproject,
  onOpenAiSettings,
  onOpenHelp,
  onToggleTheme,
  onStopAll,
}) => {
  const [creatingCat, setCreatingCat] = useState(false);
  const [newCatName, setNewCatName] = useState("");
  const [uncatCollapsed, setUncatCollapsed] = useState(false);
  const [collapsedParents, setCollapsedParents] = useState<Record<string, boolean>>({});

  const toggleParentCollapse = (parentId: string) => {
    setCollapsedParents((prev) => ({ ...prev, [parentId]: !prev[parentId] }));
  };

  // Active drag state
  const [activeDragId, setActiveDragId] = useState<string | null>(null);
  const [overCategoryId, setOverCategoryId] = useState<string | null>(null);
  // Keep working copies during drag so onDragOver updates smoothly without excessive disk writes
  const [dragProjects, setDragProjects] = useState<Project[] | null>(null);
  const dragProjectsRef = useRef<Project[] | null>(null);

  const effectiveProjects = dragProjects ?? projects;

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 5 },
    })
  );

  const runningTasksList = useMemo(
    () => Object.values(tasks).filter((t) => t.status === "running" || t.status === "stopping"),
    [tasks]
  );
  const runningCount = runningTasksList.length;

  const getProjectRunningInfo = (projectId: string): ProjectRunningSummary => {
    const projectTasks = runningTasksList.filter((t) => t.projectId === projectId);
    const ports: number[] = [];
    for (const t of projectTasks) {
      for (const p of t.detectedPorts) {
        if (!ports.includes(p)) ports.push(p);
      }
      if (t.detectedPorts.length === 0 && t.expectedPort && !ports.includes(t.expectedPort)) {
        ports.push(t.expectedPort);
      }
    }
    return {
      count: projectTasks.length,
      ports,
      hasBuild: projectTasks.some((t) => t.kind === "build"),
      hasRun: projectTasks.some((t) => t.kind === "run"),
    };
  };

  const topLevelProjects = useMemo(
    () => effectiveProjects.filter((p) => !p.parentId),
    [effectiveProjects]
  );

  const childrenByParent = useMemo(() => {
    const map = new Map<string, Project[]>();
    for (const p of effectiveProjects) {
      if (p.parentId) {
        const list = map.get(p.parentId) ?? [];
        list.push(p);
        map.set(p.parentId, list);
      }
    }
    return map;
  }, [effectiveProjects]);

  const isFiltering = searchQuery.trim().length > 0 || filterMode === "running";

  const matchesSearch = (p: Project, q: string) =>
    p.name.toLowerCase().includes(q) ||
    (p.notes && p.notes.toLowerCase().includes(q)) ||
    p.path.toLowerCase().includes(q) ||
    p.techStack.some((t) => t.toLowerCase().includes(q));

  const filteredProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return topLevelProjects.filter((p) => {
      const children = childrenByParent.get(p.id) ?? [];
      if (filterMode === "running") {
        const selfRunning = getProjectRunningInfo(p.id).count > 0;
        const anyChildRunning = children.some((c) => getProjectRunningInfo(c.id).count > 0);
        if (!selfRunning && !anyChildRunning) return false;
      }
      if (!q) return true;
      return matchesSearch(p, q) || children.some((c) => matchesSearch(c, q));
    });
  }, [topLevelProjects, childrenByParent, filterMode, searchQuery, runningTasksList]);

  const validCategoryIds = useMemo(() => new Set(categories.map((c) => c.id)), [categories]);

  const uncategorizedProjects = useMemo(
    () => filteredProjects.filter((p) => !p.categoryId || !validCategoryIds.has(p.categoryId)),
    [filteredProjects, validCategoryIds]
  );

  const handleCreateCategory = () => {
    const trimmed = newCatName.trim();
    if (!trimmed) {
      setCreatingCat(false);
      return;
    }
    const newCat: ProjectCategory = {
      id: crypto.randomUUID(),
      name: trimmed,
      collapsed: false,
    };
    onUpdateLayout([...categories, newCat], projects);
    setNewCatName("");
    setCreatingCat(false);
  };

  const handleToggleCollapse = (catId: string) => {
    const next = categories.map((c) => (c.id === catId ? { ...c, collapsed: !c.collapsed } : c));
    onUpdateLayout(next, projects);
  };

  const handleRenameCategory = (catId: string, name: string) => {
    const next = categories.map((c) => (c.id === catId ? { ...c, name } : c));
    onUpdateLayout(next, projects);
  };

  const handleDeleteCategory = (catId: string) => {
    const nextCats = categories.filter((c) => c.id !== catId);
    const nextProjs = projects.map((p) => (p.categoryId === catId ? { ...p, categoryId: null } : p));
    onUpdateLayout(nextCats, nextProjs);
  };

  // ============================================================
  // DnD Handlers
  // ============================================================
  const handleDragStart = (event: DragStartEvent) => {
    const id = String(event.active.id);
    setActiveDragId(id);
    if (id.startsWith("proj:")) {
      const copy = projects.map((p) => ({ ...p }));
      dragProjectsRef.current = copy;
      setDragProjects(copy);
    }
  };

  const handleDragOver = (event: DragOverEvent) => {
    const { active, over } = event;
    if (!over) {
      setOverCategoryId(null);
      return;
    }

    const activeId = String(active.id);
    const overId = String(over.id);

    if (!activeId.startsWith("proj:")) {
      setOverCategoryId(null);
      return;
    }

    const activeProjId = activeId.slice(5);
    const current = dragProjectsRef.current ?? projects;
    const activeProj = current.find((p) => p.id === activeProjId);
    if (!activeProj) return;

    // Determine target category
    let targetCategoryId: string | null = null;
    if (overId.startsWith("proj:")) {
      const overProjId = overId.slice(5);
      const overProj = current.find((p) => p.id === overProjId);
      targetCategoryId = overProj?.categoryId ?? null;
      if (targetCategoryId && !validCategoryIds.has(targetCategoryId)) {
        targetCategoryId = null;
      }
      setOverCategoryId(targetCategoryId ?? UNCATEGORIZED_ID);
    } else if (overId.startsWith("cat:") || overId.startsWith("drop:")) {
      const rawCat = overId.includes(":") ? overId.split(":")[1] : overId;
      targetCategoryId = rawCat === UNCATEGORIZED_ID ? null : rawCat;
      setOverCategoryId(rawCat);
    } else {
      return;
    }

    const currentCat =
      activeProj.categoryId && validCategoryIds.has(activeProj.categoryId)
        ? activeProj.categoryId
        : null;

    // Move across categories in real time for smooth animated displacement
    if (currentCat !== targetCategoryId) {
      const next = current.map((p) =>
        p.id === activeProjId ? { ...p, categoryId: targetCategoryId } : p
      );
      if (overId.startsWith("proj:")) {
        const overProjId = overId.slice(5);
        const fromIdx = next.findIndex((p) => p.id === activeProjId);
        const toIdx = next.findIndex((p) => p.id === overProjId);
        if (fromIdx !== -1 && toIdx !== -1 && fromIdx !== toIdx) {
          const moved = arrayMove(next, fromIdx, toIdx);
          dragProjectsRef.current = moved;
          setDragProjects(moved);
          return;
        }
      }
      dragProjectsRef.current = next;
      setDragProjects(next);
    }
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    const activeId = String(active.id);
    const overId = over ? String(over.id) : null;

    setActiveDragId(null);
    setOverCategoryId(null);

    // 1. Category reordering
    if (activeId.startsWith("cat:")) {
      if (overId && overId.startsWith("cat:") && activeId !== overId) {
        const oldIdx = categories.findIndex((c) => `cat:${c.id}` === activeId);
        const newIdx = categories.findIndex((c) => `cat:${c.id}` === overId);
        if (oldIdx !== -1 && newIdx !== -1) {
          onUpdateLayout(arrayMove(categories, oldIdx, newIdx), projects);
        }
      }
      return;
    }

    // 2. Project reordering / cross-category drop
    if (activeId.startsWith("proj:")) {
      let finalProjects = dragProjectsRef.current ?? projects;
      if (overId && overId.startsWith("proj:") && activeId !== overId) {
        const activeProjId = activeId.slice(5);
        const overProjId = overId.slice(5);
        const oldIdx = finalProjects.findIndex((p) => p.id === activeProjId);
        const newIdx = finalProjects.findIndex((p) => p.id === overProjId);
        if (oldIdx !== -1 && newIdx !== -1 && oldIdx !== newIdx) {
          finalProjects = arrayMove(finalProjects, oldIdx, newIdx);
        }
      }

      dragProjectsRef.current = null;
      setDragProjects(null);
      onUpdateLayout(categories, finalProjects);
    }
  };

  const handleDragCancel = () => {
    setActiveDragId(null);
    setOverCategoryId(null);
    dragProjectsRef.current = null;
    setDragProjects(null);
  };

  const activeDragProject =
    activeDragId && activeDragId.startsWith("proj:")
      ? effectiveProjects.find((p) => p.id === activeDragId.slice(5)) ?? null
      : null;
  const activeDragCategory =
    activeDragId && activeDragId.startsWith("cat:")
      ? categories.find((c) => c.id === activeDragId.slice(4)) ?? null
      : null;

  return (
    <aside
      className="surface-sidebar flex h-full w-[274px] shrink-0 flex-col select-none border-r"
      style={{ borderColor: "var(--border-subtle)" }}
    >
      {/* Top Title / macOS Traffic Lights Safe Area & Drag Region */}
      <div
        data-tauri-drag-region
        className={`flex h-[46px] shrink-0 items-center px-3.5 pt-1 ${
          isMac ? "justify-end" : "justify-start"
        }`}
      >
        <div className="flex items-center gap-2">
          <RunDockLogo className="h-[22px] w-[22px] shrink-0 drop-shadow-xs" />
          <span
            className="text-[13px] font-semibold tracking-tight"
            style={{ color: "var(--text-primary)" }}
          >
            RunDock
          </span>
        </div>
      </div>

      {/* Search & Import */}
      <div className="flex flex-col gap-2 px-3 pb-2">
        <div className="flex items-center gap-1.5">
          <div
            className="relative flex flex-1 items-center rounded-lg border transition-colors focus-within:border-[var(--border-accent)]"
            style={{
              backgroundColor: "var(--bg-input)",
              borderColor: "var(--border-subtle)",
            }}
          >
            <Search
              className="pointer-events-none ml-2.5 h-3.5 w-3.5 shrink-0"
              style={{ color: "var(--text-muted)" }}
            />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder={`搜索项目… ${formatShortcut("K")}`}
              className="h-8 w-full bg-transparent px-2 text-[12.5px] outline-none placeholder:text-[var(--text-muted)]"
              style={{ color: "var(--text-primary)" }}
            />
            {searchQuery && (
              <button
                onClick={() => onSearchChange("")}
                className="mr-1.5 rounded p-0.5 hover:bg-[var(--bg-surface-hover)]"
                style={{ color: "var(--text-muted)" }}
                title="清空搜索"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
          <button
            onClick={() => onImportProjects(null)}
            title={`导入项目文件夹（支持多选，${formatShortcut("I")}）`}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border transition-colors hover:border-[var(--border-accent)]"
            style={{
              backgroundColor: "var(--accent-soft)",
              borderColor: "transparent",
              color: "var(--accent-text)",
            }}
          >
            <FolderPlus className="h-4 w-4" />
          </button>
        </div>

        {/* Filter Segmented Control + New Category Button */}
        <div className="flex items-center gap-1.5">
          <div
            className="grid h-8 flex-1 grid-cols-2 rounded-lg p-0.5 text-[11.5px] font-medium"
            style={{ backgroundColor: "var(--bg-segment)" }}
          >
            <button
              onClick={() => onFilterModeChange("all")}
              className="flex h-7 items-center justify-center gap-1.5 rounded-[6px] transition-all"
              style={{
                backgroundColor:
                  filterMode === "all" ? "var(--bg-segment-active)" : "transparent",
                color: filterMode === "all" ? "var(--text-primary)" : "var(--text-secondary)",
                boxShadow: filterMode === "all" ? "var(--shadow-card)" : "none",
              }}
            >
              <span>全部</span>
              <span className="tabular-nums opacity-70">{topLevelProjects.length}</span>
            </button>
            <button
              onClick={() => onFilterModeChange("running")}
              className="flex h-7 items-center justify-center gap-1.5 rounded-[6px] transition-all"
              style={{
                backgroundColor:
                  filterMode === "running" ? "var(--bg-segment-active)" : "transparent",
                color: filterMode === "running" ? "var(--text-primary)" : "var(--text-secondary)",
                boxShadow: filterMode === "running" ? "var(--shadow-card)" : "none",
              }}
            >
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{
                  backgroundColor:
                    runningCount > 0 ? "var(--status-running)" : "var(--status-idle)",
                }}
              />
              <span>运行中</span>
              <span className="tabular-nums opacity-70">{runningCount}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setCreatingCat(true)}
            title="新建项目分类"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border transition-colors hover:border-[var(--border-accent)] hover:bg-[var(--bg-surface-hover)]"
            style={{
              backgroundColor: "var(--bg-input)",
              borderColor: "var(--border-subtle)",
              color: "var(--text-secondary)",
            }}
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Inline New Category Input */}
        {creatingCat && (
          <div
            className="flex items-center gap-1.5 rounded-lg border px-2 py-1"
            style={{
              backgroundColor: "var(--bg-input)",
              borderColor: "var(--border-accent)",
            }}
          >
            <FolderGit2 className="h-3.5 w-3.5 shrink-0" style={{ color: "var(--accent-text)" }} />
            <input
              autoFocus
              type="text"
              value={newCatName}
              onChange={(e) => setNewCatName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleCreateCategory();
                if (e.key === "Escape") {
                  setCreatingCat(false);
                  setNewCatName("");
                }
              }}
              placeholder="分类名称，如 KTE…"
              className="h-6 flex-1 bg-transparent text-[12px] outline-none placeholder:text-[var(--text-muted)]"
              style={{ color: "var(--text-primary)" }}
            />
            <button
              type="button"
              onClick={handleCreateCategory}
              className="rounded p-1 text-emerald-500 hover:bg-[var(--bg-surface-hover)]"
              title="确认创建"
            >
              <Check className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setCreatingCat(false);
                setNewCatName("");
              }}
              className="rounded p-1 hover:bg-[var(--bg-surface-hover)]"
              style={{ color: "var(--text-muted)" }}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Categorized & Draggable Project Tree */}
      <div className="flex-1 overflow-y-auto px-2 py-1">
        {projects.length === 0 && categories.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-4 py-12 text-center">
            <Layers className="mb-2.5 h-7 w-7 opacity-30" style={{ color: "var(--text-muted)" }} />
            <p className="text-[12.5px] font-medium" style={{ color: "var(--text-secondary)" }}>
              还没有导入项目
            </p>
            <button
              onClick={() => onImportProjects(null)}
              className="btn-primary mt-3 rounded-lg px-3.5 py-1.5 text-[12px] font-medium"
            >
              批量导入本地项目
            </button>
          </div>
        ) : filteredProjects.length === 0 && isFiltering ? (
          <div className="flex flex-col items-center justify-center px-4 py-12 text-center">
            <Layers className="mb-2.5 h-7 w-7 opacity-30" style={{ color: "var(--text-muted)" }} />
            <p className="text-[12.5px] font-medium" style={{ color: "var(--text-secondary)" }}>
              {filterMode === "running" ? "暂无运行中的项目" : "没有匹配的项目"}
            </p>
          </div>
        ) : (
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragStart={handleDragStart}
            onDragOver={handleDragOver}
            onDragEnd={handleDragEnd}
            onDragCancel={handleDragCancel}
          >
            {/* User Categories */}
            {categories.length > 0 && (
              <SortableContext
                items={categories.map((c) => `cat:${c.id}`)}
                strategy={verticalListSortingStrategy}
              >
                {categories.map((cat) => {
                  const catProjects = filteredProjects.filter((p) => p.categoryId === cat.id);
                  if (isFiltering && catProjects.length === 0) return null;
                  return (
                    <SortableCategorySection
                      key={cat.id}
                      category={cat}
                      projects={catProjects}
                      childrenByParent={childrenByParent}
                      collapsedParents={collapsedParents}
                      onToggleParentCollapse={toggleParentCollapse}
                      selectedProjectId={selectedProjectId}
                      getProjectRunningInfo={getProjectRunningInfo}
                      dndDisabled={isFiltering}
                      isDropHighlighted={overCategoryId === cat.id}
                      onToggleCollapse={() => handleToggleCollapse(cat.id)}
                      onRename={(name) => handleRenameCategory(cat.id, name)}
                      onDelete={() => handleDeleteCategory(cat.id)}
                      onImportInto={() => onImportProjects(cat.id)}
                      onSelectProject={onSelectProject}
                      onAddSubproject={onAddSubproject}
                    />
                  );
                })}
              </SortableContext>
            )}

            {/* Uncategorized Projects */}
            {categories.length > 0 ? (
              (uncategorizedProjects.length > 0 || activeDragId?.startsWith("proj:")) && (
                <SortableCategorySection
                  category={{
                    id: UNCATEGORIZED_ID,
                    name: "未分类",
                    collapsed: uncatCollapsed,
                  }}
                  projects={uncategorizedProjects}
                  childrenByParent={childrenByParent}
                  collapsedParents={collapsedParents}
                  onToggleParentCollapse={toggleParentCollapse}
                  selectedProjectId={selectedProjectId}
                  getProjectRunningInfo={getProjectRunningInfo}
                  dndDisabled={isFiltering}
                  isDropHighlighted={overCategoryId === UNCATEGORIZED_ID}
                  isUncategorized
                  onToggleCollapse={() => setUncatCollapsed((v) => !v)}
                  onRename={() => {}}
                  onDelete={() => {}}
                  onImportInto={() => onImportProjects(null)}
                  onSelectProject={onSelectProject}
                  onAddSubproject={onAddSubproject}
                />
              )
            ) : (
              <SortableContext
                items={uncategorizedProjects.map((p) => `proj:${p.id}`)}
                strategy={verticalListSortingStrategy}
              >
                <div className="flex flex-col gap-0.5">
                  {uncategorizedProjects.map((project) => (
                    <SortableProjectRow
                      key={project.id}
                      project={project}
                      subProjects={childrenByParent.get(project.id) ?? []}
                      selectedProjectId={selectedProjectId}
                      getProjectRunningInfo={getProjectRunningInfo}
                      isSubCollapsed={!!collapsedParents[project.id]}
                      onToggleSubCollapse={() => toggleParentCollapse(project.id)}
                      indented={false}
                      disabled={isFiltering}
                      onSelectProject={onSelectProject}
                      onAddSubproject={onAddSubproject}
                    />
                  ))}
                </div>
              </SortableContext>
            )}

            {/* Floating Glass Drag Overlay */}
            <DragOverlay dropAnimation={dropAnimation}>
              {activeDragProject ? (
                <div
                  className="glass-popover flex w-[244px] scale-[1.02] flex-col gap-0.5 rounded-xl border px-3 py-2 shadow-2xl"
                  style={{ borderColor: "var(--border-accent)" }}
                >
                  <div className="flex items-center gap-2">
                    <Folder className="h-3.5 w-3.5 shrink-0" style={{ color: "var(--accent-text)" }} />
                    <span
                      className="truncate text-[12.5px] font-semibold"
                      style={{ color: "var(--text-primary)" }}
                    >
                      {activeDragProject.name}
                    </span>
                  </div>
                  <div className="pl-[22px] text-[10.5px]" style={{ color: "var(--text-muted)" }}>
                    {activeDragProject.techStack[0] ?? "项目"} · {activeDragProject.commands.length} 命令
                  </div>
                </div>
              ) : activeDragCategory ? (
                <div
                  className="glass-popover flex w-[244px] scale-[1.02] items-center gap-2 rounded-xl border px-3 py-1.5 shadow-2xl"
                  style={{ borderColor: "var(--border-accent)" }}
                >
                  <ChevronRight className="h-3.5 w-3.5" style={{ color: "var(--accent-text)" }} />
                  <span
                    className="truncate text-[12.5px] font-semibold"
                    style={{ color: "var(--text-primary)" }}
                  >
                    {activeDragCategory.name}
                  </span>
                </div>
              ) : null}
            </DragOverlay>
          </DndContext>
        )}
      </div>

      {/* Bottom Status & Controls */}
      <div
        className="flex shrink-0 items-center justify-between border-t px-3 py-2.5"
        style={{ borderColor: "var(--border-subtle)" }}
      >
        <div className="flex items-center gap-1.5">
          {runningCount > 0 ? (
            <button
              onClick={onStopAll}
              className="flex items-center gap-1.5 rounded-md px-2 py-1 text-[11.5px] font-medium transition-colors hover:opacity-90"
              style={{
                backgroundColor: "var(--status-danger-soft)",
                color: "var(--status-danger)",
              }}
              title="停止所有正在运行的项目"
            >
              <Square className="h-3 w-3 fill-current" />
              <span>全部停止 ({runningCount})</span>
            </button>
          ) : (
            <span className="text-[11.5px]" style={{ color: "var(--text-muted)" }}>
              就绪 · 无运行进程
            </span>
          )}
        </div>

        <div className="flex items-center gap-0.5">
          <button
            onClick={onOpenHelp}
            className="flex h-7 w-7 items-center justify-center rounded-md transition-colors hover:bg-[var(--bg-surface-hover)]"
            style={{ color: "var(--text-secondary)" }}
            title="使用说明与多语言支持情况"
          >
            <HelpCircle className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={onToggleTheme}
            className="flex h-7 w-7 items-center justify-center rounded-md transition-colors hover:bg-[var(--bg-surface-hover)]"
            style={{ color: "var(--text-secondary)" }}
            title={theme === "dark" ? "切换冷灰浅色主题" : "切换曜石深空暗色主题"}
          >
            {theme === "dark" ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          </button>
          <button
            onClick={onOpenAiSettings}
            className="flex h-7 w-7 items-center justify-center rounded-md transition-colors hover:bg-[var(--bg-surface-hover)]"
            style={{ color: "var(--text-secondary)" }}
            title="AI 扫描接口配置"
          >
            <Settings className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </aside>
  );
};
