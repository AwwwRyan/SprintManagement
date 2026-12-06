/**
 * End-to-end flows on seeded emulator data (npm run seed). Tests run in order and share data.
 */
import { expect, test, type Browser, type Page } from "@playwright/test";

const PASSWORD = "password123";

async function login(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/releases\/s14/);
}

async function newSession(browser: Browser, email: string) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await login(page, email);
  return { ctx, page };
}

// Rows carry data-task-key (the Task ID column is hidden by default).
const row = (page: Page, key: string) => page.locator(`tr[data-task-key="${key}"]`);
/** Column index in the default layout (Sr No, App Type, Category, Module, Task, Assignees, Priority, Est, Actual, Status, Remarks, …). */
const COL = { srNo: 0, category: 2, task: 4, assignees: 5, priority: 6, status: 9, remarks: 10 } as const;

test.describe.configure({ mode: "serial" });

/** Filters live in the column headers: open a column's menu and tick an option. */
async function columnFilter(page: Page, column: string, option: string) {
  await page.getByRole("button", { name: `${column}: sort and filter` }).first().click();
  await page.getByRole("checkbox", { name: option, exact: true }).click();
  await page.keyboard.press("Escape");
}

test("unauthenticated users are redirected to /login", async ({ page }) => {
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByRole("heading", { name: "Sign in" }).or(page.getByText("Sign in").first())).toBeVisible();
});

test("signed-out visitors to / see the landing page and can go to sign-in", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/welcome/);
  await page.getByRole("link", { name: "Sign in" }).first().click();
  await expect(page).toHaveURL(/\/login/);
});

test("wrong password shows an error", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill("dev1@example.com");
  await page.getByLabel("Password").fill("nope-wrong");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Invalid email or password.")).toBeVisible();
});

test("Task ID column is hidden by default and can be shown", async ({ page }) => {
  await login(page, "dev3@example.com");
  await expect(page.getByRole("columnheader", { name: /Task ID/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Columns" }).click();
  await page.getByRole("menuitemcheckbox", { name: "Task ID" }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("columnheader", { name: /Task ID/ })).toBeVisible();
  await expect(row(page, "TSK-9")).toContainText("TSK-9");
});

test("login lands on the active release with its tasks", async ({ page }) => {
  await login(page, "dev1@example.com");
  await expect(page.getByRole("heading", { name: "Release 14" })).toBeVisible();
  await expect(page.getByRole("grid", { name: "Tasks" })).toBeVisible();
  // the header and the grid agree on the count
  await expect(page.getByText(/^24 tasks · \d+% complete$/)).toBeVisible(); // 25 rows, 1 Duplicate not counted
  await expect(page.getByLabel("Task count")).toHaveText("25 tasks");
  // carried-over tasks show the badge
  await expect(page.getByTitle("Carried over 1 time").first()).toBeVisible();
});

test("developers don't see admin nav or release controls", async ({ page }) => {
  await login(page, "dev1@example.com");
  await expect(page.getByRole("link", { name: "Users" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Close release" })).toHaveCount(0);
  await page.goto("/admin/users");
  await expect(page.getByText("Admins only")).toBeVisible();
});

test("inline edit syncs to another user's tab in real time", async ({ browser }) => {
  const qa = await newSession(browser, "qa1@example.com");
  const dev = await newSession(browser, "dev1@example.com");

  const qaRow = row(qa.page, "TSK-10");
  // Priority cell → pick "Critical"
  await qaRow.locator("td").nth(COL.priority).click();
  await qa.page.getByRole("option", { name: "Critical" }).click();
  await expect(qaRow.locator("td").nth(COL.priority)).toContainText("Critical");

  // The other session updates without reload
  await expect(row(dev.page, "TSK-10").locator("td").nth(COL.priority)).toContainText("Critical");

  // Activity is recorded with a human-readable label
  await qaRow.locator("td").nth(COL.srNo).click();
  await expect(qa.page).toHaveURL(/task=TSK-10/);
  await qa.page.getByRole("tab", { name: "Activity" }).click();
  await expect(qa.page.getByText(/changed priority from .* to Critical/)).toBeVisible();

  await qa.ctx.close();
  await dev.ctx.close();
});

test("anyone can edit Remarks inline, and others see it live", async ({ browser }) => {
  test.setTimeout(120_000); // two sessions
  const dev = await newSession(browser, "dev2@example.com"); // TSK-9 is assigned to dev1, not dev2
  const qa = await newSession(browser, "qa2@example.com");
  const cell = (page: Page) => row(page, "TSK-9").locator("td").nth(COL.remarks);
  await cell(dev.page).click();
  const box = cell(dev.page).locator("textarea"); // the editor opens inside the cell
  await box.fill("Reproduced on staging");
  await box.press("Shift+Enter");
  await box.pressSequentially("needs backend fix");
  await box.press("Enter");
  await expect(cell(dev.page)).toContainText("needs backend fix");
  await expect(cell(qa.page)).toContainText("Reproduced on staging");
  await qa.ctx.close();
  await dev.ctx.close();
});

test("a task can have several assignees, and it shows in each one's My Tasks", async ({ browser }) => {
  test.setTimeout(120_000); // two sessions
  const qa = await newSession(browser, "qa1@example.com");
  const dev = await newSession(browser, "dev2@example.com");
  const cell = (page: Page) => row(page, "TSK-12").locator("td").nth(COL.assignees); // seeded with Sara Kim only
  await cell(qa.page).click();
  await qa.page.getByRole("option", { name: "Maya Chen" }).click();
  await qa.page.keyboard.press("Escape"); // closing the picker saves once
  await expect(cell(qa.page)).toContainText("Sara Kim, Maya Chen");
  await expect(cell(dev.page)).toContainText("Maya Chen");

  await dev.page.goto("/my-tasks");
  await expect(row(dev.page, "TSK-12")).toBeVisible();

  await row(qa.page, "TSK-12").locator("td").nth(COL.srNo).click();
  await qa.page.getByRole("tab", { name: "Activity" }).click();
  await expect(qa.page.getByText(/changed assignees from Sara Kim to Sara Kim, Maya Chen/)).toBeVisible();
  await qa.ctx.close();
  await dev.ctx.close();
});

test("statuses: Backlog (moves the task to the Backlog), Fixed, Released…; the old Description column is gone", async ({ page }) => {
  test.setTimeout(120_000);
  await login(page, "qa2@example.com");
  await expect(page.getByRole("columnheader", { name: "Task: sort and filter", exact: true })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Category: sort and filter" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Description" })).toHaveCount(0);
  await expect(page.getByRole("columnheader", { name: "Severity" })).toHaveCount(0);
  const status = row(page, "TSK-11").locator("td").nth(COL.status);
  await status.click();
  for (const name of ["Backlog", "In Progress", "Fixed", "Testing in Progress", "Ready to Release", "Released", "Cancelled", "Duplicate"]) {
    await expect(page.getByRole("option", { name, exact: true })).toBeVisible();
  }
  await expect(page.getByRole("option", { name: "On Hold", exact: true })).toHaveCount(0);
  await expect(page.getByRole("option", { name: "Open", exact: true })).toHaveCount(0);
  await page.getByRole("option", { name: "Fixed", exact: true }).click();
  await expect(status).toContainText("Fixed");

  // setting Backlog sends the task to the Backlog
  await row(page, "TSK-21").locator("td").nth(COL.status).click();
  await page.getByRole("option", { name: "Backlog", exact: true }).click();
  await expect(row(page, "TSK-21")).toHaveCount(0);
  await page.goto("/backlog");
  await expect(row(page, "TSK-21")).toBeVisible({ timeout: 90_000 });
});

test("anyone can drag tasks into a new order (or use Alt+arrows), and others see it live", async ({ browser }) => {
  const dev = await newSession(browser, "dev4@example.com");
  const qa = await newSession(browser, "qa2@example.com");
  const keys = (page: Page) => page.locator("tbody tr[data-task-key]").evaluateAll((rs) => rs.map((r) => r.getAttribute("data-task-key")));
  const before = await keys(dev.page);
  const [first, second, third] = before as string[];

  // drag the 3rd task onto the top half of the 1st → it becomes first
  const target = row(dev.page, first).locator("td").nth(COL.task);
  await row(dev.page, third).locator("[data-drag-handle]").dragTo(target, { targetPosition: { x: 20, y: 2 } });
  await expect.poll(() => keys(dev.page)).toEqual([third, first, second, ...before.slice(3)]);
  await expect.poll(() => keys(qa.page)).toEqual([third, first, second, ...before.slice(3)]);
  await expect(row(dev.page, third).locator("td").nth(COL.srNo)).toContainText("1");

  // keyboard: Alt+↓ on the first row moves it back down one place
  await row(dev.page, third).locator("td").nth(COL.priority).focus();
  await dev.page.keyboard.press("Alt+ArrowDown");
  await expect.poll(() => keys(dev.page)).toEqual([first, third, second, ...before.slice(3)]);

  // sorted by another column → no drag handles
  await dev.page.getByRole("button", { name: "Priority: sort and filter" }).click();
  await dev.page.getByRole("button", { name: "Sort A→Z" }).click();
  await dev.page.keyboard.press("Escape");
  await expect(dev.page.locator("[data-drag-handle]")).toHaveCount(0);
  await expect(dev.page.getByText("Sort by Sr No to reorder")).toBeVisible();
  await qa.ctx.close();
  await dev.ctx.close();
});

test("columns can be reordered from the menu or by dragging headers, and the order is remembered", async ({ page }) => {
  await login(page, "dev1@example.com");
  const headers = () => page.locator("thead th[data-column]").evaluateAll((ths) => ths.map((th) => th.getAttribute("data-column")));
  const before = (await headers()) as string[];
  expect(before.slice(0, 3)).toEqual(["srNo", "appTypeId", "type"]);

  // menu: move Priority left once (it swaps with Assignees)
  await page.getByRole("button", { name: "Columns" }).click();
  await page.getByRole("menuitem", { name: "Move Priority left" }).click();
  await page.keyboard.press("Escape");
  const afterMenu = (await headers()) as string[];
  expect(afterMenu.indexOf("priority")).toBe(afterMenu.indexOf("assigneeIds") - 1);

  // drag: Task onto the left half of App Type → Task becomes the first movable column
  const target = page.locator('thead th[data-column="appTypeId"]');
  await page.locator('thead th[data-column="title"]').dragTo(target, { targetPosition: { x: 4, y: 10 } });
  await expect.poll(async () => ((await headers()) as string[]).slice(0, 3)).toEqual(["srNo", "title", "appTypeId"]);

  // remembered after a reload
  await page.reload();
  await expect.poll(async () => ((await headers()) as string[]).slice(0, 3)).toEqual(["srNo", "title", "appTypeId"]);

  // reset
  await page.getByRole("button", { name: "Columns" }).click();
  await page.getByRole("menuitem", { name: "Reset column order" }).click();
  await page.keyboard.press("Escape");
  await expect.poll(headers).toEqual(before);
});

test("people pick their avatar colour; admins can set anyone's", async ({ browser }) => {
  test.setTimeout(150_000); // two sessions + first compile of /admin/users in dev
  const dev = await newSession(browser, "dev3@example.com");
  const accountAvatar = dev.page.getByRole("button", { name: "Account menu" }).locator("[data-avatar-color]");
  await dev.page.getByRole("button", { name: "Account menu" }).click();
  await dev.page.getByRole("menuitem", { name: "Avatar colour" }).click();
  await dev.page.getByRole("radio", { name: "Colour #16a34a" }).click();
  await dev.page.getByRole("button", { name: "Save" }).click();
  await expect(accountAvatar).toHaveAttribute("data-avatar-color", "#16a34a");
  await dev.page.reload();
  await expect(accountAvatar).toHaveAttribute("data-avatar-color", "#16a34a");

  const admin = await newSession(browser, "admin@example.com");
  await admin.page.goto("/admin/users");
  await admin.page.getByRole("button", { name: "Actions for Leo Garcia" }).click();
  await admin.page.getByRole("menuitem", { name: "Avatar colour" }).click();
  await admin.page.getByRole("button", { name: "Use automatic colour" }).click();
  await admin.page.getByRole("button", { name: "Save" }).click();
  // the developer's own header updates live
  await expect(accountAvatar).toHaveAttribute("data-avatar-color", "auto");
  await admin.ctx.close();
  await dev.ctx.close();
});

test("suggestion box: anyone shares one with a picture; QA adds it to a release as a task", async ({ browser }) => {
  test.setTimeout(180_000);
  const dev = await newSession(browser, "dev2@example.com");
  await dev.page.getByRole("link", { name: "Suggestions" }).click();
  await expect(dev.page.getByRole("heading", { name: "Suggestions" })).toBeVisible({ timeout: 90_000 }); // first visit compiles the route in dev
  await expect(dev.page.getByText("Show due dates on My Tasks")).toBeVisible(); // seeded, visible to everyone

  await dev.page.getByRole("button", { name: "Share a suggestion" }).first().click();
  const form = dev.page.getByRole("dialog", { name: "Share a suggestion" });
  await form.getByRole("button", { name: "Send suggestion" }).click();
  await expect(form.getByText("Please write your suggestion in a few words.")).toBeVisible();
  await form.getByLabel("1. What’s your suggestion?").fill("Bigger text in the task panel");
  await form.getByRole("radio", { name: /Looks or ease of use/ }).click();
  await form.getByLabel(/Tell us more/).fill("Hard to read on my laptop.");
  // 1x1 PNG
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
  await form.getByLabel("Choose pictures").setInputFiles({ name: "screen.png", mimeType: "image/png", buffer: png });
  await expect(form.getByRole("img", { name: "Picture 1" })).toBeVisible();
  await form.screenshot({ path: "test-results/suggestion-form.png" });
  await form.getByRole("button", { name: "Send suggestion" }).click();
  await expect(dev.page.getByText("Thanks! Your suggestion was sent.")).toBeVisible({ timeout: 30_000 });
  const card = (page: Page) => page.locator("li[data-suggestion]", { hasText: "Bigger text in the task panel" });
  await expect(card(dev.page)).toContainText("1 picture");
  await expect(card(dev.page)).toContainText("New");
  await expect(card(dev.page).getByRole("button", { name: /Actions for/ })).toHaveCount(0); // developers don't triage

  const qa = await newSession(browser, "qa1@example.com");
  await expect(qa.page.getByRole("link", { name: /Suggestions/ })).toContainText("2"); // two new
  await qa.page.goto("/suggestions");
  await card(qa.page).getByRole("button", { name: /Actions for/ }).click();
  await qa.page.getByRole("menuitem", { name: "Add to a release…" }).click();
  const add = qa.page.getByRole("dialog", { name: "Add to a release" });
  await expect(add.getByRole("combobox", { name: "Release" })).toContainText("Release 14 (active)");
  await add.screenshot({ path: "test-results/add-to-release.png" });
  await add.getByRole("button", { name: "Add to release" }).click();
  await expect(qa.page.getByText(/Added to Release 14 as TSK-\d+/)).toBeVisible({ timeout: 30_000 });
  await expect(card(qa.page)).toContainText(/Added to Release 14 · TSK-\d+/);
  await expect(card(dev.page)).toContainText(/Added to Release 14 · TSK-\d+/); // the author sees it live

  // the task carries the details, who suggested it, and the picture
  await card(qa.page).click();
  await qa.page.getByRole("link", { name: /Open task TSK-\d+/ }).click();
  await expect(qa.page.getByText("Suggested by Maya Chen")).toBeVisible({ timeout: 30_000 });
  await expect(qa.page.getByRole("link", { name: "A suggestion (open it)" })).toBeVisible();
  await expect(qa.page.getByRole("heading", { name: /Attachments/ })).toContainText("(1/");
  await qa.ctx.close();
  await dev.ctx.close();
});

test("Backlog and All Tasks: QA moves tasks between a release and the Backlog; counts stay per release", async ({ browser }) => {
  test.setTimeout(240_000);
  const qa = await newSession(browser, "qa2@example.com");
  const page = qa.page;
  const footer = page.getByLabel("Task count");
  await expect(row(page, "TSK-11")).toBeVisible();
  const releaseTotal = Number((await footer.textContent())!.match(/^(\d+)/)![1]);

  // tick two tasks in the release and move them to the Backlog
  await row(page, "TSK-11").getByRole("checkbox", { name: "Select TSK-11" }).check();
  await row(page, "TSK-12").getByRole("checkbox", { name: "Select TSK-12" }).check(); // TSK-13 is Ready to Release: not allowed
  await expect(page.getByRole("region", { name: "Selected tasks" })).toContainText("2 tasks selected");
  await page.getByRole("button", { name: "Move to…" }).click();
  const move = page.getByRole("dialog", { name: "Move 2 tasks to…" });
  await move.getByRole("radio", { name: /Backlog/ }).click();
  await move.getByRole("button", { name: "Move 2 tasks" }).click();
  await expect(page.getByText("Moved 2 tasks to Backlog")).toBeVisible({ timeout: 30_000 });
  await expect(row(page, "TSK-11")).toHaveCount(0);
  await expect(footer).toHaveText(new RegExp(`^${releaseTotal - 2} tasks`)); // the release count only counts its own tasks

  // Backlog page lists them (+ the 3 seeded); move one back from the task panel
  await page.getByRole("link", { name: "Backlog" }).click();
  await expect(page.getByRole("heading", { name: "Backlog" })).toBeVisible({ timeout: 90_000 });
  await expect(row(page, "TSK-11")).toBeVisible();
  await expect(footer).toHaveText(/^6 tasks/); // 3 seeded + TSK-21 (statuses flow) + the 2 just moved
  await row(page, "TSK-11").locator("td").nth(COL.srNo + 0).getByText(/^\d+$/).click();
  await page.getByRole("button", { name: "Move to…" }).click();
  await page.getByRole("dialog", { name: "Move TSK-11 to…" }).getByRole("radio", { name: /Release 14/ }).click();
  await page.getByRole("button", { name: "Move 1 task" }).click();
  await expect(page.getByText("Moved 1 task to Release 14")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("dialog", { name: /TSK-11/ }).getByText(/moved this task from Backlog to Release 14/)).toHaveCount(0); // activity tab not open
  await page.getByRole("button", { name: "Close panel" }).click();
  await expect(row(page, "TSK-11")).toHaveCount(0);

  // All Tasks: everything, with a Release column and filter
  await page.getByRole("link", { name: "All Tasks" }).click();
  await expect(page.getByRole("heading", { name: "All Tasks" })).toBeVisible({ timeout: 90_000 });
  await expect(page.getByRole("columnheader", { name: "Release: sort and filter", exact: true })).toBeVisible();
  await expect(row(page, "TSK-1")).toBeVisible(); // a task from the closed Release 13
  await columnFilter(page, "Release", "Backlog");
  // the Release filter runs in the database: the page holds just the 4 Backlog tasks
  await expect(footer).toHaveText(/^5 tasks/);
  await expect(page.getByLabel("Pages")).toContainText("Showing 1–5 of 5");
  await expect(page.getByLabel("Pages")).toContainText("Page 1 of 1");
  await page.getByRole("button", { name: "Clear filters" }).click();

  // a task number finds the task anywhere (here: TSK-1, in the closed Release 13)
  await page.getByLabel("Search tasks").fill("1");
  await expect(page.getByLabel("Pages")).toContainText("Showing task TSK-1 from any release");
  await expect(row(page, "TSK-1")).toBeVisible();
  await expect(page.locator("tbody tr[data-task-key]")).toHaveCount(1);
  await page.getByLabel("Search tasks").fill("");

  // a developer sees no tick boxes / Move
  const dev = await newSession(browser, "dev1@example.com");
  await expect(dev.page.getByRole("checkbox", { name: /^Select TSK-/ })).toHaveCount(0);
  await dev.ctx.close();
  await qa.ctx.close();
});

test("dashboard: pick any release; numbers only cover that release", async ({ page }) => {
  test.setTimeout(120_000);
  await login(page, "qa1@example.com");
  await page.goto("/dashboard");
  const picker = page.getByRole("combobox", { name: "Release shown on the dashboard" });
  await expect(picker).toContainText("Release 14", { timeout: 60_000 });
  await picker.click();
  const options = page.getByRole("option");
  await expect(options.first()).toContainText("Release 14 (active)"); // the active one first
  await page.getByRole("option", { name: /Release 13/ }).click();
  await expect(page.getByText(/closed: carried-over tasks have moved on/)).toBeVisible();
  await expect(page.getByText(/^\d+ tasks in this release/).or(page.getByText(/\d+ tasks in this release/)).first()).toBeVisible();
});

test("bugs need an environment; Production makes a task Critical; Environment filter", async ({ page }) => {
  test.setTimeout(120_000);
  await login(page, "qa2@example.com");
  await page.getByRole("button", { name: "New Task" }).click();
  const form = page.getByRole("dialog", { name: "New task" });
  await form.getByLabel("Task", { exact: true }).fill("Checkout crashes on submit");
  await form.getByRole("combobox", { name: "Category" }).click();
  await page.getByRole("option", { name: "Bug" }).click();
  await expect(form.getByText("Environment (required for bugs)")).toBeVisible();
  await form.getByRole("button", { name: "Create task" }).click();
  await expect(form.getByText("Choose where the bug was found (Staging, Production or Demo)")).toBeVisible();

  await form.getByRole("combobox", { name: "Environment" }).click();
  await page.getByRole("option", { name: "Production", exact: true }).click();
  await expect(form.getByRole("combobox", { name: "Priority" })).toContainText("Critical"); // default for Production
  await form.getByRole("button", { name: "Create task" }).click();
  const toast = page.getByText(/^TSK-\d+ created$/);
  await expect(toast).toBeVisible({ timeout: 30_000 });
  const key = (await toast.textContent())!.replace(" created", "");

  // changing an existing task to Production also makes it Critical
  await row(page, "TSK-15").locator("td").nth(COL.srNo).getByText(/^\d+$/).click();
  const panel = page.getByRole("dialog", { name: /TSK-15/ });
  await panel.getByRole("combobox", { name: "Environment" }).click();
  await page.getByRole("option", { name: "Production", exact: true }).click();
  await expect(panel.getByRole("combobox", { name: "Priority" })).toContainText("Critical");
  await panel.getByRole("button", { name: "Close panel" }).click();

  // filter: Environment → Production lists the new bug and TSK-15 only among production work
  await columnFilter(page, "Environment", "Production");
  await expect(page).toHaveURL(/env=Production/);
  await expect(row(page, key)).toBeVisible();
  await expect(row(page, "TSK-15")).toBeVisible();
  await expect(row(page, "TSK-9")).toHaveCount(0);
});

test("admins can keep a user out of the Assignees list; the Move dialog lists the selected tasks", async ({ page }) => {
  test.setTimeout(150_000);
  await login(page, "admin@example.com");
  await page.goto("/admin/users");
  await page.getByRole("button", { name: "Actions for Leo Garcia" }).click({ timeout: 90_000 });
  await page.getByRole("menuitem", { name: "Edit" }).click();
  await page.getByRole("switch", { name: "Can be assigned tasks" }).click();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("not assigned tasks")).toBeVisible();

  await page.goto("/releases/s14");
  await row(page, "TSK-9").locator("td").nth(COL.assignees).click(); // TSK-9: Dev Patel only
  await expect(page.getByRole("option", { name: "Dev Patel" })).toBeVisible();
  await expect(page.getByRole("option", { name: "Leo Garcia" })).toHaveCount(0);
  await page.keyboard.press("Escape");

  // the Move dialog shows what's selected
  await row(page, "TSK-9").getByRole("checkbox", { name: "Select TSK-9" }).check();
  await row(page, "TSK-10").getByRole("checkbox", { name: "Select TSK-10" }).check();
  await page.getByRole("button", { name: "Move to…" }).click();
  const list = page.getByRole("dialog", { name: "Move 2 tasks to…" }).getByRole("list", { name: "Tasks to move" });
  await expect(list.getByRole("listitem")).toHaveCount(2);
  await expect(list).toContainText("TSK-9");
  await expect(list).toContainText("TSK-10");
  // untick one: it stays in the list, greyed out, and only the other moves
  const dialog = page.getByRole("dialog", { name: "Move 2 tasks to…" });
  await dialog.getByRole("checkbox", { name: "Move TSK-10" }).uncheck();
  await expect(list.getByRole("listitem")).toHaveCount(2);
  await expect(list).toContainText("won’t move");
  await expect(dialog.getByText("1 of 2 will move")).toBeVisible();
  await dialog.getByRole("radio", { name: /Backlog/ }).click();
  await expect(dialog.getByRole("button", { name: "Move 1 task" })).toBeEnabled();
  await dialog.screenshot({ path: "test-results/move-dialog.png" });
  await page.getByRole("button", { name: "Cancel" }).click();
});

test("click a title to edit it in the table; double-click opens the task with a wrapping title; count at the top", async ({ page }) => {
  test.setTimeout(120_000);
  await login(page, "dev4@example.com");
  const cell = row(page, "TSK-19").locator("td").nth(COL.task);
  await cell.click();
  const box = cell.getByRole("textbox", { name: "Task" });
  await expect(box).toBeVisible();
  const long = "A very long task title that keeps going so it has to wrap onto a second and maybe even a third line in the table and in the task window";
  await box.fill(long);
  await box.press("Enter");
  await expect(cell).toContainText(long);

  // double-click opens the task window; its title is a multi-line box that grows with the text
  await cell.dblclick();
  const panel = page.getByRole("dialog", { name: /TSK-19/ });
  await expect(panel).toBeVisible();
  const title = panel.getByRole("textbox", { name: "Task", exact: true });
  await expect(title).toHaveValue(long);
  expect(await title.evaluate((el) => el.tagName)).toBe("TEXTAREA");
  const h = await title.evaluate((el) => el.getBoundingClientRect().height);
  expect(h).toBeGreaterThan(40); // more than one line
  expect(await title.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true); // no sideways scrolling
  await panel.getByRole("button", { name: "Close panel" }).click();

  // filtering shows "N of M tasks" at the top
  await columnFilter(page, "Priority", "Critical");
  await expect(page.getByLabel("Task count")).toHaveText(/^\d+ of \d+ tasks$/);
});

test("releases page: newest end date first, Backlog row and button; Product Owner title", async ({ page }) => {
  test.setTimeout(150_000);
  await login(page, "admin@example.com");
  await page.goto("/releases");
  const rows = page.locator("main ul > li");
  await expect(rows.first()).toContainText("Backlog", { timeout: 60_000 });
  // seeded end dates: Release 15 (latest) > Release 14 > Release 13
  await expect(rows.nth(1)).toContainText("Release 15");
  await expect(rows.nth(2)).toContainText("Release 14");
  await expect(rows.nth(3)).toContainText("Release 13");
  await page.getByRole("link", { name: /Open the Backlog/ }).click();
  await expect(page).toHaveURL(/\/backlog/);

  // Product Owner: an admin with that title (display only)
  await page.goto("/admin/users");
  await page.getByRole("button", { name: "Actions for Priya Shah" }).click({ timeout: 90_000 });
  await page.getByRole("menuitem", { name: "Edit" }).click();
  await page.getByRole("combobox", { name: "Role" }).click();
  await page.getByRole("option", { name: "Product Owner (admin)" }).click();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("row", { name: /Priya Shah/ })).toContainText("Product Owner");
});

test("Release date and Environment (Staging/Production), plus old /sprints links redirect", async ({ page }) => {
  await login(page, "dev3@example.com");
  // old bookmark-style link still opens the task
  await page.goto("/sprints/s14?task=TSK-9");
  await expect(page).toHaveURL(/\/releases\/s14\?task=TSK-9/);
  const panel = page.getByRole("dialog", { name: /TSK-9/ });
  await panel.getByLabel("Release date").fill("2026-11-15");
  await panel.getByLabel("Release date").blur();
  await panel.getByRole("combobox", { name: "Environment" }).click();
  await expect(page.getByRole("option", { name: "Staging", exact: true })).toBeVisible();
  await page.getByRole("option", { name: "Production", exact: true }).click();
  await panel.getByRole("button", { name: "Close panel" }).click();
  await expect(row(page, "TSK-9")).toContainText("2026-11-15");
  await expect(row(page, "TSK-9")).toContainText("Production");
});

test("presence shows other viewers of the release", async ({ browser }) => {
  const qa = await newSession(browser, "qa2@example.com");
  const dev = await newSession(browser, "dev2@example.com");
  await expect(qa.page.getByLabel(/other people viewing/)).toBeVisible();
  await qa.ctx.close();
  await dev.ctx.close();
});

test("quick add creates a task with the next global key", async ({ page }) => {
  await login(page, "dev1@example.com");
  const input = page.getByLabel("Quick add task");
  await input.fill("E2E quick added task");
  await input.press("Enter");
  // the next key depends on earlier flows (e.g. a suggestion added to the release), so read it from the toast
  const toast = page.getByText(/^TSK-\d+ created$/);
  await expect(toast).toBeVisible();
  const key = (await toast.textContent())!.replace(" created", "");
  await expect(row(page, key)).toContainText("E2E quick added task");
});

test("side panel: comment + bug fields", async ({ page }) => {
  await login(page, "qa1@example.com");
  await row(page, "TSK-9").locator("td").nth(COL.srNo).click();
  const panel = page.getByRole("dialog", { name: /TSK-9/ });
  await expect(panel).toBeVisible();
  await expect(panel.getByText("Steps to reproduce")).toBeVisible(); // TSK-9 is a bug

  await panel.getByLabel("New comment").fill("QA comment: seen again today\nsecond line"); // distinct from the Remarks flow's text
  await panel.getByRole("button", { name: "Comment" }).click();
  await expect(panel.getByText("QA comment: seen again today")).toBeVisible();

  // shareable URL
  await expect(page).toHaveURL(/task=TSK-9/);
  await panel.getByRole("button", { name: "Close panel" }).click();
  await expect(page).not.toHaveURL(/task=/);
});

test("attachments: upload via picker shows a thumbnail and bumps the count", async ({ page }) => {
  await login(page, "qa1@example.com");
  await row(page, "TSK-9").locator("td").nth(COL.srNo).click();
  const panel = page.getByRole("dialog", { name: /TSK-9/ });
  // 1x1 PNG
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64",
  );
  await panel.locator('input[type="file"]').setInputFiles({ name: "screenshot.png", mimeType: "image/png", buffer: png });
  await expect(panel.getByRole("button", { name: "Open screenshot.png" })).toBeVisible({ timeout: 30_000 });
  await expect(panel.getByText("(1/10)")).toBeVisible();
  await panel.getByRole("button", { name: "Open screenshot.png" }).click();
  // Download enables once the full image has been reassembled from its Firestore chunks
  await expect(page.getByRole("button", { name: "Download" })).toBeEnabled();
  await expect(page.getByRole("img", { name: "screenshot.png" }).last()).toHaveAttribute("src", /^data:image\/(webp|png);base64,/);
  await page.keyboard.press("Escape");
});

test("filters are in the column headers, persist in the URL and are remembered next time", async ({ page }) => {
  await login(page, "qa1@example.com");
  await columnFilter(page, "Category", "Bug");
  await expect(page).toHaveURL(/type=bug/);
  await expect(page.getByRole("button", { name: "Category: sort and filter" })).toContainText("Category");
  await page.reload();
  await expect(page.getByLabel("Task count")).toHaveText(/^\d+ of \d+ tasks$/);

  // coming back without any filters in the link restores this person's last filters
  await page.goto("/releases/s14");
  await expect(page).toHaveURL(/type=bug/);

  // Select all, then untick one
  await page.getByRole("button", { name: "Status: sort and filter" }).click();
  await page.getByRole("button", { name: "Select all" }).click();
  await page.getByRole("checkbox", { name: "Released", exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/status=/);
  await expect(page).not.toHaveURL(/status=[^&]*released/);

  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(page).not.toHaveURL(/type=bug/);
  await page.goto("/releases/s14"); // cleared filters are remembered as cleared
  await expect(page).not.toHaveURL(/type=bug/);
});

test("date filter: pick which date and a range, in the grid (kept in the URL) and on the dashboard", async ({ page }) => {
  test.setTimeout(120_000);
  await login(page, "qa2@example.com");
  const footer = page.getByLabel("Task count");
  await expect(row(page, "TSK-9")).toBeVisible(); // grid loaded (the footer says "0 tasks" while loading)
  const total = Number((await footer.textContent())!.match(/^(\d+)/)![1]);

  await page.getByRole("button", { name: "Due date: sort and filter" }).click();
  await page.getByLabel("From", { exact: true }).fill("2000-01-01");
  await page.getByLabel("To", { exact: true }).fill("2100-12-31");
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/date=due&from=2000-01-01&to=2100-12-31/);
  // only tasks that have a due date are left (the seed gives every 4th task one)
  await expect(footer).toHaveText(new RegExp(`^\\d+ of ${total} tasks`));
  const shown = Number((await footer.textContent())!.match(/^(\d+)/)![1]);
  expect(shown).toBeGreaterThan(0);
  expect(shown).toBeLessThan(total);

  // Created is a column (hidden by default): show it and filter on it
  await page.getByRole("button", { name: "Columns" }).click();
  await page.getByRole("menuitemcheckbox", { name: "Created" }).click();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Created: sort and filter" }).click();
  await page.getByLabel("From", { exact: true }).fill("2000-01-01");
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/date=created/);
  await expect(footer).toHaveText(new RegExp(`^${total} tasks`)); // every task has a created date, so nothing is hidden

  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(page).not.toHaveURL(/date=/);

  // dashboard
  await page.goto("/dashboard");
  await page.getByRole("button", { name: "Filter by date" }).click();
  await expect(page.getByRole("radio", { name: "Created" })).toHaveAttribute("aria-checked", "true");
  await page.getByRole("button", { name: "Last 7 days" }).click();
  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.getByRole("button", { name: "Date filter: Created: Last 7 days" })).toBeVisible();
  await expect(page.getByText("Release progress")).toBeVisible();
});

test("dashboard renders live metrics", async ({ page }) => {
  await login(page, "dev2@example.com");
  await page.goto("/dashboard");
  await expect(page.getByText("By App Type", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Completion", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Workload by person")).toBeVisible();
  await expect(page.getByText("Tasks by status")).toBeVisible();
});

test("dashboard: release on top, then bugs / improvements / tasks cards down to the items; category filter", async ({ page }) => {
  test.setTimeout(120_000);
  await login(page, "qa1@example.com");
  await page.goto("/dashboard");
  const card = page.getByText("Bugs, improvements and tasks in detail").locator("xpath=ancestor::*[@data-slot='card'][1]");
  const bugs = card.getByRole("button", { name: /^Bugs/ });
  await expect(bugs).toHaveAttribute("aria-pressed", "true");
  await expect(card.getByText("By App Type")).toBeVisible();
  await expect(card.getByLabel("Bugs by stage")).toBeVisible();
  await expect(card.getByText(/^All \d+ bugs, click one to open it$/)).toBeVisible();
  // a Released group (Released is back, 2026-11-06); no Backlog group, no weekly trend
  await expect(card.getByRole("region", { name: /^Released \(\d+\)$/ })).toBeVisible();
  await expect(card.getByRole("region", { name: /^Backlog/ })).toHaveCount(0);
  await expect(card.getByRole("button", { name: /weekly trend/ })).toHaveCount(0);
  // the section sits below the release-wide charts
  const chartsY = (await page.getByText("Workload by person").boundingBox())!.y;
  expect((await card.boundingBox())!.y).toBeGreaterThan(chartsY);

  await card.getByRole("button", { name: /^Improvements/ }).click();
  await expect(card.getByRole("button", { name: /^Improvements/ })).toHaveAttribute("aria-pressed", "true");
  await expect(card.getByLabel("Improvements by stage").or(card.getByText(/No improvements in progress/))).toBeVisible();
  await card.getByRole("button", { name: /^Tasks/ }).click();
  const item = card.locator("a[href*='?task=TSK-']").first();
  await expect(item).toBeVisible();
  await card.screenshot({ path: "test-results/dashboard-breakdown.png" });
  await item.click();
  await expect(page).toHaveURL(/\/releases\/s14\?task=TSK-\d+/);

  // category filter narrows the whole dashboard to one category
  await page.goto("/dashboard");
  await page.getByLabel("Filter dashboard by category").click();
  await page.getByRole("option", { name: "Bug", exact: true }).click();
  await expect(page.getByText("Bugs in detail")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Improvements/ })).toHaveCount(0);
});

test("dashboard: progress card, and admin exports the dashboard as a PDF", async ({ page }) => {
  test.setTimeout(120_000);
  await login(page, "admin@example.com");
  await page.goto("/dashboard");
  await expect(page.getByText("Release progress")).toBeVisible();
  const legend = page.getByLabel("Progress legend");
  for (const s of ["Released", "Ready to Release", "Testing", "Fixed (to test)", "In Progress"]) await expect(legend).toContainText(s);
  await expect(legend).not.toContainText("Backlog");
  await expect(page.getByText(/^\d+ of \d+ done \(\d+ released, \d+ ready to release\)$/)).toBeVisible();
  // Released bar in Tasks by status, Released columns in the tables
  await expect(page.getByLabel("Bar chart of task count by status")).toBeVisible();
  for (const table of ["By App Type", "Workload by person"]) {
    const card = page.getByText(table, { exact: true }).first().locator("xpath=ancestor::*[@data-slot='card'][1]");
    await expect(card.getByRole("columnheader", { name: "Released", exact: true })).toBeVisible();
  }
  await expect(page.getByText(/Release time: day/)).toHaveCount(0);
  await expect(page.getByText("Remaining tasks")).toHaveCount(0);
  await expect(page.getByText("Hours (estimated / actual)")).toHaveCount(0);
  // the pie chart sits to the right of Release progress
  const progressBox = (await page.getByText("Release progress").boundingBox())!;
  const mixBox = (await page.getByText("Work mix by type").boundingBox())!;
  expect(mixBox.x).toBeGreaterThan(progressBox.x + 200);
  expect(Math.abs(mixBox.y - progressBox.y)).toBeLessThan(60);

  await page.getByRole("button", { name: "Export PDF" }).click();
  const preview = page.getByRole("dialog", { name: "PDF preview" });
  await expect(preview.locator("iframe[title='PDF preview']")).toBeVisible({ timeout: 30_000 });
  await expect(preview).toContainText(/Dashboard-Release-14_\d{4}-\d{2}-\d{2}\.pdf/);
  const [download] = await Promise.all([page.waitForEvent("download"), preview.getByRole("button", { name: "Download" }).click()]);
  await expect(preview).toHaveCount(0);
  expect(download.suggestedFilename()).toMatch(/^Dashboard-Release-14_\d{4}-\d{2}-\d{2}\.pdf$/);
  const fs = await import("node:fs");
  const head = fs.readFileSync(await download.path()).subarray(0, 5).toString();
  expect(head).toBe("%PDF-");
  await download.saveAs("test-results/dashboard.pdf");
  await expect(page.getByRole("button", { name: "Export PDF" })).toBeEnabled();
});

test("developers don't get the export button", async ({ page }) => {
  await login(page, "dev2@example.com");
  await page.goto("/dashboard");
  await expect(page.getByText("Release progress")).toBeVisible();
  await expect(page.getByRole("button", { name: "Export PDF" })).toHaveCount(0);
});

test("admin creates a user through the Admin API", async ({ page }) => {
  test.setTimeout(150_000); // dev server: the first Admin API call compiles the route and boots the Admin SDK
  await login(page, "admin@example.com");
  await page.goto("/admin/users");
  await page.getByRole("button", { name: "Add user" }).click();
  await page.getByLabel("Name").fill("Nina New");
  await page.getByLabel("Email", { exact: true }).fill(`nina.${Date.now()}@example.com`);
  await page.getByRole("button", { name: "Add & send invite" }).click();
  // the first API call compiles the route in dev, so allow longer
  await expect(page.getByText(/^Invite sent to nina\./)).toBeVisible({ timeout: 120_000 });
  await expect(page.getByRole("row", { name: /Nina New/ })).toHaveCount(1);
});

test("deactivating a user kicks out their open session", async ({ browser }) => {
  const dev = await newSession(browser, "dev4@example.com");
  const admin = await newSession(browser, "admin@example.com");
  await admin.page.goto("/admin/users");
  await admin.page.getByRole("button", { name: "Actions for Sara Kim" }).click();
  await admin.page.getByRole("menuitem", { name: "Deactivate" }).click();
  await admin.page.getByRole("button", { name: "Deactivate" }).click();

  // 1) the Admin API call finishes (can be slow on a busy dev machine), then
  // 2) the open session must be kicked out promptly by its live profile listener.
  test.setTimeout(150_000);
  await expect(admin.page.getByRole("alertdialog")).toBeHidden({ timeout: 60_000 });
  await expect(admin.page.getByRole("row", { name: /Sara Kim/ }).getByText("Deactivated").last()).toBeVisible(); // the status column (phones show another under the name)
  await expect(dev.page).toHaveURL(/\/login/, { timeout: 20_000 });

  // and they can't sign back in
  await dev.page.getByLabel("Email").fill("dev4@example.com");
  await dev.page.getByLabel("Password").fill(PASSWORD);
  await dev.page.getByRole("button", { name: "Sign in" }).click();
  await expect(dev.page.getByText("This account has been deactivated.")).toBeVisible();

  // reactivate for later runs
  await admin.page.getByRole("button", { name: "Actions for Sara Kim" }).click();
  await admin.page.getByRole("menuitem", { name: "Reactivate" }).click();
  await admin.page.getByRole("button", { name: "Reactivate" }).click();
  await expect(admin.page.getByRole("row", { name: /Sara Kim/ }).getByText("Active")).toBeVisible();
  await dev.ctx.close();
  await admin.ctx.close();
});

test("starting a second release while one is active is blocked", async ({ page }) => {
  await login(page, "qa1@example.com");
  await page.goto("/releases/s15");
  await page.getByRole("button", { name: "Start release" }).click();
  await page.getByRole("button", { name: "Start release" }).last().click();
  await expect(page.getByText(/already active/)).toBeVisible();
});

test("copy a status with Ctrl+C and paste it into several picked cells with Ctrl+V", async ({ page }) => {
  test.setTimeout(120_000);
  await login(page, "qa2@example.com");
  await expect(page.locator("tbody tr[data-task-key]").nth(5)).toBeVisible();
  // copy an In Progress cell onto two cells with other statuses (pasting Backlog would move the tasks away)
  const rows = await page
    .locator("tbody tr[data-task-key]")
    .evaluateAll((rs) => rs.map((r) => [r.getAttribute("data-task-key")!, (r.querySelectorAll("td")[9] as HTMLElement).innerText.trim()]));
  const source = rows.find(([, st]) => st === "In Progress")![0];
  const [a, b] = rows.filter(([, st]) => !["In Progress", "Backlog"].includes(st)).map(([k]) => k);
  const statusCell = (key: string) => row(page, key).locator("td").nth(COL.status);
  const copied = "In Progress";

  // focus the source cell (click opens its dropdown, Esc closes it and keeps the focus), then copy
  await statusCell(source).click();
  await page.keyboard.press("Escape");
  await page.keyboard.press("ControlOrMeta+c");
  await expect(page.getByText(`Copied “${copied}”`)).toBeVisible();

  // Ctrl+click two cells in the same column, then paste
  await statusCell(a).click({ modifiers: ["ControlOrMeta"] });
  await statusCell(b).click({ modifiers: ["ControlOrMeta"] });
  await expect(statusCell(a)).toHaveAttribute("aria-selected", "true");
  await expect(statusCell(b)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ControlOrMeta+v");
  await expect(page.getByText(/Pasted “In Progress” into|Nothing to change/)).toBeVisible();
  await expect(statusCell(a)).toContainText(copied);
  await expect(statusCell(b)).toContainText(copied);

  // Ctrl+Z undoes the whole paste, Ctrl+Y redoes it
  const before = Object.fromEntries(rows);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(page.getByText("Undone: Paste into Status (2 tasks)")).toBeVisible();
  await expect(statusCell(a)).toContainText(before[a]);
  await expect(statusCell(b)).toContainText(before[b]);
  await page.keyboard.press("ControlOrMeta+y");
  await expect(page.getByText("Redone: Paste into Status (2 tasks)")).toBeVisible();
  await expect(statusCell(a)).toContainText(copied);
  await expect(statusCell(b)).toContainText(copied);
  // Esc clears the picked cells
  await page.keyboard.press("Escape");
  await expect(statusCell(a)).not.toHaveAttribute("aria-selected", "true");

  // a Status value pasted into Category explains itself instead of failing per task
  const categoryCell = row(page, a).locator("td").nth(COL.category);
  await categoryCell.click({ modifiers: ["ControlOrMeta"] });
  await page.keyboard.press("ControlOrMeta+v");
  await expect(page.getByText("“In Progress” is a Status value, so it can't go in Category")).toBeVisible();
  await expect(page.getByText(/Category takes Bug, Improvement, Task\. To paste it, pick cells in the Status column\./)).toBeVisible();
});

test("filters in use show as chips above the table: tap one to change it, its cross removes just that filter", async ({ page }) => {
  await login(page, "qa1@example.com");
  await columnFilter(page, "Category", "Bug");
  await columnFilter(page, "Priority", "High");
  const chips = page.getByRole("group", { name: "Active filters" });
  await expect(chips).toContainText("Category: Bug");
  await expect(chips).toContainText("Priority: High");

  // tap a chip to change that filter right there: add Critical, then untick High
  await chips.getByRole("button", { name: "Edit filter Priority: High" }).click();
  await page.getByRole("checkbox", { name: "Critical", exact: true }).click();
  await expect(chips).toContainText("Priority: High, Critical");
  await page.getByRole("checkbox", { name: "High", exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(chips).toContainText("Priority: Critical");
  await expect(page).toHaveURL(/priority=critical/);
  await expect(page).not.toHaveURL(/priority=[^&]*high/);

  await chips.getByRole("button", { name: "Remove filter Category: Bug" }).click();
  await expect(page).not.toHaveURL(/type=bug/);
  await expect(page).toHaveURL(/priority=critical/);
  await expect(chips).not.toContainText("Category: Bug");
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(page).not.toHaveURL(/priority=/);
});

test("closed release report: released work by category, App Type and person, planned vs delivered, every released task, PDF", async ({ page }) => {
  test.setTimeout(150_000);
  await login(page, "qa1@example.com");
  await page.goto("/releases/s13/report");
  await expect(page.getByRole("heading", { name: "Release 13: Release report" })).toBeVisible({ timeout: 60_000 });
  for (const title of ["Planned vs delivered", "Released by category", "Released by App Type", "Released by person", "Production bugs fixed"]) {
    await expect(page.getByText(title, { exact: true }).first()).toBeVisible();
  }
  await expect(page.getByLabel("Planned vs delivered legend")).toContainText("Released");
  // TSK-1…6 were released in Release 13
  for (const key of ["TSK-1", "TSK-6"]) await expect(page.getByRole("link", { name: key, exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Export PDF" }).click();
  const preview = page.getByRole("dialog", { name: "PDF preview" });
  await expect(preview.locator("iframe[title='PDF preview']")).toBeVisible({ timeout: 30_000 });
  const [download] = await Promise.all([page.waitForEvent("download"), preview.getByRole("button", { name: "Download" }).click()]);
  expect(download.suggestedFilename()).toBe("Release-report-Release-13.pdf");
  await download.saveAs("test-results/release-report.pdf");
});

test("builds: add Staging builds with a link, release and tasks; only the last 3 show; the adder can delete; Demo environment filter", async ({ page }) => {
  test.setTimeout(180_000);
  await login(page, "dev1@example.com");

  // Demo is an environment choice in the column filter
  await page.getByRole("button", { name: "Environment: sort and filter" }).first().click();
  await expect(page.getByRole("checkbox", { name: "Demo", exact: true })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "Not set", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");

  await page.getByRole("link", { name: "Builds" }).click();
  await expect(page.getByRole("heading", { name: "Builds" })).toBeVisible({ timeout: 60_000 });
  const staging = page.getByRole("region", { name: "Customer Portal Staging builds" });
  await expect(staging).toContainText("No Staging build yet.");

  // the how-to shows the Teams "Copy link" picture
  await page.getByRole("button", { name: "How to add a build" }).click();
  const howTo = page.getByRole("dialog", { name: "How to add a build" });
  await expect(howTo.getByRole("img", { name: /Copy link is highlighted/ })).toBeVisible();
  await howTo.getByRole("button", { name: "Got it" }).click();
  await expect(howTo).toHaveCount(0);

  const add = async (version: string, withTask = false) => {
    await staging.getByRole("button", { name: "Add Staging build for Customer Portal" }).click();
    const dialog = page.getByRole("dialog", { name: "Add a build" });
    await dialog.getByLabel("Version").fill(version);
    await dialog.getByLabel("Teams link").fill("example.sharepoint.com/builds/web.apk");
    if (withTask) {
      await dialog.getByRole("group", { name: "Tasks in this build" }).getByRole("checkbox").first().click();
      await dialog.getByLabel("Release notes").fill("Login fix");
    }
    await dialog.getByRole("button", { name: "Add build" }).click();
    await expect(page.getByText(`Added Staging build ${version} for Customer Portal`)).toBeVisible();
    await expect(dialog).toHaveCount(0);
  };

  // a missing version / link is explained
  await staging.getByRole("button", { name: "Add Staging build for Customer Portal" }).click();
  const dialog = page.getByRole("dialog", { name: "Add a build" });
  await dialog.getByRole("button", { name: "Add build" }).click();
  await expect(dialog.getByText("Enter the version, e.g. 2.4.1 (182)")).toBeVisible();
  await expect(dialog.getByText("Paste the Teams link")).toBeVisible();

  // the task list shows this app's tasks unless "Show all apps" is on
  await dialog.getByLabel("App", { exact: true }).click();
  await page.getByRole("option", { name: "Customer Portal" }).click();
  const picker = dialog.getByRole("group", { name: "Tasks in this build" });
  const onlyApp = await picker.getByRole("checkbox").count();
  await dialog.getByRole("switch", { name: "Show tasks of all apps" }).click();
  await expect.poll(() => picker.getByRole("checkbox").count()).toBeGreaterThan(onlyApp);
  await dialog.getByRole("button", { name: "Cancel" }).click();

  await add("2.4.1 (182)", true);
  const first = staging.getByRole("listitem", { name: "Build 2.4.1 (182)" });
  await expect(first).toContainText("Latest");
  await expect(first).toContainText("Login fix");
  await expect(first).toContainText("Release 14");
  // tap the build to see its tasks (titles and status, not bare numbers)
  const toggle = first.getByRole("button", { name: "1 task in this build" });
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await first.getByText("Login fix").click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(first.getByRole("list", { name: "Tasks in build 2.4.1 (182)" }).getByRole("link")).toHaveCount(1);
  await expect(first.getByRole("button", { name: "Copy link of 2.4.1 (182)" })).toContainText("Copy");
  await toggle.click();
  await expect(first.getByRole("list", { name: "Tasks in build 2.4.1 (182)" })).toHaveCount(0);
  await expect(first.getByRole("link", { name: "Open" })).toHaveAttribute("href", "https://example.sharepoint.com/builds/web.apk");

  for (const v of ["2.4.2", "2.4.3", "2.4.4"]) await add(v);
  await expect(staging.getByRole("listitem")).toHaveCount(3);
  await expect(staging.getByRole("listitem").first()).toContainText("2.4.4");
  await expect(staging.getByRole("listitem").first()).toContainText("Latest");
  await expect(staging.getByRole("listitem", { name: "Build 2.4.1 (182)" })).toHaveCount(0); // older than the last 3
  await expect(page.getByRole("region", { name: "Customer Portal Demo builds" })).toContainText("No Demo build yet.");

  // the person who added it can delete it
  await staging.getByRole("button", { name: "Delete build 2.4.4" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
  await expect(staging.getByRole("listitem", { name: "Build 2.4.4" })).toHaveCount(0);
  await expect(staging.getByRole("listitem").first()).toContainText("2.4.3");
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("tasks show as cards with sort/filter buttons; tapping a card opens the task; nothing is wider than the screen", async ({ page }) => {
    test.setTimeout(150_000);
    await login(page, "admin@example.com"); // admin, so the Users page is checked too
    const cards = page.getByRole("list", { name: "Tasks" }).locator("li[data-task-key]");
    await expect(cards.first()).toBeVisible();
    await expect(page.getByRole("grid", { name: "Tasks" })).toHaveCount(0); // no spreadsheet on a phone

    // filter from the button row: the cards follow
    const before = await cards.count();
    await page.getByRole("group", { name: "Sort and filter" }).getByRole("button", { name: "Category: sort and filter" }).click();
    await page.getByRole("checkbox", { name: "Bug", exact: true }).click();
    await page.keyboard.press("Escape");
    await expect.poll(() => cards.count()).toBeLessThan(before);
    await page.getByRole("button", { name: "Clear filters" }).click();

    const key = await cards.first().getAttribute("data-task-key");
    await cards.first().getByRole("button").click();
    await expect(page).toHaveURL(new RegExp(`task=${key}`));

    for (const path of ["/dashboard", "/builds", "/suggestions", "/admin/users"]) {
      await page.goto(path);
      // live listeners keep the network busy, so wait for the page itself rather than "network idle"
      await expect(page.locator("main h1").first()).toBeVisible({ timeout: 60_000 });
      await page.waitForTimeout(1500);
      const wide = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth || (document.querySelector("main")?.scrollWidth ?? 0) > (document.querySelector("main")?.clientWidth ?? 0));
      expect(wide, `${path} is wider than the screen`).toBe(false);
    }
  });
});

test("close release: every unfinished task goes to the next release or the Backlog; report", async ({ page }) => {
  test.setTimeout(180_000); // closes a release, then first visits of the report and Backlog pages compile in dev
  await login(page, "qa1@example.com");
  await page.getByRole("button", { name: "Close release" }).click();
  const dialog = page.getByRole("dialog", { name: "Close Release 14" });
  await expect(dialog).toBeVisible();
  // Ready to Release tasks can't be sent to the Backlog
  await expect(dialog.getByRole("radio", { name: /: Backlog$/ }).and(dialog.locator("[disabled]")).first()).toBeVisible();
  // send TSK-10 to the Backlog, everything else to the next release
  await dialog.getByRole("radio", { name: "TSK-10: Backlog" }).click();
  await expect(dialog.getByText(/\d+ to next release · 1 to Backlog/)).toBeVisible();
  await dialog.getByRole("button", { name: "Close release" }).click();
  await expect(page.getByText(/finished, \d+ carried to Release 15, 1 moved to the Backlog/)).toBeVisible({ timeout: 30_000 });

  // closed sprint is read-only and has a report
  await expect(page.getByRole("link", { name: "View report" })).toBeVisible();
  await expect(page.getByLabel("Quick add task")).toHaveCount(0);
  await page.getByRole("link", { name: "View report" }).click();
  await page.waitForURL(/\/report/);
  await expect(page.getByText("Release 14: Release report")).toBeVisible({ timeout: 120_000 }); // first visit compiles the route in dev
  await expect(page.getByText(/Moved to the Backlog \(1\)/)).toBeVisible();
  await expect(page.getByText(/Left incomplete/)).toHaveCount(0);

  // carried tasks keep their key in the next release; TSK-10 waits in the Backlog
  await page.goto("/releases/s15");
  await expect(row(page, "TSK-9")).toBeVisible();
  await expect(row(page, "TSK-10")).toHaveCount(0);
  await page.goto("/backlog");
  await expect(row(page, "TSK-10")).toBeVisible({ timeout: 60_000 });
});
