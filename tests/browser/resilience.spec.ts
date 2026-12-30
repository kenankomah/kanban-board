import { test, expect, type Page } from "@playwright/test";
const key = "kanban.workspace.v1";
const button = (p: Page, name: string) =>
  p.getByRole("button", { name, exact: true });
async function load(page: Page) {
  await page.goto("/");
  await expect(page.locator(".workspace:not([inert])")).toBeVisible();
}
async function add(page: Page, title: string) {
  await button(page, "Add new task").click();
  await page.getByLabel("Title").fill(title);
  await button(page, "Create task").click();
  await expect(page.locator(".card").filter({ hasText: title })).toBeFocused();
}
async function saved(page: Page, title: string) {
  await expect
    .poll(() => page.evaluate((key) => localStorage.getItem(key), key))
    .toContain(title);
}

test("board selection stays local and idle tabs receive updates", async ({
  page,
  context,
}) => {
  await load(page);
  const other = await context.newPage();
  await load(other);
  await add(page, "Shared change");
  await saved(page, "Shared change");
  await button(other, "Show 2 more ↓").click();
  await expect(
    other.locator(".card").filter({ hasText: "Shared change" }),
  ).toBeVisible();
  const before = await page.evaluate((key) => localStorage.getItem(key), key);
  await button(other, "Marketing Plan").click();
  await expect(other.locator("h1")).toHaveText("Marketing Plan");
  await expect(page.locator("h1")).toHaveText("Platform Launch");
  expect(await page.evaluate((key) => localStorage.getItem(key), key)).toEqual(
    before,
  );
  await page.reload();
  await button(page, "Show 2 more ↓").click();
  await expect(
    page.locator(".card").filter({ hasText: "Shared change" }),
  ).toBeVisible();
});

test("other tabs adopt a repair or preserve their unsaved edits as copies", async ({
  page,
  context,
}) => {
  await load(page);
  await page.evaluate((k) => localStorage.setItem(k, "broken"), key);
  await page.reload();
  const idle = await context.newPage();
  const editing = await context.newPage();
  for (const tab of [idle, editing]) {
    await load(tab);
    await expect(button(tab, "Archive and repair")).toBeVisible();
  }
  await add(editing, "Local work");
  await add(page, "Repaired work");
  page.once("dialog", (dialog) => dialog.accept());
  await button(page, "Archive and repair").click();
  await button(idle, "Show 2 more ↓").click();
  await expect(idle.getByText("Repaired work")).toBeVisible();
  await expect(idle.locator(".warning")).toHaveCount(0);
  await expect(editing.getByText("Local work")).toBeVisible();
  await button(editing, "Keep changed boards as copies").click();
  await expect(editing.locator(".warning")).toHaveCount(0);
  await expect(editing.locator(".sidebar button:not(.create)")).toHaveCount(4);
  await button(editing, "Show 2 more ↓").click();
  await expect(editing.getByText("Local work")).toBeVisible();
  await button(editing, "Platform Launch").click();
  await expect(editing.getByText("Repaired work")).toBeVisible();
});

test("an open draft cannot overwrite a newer save", async ({
  page,
  context,
}) => {
  await load(page);
  const other = await context.newPage();
  await load(other);
  await button(other, "Add new task").click();
  await other.getByLabel("Title").fill("Unmerged change");
  await add(page, "Newer change");
  await saved(page, "Newer change");
  await button(other, "Create task").click();
  await expect(other.locator("p[role=alert]")).toContainText("Another tab");
  await expect(
    other.locator(".card").filter({ hasText: "Unmerged change" }),
  ).toBeVisible();
  const stored = await page.evaluate((key) => localStorage.getItem(key), key);
  expect(stored).toContain("Newer change");
  expect(stored).not.toContain("Unmerged change");
  const download = other.waitForEvent("download");
  await button(other, "Download copy").click();
  expect((await download).suggestedFilename()).toBe("kanban-backup.json");
  await button(other, "Keep changed boards as copies").click();
  await expect(other.locator(".warning")).toHaveCount(0);
  await saved(other, "Unmerged change");
  await saved(other, "Newer change");
  await expect(other.locator("h1")).toHaveText("Platform Launch (copy 1)");
  await expect(button(other, "Platform Launch")).toBeVisible();
  await other.reload();
  await expect(other.locator("h1")).toHaveText("Platform Launch (copy 1)");
  await button(other, "Show 2 more ↓").click();
  await expect(other.getByText("Unmerged change")).toBeVisible();
  await expect(page.locator("h1")).toHaveText("Platform Launch");
});

test("a repaired workspace clears recovery errors before a later save failure", async ({
  page,
  context,
}) => {
  await load(page);
  await page.evaluate((k) => localStorage.setItem(k, "broken"), key);
  await page.reload();
  const other = await context.newPage();
  await load(other);
  await page.evaluate((k) => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (id, value) {
      if (id === k) throw new DOMException("Full", "QuotaExceededError");
      write.call(this, id, value);
    };
  }, key);
  page.once("dialog", (dialog) => dialog.accept());
  await button(page, "Archive and repair").click();
  await expect(page.getByText(/Recovery failed/)).toBeVisible();
  other.once("dialog", (dialog) => dialog.accept());
  await button(other, "Archive and repair").click();
  await expect(page.locator(".warning")).toHaveCount(0);
  await add(page, "Later edit");
  await expect(button(page, "Retry saving")).toBeVisible();
  await expect(page.getByText(/Recovery failed/)).toHaveCount(0);
});

test("a full storage device allows retry without losing the task", async ({
  page,
}) => {
  await load(page);
  await page.evaluate((key) => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) {
      if (k === key) {
        Storage.prototype.setItem = original;
        throw new DOMException("Full", "QuotaExceededError");
      }
      original.call(this, k, v);
    };
  }, key);
  await add(page, "Retry example");
  await expect(page.locator("p[role=alert]")).toContainText("full");
  await button(page, "Retry saving").click();
  await saved(page, "Retry example");
  await expect(page.locator("p[role=alert]")).toHaveCount(0);
});

test("destructive confirmations default to going back", async ({ page }) => {
  await load(page);
  await button(page, "Board actions").click();
  await button(page, "Edit board").click();
  await button(page, "Remove Column 1").click();
  await button(page, "Save changes").focus();
  await page.keyboard.press("Enter");
  await expect(button(page, "Go back")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Board name")).toBeVisible();
  await expect(button(page, "Save changes")).toBeFocused();
  await page.keyboard.press("Escape");
  await button(page, "Discard changes").click();
  await expect(page.getByRole("heading", { name: "Todo (4)" })).toBeVisible();
});

test("focus follows a moved card, then its neighbor after deletion", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await load(page);
  const card = page
    .locator(".card")
    .filter({ hasText: "Build UI for onboarding flow" });
  await card.click();
  await page.getByLabel("Status").selectOption({ index: 2 });
  await button(page, "Move task").click();
  await expect(card).toBeFocused();
  await expect(card).toBeInViewport({ ratio: 0.95 });
  await card.click();
  await button(page, "Delete task").click();
  await button(page, "Delete").click();
  await expect(page.locator(".card").last()).toBeFocused();
  await expect(page.locator(".card").last()).toBeInViewport();
});

test("mobile task creation reveals a distant column", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await load(page);
  await button(page, "Add new task").click();
  await page.getByLabel("Title").fill("Third column");
  await page.getByLabel("Status").selectOption({ index: 2 });
  await button(page, "Create task").click();
  const card = page.locator(".card").filter({ hasText: "Third column" });
  await expect(card).toBeFocused();
  await expect(card).toBeInViewport({ ratio: 0.95 });
  await expect(page.getByRole("status")).toHaveText("Task created");
});
