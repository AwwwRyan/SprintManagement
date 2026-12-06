# Sprint Task Manager: project context

Living context for anyone (human or AI) working on this repo. **Keep it current.** Update the "Status" and "Open items" sections whenever something changes.

- Original spec: `TASK_MANAGER_BUILD_PROMPT.md` (source of truth for features)
- Design decisions / spec interpretations: `DECISIONS.md` (add an entry for every new judgment call)
- Firebase setup guide: `docs/FIREBASE_SETUP.md` · general docs: `README.md`

## What it is
> **App name:** "Release Management" (mark "RM"; `lib/site.ts`), except the public landing page `/welcome`, which is called **"SprintOps"** (mark "SO"; signed-out visitors to `/` land there, deep links still go to `/login`). **Naming:** the UI calls sprints **Releases** (routes `/releases/…`; old `/sprints/…` links redirect). Code, types and Firestore still say `sprint`. Keep it that way: user-facing text says "release", identifiers say "sprint".

Internal real-time sprint task manager for a company with 3 products. QA creates sprints and tasks. Devs and QA edit tasks in a live spreadsheet-like grid. Closing a sprint carries unfinished tasks forward and snapshots a report. Roles: admin / qa / developer.

## Deployment model (owner's constraints)
- Hosted on **Vercel** by the owner (GitHub repo `AwwwRyan/SprintManagement`). The owner deploys; don't set up deployment pipelines.
- Database and auth are **Firebase on the free Spark plan. The owner won't enable Blaze billing**, so there's **no Cloud Storage**. Attachments are stored in Firestore (base64 chunks; see `lib/attachment-codec.ts`, `lib/services/attachments.ts`, DECISIONS.md).
- **No Docker, no containers, no other infra.**
- Firestore rules and indexes are deployed with `npx firebase deploy --only firestore:rules,firestore:indexes`.

## Stack
Next.js 15.5 App Router · React 19 · TS strict (no `any`) · Tailwind v4 · shadcn/ui (`radix-nova`, Radix primitives; `cn` from the official `cn` package) · Firebase JS v13 + Admin v14 · TanStack Table **v8** (pinned) · Tiptap v3 · Recharts v3 · react-hook-form + zod v4 · date-fns v4 · sonner · next-themes.

## Architecture rules (follow these)
- **All Firestore/Storage writes go through `lib/services/*`.** Never write inline in components.
- **Reads are live**: `onSnapshot` via `lib/hooks/use-live.ts` (`useLiveQuery(key, build)` / `useLiveDoc`). `key` identifies the query, and the listener is recreated only when it changes.
- Shared collections (users, appTypes, modules, sprints) have **one listener for the whole app** in `components/providers/data-provider.tsx` (`useData()`). Don't add duplicate listeners for them.
- Auth/profile/role comes from `components/providers/auth-provider.tsx` (`useAuth`, `useCurrentUser` inside the protected layout).
- **Task updates are field-level**: `updateTask(task, patch, uid)` diffs (`lib/task-diff.ts`), writes only changed fields, and writes one activity entry per field **in the same batch**. Optimistic UI = Firestore latency compensation (auto-rollback on reject, so we only toast).
- Permissions: `lib/permissions.ts` (UI) **must mirror** `firestore.rules`. Change both, and add rules tests.
- **Team decision: every active user can edit every task** in an open sprint (not only reporter/assignee). Sprint management, carry-forward and task deletion stay QA/Admin-only. See DECISIONS.md.
- Pure logic lives in `lib/*.ts` with no Firebase imports, so it's unit-testable: metrics, filters, diff, carry-forward, activity-format, sprint-utils, validation.
- Types: `types/index.ts`. Firestore converters and typed refs: `lib/firebase/refs.ts`.
- Admin-only server operations: `app/api/admin/users/**` with `requireAdmin()` (`lib/server/require-admin.ts`), which verifies the ID token **and** the Firestore doc role/active. Admin SDK init: `lib/firebase/admin-core.ts` (also used by scripts), `lib/firebase/admin.ts` (`server-only`).
- Environment: required for new bugs (form + rules), Production → Critical by default (`normalizePatch`), Environment filter everywhere (server-side on All Tasks).
- Status labels: pending = **"Backlog"** (2026-10-29: Open + On Hold merged; `on_hold` is legacy, read as pending; a task with this status lives in the Backlog and setting it moves the task there), dev_done = "Fixed", done = "Ready to Release", closed = "Cancelled". Dashboard shows Fixed and Testing separately.
- Workflow model (`lib/task-model.ts`): Done ("Ready to Release") = tested, still carries forward; Released/Closed/Duplicate are finished. **Release progress counts In Progress, Fixed, Testing, Ready to Release and Released (`PROGRESS_STATUSES`); completion % = (Ready to Release + Released) ÷ those** (2026-11-06), everywhere. The dashboard shows only those five statuses (not Backlog / Cancelled / Duplicate). `assigneeIds: string[]` (no `assigneeId`, no `severity`). See DECISIONS.md "Workflow statuses".
- Builds page: `builds/{id}` = a download link per App Type + environment (Staging / Demo), not a file (builds are ~200 MB, Spark has no storage). Last 3 per app + environment are shown (`useLatestBuilds`, limit 3, composite index); older ones are hidden, not deleted. Anyone adds; the adder or QA/Admin deletes. Environments: Staging, Production, Demo (`ENVIRONMENTS`).
- Suggestion box: `suggestions/{id}` (+ `images/{id}/chunks/{i}` like attachments), `lib/suggestions.ts` (pure), `lib/services/suggestions.ts`, `/suggestions`. QA/Admin "Add to a release" creates a task with `suggestionId` and copies the pictures; "Done" = linked task Released (not stored).
- Backlog = special doc `sprints/backlog` (`BACKLOG_ID`, status "backlog"); `useData().sprints` excludes it, `backlog` holds it, `sprintById` includes it. Pages `/backlog`, `/all-tasks` (100 per page from Firestore: `useTaskPage` + `useTaskCount`; Release/Status/Category filters server-side, task-number search anywhere; needs the composite indexes in `firestore.indexes.json`). QA/Admin "Move to…" (`moveTasks`, `lib/move-plan.ts`); Ready to Release/Released never go to the Backlog (UI + rules). Closing a release requires a destination for every unfinished task (`planCarryForward(tasks, releaseIds, backlogIds, …)`).
- Manual order: drag the Sr No grip or Alt+↑/↓ → `setTaskOrders` (order only, **no activity entry**), midpoint math in `lib/reorder.ts`.
- Dates: date-only fields are `"YYYY-MM-DD"` strings. `description` = Tiptap JSON **string**. `order` = ms timestamp.
- `meta/activeSprint {sprintId}` enforces the single-active-sprint rule (transaction + rules).
- Charts: colors in `lib/constants.ts` as **hex per theme** (SVG attributes can't read CSS vars), validated with the dataviz palette validator.

## Commands
```bash
npm run dev | build | lint | typecheck
npm test                 # unit (Vitest), tests/unit
npm run test:rules       # rules tests, auto-starts the Firestore emulator (needs Java 21)
npm run emulators        # Auth 9099 · Firestore 8080 · UI 4000
npm run seed             # emulator demo data; all users' password: password123
npm run test:e2e         # Playwright on an emulator-only server at :3001 (dev:emulator); needs emulators + fresh seed
npm run dev:emulator     # dev server on :3001 forced to the emulators (.env.emulator), build dir .next-e2e
npx tsx scripts/invite-users.ts team.json [--apply]   # bulk add team; emails set-password links
npx tsx scripts/sync-xlsx.ts "import/<baseline>.xlsx" "<new>.xlsx" [--apply]   # apply a newer Excel bug list (3-way, preview first)
npx tsx scripts/create-admin.ts --email … --password … --name "…"
npm run check-env        # validate .env.local (never prints secrets) + Admin SDK connectivity
npm run deploy:firestore # publish firestore.rules with the Admin key (indexes need `firebase deploy`)
npm run verify-setup     # real project: admin account, deployed rules match, index status
npm run test:smoke       # real project smoke test; creates + deletes [SMOKE] data and 2 temp users
```
Env: `.env.local` (git-ignored) now points at the **real project**. `.env.emulator` = emulator preset, which `seed`, `dev:emulator` and E2E always use, so tests can't touch prod. `.env.example` = template.

## Seed data (emulators)
Users: admin@, qa1@, qa2@, dev1@ … dev4@example.com (pw `password123`). App Types WEB / MOB / ADM. Release 13 (closed, report, ids s13), Release 14 (active, s14, 25 tasks incl. 2 carried TSK-7/8), Release 15 (planned, s15), Backlog (3 tasks). TSK-1…6 live in closed Release 13. The next key after seeding is TSK-35.

## Testing status (last full run: 2026-11-11)
- Unit: 140 tests in 18 files, all passing.
- Rules: 86 Firestore rules tests (every role, incl. Firestore-stored attachments), all passing.
- Smoke (real project): 4 flows via `npm run test:smoke`, passing.
- E2E: 39 Playwright flows, all passing (see the README for the list).
- `npm run build` and `npm run lint` are clean.

## Gotchas
- Windows: the emulators need Java 21 on PATH (`JAVA_HOME`). A JRE unzipped by MSYS `unzip` breaks with `UnsatisfiedLinkError`; extract with PowerShell `Expand-Archive` or use an installer.
- Grid cells must not get `position: relative` on focus (breaks sticky columns and swallows clicks). Sticky cells need **opaque** backgrounds (hover uses `color-mix`, not `/40` alpha).
- Geist font variables must sit on `<html>`, since `html { font-family: var(--font-geist-sans) }` is resolved there.
- Recharts `<Cell>` ignores `style`; pass real colors via `fill`.
- Next 15: client pages using `useSearchParams` are wrapped in `<Suspense>`.
- Column order is per user (localStorage `stm.columnOrder.<view>`); E2E `COL` indexes assume the default order. Task ID column is **hidden by default** (`DEFAULT_HIDDEN` in task-grid.tsx; users can show it via Columns). Rows carry `data-task-key`, so tests locate rows by it, not by visible text. The task count sits in the toolbar (`aria-label="Task count"`). Filters are in the column headers (button "<Column>: sort and filter"); the old toolbar filter buttons are gone, so E2E specs open the header menu (`columnFilter` helper). Header names read "<Column>: sort and filter". Filter changes use `history.replaceState` (instant `useSearchParams` update), not `router.replace`, so quick successive clicks don't build on stale filters. Clicking a title edits it; double-click opens the panel (tests open the panel via the Sr No cell). Copy/paste: Shift/Ctrl+click on a cell picks it (`aria-selected`) instead of editing; the focused-before-click cell is read in `onMouseDown`, because clicking focuses the cell before `onClick` runs. Active filters show as chips (group "Active filters", buttons "Remove filter <label>").
- Vitest "failed to find the runner" (every test file, even unit) = the shell is in `e:\SprintManagement` (lower-case drive). Run from `E:\SprintManagement`; the two spellings load vitest twice (2026-11-11).
- Phones (< 768 px) get `MobileTaskList` cards instead of the task grid (`useIsMobile`, `components/tasks/mobile-task-list.tsx`); E2E runs at 1440 px, so grid tests are unaffected. Phone checks live in the "on a phone" describe block.
- If E2E runs stall on the app's "Loading…" screen or slow down to 2× (seen 2026-11-05 after hours of reseeds), restart the emulators; the next run was back to normal.
- E2E `tests/e2e/global-setup.ts` warms every Admin API route first: in `next dev` each route boots its own Admin SDK on first call (up to ~60s on a busy machine).
- **Vercel can't `require()` ES modules** (works locally on Node 22+). firebase-admin → jwks-rsa → jose v6 (ESM-only) crashed every Admin API route with ERR_REQUIRE_ESM. Fixed with `overrides.jwks-rsa.jose = ^5.10.0` in package.json. Reproduce locally with `NODE_OPTIONS=--no-experimental-require-module npm start`. Re-check this whenever firebase-admin is upgraded.
- Never run `npm run build` while `npm run dev` is running: both use `.next`, and the dev server breaks (ENOENT `_document.js`). Fix: stop dev, `rm -rf .next`, restart.
- Firestore rules `get()` limit: don't add per-entry task lookups to the activity rule (carry-forward batches have 225 entries).
- Don't reintroduce Firebase Storage (needs Blaze). Mind the Spark quotas: 1 GiB stored, 50k reads/day, 20k writes/day.

## Status
All 12 build phases from the spec are implemented and verified locally against the emulators (build, lint, unit, rules, and E2E).

## Open items
- [x] Owner chose the Spark plan (no Blaze); attachments moved to Firestore (2026-10-12).
- [x] Real project `sprint-task-manager-87a7e` (alias `prod` in .firebaserc). `.env.local` filled in and validated (`npm run check-env`), and Firestore **rules deployed** via `npm run deploy:firestore` (2026-10-12).
- [x] Indexes deployed by the owner (`firebase deploy --only firestore:indexes --project prod`) and READY. The Admin SDK key gets 403 creating indexes, so that step needs the owner's own login.
- [x] Owner's Admin account created (Aryan).
- [x] Smoke test on the real project passed (`npm run test:smoke`, 4/4), with cleanup verified: only the owner's admin remains, and the counter is reset (2026-10-12).
- [x] Real project data: App Types DOCTOR, USER, SERVICE-PROVIDER, SUPER-ADMIN, QR-PORTAL (codes renamed 2026-10-12; badges are solid). Modules added: DOCTOR Profile/Appointment/Availability/Center/Assistant · USER Profile/Appointment/Pharmacy/Lab/Wellness/Center · SERVICE-PROVIDER Center/Carespot/Lab/Pharmacy/Profile · SUPER-ADMIN Center/Carespot/User/Doctor/Partner · QR-PORTAL Profile/Lab/Pharmacy. Imported tasks have no module yet.
- [x] Dashboard: detailed progress card. Admin **"Export PDF"** (2026-10-29) saves a report version of the dashboard (`components/dashboard/dashboard-report.tsx`, rendered off-screen while exporting; `lib/export-pdf.ts`: html-to-image + jsPDF, one tall page, loaded on demand); it replaced the Excel date-range export. The collection-group index `activity(field, createdAt)` was only for that export and can be removed with `firebase deploy --only firestore:indexes --force`.
- [x] Sprints → Releases rename (UI + routes, with redirects), Release date column, Environment dropdown (Staging/Production); live data normalized (2026-10-22).
- [x] Remarks column (`tasks.remarks`), editable by everyone; 97 Excel remarks backfilled from the import comments (2026-10-13).
- [x] Excel bug list imported: 256 tasks TSK-1…256 in the active sprint "Release 1 (imported from Excel)" (renamed from "Sprint 1 …") (see DECISIONS.md "Excel import"). Source file in git-ignored `import/`. Don't re-run the import.
- [x] Extra accounts (no invites): Mishal (developer), Nikita (QA, QA Engineer), Ashis (developer, no designation).
- [x] Bala (md@) and Badri (badriparam@) added as **admins**, no designation, no invites (2026-10-26); also in `team.json`.
- [x] **Backlog status migration** applied 2026-10-29 after the rules deploy: 12 On Hold → Backlog, 10 Open tasks moved from Oct_release_m4 to the Backlog (22 tasks; re-running previews 0).
- [ ] **Product Owner title for Sreevani** (code ready 2026-10-29, not yet assigned): after deploying, Admin → Users → Sreevani → Edit → Role: Product Owner. Display only; she stays an admin.
- [x] Nikita, Bala and Badri set to **not be assigned tasks** (`users.assignable = false`, 2026-10-28); Nikita still on TSK-99 and TSK-104.
- [x] Team accounts created WITHOUT emails (2026-10-12): Sudharsan (CTO) and Sreevani (Senior QA) are **admins** with Aryan; Prithika and Hariharan are QA; Sameeh and Nagma are developers (emails in git-ignored `team.json`). Nobody but Aryan can sign in yet.
- [x] Workflow refactor (Category, statuses, single Priority, multiple assignees) + drag-and-drop order: pushed, rules + `assigneeIds` index deployed, live data migrated with `scripts/migrate-workflow.ts` (re-running it previews 0 changes) (2026-10-22). The old `tasks(sprintId, assigneeId, order)` index can be removed with `firebase deploy --only firestore:indexes --force`.
- [x] Excel sync (2026-10-22): the newer "Medicpassport Bug list Aug 2026.xlsx" applied with `scripts/sync-xlsx.ts`: 65 tasks updated, 38 new (TSK-260…297), QA owners → Hariharan. `import/Medicpassport Bug list Aug 2026.xlsx` is now the baseline for the next sync (the first one is kept as "… (imported 2026-10-12).xlsx").
- [x] The 9 tasks from the Excel "Production issues" sheet set to environment Production with `scripts/set-production-env.ts` (priorities left as they were; re-running previews 0) (2026-10-27).
- [x] Site metadata: Open Graph/Twitter preview image, RT favicon, noindex (2026-10-22).
- [ ] **Builds page + Demo (code ready 2026-11-11, not pushed)**: before the team uses it, deploy rules **and** indexes (`npx firebase deploy --only firestore:rules,firestore:indexes --project prod`; the new `builds` index takes a few minutes to build).
- [ ] **Send invites only when the owner says the app is ready**: `npx tsx scripts/invite-users.ts team.json --send-invites`, or per user via Admin → Users → Send set-password email. Don't send them without being asked. 
- Rules hardened: a stale `meta/activeSprint` pointer to a deleted sprint no longer blocks starting sprints (rules test added, 58 total).
- [ ] Later, when Firestore storage nears ~700 MB (Spark cap is 1 GB TOTAL): build an Admin-only "Remove screenshots from finished tasks" action for closed sprints. Closed sprints are read-only, so it needs an Admin API route. Estimate: ~0.5 GB/year.
- [ ] Watch Firestore reads (50k/day on Spark): each sprint/dashboard/my-tasks load reads every task in the active sprint (~256 now). Fixes: close Sprint 1 (moves done tasks out), or share one live task listener across pages.
- [x] Live on Vercel at two domains for the same deployment: **https://release-management-medicpassport.vercel.app** (main) and https://sprint-management-kappa.vercel.app (both authorized in Firebase Auth; sign-in works on both). Smoke test passed against the live site on 2026-10-12, after the jose/ERR_REQUIRE_ESM fix.
