"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
  type VisibilityState,
} from "@tanstack/react-table";
import { ChevronDown, ChevronUp, Columns3, GripVertical, MoveRight, Paperclip, Plus, RotateCcw } from "lucide-react";
import { format } from "date-fns";
import { HeaderMenu } from "./column-filters";
import { MobileFilterBar, MobileTaskList } from "./mobile-task-list";
import { useIsMobile } from "@/lib/hooks/use-media";
import { toast } from "sonner";
import { useCurrentUser } from "@/components/providers/auth-provider";
import { useData } from "@/components/providers/data-provider";
import { applyFilters, type TaskFilters } from "@/lib/task-filters";
import { canCreateTask, canEditTask } from "@/lib/permissions";
import { createTask, setTaskOrders, updateTask, type NewTaskInput } from "@/lib/services/tasks";
import { planMove } from "@/lib/reorder";
import { requiresEnvironment } from "@/lib/task-model";
import { moveColumn, normalizeOrder, shiftColumn } from "@/lib/column-order";
import { rangeBetween, sameCellValue, valueToPaste, type CellClip, type PasteKind } from "@/lib/cell-clipboard";
import { changeFor, planUndo, pushStep, type UndoChange, type UndoStep } from "@/lib/undo-stack";
import { notifyError } from "@/lib/notify";
import { cn } from "@/lib/utils";
import { BACKLOG_ID, PRIORITIES, TASK_STATUSES, TASK_TYPES, type EditableTaskField, type Sprint, type Task, type TaskPatch } from "@/types";
import { AppTypeBadge, CarryBadge, PriorityBadge, ReleaseChip, StatusBadge, TypeBadge } from "@/components/common/badges";
import { UserChip } from "@/components/common/user-avatar";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { AssigneeCellEditor, AssigneeStack } from "./assignee-picker";
import { DateCellEditor, NumberCellEditor, SelectCellEditor, TextareaCellEditor, TextCellEditor, TitleCellEditor } from "./cell-editors";
import {
  appTypeOptions,
  moduleOptions,
  priorityOptions,
  statusOptions,
  typeOptions,
  environmentOptions,
  userOptions,
  type Option,
} from "./options";

/* ------------------------------------------------------------------ column config */

type EditorKind = "text" | "title" | "textarea" | "number" | "date" | "select" | "assignees";

interface ColConfig {
  id: string;
  label: string;
  width: number;
  /** stays visible on horizontal scroll */
  sticky?: boolean;
  /** can't be hidden */
  locked?: boolean;
  field?: EditableTaskField;
  editor?: EditorKind;
  required?: boolean;
  /** clicking opens the side panel instead of editing */
  opensPanel?: boolean;
  /** text wraps onto multiple lines (row grows) instead of being cut off */
  wrap?: boolean;
  applicable?: (t: Task) => boolean;
  options?: (t: Task) => { options: Option[]; allowNone?: boolean; noneLabel?: string };
  render: (t: Task) => React.ReactNode;
  sortValue: (t: Task) => string | number;
}

const LAST_APP_TYPE_KEY = "stm.lastAppTypeId";

/** Columns that take Ctrl+V, by editor (the title is copied but never pasted over). */
const PASTE_KIND: Partial<Record<EditorKind, PasteKind>> = {
  select: "select",
  assignees: "assignees",
  number: "number",
  date: "date",
  text: "text",
  textarea: "text",
};

/** Columns hidden until the user turns them on (Columns menu). Saved choices override this. */
const DEFAULT_HIDDEN: VisibilityState = { taskKey: false, createdAt: false };

function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function writeStorage(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* storage unavailable */
  }
}
function removeStorage(key: string) {
  try {
    localStorage.removeItem(key);
  } catch {
    /* storage unavailable */
  }
}

export interface TaskGridProps {
  /** All tasks of the view (unfiltered, so Sr No stays stable). */
  tasks: Task[];
  filters: TaskFilters;
  /** the release/Backlog this view belongs to; null for All Tasks (rows from many places) */
  sprint: Sprint | null;
  /** where each row lives (All Tasks): decides per row whether it can be edited */
  sprintOf?: (t: Task) => Sprint | undefined;
  /** adds the Release column (All Tasks) */
  showRelease?: boolean;
  /** QA/Admin: tick rows and move them to another release or the Backlog */
  onMoveTasks?: (tasks: Task[]) => void;
  /** Sr No per task when the view isn't a whole release (All Tasks pages: 1-100, 101-200, ...) */
  rowNumbers?: Map<string, number>;
  /** filters are set from the column headers (click a column name) */
  onFiltersChange?: (f: TaskFilters) => void;
  /** columns whose header doesn't offer a filter here (e.g. Assignees on My Tasks) */
  noFilterFor?: string[];
  loading: boolean;
  flashing: Set<string>;
  onOpenTask: (taskKey: string, section?: "attachments") => void;
  /** localStorage key for column visibility */
  storageKey: string;
  quickAddDefaults?: Partial<NewTaskInput>;
  toolbar?: React.ReactNode;
  emptyState?: React.ReactNode;
  /** rows can be dragged into a new order (the release view; order is shared by everyone) */
  reorderable?: boolean;
}

export function TaskGrid({
  tasks,
  filters,
  sprint,
  loading,
  flashing,
  onOpenTask,
  storageKey,
  quickAddDefaults,
  toolbar,
  emptyState,
  reorderable = false,
  sprintOf,
  showRelease = false,
  onMoveTasks,
  rowNumbers,
  onFiltersChange,
  noFilterFor = [],
}: TaskGridProps) {
  const { actor } = useCurrentUser();
  const { appTypes, modules, users, userById, appTypeById, moduleById, sprintById } = useData();
  const selectable = !!onMoveTasks;
  // phones get a list of cards instead of the spreadsheet (tap a card to open the task)
  const isMobile = useIsMobile();
  const [selected, setSelected] = useState<Set<string>>(new Set());

  /* Sr No = position within the whole sprint by `order` (independent of filters/sort). */
  const srNo = useMemo(() => {
    if (rowNumbers) return rowNumbers;
    const m = new Map<string, number>();
    [...tasks].sort((a, b) => a.order - b.order).forEach((t, i) => m.set(t.id, i + 1));
    return m;
  }, [tasks, rowNumbers]);

  const cols = useMemo<ColConfig[]>(() => {
    const userName = (id: string | null) => (id ? (userById.get(id)?.name ?? "") : "");
    const release: ColConfig[] = showRelease
      ? [
          {
            id: "sprintId",
            label: "Release",
            width: 150,
            render: (t) => <ReleaseChip sprint={sprintById.get(t.sprintId)} />,
            sortValue: (t) => (t.sprintId === BACKLOG_ID ? "~" : (sprintById.get(t.sprintId)?.name ?? "")),
          },
        ]
      : [];
    return [
      {
        id: "srNo",
        label: "Sr No",
        // room for the tick box (QA/Admin) and the drag grip next to the number
        width: selectable ? 88 : 64,
        sticky: true,
        locked: true,
        opensPanel: true,
        render: (t) => <span className="text-muted-foreground tabular-nums">{srNo.get(t.id)}</span>,
        sortValue: (t) => srNo.get(t.id) ?? 0,
      },
      {
        id: "taskKey",
        label: "Task ID",
        width: 92,
        sticky: true,
        opensPanel: true,
        render: (t) => <span className="font-mono text-xs font-medium">{t.taskKey}</span>,
        sortValue: (t) => Number(t.taskKey.split("-")[1] ?? 0),
      },
      ...release,
      {
        id: "appTypeId",
        label: "App Type",
        width: 150,
        field: "appTypeId",
        editor: "select",
        options: (t) => ({ options: appTypeOptions(appTypes, t.appTypeId) }),
        render: (t) => <AppTypeBadge appType={appTypeById.get(t.appTypeId)} />,
        sortValue: (t) => appTypeById.get(t.appTypeId)?.name ?? "",
      },
      {
        id: "type",
        label: "Category",
        width: 112,
        field: "type",
        editor: "select",
        options: () => ({ options: typeOptions }),
        render: (t) => <TypeBadge type={t.type} />,
        sortValue: (t) => TASK_TYPES.indexOf(t.type),
      },
      {
        id: "moduleId",
        label: "Module",
        width: 130,
        field: "moduleId",
        editor: "select",
        options: (t) => ({ options: moduleOptions(modules, t.appTypeId, t.moduleId), allowNone: true }),
        render: (t) =>
          t.moduleId ? (
            <span className="truncate">{moduleById.get(t.moduleId)?.name ?? "Unknown"}</span>
          ) : (
            <span className="text-muted-foreground">-</span>
          ),
        sortValue: (t) => (t.moduleId ? (moduleById.get(t.moduleId)?.name ?? "") : ""),
      },
      {
        id: "title",
        label: "Task",
        width: 380,
        locked: true,
        field: "title",
        // single click edits in place (wrapping, grows with the text); double-click opens the task window
        editor: "title",
        required: true,
        wrap: true,
        render: (t) => <span className="block font-medium break-words whitespace-normal">{t.title}</span>,
        sortValue: (t) => t.title.toLowerCase(),
      },
      {
        id: "assigneeIds",
        label: "Assignees",
        width: 200,
        field: "assigneeIds",
        editor: "assignees",
        wrap: true,
        render: (t) => <AssigneeStack ids={t.assigneeIds} wrap />,
        sortValue: (t) => (t.assigneeIds.length ? t.assigneeIds.map(userName).sort().join(", ") : "￿"),
      },
      {
        id: "priority",
        label: "Priority",
        width: 96,
        field: "priority",
        editor: "select",
        options: () => ({ options: priorityOptions }),
        render: (t) => <PriorityBadge priority={t.priority} />,
        sortValue: (t) => PRIORITIES.indexOf(t.priority),
      },
      {
        id: "estimatedHours",
        label: "Est. (h)",
        width: 76,
        field: "estimatedHours",
        editor: "number",
        render: (t) => <span className="tabular-nums">{t.estimatedHours ?? "-"}</span>,
        sortValue: (t) => t.estimatedHours ?? -1,
      },
      {
        id: "actualHours",
        label: "Actual (h)",
        width: 84,
        field: "actualHours",
        editor: "number",
        render: (t) => <span className="tabular-nums">{t.actualHours ?? "-"}</span>,
        sortValue: (t) => t.actualHours ?? -1,
      },
      {
        id: "status",
        label: "Status",
        width: 156,
        field: "status",
        editor: "select",
        options: () => ({ options: statusOptions }),
        render: (t) => <StatusBadge status={t.status} />,
        sortValue: (t) => TASK_STATUSES.indexOf(t.status),
      },
      {
        id: "remarks",
        label: "Remarks",
        width: 220,
        field: "remarks",
        editor: "textarea",
        wrap: true,
        render: (t) =>
          t.remarks ? (
            <span className="line-clamp-3 break-words whitespace-pre-line">{t.remarks}</span>
          ) : (
            <span className="text-muted-foreground">-</span>
          ),
        sortValue: (t) => (t.remarks || "\uffff").toLowerCase(),
      },
      {
        id: "attachments",
        label: "Files",
        width: 64,
        opensPanel: true,
        render: (t) => (
          <span className={cn("inline-flex items-center gap-1", !t.attachmentCount && "text-muted-foreground/60")}>
            <Paperclip className="size-3.5" />
            <span className="tabular-nums">{t.attachmentCount}</span>
          </span>
        ),
        sortValue: (t) => t.attachmentCount,
      },
      {
        id: "reporterId",
        label: "Reported by",
        width: 150,
        render: (t) => <UserChip user={userById.get(t.reporterId)} />,
        sortValue: (t) => userName(t.reporterId),
      },
      {
        id: "dueDate",
        label: "Due date",
        width: 116,
        field: "dueDate",
        editor: "date",
        render: (t) => <span className="tabular-nums">{t.dueDate ?? <span className="text-muted-foreground">-</span>}</span>,
        sortValue: (t) => t.dueDate ?? "9999",
      },
      {
        id: "createdAt",
        label: "Created",
        width: 112,
        render: (t) => (
          <span className="tabular-nums">{t.createdAt ? format(t.createdAt.toDate(), "yyyy-MM-dd") : <span className="text-muted-foreground">-</span>}</span>
        ),
        sortValue: (t) => (t.createdAt ? t.createdAt.toMillis() : 0),
      },
      {
        id: "releaseDate",
        label: "Release date",
        width: 124,
        field: "releaseDate",
        editor: "date",
        render: (t) => <span className="tabular-nums">{t.releaseDate ?? <span className="text-muted-foreground">-</span>}</span>,
        sortValue: (t) => t.releaseDate ?? "9999",
      },
      {
        id: "environment",
        label: "Environment",
        width: 130,
        field: "environment",
        editor: "select",
        // bugs must keep an environment (owner's rule); Production makes a task Critical (normalizePatch)
        options: (t) => ({ options: environmentOptions(t.environment), allowNone: !requiresEnvironment(t.type) }),
        render: (t) => <span className="block truncate">{t.environment || <span className="text-muted-foreground">-</span>}</span>,
        sortValue: (t) => t.environment.toLowerCase(),
      },
      {
        id: "carryOverCount",
        label: "Carried",
        width: 76,
        render: (t) => <CarryBadge count={t.carryOverCount} />,
        sortValue: (t) => t.carryOverCount,
      },
    ];
  }, [appTypes, modules, userById, appTypeById, moduleById, srNo, selectable, showRelease, sprintById]);


  const colById = useMemo(() => new Map(cols.map((c) => [c.id, c])), [cols]);

  /* ---------------------------------------------------------------- table state */

  const visibilityKey = `stm.columns.${storageKey}`;
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>(DEFAULT_HIDDEN);
  useEffect(() => {
    const saved = readStorage(visibilityKey);
    if (saved) {
      try {
        setColumnVisibility({ ...DEFAULT_HIDDEN, ...(JSON.parse(saved) as VisibilityState) });
      } catch {
        /* ignore corrupt value */
      }
    }
  }, [visibilityKey]);
  const updateVisibility = (next: VisibilityState) => {
    setColumnVisibility(next);
    writeStorage(visibilityKey, JSON.stringify(next));
  };

  /* Column order: per person and view (localStorage), pinned (sticky) columns always first. */
  const orderKey = `stm.columnOrder.${storageKey}`;
  const defaultOrder = useMemo(() => cols.map((c) => c.id), [cols]);
  const pinned = useMemo(() => cols.filter((c) => c.sticky).map((c) => c.id), [cols]);
  const [savedOrder, setSavedOrder] = useState<string[] | null>(null);
  useEffect(() => {
    const saved = readStorage(orderKey);
    try {
      setSavedOrder(saved ? (JSON.parse(saved) as string[]) : null);
    } catch {
      setSavedOrder(null); // ignore corrupt value
    }
  }, [orderKey]);
  const columnOrder = useMemo(() => normalizeOrder(savedOrder, defaultOrder, pinned), [savedOrder, defaultOrder, pinned]);
  const updateOrder = (next: string[] | null) => {
    setSavedOrder(next);
    if (next) writeStorage(orderKey, JSON.stringify(next));
    else removeStorage(orderKey);
  };
  const [colDrag, setColDrag] = useState<string | null>(null);
  // dragging inside the Columns menu
  const [menuDrag, setMenuDrag] = useState<string | null>(null);
  const [menuHint, setMenuHint] = useState<{ id: string; pos: "before" | "after" } | null>(null);
  const [colHint, setColHint] = useState<{ id: string; pos: "before" | "after" } | null>(null);
  const colDropPos = (e: React.DragEvent<HTMLElement>): "before" | "after" => {
    const rect = e.currentTarget.getBoundingClientRect();
    return e.clientX < rect.left + rect.width / 2 ? "before" : "after";
  };
  const endColDrag = () => {
    setColDrag(null);
    setColHint(null);
  };

  const [sorting, setSorting] = useState<SortingState>([{ id: "srNo", desc: false }]);
  const filtered = useMemo(() => applyFilters(tasks, filters), [tasks, filters]);

  const columns = useMemo<ColumnDef<Task>[]>(
    () =>
      cols.map((c) => ({
        id: c.id,
        header: c.label,
        accessorFn: (t: Task) => c.sortValue(t),
        size: c.width,
        enableHiding: !c.locked,
        sortingFn: "basic",
      })),
    [cols],
  );

  const table = useReactTable({
    data: filtered,
    columns,
    state: { sorting, columnVisibility, columnOrder },
    onSortingChange: setSorting,
    getRowId: (t) => t.id,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  const rows = table.getRowModel().rows;

  // Selection (QA/Admin bulk move); ids that left the view (moved away) simply drop out.
  const selectedTasks = useMemo(() => tasks.filter((t) => selected.has(t.id)), [tasks, selected]);
  const allSelected = rows.length > 0 && rows.every((r) => selected.has(r.id));
  const toggleSelected = (id: string, on: boolean) =>
    setSelected((s) => {
      const next = new Set(s);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const visibleCols = table.getVisibleLeafColumns();

  /* Sticky offsets for the pinned left columns. */
  const stickyLeft = useMemo(() => {
    const m = new Map<string, number>();
    let left = 0;
    for (const col of visibleCols) {
      const cfg = colById.get(col.id);
      if (cfg?.sticky) {
        m.set(col.id, left);
        left += cfg.width;
      }
    }
    return m;
  }, [visibleCols, colById]);
  /** The right-most visible sticky column gets the divider border. */
  const lastStickyId = useMemo(() => Array.from(stickyLeft.keys()).pop(), [stickyLeft]);

  /* ---------------------------------------------------------------- editing & focus */

  const [editing, setEditing] = useState<{ rowId: string; colId: string } | null>(null);
  const [focus, setFocus] = useState<{ r: number; c: number }>({ r: 0, c: 0 });
  const tableRef = useRef<HTMLTableElement>(null);

  const focusCell = useCallback((r: number, c: number) => {
    setFocus({ r, c });
    requestAnimationFrame(() => {
      tableRef.current?.querySelector<HTMLElement>(`[data-cell="${r}:${c}"]`)?.focus();
    });
  }, []);

  const canEdit = useCallback(
    (t: Task) => canEditTask(actor, t, sprintOf ? sprintOf(t) : (sprint ?? undefined)),
    [actor, sprint, sprintOf],
  );

  /** Writes a patch; Firestore applies it to the local cache immediately (optimistic) and reverts it if rejected. */
  const write = useCallback(
    (task: Task, patch: TaskPatch) => {
      updateTask(task, patch, actor.uid, { releaseName: sprintById.get(task.sprintId)?.name }).catch((err) => notifyError(err, "Couldn't save"));
    },
    [actor.uid, sprintById],
  );

  /* Undo / redo (Ctrl+Z, Ctrl+Y) of this person's edits in this table: one step per edit or paste. */
  const undoRef = useRef<UndoStep[]>([]);
  const redoRef = useRef<UndoStep[]>([]);
  const record = useCallback((step: UndoStep) => {
    undoRef.current = pushStep(undoRef.current, step);
    redoRef.current = [];
  }, []);

  const save = useCallback(
    (task: Task, field: EditableTaskField, value: unknown) => {
      if (field === "appTypeId" && typeof value === "string") writeStorage(LAST_APP_TYPE_KEY, value);
      const patch = { [field]: value } as TaskPatch;
      const change = changeFor(task, patch);
      if (change) record({ label: `${cols.find((col) => col.field === field)?.label ?? field} of ${task.taskKey}`, changes: [change] });
      write(task, patch);
    },
    [cols, record, write],
  );

  /** Click / Enter on a cell. */
  const activate = (task: Task, colId: string, via: "click" | "key") => {
    const cfg = colById.get(colId);
    if (!cfg) return;
    const editable = !!cfg.editor && canEdit(task) && (cfg.applicable?.(task) ?? true);
    // Sr No / Task ID / attachments open the panel; the title edits in place (double-click opens the panel).
    if (cfg.opensPanel) {
      onOpenTask(task.taskKey, colId === "attachments" ? "attachments" : undefined);
      return;
    }
    if (editable) setEditing({ rowId: task.id, colId });
    else if (via === "click" && !canEdit(task)) onOpenTask(task.taskKey);
  };

  const stopEditing = (r: number, c: number) => {
    setEditing(null);
    focusCell(r, c);
  };

  /* ---------------------------------------------------------------- copy & paste */

  // Cells picked in one column (Shift+click / Ctrl+click / Shift+arrows); Ctrl+V pastes into all of them.
  const [cellSel, setCellSel] = useState<{ colId: string; ids: string[] } | null>(null);
  const anchorRef = useRef<string | null>(null);
  // the cell that had focus before this click (clicking focuses the clicked cell before onClick runs)
  const focusBeforeClick = useRef<{ r: number; c: number }>({ r: 0, c: 0 });
  const [clip, setClip] = useState<CellClip | null>(null);
  const [copiedCell, setCopiedCell] = useState<{ rowId: string; colId: string } | null>(null);
  const selIds = useMemo(() => new Set(cellSel?.ids ?? []), [cellSel]);
  const assigneeChoices = useMemo(() => userOptions(users).map((o) => ({ id: o.value, name: o.label })), [users]);

  const cellText = (task: Task, cfg: ColConfig): string => {
    const v = cfg.field ? task[cfg.field] : null;
    if (cfg.editor === "select") return cfg.options?.(task).options.find((o) => o.value === v)?.label ?? "";
    if (cfg.editor === "assignees") return (v as string[]).map((id) => userById.get(id)?.name ?? "").filter(Boolean).join(", ");
    return v === null || v === undefined ? "" : String(v);
  };

  /** Shift+click / Ctrl+click on a cell: pick cells in that column instead of editing. */
  const pickCell = (e: React.MouseEvent, task: Task, cfg: ColConfig) => {
    const ordered = rows.map((row) => row.id);
    if (e.shiftKey) {
      setCellSel({ colId: cfg.id, ids: rangeBetween(ordered, anchorRef.current ?? task.id, task.id) });
      return;
    }
    // Ctrl/Cmd+click toggles the cell; the focused cell in the same column counts as already picked
    const before = focusBeforeClick.current;
    const focusedRow = rows[before.r]?.id;
    const base = cellSel?.colId === cfg.id ? cellSel.ids : visibleCols[before.c]?.id === cfg.id && focusedRow ? [focusedRow] : [];
    const ids = base.includes(task.id) ? base.filter((id) => id !== task.id) : [...base, task.id];
    setCellSel(ids.length ? { colId: cfg.id, ids } : null);
    anchorRef.current = task.id;
  };

  const onGridCopy = (e: React.ClipboardEvent) => {
    // inside a text box: normal text copy
    if ((e.target as HTMLElement).closest("input, textarea, [contenteditable='true']")) return;
    const row = editing ? rows.find((x) => x.id === editing.rowId) : rows[focus.r];
    const cfg = colById.get(editing ? editing.colId : (visibleCols[focus.c]?.id ?? ""));
    if (!row || !cfg?.field) return;
    const text = cellText(row.original, cfg);
    e.preventDefault();
    e.clipboardData.setData("text/plain", text);
    setClip({ field: cfg.field, column: cfg.label, value: row.original[cfg.field], text });
    setCopiedCell({ rowId: row.id, colId: cfg.id });
    if (editing) stopEditing(rows.indexOf(row), visibleCols.findIndex((col) => col.id === cfg.id));
    toast(`Copied “${text || "empty"}”`, { description: "Pick cells in the same column (Shift/Ctrl+click) and press Ctrl+V." });
  };

  const onGridPaste = (e: React.ClipboardEvent) => {
    if ((e.target as HTMLElement).closest("input, textarea, [contenteditable='true']")) return;
    const cfg = colById.get(cellSel?.colId ?? visibleCols[focus.c]?.id ?? "");
    if (!cfg) return;
    e.preventDefault();
    const kind = cfg.editor ? PASTE_KIND[cfg.editor] : undefined;
    if (!cfg.field || !kind) {
      toast.error(`You can't paste into ${cfg.label}`);
      return;
    }
    const field = cfg.field;
    const text = e.clipboardData.getData("text/plain");
    const byId = new Map(rows.map((row) => [row.id, row.original]));
    const targets = (cellSel?.ids ?? [rows[focus.r]?.id]).map((id) => (id ? byId.get(id) : undefined)).filter((t): t is Task => !!t);
    if (editing) setEditing(null);

    let changed = 0;
    let same = 0;
    const pasted: UndoChange[] = [];
    // why tasks were skipped → which tasks, so each reason is shown once
    const skipped = new Map<string, string[]>();
    const skip = (reason: string, task: Task) => skipped.set(reason, [...(skipped.get(reason) ?? []), task.taskKey]);
    for (const task of targets) {
      if (!canEdit(task)) {
        // everyone may edit every task (team decision); the only block is a closed (read-only) release
        const home = sprintOf ? sprintOf(task) : (sprint ?? undefined);
        skip(home ? `In ${home.name}, which is closed (closed releases are read-only)` : "Its release couldn't be found", task);
        continue;
      }
      if (!(cfg.applicable?.(task) ?? true)) {
        skip(`${cfg.label} doesn't apply to this task`, task);
        continue;
      }
      const opts = cfg.options?.(task);
      const res = valueToPaste(clip, field, kind, text, { options: opts?.options, allowNone: opts?.allowNone, users: assigneeChoices });
      if (!res.ok) {
        skip(res.reason, task);
        continue;
      }
      // a copied choice must exist for this task too (e.g. a module of another App Type)
      if (kind === "select" && (res.value === null ? !opts?.allowNone : !opts?.options.some((o) => o.value === res.value))) {
        skip(field === "moduleId" ? "That module belongs to another App Type" : "Not available for this task", task);
        continue;
      }
      if (sameCellValue(task[field], res.value)) {
        same += 1;
        continue;
      }
      const patch = { [field]: res.value } as TaskPatch;
      const change = changeFor(task, patch);
      if (change) pasted.push(change);
      write(task, patch);
      changed += 1;
    }
    if (pasted.length) record({ label: `Paste into ${cfg.label} (${pasted.length} task${pasted.length === 1 ? "" : "s"})`, changes: pasted });

    const shown = text.trim() || "an empty cell";
    const quoted = text.trim() ? `“${shown}”` : shown;
    const plural = (n: number) => `${n} task${n === 1 ? "" : "s"}`;
    // what this column accepts, for the hint
    const firstOpts = targets[0] ? cfg.options?.(targets[0]).options.map((o) => o.label) : undefined;
    const accepts =
      kind === "select" && firstOpts?.length
        ? `${cfg.label} takes ${firstOpts.length > 6 ? `${firstOpts.slice(0, 6).join(", ")}, …` : firstOpts.join(", ")}.`
        : kind === "number"
          ? `${cfg.label} takes a number of hours.`
          : kind === "date"
            ? `${cfg.label} takes a date like 2026-11-05.`
            : kind === "assignees"
              ? `${cfg.label} takes people's names, separated by commas.`
              : "";

    if (skipped.size === 0) {
      if (changed === 0) toast(`Nothing to change: ${same === 1 ? "the task already has" : `all ${plural(same)} already have`} ${quoted}`);
      else toast.success(`Pasted ${quoted} into ${plural(changed)}`, { description: same ? `${plural(same)} already had it.` : undefined });
      return;
    }
    // copied from a different column (e.g. an Environment value into Category)
    const fromOtherColumn = clip && clip.text === text && clip.field !== field ? clip.column : null;
    if (changed === 0 && fromOtherColumn) {
      toast.error(`${quoted} is a ${fromOtherColumn} value, so it can't go in ${cfg.label}`, {
        description: `${accepts} To paste it, pick cells in the ${fromOtherColumn} column.`.trim(),
      });
      return;
    }
    const reasons = (
      <ul className="mt-1 grid gap-1">
        {Array.from(skipped, ([reason, keys]) => (
          <li key={reason}>
            <span className="font-medium">{reason}:</span> {keys.slice(0, 6).join(", ")}
            {keys.length > 6 && ` and ${keys.length - 6} more`}
          </li>
        ))}
        {changed === 0 && accepts && <li className="text-muted-foreground">{accepts}</li>}
      </ul>
    );
    if (changed === 0) toast.error(`Couldn't paste ${quoted} into ${cfg.label}`, { description: reasons });
    else toast.warning(`Pasted ${quoted} into ${changed} of ${plural(targets.length)}`, { description: reasons });
  };

  const undoRedo = (direction: "undo" | "redo") => {
    const from = direction === "undo" ? undoRef : redoRef;
    const step = from.current.at(-1);
    if (!step) {
      toast(direction === "undo" ? "Nothing to undo" : "Nothing to redo", { description: "Only your edits in this table, since the page opened." });
      return;
    }
    from.current = from.current.slice(0, -1);
    const plan = planUndo(step, new Map(tasks.map((t) => [t.id, t])), direction);
    for (const { task, patch } of plan.apply) write(task, patch);
    if (plan.apply.length) {
      const to = direction === "undo" ? redoRef : undoRef;
      to.current = pushStep(to.current, step);
    }
    const verb = direction === "undo" ? "Undone" : "Redone";
    const again = direction === "undo" ? { label: "Redo", onClick: () => undoRedo("redo") } : { label: "Undo", onClick: () => undoRedo("undo") };
    if (plan.skipped.length === 0) {
      toast(`${verb}: ${step.label}`, { action: again });
      return;
    }
    const byReason = new Map<string, string[]>();
    for (const sk of plan.skipped) byReason.set(sk.reason, [...(byReason.get(sk.reason) ?? []), sk.taskKey]);
    const reasons = (
      <ul className="mt-1 grid gap-1">
        {Array.from(byReason, ([reason, keys]) => (
          <li key={reason}>
            <span className="font-medium">{reason}:</span> {keys.slice(0, 6).join(", ")}
            {keys.length > 6 && ` and ${keys.length - 6} more`}
          </li>
        ))}
      </ul>
    );
    const what = direction === "undo" ? "undo" : "redo";
    if (plan.apply.length === 0) toast.error(`Couldn't ${what}: ${step.label}`, { description: reasons });
    else toast.warning(`${verb} for ${plan.apply.length} of ${step.changes.length} tasks: ${step.label}`, { description: reasons, action: again });
  };

  const onGridKeyDown = (e: React.KeyboardEvent) => {
    if (editing) return; // inside an editor, Ctrl+Z is the text box's own undo
    const { r, c } = focus;
    const key = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && !e.altKey && (key === "z" || key === "y")) {
      if ((e.target as HTMLElement).closest("input, textarea, [contenteditable='true']")) return;
      e.preventDefault();
      undoRedo(key === "y" || e.shiftKey ? "redo" : "undo");
      return;
    }
    if (e.key === "Escape" && (cellSel || copiedCell)) {
      setCellSel(null);
      setCopiedCell(null);
      return;
    }
    // Shift+Up/Down picks the cells above/below in this column (for Ctrl+V)
    if (e.shiftKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      e.preventDefault();
      const next = e.key === "ArrowUp" ? Math.max(0, r - 1) : Math.min(rows.length - 1, r + 1);
      const col = visibleCols[c];
      const anchor = anchorRef.current ?? rows[r]?.id ?? null;
      if (col && rows[next]) setCellSel({ colId: col.id, ids: rangeBetween(rows.map((x) => x.id), anchor, rows[next].id) });
      anchorRef.current = anchor;
      focusCell(next, c);
      return;
    }
    // Alt+↑/↓ moves the focused row (keyboard alternative to dragging).
    if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      const up = e.key === "ArrowUp";
      const row = rows[r];
      const target = rows[up ? r - 1 : r + 1];
      if (reorderOn && row && target && canEdit(row.original)) {
        e.preventDefault();
        move(row.id, target.id, up ? "before" : "after");
        focusCell(up ? r - 1 : r + 1, c);
      }
      return;
    }
    const maxR = rows.length - 1;
    const maxC = visibleCols.length - 1;
    const moves: Record<string, [number, number]> = {
      ArrowUp: [Math.max(0, r - 1), c],
      ArrowDown: [Math.min(maxR, r + 1), c],
      ArrowLeft: [r, Math.max(0, c - 1)],
      ArrowRight: [r, Math.min(maxC, c + 1)],
      Home: [r, 0],
      End: [r, maxC],
    };
    if (moves[e.key]) {
      e.preventDefault();
      const [nr] = moves[e.key];
      setCellSel(null);
      anchorRef.current = rows[nr]?.id ?? null;
      focusCell(...moves[e.key]);
    } else if (e.key === "Enter" || e.key === "F2") {
      e.preventDefault();
      const row = rows[r];
      const col = visibleCols[c];
      if (row && col) activate(row.original, col.id, "key");
    }
  };

  /* ---------------------------------------------------------------- reorder (drag & drop) */

  // Manual order only makes sense when rows are shown in that order (Sr No ascending, or unsorted).
  const manualOrder = sorting.length === 0 || (sorting[0].id === "srNo" && !sorting[0].desc);
  const reorderOn = reorderable && manualOrder && !!sprint && sprint.status !== "closed";
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropHint, setDropHint] = useState<{ id: string; pos: "before" | "after" } | null>(null);

  const move = useCallback(
    (movedId: string, targetId: string, pos: "before" | "after") => {
      const plan = planMove(tasks, movedId, targetId, pos);
      if (plan.kind === "none") return;
      const writes = plan.kind === "one" ? [{ id: plan.id, order: plan.order }] : plan.orders;
      setTaskOrders(writes, actor.uid).catch((err) => notifyError(err, "Couldn't reorder"));
    },
    [tasks, actor.uid],
  );

  const dropPos = (e: React.DragEvent<HTMLElement>): "before" | "after" => {
    const rect = e.currentTarget.getBoundingClientRect();
    return e.clientY < rect.top + rect.height / 2 ? "before" : "after";
  };
  const endDrag = () => {
    setDragId(null);
    setDropHint(null);
  };

  /* ---------------------------------------------------------------- quick add */

  const [quickTitle, setQuickTitle] = useState("");
  const [adding, setAdding] = useState(false);
  const canAdd = !!sprint && canCreateTask(actor, sprint);
  const activeAppTypes = appTypes.filter((a) => a.active);

  const quickAdd = async () => {
    const title = quickTitle.trim();
    if (!title || adding) return;
    const last = readStorage(LAST_APP_TYPE_KEY);
    const appTypeId = activeAppTypes.find((a) => a.id === last)?.id ?? activeAppTypes[0]?.id;
    if (!appTypeId) {
      toast.error("No active App Types yet. An admin needs to create one first.");
      return;
    }
    setAdding(true);
    try {
      const created = await createTask(
        {
          title,
          sprintId: sprint!.id,
          appTypeId,
          type: "task",
          status: sprint!.id === BACKLOG_ID ? "pending" : "in_progress",
          priority: "medium",
          ...quickAddDefaults,
        },
        actor.uid,
      );
      setQuickTitle("");
      toast.success(`${created.taskKey} created`, {
        action: {
          label: "Open",
          onClick: () => onOpenTask(created.taskKey),
        },
      });
    } catch (err) {
      notifyError(err, "Couldn't create task");
    } finally {
      setAdding(false);
    }
  };

  /* ---------------------------------------------------------------- render */

  const totalWidth = visibleCols.reduce((sum, c) => sum + (colById.get(c.id)?.width ?? 100), 0);

  const renderEditor = (task: Task, cfg: ColConfig, r: number, c: number) => {
    const field = cfg.field!;
    const commit = (value: unknown) => {
      save(task, field, field === "environment" ? (value ?? "") : value);
      stopEditing(r, c);
    };
    const cancel = () => stopEditing(r, c);
    const current = task[field];
    switch (cfg.editor) {
      case "title":
        return <TitleCellEditor initial={String(current ?? "")} onCommit={commit} onCancel={cancel} />;
      case "text":
        return <TextCellEditor initial={String(current ?? "")} onCommit={commit} onCancel={cancel} required={cfg.required} />;
      case "assignees":
        return <AssigneeCellEditor initial={task.assigneeIds} onCommit={commit} />;
      case "textarea":
        return <TextareaCellEditor initial={String(current ?? "")} onCommit={commit} onCancel={cancel} />;
      case "number":
        return <NumberCellEditor initial={(current as number | null) ?? null} onCommit={commit} onCancel={cancel} />;
      case "date":
        return <DateCellEditor initial={(current as string | null) ?? null} onCommit={commit} onCancel={cancel} />;
      case "select": {
        const o = cfg.options!(task);
        return (
          <SelectCellEditor
            initial={(current as string | null) ?? null}
            onCommit={commit}
            onCancel={cancel}
            options={o.options}
            allowNone={o.allowNone}
            noneLabel={o.noneLabel}
          />
        );
      }
      default:
        return null;
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">{toolbar}</div>
        {/* count at the top, where it's seen as soon as a filter is applied */}
        <span
          aria-label="Task count"
          aria-live="polite"
          className={cn(
            "rounded-md px-2 py-1 text-sm whitespace-nowrap tabular-nums",
            filtered.length === tasks.length ? "text-muted-foreground" : "bg-primary/10 font-medium text-foreground",
          )}
        >
          {filtered.length === tasks.length ? `${tasks.length} tasks` : `${filtered.length} of ${tasks.length} tasks`}
        </span>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" className="hidden md:inline-flex">
              <Columns3 /> Columns
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="max-h-96 w-64 overflow-y-auto">
            <DropdownMenuLabel>Show and order columns</DropdownMenuLabel>
            <DropdownMenuSeparator />
            {table
              .getAllLeafColumns()
              // pinned columns that can't be hidden (Sr No) have nothing to offer here
              .filter((col) => !pinned.includes(col.id) || col.getCanHide())
              .sort((a, b) => columnOrder.indexOf(a.id) - columnOrder.indexOf(b.id)) // definition order otherwise
              .map((col, _, list) => {
                const label = colById.get(col.id)?.label;
                const movableIds = list.map((c) => c.id).filter((id) => !pinned.includes(id));
                const i = movableIds.indexOf(col.id);
                const shift = (delta: -1 | 1) => updateOrder(shiftColumn(columnOrder, col.id, delta, movableIds, pinned));
                const checkbox = (
                  <DropdownMenuCheckboxItem
                    className="flex-1"
                    checked={col.getIsVisible()}
                    disabled={!col.getCanHide()}
                    onSelect={(e) => e.preventDefault()}
                    onCheckedChange={(v) => updateVisibility({ ...columnVisibility, [col.id]: !!v })}
                  >
                    {label}
                  </DropdownMenuCheckboxItem>
                );
                if (i < 0)
                  return (
                    <div key={col.id} className="flex items-center" title="Pinned to the left">
                      {checkbox}
                      <span className="w-16 pr-2 text-right text-[11px] text-muted-foreground">pinned</span>
                    </div>
                  );
                return (
                  <div
                    key={col.id}
                    data-column-menu-row={col.id}
                    className={cn(
                      "flex items-center",
                      menuDrag === col.id && "opacity-50",
                      menuHint?.id === col.id &&
                        (menuHint.pos === "before" ? "shadow-[inset_0_2px_0_0_var(--primary)]" : "shadow-[inset_0_-2px_0_0_var(--primary)]"),
                    )}
                    onDragOver={
                      menuDrag
                        ? (e) => {
                            e.preventDefault();
                            const rect = e.currentTarget.getBoundingClientRect();
                            const pos = e.clientY < rect.top + rect.height / 2 ? "before" : "after";
                            if (menuHint?.id !== col.id || menuHint.pos !== pos) setMenuHint({ id: col.id, pos });
                          }
                        : undefined
                    }
                    onDrop={
                      menuDrag
                        ? (e) => {
                            e.preventDefault();
                            const rect = e.currentTarget.getBoundingClientRect();
                            updateOrder(moveColumn(columnOrder, menuDrag, col.id, e.clientY < rect.top + rect.height / 2 ? "before" : "after", pinned));
                            setMenuDrag(null);
                            setMenuHint(null);
                          }
                        : undefined
                    }
                  >
                    {/* drag the grip to reorder (the arrows do the same one step at a time) */}
                    <span
                      draggable
                      role="button"
                      aria-label={`Drag ${label} to reorder`}
                      title="Drag to reorder"
                      className="cursor-grab px-1 text-muted-foreground active:cursor-grabbing"
                      onPointerDown={(e) => e.stopPropagation()}
                      onDragStart={(e) => {
                        e.dataTransfer.effectAllowed = "move";
                        e.dataTransfer.setData("text/plain", col.id);
                        setMenuDrag(col.id);
                      }}
                      onDragEnd={() => {
                        setMenuDrag(null);
                        setMenuHint(null);
                      }}
                    >
                      <GripVertical className="size-3.5" />
                    </span>
                    {checkbox}
                    <DropdownMenuItem
                      className="px-1.5"
                      disabled={i === 0}
                      aria-label={`Move ${label} left`}
                      title="Move left"
                      onSelect={(e) => {
                        e.preventDefault();
                        shift(-1);
                      }}
                    >
                      <ChevronUp />
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      className="px-1.5"
                      disabled={i === movableIds.length - 1}
                      aria-label={`Move ${label} right`}
                      title="Move right"
                      onSelect={(e) => {
                        e.preventDefault();
                        shift(1);
                      }}
                    >
                      <ChevronDown />
                    </DropdownMenuItem>
                  </div>
                );
              })}
            <DropdownMenuSeparator />
            <DropdownMenuItem
              disabled={!savedOrder}
              onSelect={(e) => {
                e.preventDefault();
                updateOrder(null);
              }}
            >
              <RotateCcw /> Reset column order
            </DropdownMenuItem>
            <p className="px-2 pt-1 pb-1.5 text-[11px] text-muted-foreground">
              Drag the grips here, or drag the column headers in the table. Saved in this browser.
            </p>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {isMobile && (
        <>
          <MobileFilterBar
            sorting={sorting}
            onSort={(colId, dir) => setSorting(dir ? [{ id: colId, desc: dir === "desc" }] : [{ id: "srNo", desc: false }])}
            filters={filters}
            onFiltersChange={onFiltersChange}
            noFilterFor={noFilterFor}
            showRelease={showRelease}
          />
          <div className="min-h-0 flex-1 overflow-y-auto">
            {loading ? (
              <Skeleton className="h-40" />
            ) : rows.length === 0 ? (
              emptyState
            ) : (
              <MobileTaskList
                tasks={rows.map((r) => r.original)}
                srNo={srNo}
                showRelease={showRelease}
                flashing={flashing}
                onOpenTask={(key) => onOpenTask(key)}
              />
            )}
          </div>
        </>
      )}

      {!isMobile && selectedTasks.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-primary/40 bg-primary/5 px-3 py-2 text-sm" role="region" aria-label="Selected tasks">
          <span className="font-medium">
            {selectedTasks.length} task{selectedTasks.length === 1 ? "" : "s"} selected
          </span>
          <Button size="sm" onClick={() => onMoveTasks?.(selectedTasks)}>
            <MoveRight /> Move to…
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
            Clear selection
          </Button>
        </div>
      )}

      {/* fills the space left on screen; the page itself doesn't scroll, the table does */}
      {!isMobile && (
      <>
      <div className="relative min-h-48 flex-1 overflow-auto rounded-lg border">
        <table
          ref={tableRef}
          role="grid"
          aria-label="Tasks"
          aria-rowcount={rows.length}
          className="w-full border-separate border-spacing-0 text-sm"
          style={{ minWidth: totalWidth }}
          onKeyDown={onGridKeyDown}
          onCopy={onGridCopy}
          onPaste={onGridPaste}
        >
          <thead>
            {table.getHeaderGroups().map((hg) => (
              <tr key={hg.id}>
                {hg.headers.map((h) => {
                  const cfg = colById.get(h.column.id)!;
                  const sorted = h.column.getIsSorted();
                  const left = stickyLeft.get(h.column.id);
                  const movable = !pinned.includes(h.column.id);
                  const colId = h.column.id;
                  return (
                    <th
                      key={h.id}
                      scope="col"
                      data-column={colId}
                      aria-sort={sorted === "asc" ? "ascending" : sorted === "desc" ? "descending" : "none"}
                      className={cn(
                        "sticky top-0 z-20 border-b bg-muted px-2 py-1.5 text-left text-xs font-medium whitespace-nowrap text-muted-foreground",
                        left !== undefined && "z-30",
                        movable && "cursor-grab active:cursor-grabbing",
                        colDrag === colId && "opacity-50",
                        // drop indicator: an inset line, nothing moves
                        colHint?.id === colId &&
                          (colHint.pos === "before" ? "shadow-[inset_2px_0_0_0_var(--primary)]" : "shadow-[inset_-2px_0_0_0_var(--primary)]"),
                      )}
                      style={{ width: cfg.width, minWidth: cfg.width, left }}
                      draggable={movable}
                      onDragStart={
                        movable
                          ? (e) => {
                              e.dataTransfer.effectAllowed = "move";
                              e.dataTransfer.setData("text/plain", colId);
                              setColDrag(colId);
                            }
                          : undefined
                      }
                      onDragEnd={endColDrag}
                      onDragOver={
                        colDrag && movable
                          ? (e) => {
                              e.preventDefault();
                              e.dataTransfer.dropEffect = "move";
                              const pos = colDropPos(e);
                              if (colHint?.id !== colId || colHint.pos !== pos) setColHint({ id: colId, pos });
                            }
                          : undefined
                      }
                      onDrop={
                        colDrag && movable
                          ? (e) => {
                              e.preventDefault();
                              updateOrder(moveColumn(columnOrder, colDrag, colId, colDropPos(e), pinned));
                              endColDrag();
                            }
                          : undefined
                      }
                    >
                      <span className="inline-flex items-center gap-1.5">
                        {colId === "srNo" && selectable && (
                          <Checkbox
                            checked={allSelected ? true : selectedTasks.length > 0 ? "indeterminate" : false}
                            onCheckedChange={(v) => setSelected(v ? new Set(rows.map((r) => r.id)) : new Set())}
                            aria-label="Select all shown tasks"
                            disabled={rows.length === 0}
                          />
                        )}
                        <HeaderMenu
                          colId={colId}
                          label={flexRender(h.column.columnDef.header, h.getContext())}
                          sorted={sorted}
                          onSort={(dir) => setSorting(dir ? [{ id: colId, desc: dir === "desc" }] : [{ id: "srNo", desc: false }])}
                          filters={filters}
                          onFiltersChange={onFiltersChange && !noFilterFor.includes(colId) ? onFiltersChange : undefined}
                        />
                      </span>
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>
          <tbody>
            {loading &&
              Array.from({ length: 6 }).map((_, i) => (
                <tr key={`sk-${i}`}>
                  {visibleCols.map((col) => (
                    <td key={col.id} className="border-b px-2 py-2.5">
                      <Skeleton className="h-4 w-full" />
                    </td>
                  ))}
                </tr>
              ))}

            {!loading && rows.length === 0 && (
              <tr>
                <td colSpan={visibleCols.length} className="p-4">
                  {emptyState}
                </td>
              </tr>
            )}

            {!loading &&
              rows.map((row, r) => {
                const task = row.original;
                const editable = canEdit(task);
                return (
                  <tr
                    key={row.id}
                    aria-rowindex={r + 1}
                    data-task-key={task.taskKey}
                    className={cn("group", flashing.has(task.id) && "row-flash")}
                    onDragOver={
                      dragId
                        ? (e) => {
                            e.preventDefault();
                            e.dataTransfer.dropEffect = "move";
                            const pos = dropPos(e);
                            if (dropHint?.id !== task.id || dropHint.pos !== pos) setDropHint({ id: task.id, pos });
                          }
                        : undefined
                    }
                    onDrop={
                      dragId
                        ? (e) => {
                            e.preventDefault();
                            move(dragId, task.id, dropPos(e));
                            endDrag();
                          }
                        : undefined
                    }
                  >
                    {row.getVisibleCells().map((cell, c) => {
                      const cfg = colById.get(cell.column.id)!;
                      const isEditing = editing?.rowId === task.id && editing.colId === cfg.id;
                      const left = stickyLeft.get(cfg.id);
                      const cellEditable = editable && !!cfg.editor && (cfg.applicable?.(task) ?? true);
                      return (
                        <td
                          key={cell.id}
                          data-cell={`${r}:${c}`}
                          role="gridcell"
                          tabIndex={focus.r === r && focus.c === c ? 0 : -1}
                          aria-readonly={!cellEditable}
                          aria-selected={cellSel?.colId === cfg.id && selIds.has(task.id) ? true : undefined}
                          onFocus={() => setFocus({ r, c })}
                          onMouseDown={(e) => {
                            focusBeforeClick.current = focus;
                            if (e.shiftKey) e.preventDefault(); // no text selection on Shift+click
                          }}
                          onClick={(e) => {
                            if (isEditing) return;
                            if ((e.shiftKey || e.ctrlKey || e.metaKey) && cfg.field) {
                              pickCell(e, task, cfg);
                              return;
                            }
                            setCellSel(null);
                            anchorRef.current = task.id;
                            activate(task, cfg.id, "click");
                          }}
                          onDoubleClick={() => {
                            if (cfg.id !== "title") return;
                            setEditing(null); // the first click started editing; a double-click opens the task window
                            onOpenTask(task.taskKey);
                          }}
                          className={cn(
                            "h-9 border-b bg-background px-2 py-1.5 align-top outline-none group-hover:bg-[color-mix(in_oklch,var(--muted)_50%,var(--background))] focus:ring-2 focus:ring-ring focus:ring-inset",
                            cfg.wrap ? "whitespace-normal" : "whitespace-nowrap",
                            left !== undefined && "sticky z-10",
                            cfg.id === lastStickyId && "border-r",
                            cellEditable || cfg.opensPanel ? "cursor-pointer" : "cursor-default",
                            isEditing && "p-0.5",
                            cellSel?.colId === cfg.id && selIds.has(task.id) && "!bg-[color-mix(in_oklch,var(--primary)_16%,var(--background))]",
                            copiedCell?.rowId === task.id && copiedCell.colId === cfg.id && "outline-2 -outline-offset-2 outline-primary outline-dashed",
                            dragId === task.id && "opacity-50",
                            // drop indicator: an inset line, so nothing moves or changes position
                            dropHint?.id === task.id &&
                              (dropHint.pos === "before"
                                ? "shadow-[inset_0_2px_0_0_var(--primary)]"
                                : "shadow-[inset_0_-2px_0_0_var(--primary)]"),
                          )}
                          style={{ width: cfg.width, minWidth: cfg.width, maxWidth: cfg.width, left }}
                        >
                          {cfg.id === "srNo" && selectable && !isEditing && (
                            <Checkbox
                              className="float-left mt-0.5 mr-1.5"
                              checked={selected.has(task.id)}
                              onCheckedChange={(v) => toggleSelected(task.id, !!v)}
                              onClick={(e) => e.stopPropagation()}
                              aria-label={`Select ${task.taskKey}`}
                            />
                          )}
                          {isEditing ? (
                            renderEditor(task, cfg, r, c)
                          ) : cfg.id === "srNo" && reorderOn && editable ? (
                            <span className="flex items-center gap-1">
                              <span
                                draggable
                                role="button"
                                aria-label={`Drag to reorder ${task.taskKey}`}
                                title="Drag to reorder (or Alt+↑/↓)"
                                data-drag-handle
                                className="-ml-1 cursor-grab text-muted-foreground opacity-40 group-hover:opacity-100 active:cursor-grabbing"
                                onClick={(e) => e.stopPropagation()}
                                onDragStart={(e) => {
                                  e.dataTransfer.effectAllowed = "move";
                                  e.dataTransfer.setData("text/plain", task.taskKey);
                                  const tr = e.currentTarget.closest("tr");
                                  if (tr) e.dataTransfer.setDragImage(tr, 24, 16);
                                  setDragId(task.id);
                                }}
                                onDragEnd={endDrag}
                              >
                                <GripVertical className="size-3.5" />
                              </span>
                              {cfg.render(task)}
                            </span>
                          ) : (
                            cfg.render(task)
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}

            {canAdd && !loading && (
              <tr>
                <td colSpan={visibleCols.length} className="bg-background p-0">
                  <div className="sticky left-0 flex w-full max-w-[min(100%,48rem)] items-center gap-2 px-2 py-1.5">
                    <Plus className="size-4 shrink-0 text-muted-foreground" />
                    <input
                      value={quickTitle}
                      onChange={(e) => setQuickTitle(e.target.value)}
                      onKeyDown={(e) => {
                        e.stopPropagation();
                        if (e.key === "Enter") void quickAdd();
                        if (e.key === "Escape") setQuickTitle("");
                      }}
                      disabled={adding}
                      placeholder="Add a task: type a title and press Enter"
                      aria-label="Quick add task"
                      className="h-7 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
                    />
                  </div>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="text-xs text-muted-foreground">
        Click a task title to edit it, double-click to open it · Arrow keys move, Enter edits, Esc cancels · Ctrl+C copies a
        cell; Shift/Ctrl+click picks cells in the same column, Ctrl+V pastes into them · Ctrl+Z undoes, Ctrl+Y redoes
        {reorderOn && " · Drag the grip or press Alt+↑/↓ to reorder"}
        {reorderable && !manualOrder && " · Sort by Sr No to reorder"}
      </div>
      </>
      )}
    </div>
  );
}
