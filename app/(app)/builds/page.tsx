"use client";

/**
 * Builds: the latest Staging and Demo builds of every app, so testers and demos use the right one.
 * Each build is a download link (the files live in Teams / OneDrive / Drive / TestFlight).
 */
import { useState } from "react";
import Link from "next/link";
import { format } from "date-fns";
import { ChevronRight, CircleHelp, Copy, ExternalLink, Package, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useCurrentUser } from "@/components/providers/auth-provider";
import { useData } from "@/components/providers/data-provider";
import { useBuildTasks, useLatestBuilds } from "@/lib/hooks/use-builds";
import { canAddBuild, canDeleteBuild } from "@/lib/permissions";
import { deleteBuild } from "@/lib/services/builds";
import { notifyError } from "@/lib/notify";
import { BUILD_ENVIRONMENTS, BUILDS_SHOWN } from "@/lib/constants";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { AppTypeBadge, ReleaseChip, StatusBadge } from "@/components/common/badges";
import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { EmptyState } from "@/components/common/empty-state";
import { PageHeader } from "@/components/common/page-header";
import { AddBuildDialog } from "@/components/builds/add-build-dialog";
import { BuildHowToDialog } from "@/components/builds/build-how-to";
import type { AppType, Build } from "@/types";

/** The build's tasks (titles + current status), loaded when the card is opened. */
function BuildTasks({ build }: { build: Build }) {
  const { tasks, loading, error } = useBuildTasks(build.taskIds, true);
  if (loading) return <Skeleton className="h-16" />;
  if (error) return <p className="text-xs text-destructive">Couldn&rsquo;t load the tasks.</p>;
  const missing = build.taskIds.length - tasks.length;
  return (
    <div className="grid gap-1">
      <ul className="grid gap-0.5" aria-label={`Tasks in build ${build.version}`}>
        {tasks.map((t) => (
          <li key={t.id}>
            <Link
              href={`/releases/${t.sprintId}?task=${t.taskKey}`}
              className="flex items-start gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-muted"
              onClick={(e) => e.stopPropagation()}
            >
              <span className="min-w-0 flex-1 break-words">{t.title}</span>
              <StatusBadge status={t.status} />
            </Link>
          </li>
        ))}
      </ul>
      {missing > 0 && <p className="px-2 text-xs text-muted-foreground">{missing} task{missing === 1 ? " was" : "s were"} deleted since.</p>}
    </div>
  );
}

function BuildRow({ build, latest, onDelete }: { build: Build; latest: boolean; onDelete?: () => void }) {
  const { userById, sprintById } = useData();
  const [open, setOpen] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(build.url);
      toast.success("Link copied");
    } catch {
      toast.error("Couldn't copy; open the link and copy it from the address bar");
    }
  };
  const sprint = build.sprintId ? sprintById.get(build.sprintId) : undefined;
  const count = build.taskIds.length;
  const expandable = count > 0 || build.notes.length > 0;
  const detailsId = `build-${build.id}-details`;
  return (
    <li
      className={cn(
        "grid gap-2 rounded-lg border p-3 transition-colors",
        latest && "border-primary/50 bg-muted/40",
        expandable && "cursor-pointer hover:border-foreground/30",
      )}
      aria-label={`Build ${build.version}`}
      // tap anywhere on the card (except its buttons and links) to open / close it
      onClick={(e) => {
        if (expandable && !(e.target as HTMLElement).closest("a, button")) setOpen((o) => !o);
      }}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold">{build.version}</span>
        {latest && <Badge>Latest</Badge>}
        {sprint && <ReleaseChip sprint={sprint} />}
        <span className="ml-auto flex items-center gap-1">
          <Button asChild size="sm" variant={latest ? "default" : "outline"} className="h-7">
            <a href={build.url} target="_blank" rel="noopener noreferrer">
              <ExternalLink /> Open
            </a>
          </Button>
          <Button size="sm" variant="ghost" className="h-7" onClick={copy} aria-label={`Copy link of ${build.version}`}>
            <Copy /> Copy
          </Button>
          {onDelete && (
            <Button size="icon" variant="ghost" className="size-7 text-muted-foreground" onClick={onDelete} aria-label={`Delete build ${build.version}`}>
              <Trash2 />
            </Button>
          )}
        </span>
      </div>
      <div className="text-xs text-muted-foreground">
        {build.createdAt ? format(build.createdAt.toDate(), "MMM d, yyyy, h:mm a") : "Just now"} · by {userById.get(build.createdBy)?.name ?? "Unknown"}
      </div>
      {build.notes && <p className={cn("text-sm break-words whitespace-pre-line", !open && "line-clamp-2")}>{build.notes}</p>}
      {expandable && (
        <button
          type="button"
          className="-mx-1 flex items-center gap-1 rounded px-1 text-left text-xs font-medium text-muted-foreground hover:text-foreground"
          aria-expanded={open}
          aria-controls={detailsId}
          onClick={() => setOpen((o) => !o)}
        >
          <ChevronRight className={cn("size-3.5 transition-transform", open && "rotate-90")} />
          {count > 0 ? `${count} task${count === 1 ? "" : "s"} in this build` : open ? "Show less" : "Show all notes"}
        </button>
      )}
      {open && count > 0 && (
        <div id={detailsId} className="border-t pt-2">
          <BuildTasks build={build} />
        </div>
      )}
    </li>
  );
}

function EnvironmentColumn({ app, environment, onAdd }: { app: AppType; environment: Build["environment"]; onAdd: () => void }) {
  const { actor } = useCurrentUser();
  const { data: builds, loading, error } = useLatestBuilds(app.id, environment);
  const [toDelete, setToDelete] = useState<Build | null>(null);
  return (
    <section aria-label={`${app.name} ${environment} builds`} className="grid content-start gap-2">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-medium">{environment}</h3>
        {canAddBuild(actor) && (
          <Button size="sm" variant="ghost" className="h-7" onClick={onAdd} aria-label={`Add ${environment} build for ${app.name}`}>
            <Plus /> Add
          </Button>
        )}
      </div>
      {loading ? (
        <Skeleton className="h-20" />
      ) : error ? (
        <p className="text-xs text-destructive">Couldn&rsquo;t load builds. If this says an index is needed, the Firestore indexes need deploying.</p>
      ) : builds.length === 0 ? (
        <p className="rounded-lg border border-dashed p-3 text-xs text-muted-foreground">No {environment} build yet.</p>
      ) : (
        <ul className="grid gap-2">
          {builds.map((b, i) => (
            <BuildRow key={b.id} build={b} latest={i === 0} onDelete={canDeleteBuild(actor, b) ? () => setToDelete(b) : undefined} />
          ))}
        </ul>
      )}
      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(o) => !o && setToDelete(null)}
        title={`Delete build ${toDelete?.version ?? ""}?`}
        description="Only the link here is removed; the file itself stays where it was uploaded."
        confirmLabel="Delete"
        destructive
        onConfirm={async () => {
          if (!toDelete) return;
          try {
            await deleteBuild(toDelete.id);
            toast.success(`Deleted build ${toDelete.version}`);
          } catch (err) {
            notifyError(err, "Couldn't delete the build");
          }
          setToDelete(null);
        }}
      />
    </section>
  );
}

export default function BuildsPage() {
  const { actor } = useCurrentUser();
  const { appTypes, loading } = useData();
  const [adding, setAdding] = useState<{ appTypeId?: string; environment?: Build["environment"] } | null>(null);
  const [howTo, setHowTo] = useState(false);
  const apps = appTypes.filter((a) => a.active);

  return (
    <div className="grid gap-4">
      <PageHeader
        title="Builds"
        description={`The last ${BUILDS_SHOWN} Staging and Demo builds of each app. Use the Latest one for testing and demos.`}
        actions={
          <>
            <Button variant="outline" onClick={() => setHowTo(true)}>
              <CircleHelp /> How to add a build
            </Button>
            {canAddBuild(actor) && (
              <Button onClick={() => setAdding({})}>
                <Plus /> Add a build
              </Button>
            )}
          </>
        }
      />
      {loading ? (
        <Skeleton className="h-64" />
      ) : apps.length === 0 ? (
        <EmptyState icon={Package} title="No apps yet" description="An admin needs to add App Types first." />
      ) : (
        apps.map((app) => (
          <Card key={app.id} className="gap-3 py-4">
            <CardHeader className="px-4">
              <CardTitle className="flex items-center gap-2 text-base">
                <AppTypeBadge appType={app} /> {app.name}
              </CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4 px-4 md:grid-cols-2">
              {BUILD_ENVIRONMENTS.map((env) => (
                <EnvironmentColumn key={env} app={app} environment={env} onAdd={() => setAdding({ appTypeId: app.id, environment: env })} />
              ))}
            </CardContent>
          </Card>
        ))
      )}
      <AddBuildDialog open={adding !== null} onOpenChange={(o) => !o && setAdding(null)} defaults={adding ?? undefined} />
      <BuildHowToDialog open={howTo} onOpenChange={setHowTo} />
    </div>
  );
}
