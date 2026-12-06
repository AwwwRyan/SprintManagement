import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, CornerDownRight, Download, History, LayoutDashboard, Lightbulb, Smartphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PriorityBadge, StatusBadge, TypeBadge } from "@/components/common/badges";
import { cn, readableTextColor } from "@/lib/utils";
import type { Priority, TaskStatus, TaskType } from "@/types";

// The landing page has its own product name; every other screen stays "Release Management" (lib/site.ts).
const LANDING_NAME = "SprintOps";

export const metadata: Metadata = {
  title: { absolute: LANDING_NAME },
  description: "Plan releases, work through bugs together in a live grid, and see how close each release is to shipping.",
};

// Ink-tinted neutrals and one clinical teal accent, light and dark.
const PAGE = "bg-[#f5f7fa] text-[#111827] dark:bg-[#0b0d14] dark:text-[#eef0f5]";
const SURFACE = "bg-white dark:bg-[#11141c]";
const RAISED = "bg-[#eceff4] dark:bg-[#1a1e28]";
const LINE = "border-[#111827]/8 dark:border-white/8";
const SECONDARY = "text-[#4b5565] dark:text-[#a3a9b8]";
const MUTED = "text-[#6b7487] dark:text-[#7a8296]";
const ACCENT_TEXT = "text-teal-700 dark:text-teal-400";

/* ---------- sample data for the previews (not live data) ---------- */

const APPS = {
  DOCTOR: "#1d4ed8",
  USER: "#0f766e",
  "SERVICE-PROVIDER": "#c2410c",
  "QR-PORTAL": "#6d28d9",
} as const;
type App = keyof typeof APPS;

const PEOPLE = {
  Meera: "bg-rose-200 text-rose-900 dark:bg-rose-900 dark:text-rose-100",
  Arjun: "bg-sky-200 text-sky-900 dark:bg-sky-900 dark:text-sky-100",
  Kavya: "bg-amber-200 text-amber-900 dark:bg-amber-900 dark:text-amber-100",
  Rahul: "bg-emerald-200 text-emerald-900 dark:bg-emerald-900 dark:text-emerald-100",
} as const;
type Person = keyof typeof PEOPLE;

const ROWS: { key: string; title: string; app: App; type: TaskType; status: TaskStatus; priority: Priority; who: Person; editing?: Person }[] = [
  { key: "TSK-142", title: "Appointment slots overlap after a reschedule", app: "DOCTOR", type: "bug", status: "in_progress", priority: "high", who: "Arjun" },
  { key: "TSK-151", title: "Pharmacy search ignores the pin code", app: "USER", type: "bug", status: "testing", priority: "critical", who: "Rahul", editing: "Meera" },
  { key: "TSK-163", title: "Show lab report status on the home screen", app: "USER", type: "improvement", status: "dev_done", priority: "medium", who: "Kavya" },
  { key: "TSK-170", title: "Center timings not saved for Sundays", app: "SERVICE-PROVIDER", type: "bug", status: "done", priority: "high", who: "Arjun" },
  { key: "TSK-174", title: "Add consultation fee to the doctor profile", app: "DOCTOR", type: "task", status: "released", priority: "low", who: "Rahul" },
  { key: "TSK-181", title: "QR scan opens the wrong lab", app: "QR-PORTAL", type: "bug", status: "in_progress", priority: "medium", who: "Kavya" },
];

// Release progress: (Ready to Release + Released) ÷ the five progress statuses, as on the dashboard.
const STAGES = [
  { label: "In Progress", count: 9, bar: "bg-blue-500" },
  { label: "Fixed", count: 7, bar: "bg-amber-400" },
  { label: "Testing", count: 6, bar: "bg-purple-500" },
  { label: "Ready to Release", count: 8, bar: "bg-emerald-400" },
  { label: "Released", count: 12, bar: "bg-emerald-600" },
];
const STAGE_TOTAL = STAGES.reduce((n, s) => n + s.count, 0);
const COMPLETE = Math.round(((8 + 12) / STAGE_TOTAL) * 100);

const FLOW: { status: TaskStatus; who: string; body: string }[] = [
  { status: "pending", who: "QA", body: "Reported, waiting for a release" },
  { status: "in_progress", who: "Developer", body: "Picked up and being worked on" },
  { status: "dev_done", who: "Developer", body: "Fix is in, handed back to QA" },
  { status: "testing", who: "QA", body: "Being checked on Staging" },
  { status: "done", who: "QA", body: "Tested and approved" },
  { status: "released", who: "Team", body: "Live for users" },
];

/* ---------- small pieces ---------- */

function AppTag({ app }: { app: App }) {
  return (
    <span
      className="inline-flex items-center whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] font-semibold"
      style={{ backgroundColor: APPS[app], color: readableTextColor(APPS[app]) }}
    >
      {app}
    </span>
  );
}

function Avatar({ name, className }: { name: Person; className?: string }) {
  return (
    <span
      title={name}
      className={cn("inline-flex size-6 items-center justify-center rounded-full text-[11px] font-medium", PEOPLE[name], className)}
    >
      {name[0]}
    </span>
  );
}

function Key({ children }: { children: React.ReactNode }) {
  return <span className={cn("whitespace-nowrap font-mono text-xs tabular-nums", MUTED)}>{children}</span>;
}

function Logo() {
  return (
    <span className="flex items-center gap-2">
      <span className="flex size-7 items-center justify-center rounded-lg bg-[#111827] text-[11px] font-semibold text-white dark:bg-[#eef0f5] dark:text-[#0b0d14]">
        SO
      </span>
      <span className="text-[17px] font-semibold">{LANDING_NAME}</span>
    </span>
  );
}

/* ---------- product previews ---------- */

function ReleaseWindow() {
  return (
    <div
      className={cn(
        "overflow-hidden rounded-2xl border shadow-[0_8px_24px_rgba(17,24,39,0.06)] dark:shadow-none",
        SURFACE,
        LINE,
      )}
    >
      {/* release header */}
      <div className={cn("flex flex-wrap items-center gap-x-4 gap-y-3 border-b px-5 py-4", LINE)}>
        <div className="flex items-center gap-3">
          <span className="text-[15px] font-semibold">Release 14</span>
          <span className="rounded-md bg-emerald-100 px-1.5 py-0.5 text-xs font-medium text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
            Active
          </span>
          <Key>Ships 18 Dec</Key>
        </div>
        <div className="ml-auto flex items-center gap-3">
          <div className="flex -space-x-1.5">
            {(Object.keys(PEOPLE) as Person[]).map((p) => (
              <Avatar key={p} name={p} className="ring-2 ring-white dark:ring-[#11141c]" />
            ))}
          </div>
          <Key>4 online</Key>
        </div>
      </div>

      {/* progress */}
      <div className={cn("border-b px-5 py-4", LINE)}>
        <div className="flex items-baseline justify-between gap-4">
          <span className={cn("text-sm", SECONDARY)}>Release progress</span>
          <span className="text-sm tabular-nums">
            <span className={cn("text-xl font-medium", ACCENT_TEXT)}>{COMPLETE}%</span>
            <span className={MUTED}> ready or released</span>
          </span>
        </div>
        <div className="mt-3 flex h-2 gap-0.5 overflow-hidden rounded-full" role="img" aria-label={`${COMPLETE}% of the release is ready or released`}>
          {STAGES.map((s) => (
            <span key={s.label} className={s.bar} style={{ width: `${(s.count / STAGE_TOTAL) * 100}%` }} />
          ))}
        </div>
        <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5">
          {STAGES.map((s) => (
            <li key={s.label} className={cn("flex items-center gap-1.5 text-xs", SECONDARY)}>
              <span className={cn("size-2 rounded-full", s.bar)} />
              {s.label}
              <span className={cn("font-mono tabular-nums", MUTED)}>{s.count}</span>
            </li>
          ))}
        </ul>
      </div>

      {/* grid */}
      <table className="w-full text-left text-[13px]">
        <thead className={cn(RAISED, MUTED)}>
          <tr className="text-xs">
            <th className="w-12 px-5 py-2 font-medium">#</th>
            <th className="px-3 py-2 font-medium">Title</th>
            <th className="hidden px-3 py-2 font-medium md:table-cell">App</th>
            <th className="hidden px-3 py-2 font-medium lg:table-cell">Category</th>
            <th className="px-3 py-2 font-medium">Status</th>
            <th className="hidden px-3 py-2 font-medium sm:table-cell">Priority</th>
            <th className="hidden px-5 py-2 font-medium sm:table-cell">Assignee</th>
          </tr>
        </thead>
        <tbody>
          {ROWS.map((r, i) => (
            <tr key={r.key} className={cn("border-t", LINE)}>
              <td className="px-5 py-2.5">
                <Key>{i + 1}</Key>
              </td>
              <td className="px-3 py-2.5">
                <span className="line-clamp-1">{r.title}</span>
                <Key>{r.key}</Key>
              </td>
              <td className="hidden px-3 py-2.5 md:table-cell">
                <AppTag app={r.app} />
              </td>
              <td className="hidden px-3 py-2.5 lg:table-cell">
                <TypeBadge type={r.type} />
              </td>
              <td className="px-3 py-2.5">
                {r.editing ? (
                  // someone else is editing this cell right now
                  <span className="relative inline-flex rounded-md ring-2 ring-teal-700 ring-offset-2 ring-offset-white dark:ring-teal-400 dark:ring-offset-[#11141c]">
                    <StatusBadge status={r.status} />
                    <span className="absolute -top-5 left-[-4px] rounded-t-sm bg-teal-700 px-1.5 text-[11px] leading-4 font-medium text-white dark:bg-teal-400 dark:text-[#0b0d14]">
                      {r.editing}
                    </span>
                  </span>
                ) : (
                  <StatusBadge status={r.status} />
                )}
              </td>
              <td className="hidden px-3 py-2.5 sm:table-cell">
                <PriorityBadge priority={r.priority} />
              </td>
              <td className="hidden px-5 py-2.5 sm:table-cell">
                <Avatar name={r.who} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function CarryForwardPreview() {
  const rows: { key: string; title: string; status: TaskStatus; to: string }[] = [
    { key: "TSK-142", title: "Appointment slots overlap after a reschedule", status: "in_progress", to: "Release 15" },
    { key: "TSK-163", title: "Show lab report status on the home screen", status: "dev_done", to: "Release 15" },
    { key: "TSK-188", title: "Wellness tab loads twice on Android", status: "pending", to: "Backlog" },
  ];
  return (
    <div className={cn("rounded-2xl border p-5", SURFACE, LINE)}>
      <div className="flex items-baseline justify-between">
        <span className="text-[15px] font-semibold">Close Release 14</span>
        <Key>3 unfinished</Key>
      </div>
      <ul className="mt-4 grid gap-2">
        {rows.map((r) => (
          <li key={r.key} className={cn("rounded-lg border px-3 py-2.5", LINE)}>
            <div className="flex items-center justify-between gap-3">
              <span className="line-clamp-1 text-[13px]">{r.title}</span>
              <StatusBadge status={r.status} />
            </div>
            <div className={cn("mt-1.5 flex items-center gap-1.5 text-xs", SECONDARY)}>
              <CornerDownRight className="size-3.5" strokeWidth={1.5} aria-hidden />
              Moves to <span className="font-medium text-[#111827] dark:text-[#eef0f5]">{r.to}</span>
              <span className="ml-auto">
                <Key>{r.key}</Key>
              </span>
            </div>
          </li>
        ))}
      </ul>
      <div className={cn("mt-4 flex items-center justify-between border-t pt-4 text-xs", LINE, MUTED)}>
        <span>A report of what shipped is saved</span>
        <span className="rounded-md bg-[#111827] px-3 py-1.5 text-xs font-medium text-white dark:bg-[#eef0f5] dark:text-[#0b0d14]">
          Close release
        </span>
      </div>
    </div>
  );
}

function BuildsPreview() {
  const builds: { app: App; env: string; version: string; date: string }[] = [
    { app: "DOCTOR", env: "Staging", version: "2.14.0", date: "4 Dec" },
    { app: "USER", env: "Staging", version: "3.8.2", date: "3 Dec" },
    { app: "USER", env: "Demo", version: "3.8.0", date: "28 Nov" },
    { app: "SERVICE-PROVIDER", env: "Staging", version: "1.22.1", date: "27 Nov" },
  ];
  return (
    <div className={cn("rounded-2xl border p-5", SURFACE, LINE)}>
      <div className="flex items-baseline justify-between">
        <span className="text-[15px] font-semibold">Latest builds</span>
        <Key>Staging · Demo</Key>
      </div>
      <ul className="mt-4 grid gap-2">
        {builds.map((b) => (
          <li key={b.app + b.env} className={cn("flex items-center gap-3 rounded-lg border px-3 py-2.5", LINE)}>
            <AppTag app={b.app} />
            <span className={cn("text-xs", SECONDARY)}>{b.env}</span>
            <span className="font-mono text-xs tabular-nums">v{b.version}</span>
            <span className="ml-auto">
              <Key>{b.date}</Key>
            </span>
            <Download className={cn("size-4", MUTED)} strokeWidth={1.5} aria-label="Download" />
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ---------- page ---------- */

const MORE = [
  { icon: LayoutDashboard, title: "A dashboard for the whole release", body: "Progress per app and per person, and an Export PDF for the weekly review." },
  { icon: History, title: "Every change is on record", body: "Each field edit is logged with who made it and when, so nothing gets lost in a chat thread." },
  { icon: Lightbulb, title: "A suggestion box", body: "Anyone can suggest an improvement. QA turns the good ones into tasks in a release." },
  { icon: Smartphone, title: "Works on a phone", body: "Check your tasks and move a status from anywhere, without opening a laptop." },
];

export default function WelcomePage() {
  return (
    <div className={cn("min-h-svh", PAGE)}>
      <header className="mx-auto flex h-16 max-w-6xl items-center gap-8 px-6">
        <Logo />
        <nav aria-label="Sections" className={cn("hidden items-center gap-6 text-sm sm:flex", SECONDARY)}>
          <a href="#workflow" className="transition-colors hover:text-[#111827] dark:hover:text-white">
            How it works
          </a>
          <a href="#features" className="transition-colors hover:text-[#111827] dark:hover:text-white">
            Features
          </a>
        </nav>
        <Button asChild size="sm" className="ml-auto">
          <Link href="/login">Sign in</Link>
        </Button>
      </header>

      <main>
        {/* hero */}
        <section className="mx-auto max-w-6xl px-6 pt-12 sm:pt-24">
          <h1 className="max-w-3xl text-[40px] leading-[1.05] font-medium tracking-[-0.02em] sm:text-[64px] sm:tracking-[-0.03em]">
            From bug report to release, in one shared list
          </h1>
          <p className={cn("mt-6 max-w-xl text-lg leading-7", SECONDARY)}>
            QA and developers plan each release, work through bugs and improvements together in a live grid, and
            always know how close the release is to shipping.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Button asChild size="lg" className="h-11 px-5">
              <Link href="/login">
                Sign in <ArrowRight className="size-4" strokeWidth={1.5} aria-hidden />
              </Link>
            </Button>
            <Button asChild size="lg" variant="ghost" className="h-11 px-5">
              <a href="#workflow">How a release works</a>
            </Button>
          </div>
          <div className="mt-12 sm:mt-16">
            <ReleaseWindow />
          </div>
        </section>

        {/* workflow */}
        <section id="workflow" className="mx-auto max-w-6xl scroll-mt-8 px-6 pt-24 sm:pt-32">
          <h2 className="text-[28px] leading-tight font-medium tracking-[-0.01em] sm:text-4xl">How a task moves through a release</h2>
          <p className={cn("mt-4 max-w-xl text-base leading-7", SECONDARY)}>
            Every task has one status, and everyone sees the same one. A task counts toward the release once it is
            Ready to Release or Released.
          </p>
          <ol className={cn("mt-10 grid overflow-hidden rounded-2xl border sm:grid-cols-3 lg:grid-cols-6", SURFACE, LINE)}>
            {FLOW.map((f, i) => (
              <li key={f.status} className={cn("border-b p-5 sm:border-r lg:border-b-0", LINE)}>
                <Key>{String(i + 1).padStart(2, "0")}</Key>
                <div className="mt-3">
                  <StatusBadge status={f.status} />
                </div>
                <p className="mt-3 text-sm leading-5">{f.body}</p>
                <p className={cn("mt-1 text-xs", MUTED)}>{f.who}</p>
              </li>
            ))}
          </ol>
        </section>

        {/* features */}
        <section id="features" className="mx-auto max-w-6xl scroll-mt-8 px-6 pt-24 sm:pt-32">
          <div className="grid items-center gap-10 lg:grid-cols-2 lg:gap-16">
            <div>
              <h2 className="text-[28px] leading-tight font-medium tracking-[-0.01em] sm:text-4xl">Close a release without losing a task</h2>
              <p className={cn("mt-4 max-w-md text-base leading-7", SECONDARY)}>
                When a release ends, you choose where every unfinished task goes: the next release or the Backlog.
                Nothing is left behind, and a report of what shipped is saved with the release.
              </p>
            </div>
            <CarryForwardPreview />
          </div>

          <div className="mt-24 grid items-center gap-10 lg:grid-cols-2 lg:gap-16">
            <div className="lg:order-2">
              <h2 className="text-[28px] leading-tight font-medium tracking-[-0.01em] sm:text-4xl">The right build, every time</h2>
              <p className={cn("mt-4 max-w-md text-base leading-7", SECONDARY)}>
                The latest Staging and Demo builds for each app sit on one page, so testers install what the
                developers just shipped, not last week&apos;s link from a chat.
              </p>
            </div>
            <div className="lg:order-1">
              <BuildsPreview />
            </div>
          </div>

          <ul className={cn("mt-24 grid gap-x-12 gap-y-10 border-t pt-16 sm:grid-cols-2", LINE)}>
            {MORE.map(({ icon: Icon, title, body }) => (
              <li key={title} className="flex gap-4">
                <Icon className={cn("mt-0.5 size-[18px] shrink-0", MUTED)} strokeWidth={1.5} aria-hidden />
                <div>
                  <h3 className="text-[15px] font-medium">{title}</h3>
                  <p className={cn("mt-1.5 text-sm leading-6", SECONDARY)}>{body}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>

        {/* closing */}
        <section className="mx-auto max-w-6xl px-6 py-24 sm:py-32">
          <div className={cn("flex flex-col items-start gap-6 rounded-2xl border p-8 sm:flex-row sm:items-center sm:justify-between sm:p-10", SURFACE, LINE)}>
            <div>
              <h2 className="text-2xl font-medium tracking-[-0.01em]">Already on the team?</h2>
              <p className={cn("mt-2 text-sm", SECONDARY)}>Sign in with the account your admin created for you.</p>
            </div>
            <Button asChild size="lg" className="h-11 px-5">
              <Link href="/login">
                Sign in <ArrowRight className="size-4" strokeWidth={1.5} aria-hidden />
              </Link>
            </Button>
          </div>
        </section>
      </main>

      <footer className={cn("border-t", LINE)}>
        <div className={cn("mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-8 text-sm", MUTED)}>
          <Logo />
          <span>For the internal team only</span>
        </div>
      </footer>
    </div>
  );
}
