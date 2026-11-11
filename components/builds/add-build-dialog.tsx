"use client";

/** "Add a build": which app, Staging or Demo, the version, the download link, and what's in it. */
import { useMemo, useState } from "react";
import { Loader2, Search } from "lucide-react";
import { toast } from "sonner";
import { useCurrentUser } from "@/components/providers/auth-provider";
import { useData } from "@/components/providers/data-provider";
import { useSprintTasks } from "@/lib/hooks/use-tasks";
import { buildFormSchema, BUILD_LIMITS, type BuildForm } from "@/lib/builds";
import { createBuild } from "@/lib/services/builds";
import { notifyError } from "@/lib/notify";
import { BUILD_ENVIRONMENTS, BUILDS_SHOWN } from "@/lib/constants";
import { sortSprints } from "@/lib/sprint-utils";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/common/field";
import { BuildHowToDialog } from "./build-how-to";
import { AppTypeBadge, StatusBadge } from "@/components/common/badges";
import type { Build } from "@/types";

const NO_RELEASE = "__none__";
type Errors = Partial<Record<keyof BuildForm, string>>;

/** Tasks of the chosen release for the build's app (or all apps), searchable, ticked into the build. */
function TaskPicker({
  sprintId,
  appTypeId,
  value,
  onChange,
}: {
  sprintId: string;
  appTypeId: string;
  value: string[];
  onChange: (ids: string[], keys: string[]) => void;
}) {
  const { actor } = useCurrentUser();
  const { appTypeById } = useData();
  const live = useSprintTasks(sprintId, actor.uid);
  const [q, setQ] = useState("");
  const [allApps, setAllApps] = useState(false);
  const appName = appTypeById.get(appTypeId)?.name ?? "this app";
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return live.tasks.filter(
      (t) =>
        (allApps || t.appTypeId === appTypeId || value.includes(t.id)) &&
        (!needle || t.taskKey.toLowerCase().includes(needle) || t.title.toLowerCase().includes(needle)),
    );
  }, [live.tasks, q, allApps, appTypeId, value]);
  const keyOf = useMemo(() => new Map(live.tasks.map((t) => [t.id, t.taskKey])), [live.tasks]);
  const toggle = (id: string, on: boolean) => {
    const ids = on ? [...value, id] : value.filter((x) => x !== id);
    onChange(ids, ids.map((x) => keyOf.get(x) ?? ""));
  };
  if (live.loading) return <p className="text-xs text-muted-foreground">Loading tasks…</p>;
  if (live.tasks.length === 0) return <p className="text-xs text-muted-foreground">This release has no tasks.</p>;
  return (
    <div className="grid gap-1.5">
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-48 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by number or title" className="h-8 pl-8" aria-label="Search tasks" />
        </div>
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          <Switch checked={allApps} onCheckedChange={setAllApps} aria-label="Show tasks of all apps" />
          Show all apps
        </label>
      </div>
      <div className="grid max-h-72 gap-0.5 overflow-x-hidden overflow-y-auto rounded-md border p-1" role="group" aria-label="Tasks in this build">
        {shown.map((t) => (
          <label key={t.id} className="flex cursor-pointer items-start gap-2 rounded px-1.5 py-1.5 text-sm hover:bg-muted">
            <Checkbox className="mt-0.5" checked={value.includes(t.id)} onCheckedChange={(c) => toggle(t.id, !!c)} aria-label={t.taskKey} />
            <span className="w-16 shrink-0 pt-0.5 font-mono text-xs text-muted-foreground">{t.taskKey}</span>
            <span className="min-w-0 flex-1 break-words">{t.title}</span>
            <span className="flex shrink-0 items-center gap-1">
              {allApps && <AppTypeBadge appType={appTypeById.get(t.appTypeId)} />}
              <StatusBadge status={t.status} />
            </span>
          </label>
        ))}
        {shown.length === 0 && (
          <p className="px-1.5 py-1 text-xs text-muted-foreground">
            {q.trim() ? "No task matches." : `No ${appName} tasks in this release. Turn on "Show all apps" to pick from every app.`}
          </p>
        )}
      </div>
      <p className="text-xs text-muted-foreground">{value.length} picked</p>
    </div>
  );
}

export function AddBuildDialog({
  open,
  onOpenChange,
  defaults,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  defaults?: { appTypeId?: string; environment?: Build["environment"] };
}) {
  const { actor } = useCurrentUser();
  const { appTypes, sprints, activeSprint } = useData();
  const activeApps = appTypes.filter((a) => a.active);
  const blank = (): BuildForm => ({
    appTypeId: defaults?.appTypeId ?? activeApps[0]?.id ?? "",
    environment: defaults?.environment ?? "Staging",
    version: "",
    url: "",
    sprintId: activeSprint?.id ?? null,
    notes: "",
    taskIds: [],
  });
  const [form, setForm] = useState<BuildForm>(blank);
  const [taskKeys, setTaskKeys] = useState<string[]>([]);
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);
  const [howTo, setHowTo] = useState(false);
  const set = <K extends keyof BuildForm>(k: K, v: BuildForm[K]) => setForm((f) => ({ ...f, [k]: v }));

  // fresh form each time it opens (with the card's app / environment)
  const [lastOpen, setLastOpen] = useState(false);
  const [releaseTouched, setReleaseTouched] = useState(false);
  if (open !== lastOpen) {
    setLastOpen(open);
    if (open) {
      setForm(blank());
      setTaskKeys([]);
      setErrors({});
      setReleaseTouched(false);
    }
  }
  // opened before the apps / active release had loaded: fill them in once they arrive
  const firstAppId = activeApps[0]?.id ?? "";
  const activeId = activeSprint?.id ?? null;
  if (open && !form.appTypeId && firstAppId) set("appTypeId", firstAppId);
  if (open && !releaseTouched && form.sprintId === null && activeId) set("sprintId", activeId);

  const save = async () => {
    const parsed = buildFormSchema.safeParse(form);
    if (!parsed.success) {
      const next: Errors = {};
      for (const issue of parsed.error.issues) {
        const k = issue.path[0] as keyof BuildForm;
        next[k] ??= issue.message;
      }
      setErrors(next);
      return;
    }
    setSaving(true);
    try {
      await createBuild(parsed.data, taskKeys, actor.uid);
      const app = appTypes.find((a) => a.id === parsed.data.appTypeId)?.name ?? "the app";
      toast.success(`Added ${parsed.data.environment} build ${parsed.data.version} for ${app}`, {
        description: `The page shows the last ${BUILDS_SHOWN} builds of each app per environment.`,
      });
      onOpenChange(false);
    } catch (err) {
      notifyError(err, "Couldn't add the build");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Add a build</DialogTitle>
          <DialogDescription>Share the build on Teams as usual, then paste its Teams link here so everyone finds the latest one.</DialogDescription>
        </DialogHeader>

        <div className="grid gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="App" error={errors.appTypeId}>
              <Select value={form.appTypeId} onValueChange={(v) => set("appTypeId", v)}>
                <SelectTrigger aria-label="App">
                  <SelectValue placeholder="Choose the app" />
                </SelectTrigger>
                <SelectContent position="popper">
                  {activeApps.map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {a.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Environment" error={errors.environment}>
              <Select value={form.environment} onValueChange={(v) => set("environment", v as Build["environment"])}>
                <SelectTrigger aria-label="Environment">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper">
                  {BUILD_ENVIRONMENTS.map((e) => (
                    <SelectItem key={e} value={e}>
                      {e}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </div>

          <Field label="Version" htmlFor="build-version" error={errors.version} hint="As shown in the app, e.g. 2.4.1 (182)">
            <Input id="build-version" value={form.version} maxLength={BUILD_LIMITS.version} onChange={(e) => set("version", e.target.value)} />
          </Field>

          <Field label="Teams link" htmlFor="build-url" error={errors.url}>
            <Input id="build-url" value={form.url} placeholder="https://teams.microsoft.com/…" inputMode="url" onChange={(e) => set("url", e.target.value)} />
            {!errors.url && (
              <p className="text-xs text-muted-foreground">
                In Teams, open the file&rsquo;s menu (⋯) and choose Copy link.{" "}
                <button type="button" className="font-medium text-foreground underline underline-offset-2" onClick={() => setHowTo(true)}>
                  Show me how
                </button>
              </p>
            )}
          </Field>

          <Field label="Release" hint="The release this build is for (optional)">
            <Select
              value={form.sprintId ?? NO_RELEASE}
              onValueChange={(v) => {
                set("sprintId", v === NO_RELEASE ? null : v);
                setReleaseTouched(true);
                set("taskIds", []);
                setTaskKeys([]);
              }}
            >
              <SelectTrigger aria-label="Release">
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper">
                <SelectItem value={NO_RELEASE}>No release</SelectItem>
                {sortSprints(sprints).map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name}
                    {s.status === "active" ? " (active)" : s.status === "closed" ? " (closed)" : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>

          {form.sprintId && (
            <Field label="Tasks in this build" error={errors.taskIds} hint="Optional: what testers should check">
              <TaskPicker
                sprintId={form.sprintId}
                appTypeId={form.appTypeId}
                value={form.taskIds}
                onChange={(ids, keys) => {
                  set("taskIds", ids);
                  setTaskKeys(keys);
                }}
              />
            </Field>
          )}

          <Field label="Release notes" htmlFor="build-notes" error={errors.notes}>
            <Textarea
              id="build-notes"
              rows={4}
              value={form.notes}
              maxLength={BUILD_LIMITS.notes}
              placeholder="What changed, what to test, known issues"
              onChange={(e) => set("notes", e.target.value)}
            />
          </Field>
        </div>

        <BuildHowToDialog open={howTo} onOpenChange={setHowTo} />
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={save} disabled={saving}>
            {saving && <Loader2 className="animate-spin" />} Add build
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
