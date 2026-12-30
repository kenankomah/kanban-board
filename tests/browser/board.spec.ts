import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
test.beforeEach(async ({ page }) => {
  const response = await page.goto("/");
  expect(response?.status()).toBe(200);
  await expect(page.locator(".workspace")).not.toHaveAttribute("inert", "");
});

test("keyboard dialog, focus restoration and accessibility", async ({
  page,
}) => {
  test.slow(); // Two full accessibility scans run in this test.
  const add = button(page, "Add new task");
  await add.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByRole("dialog").locator(":focus")).toHaveCount(1);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(add).toBeFocused();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test("invalid edits and cancelled column removal do not mutate the board", async ({
  page,
}) => {
  await button(page, "Board actions").click();
  await button(page, "Edit board").click();
  await page.getByLabel("Board name").fill("   ");
  await button(page, "Remove Column 1").click();
  await button(page, "Save changes").click();
  await expect(page.getByLabel("Board name")).toBeVisible();
  await page.getByLabel("Board name").fill("Changed");
  await button(page, "Save changes").click();
  await expect(page.locator("p[role=alert]")).toContainText("4 task");
  await page.keyboard.press("Escape");
  await button(page, "Discard changes").click();
  await expect(
    page.getByRole("heading", { name: "Platform Launch" }),
  ).toBeVisible();
  await expect(page.getByText("Todo (4)")).toBeVisible();
});

test("mobile navigation, creating a task and persistence", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await button(page, "Choose board").click();
  await button(page, "Marketing Plan").click();
  await button(page, "Add new task").click();
  await page.getByLabel("Title").fill("Mobile task");
  await page.getByLabel("Status").selectOption({ index: 1 });
  await page.getByLabel("Status").focus();
  await button(page, "Create task").click();
  await expect(
    page.locator(".card").filter({ hasText: "Mobile task" }),
  ).toBeInViewport();
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem("kanban.workspace.v1")),
    )
    .toContain("Mobile task");
  await page.reload();
  await expect(page.getByText("Mobile task", { exact: false })).toBeVisible();
  await page.getByText("Mobile task", { exact: false }).click();
  await button(page, "Edit task").click();
  await button(page, "Save changes").click();
  await expect(page.locator(".lane").nth(1)).toContainText("Mobile task");
});

test("delete all boards and recover from the empty state", async ({ page }) => {
  for (let i = 0; i < 3; i++) {
    await button(page, "Board actions").click();
    await button(page, "Delete board").click();
    await button(page, "Delete").click();
  }
  await expect(button(page, "Board actions")).toHaveCount(0);
  await page.locator("main").getByText("+ Create New Board").click();
  await page.getByLabel("Board name").fill("Fresh");
  await button(page, "Remove Column 1").click();
  await button(page, "Create board").click();
  await expect(button(page, "+ Add New Column")).toBeVisible();
});
test("keyboard dragging moves a task to the next column", async ({ page }) => {
  const card = page.locator(".card").first();
  await card.focus();
  await page.keyboard.press("Space");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Space");
  await expect(page.locator(".lane").nth(1)).toContainText(
    "Build UI for onboarding flow",
  );
});
test("invalid stored data is preserved", async ({ page }) => {
  await page.evaluate(() =>
    localStorage.setItem("kanban.workspace.v1", "invalid"),
  );
  await page.reload();
  await expect(page.locator("p[role=alert]")).toContainText("storage");
  expect(
    await page.evaluate(() => localStorage.getItem("kanban.workspace.v1")),
  ).toBe("invalid");
});
