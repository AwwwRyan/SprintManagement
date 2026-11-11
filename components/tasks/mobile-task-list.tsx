"use client";

/**
 * The task table on a phone: one card per task (title first, then status, priority, category,
 * app, environment, assignees, due date). Tapping a card opens the task panel, where everything
 * is edited. Filters and sorting use the same menus as the table's column headers.
 */
import type { SortingState } from "@tanstack/react-table";
import { CalendarDays } from "lucide-react";
import { useData } from "@/components/providers/data-provider";
import { cn } from "@/lib/utils";
import { type TaskFilters } from "@/lib/task-filters";
import { AppTypeBadge, CarryBadge, PriorityBadge, ReleaseChip, StatusBadge, TypeBadge } from "@/components/common/badges";
import { AssigneeStack } from "./assignee-picker";
import { HeaderMenu } from "./column-filters";
import type { Task } from "@/types";

/** Columns offered as filter / sort buttons on a phone, in this order. */
const MOBILE_FILTER_COLUMNS: { id: string; label: string }[] = [
  { id: "status", label: "Status" },
  { id: "priority", label: "Priority" },
  { id: "type", label: "Category" },
  { id: "appTypeId", label: "App Type" },
  { id: "assigneeIds", label: "Assignees" },
  { id: "sprintId", label: "Release" },
  { id: "environment", label: "Environment" },
  { id: "moduleId", label: "Module" },
  { id: "dueDate", label: "Due date" },
  { id: "srNo", label: "Sr No" },
];

export function MobileFilterBar({
  sorting,
  onSort,
  filters,
  onFiltersChange,
  noFilterFor,
  showRelease,
}: {
  sorting: SortingState;
  onSort: (colId: string, dir: "asc" | "desc" | null) => void;
  filters: TaskFilters;
  onFiltersChange?: (f: TaskFilters) => void;
  noFilterFor: string[];
  showRelease: boolean;
}) {
  const cols = MOBILE_FILTER_COLUMNS.filter((c) => (c.id === "sprintId" ? showRelease : true));
  return (
    <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1" role="group" aria-label="Sort and filter">
      {cols.map((c) => {
        const s = sorting.find((x) => x.id === c.id);
        return (
          <span key={c.id} className="shrink-0 rounded-md border bg-muted/50 px-2 py-1 text-xs font-medium">
            <HeaderMenu
              colId={c.id}
              label={c.label}
              sorted={s ? (s.desc ? "desc" : "asc") : false}
              onSort={(dir) => onSort(c.id, dir)}
              filters={filters}
              onFiltersChange={onFiltersChange && !noFilterFor.includes(c.id) ? onFiltersChange : undefined}
            />
          </span>
        );
      })}
    </div>
  );
}

export function MobileTaskList({
  tasks,
  srNo,
  showRelease,
  flashing,
  onOpenTask,
}: {
  tasks: Task[];
  srNo: Map<string, number>;
  showRelease: boolean;
  flashing: Set<string>;
  onOpenTask: (taskKey: string) => void;
}) {
  const { appTypeById, sprintById } = useData();
  return (
    <ul className="grid gap-2" aria-label="Tasks">
      {tasks.map((t) => (
        <li key={t.id} data-task-key={t.taskKey} className={cn(flashing.has(t.id) && "row-flash")}>
          <button
            type="button"
            onClick={() => onOpenTask(t.taskKey)}
            className="grid w-full gap-2 rounded-lg border bg-card p-3 text-left transition-colors active:bg-muted"
          >
            <span className="flex items-center gap-2 text-xs text-muted-foreground">
              <span className="tabular-nums">#{srNo.get(t.id)}</span>
              <span className="font-mono">{t.taskKey}</span>
              {showRelease && <ReleaseChip sprint={sprintById.get(t.sprintId)} />}
              <span className="ml-auto">
                <StatusBadge status={t.status} />
              </span>
            </span>
            <span className="font-medium break-words">{t.title}</span>
            <span className="flex flex-wrap items-center gap-1.5">
              <PriorityBadge priority={t.priority} />
              <TypeBadge type={t.type} />
              <AppTypeBadge appType={appTypeById.get(t.appTypeId)} />
              {t.environment && <span className="rounded-md border px-1.5 py-0.5 text-xs text-muted-foreground">{t.environment}</span>}
              <CarryBadge count={t.carryOverCount} />
            </span>
            {(t.assigneeIds.length > 0 || t.dueDate) && (
              <span className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                <AssigneeStack ids={t.assigneeIds} wrap />
                {t.dueDate && (
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <CalendarDays className="size-3.5" /> {t.dueDate}
                  </span>
                )}
              </span>
            )}
          </button>
        </li>
      ))}
    </ul>
  );
}
