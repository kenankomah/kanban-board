import { test, expect, type Page } from "@playwright/test";

const apiEnabled =
  process.env.KANBAN_E2E_API === "1" || Boolean(process.env.NEXT_PUBLIC_API_URL);
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });

test.describe("Phase 1 PostgreSQL + NestJS API persistence", () => {
  test.skip(
    !apiEnabled,
    "Skipped in local storage mode (run npm run test:e2e:api for API persistence checks).",
  );

  test("create, edit, move into an empty column, and verify identical order in a second independent browser session", async ({
    browser,
    page,
  }) => {
    const runTag = Date.now().toString(36);
    const boardName = `Phase1 Sync ${runTag}`;
    await page.goto("/");
    await expect(page.locator(".workspace:not([inert])")).toBeVisible();

    // Create a dedicated board with an empty column.
    await button(page, "+ New board").click();
    await page.getByLabel("Board name", { exact: true }).fill(boardName);
    await page.getByLabel("Column 1", { exact: true }).fill("Todo");
    await button(page, "+ Add Column").click();
    await page.getByLabel("Column 2", { exact: true }).fill("Empty Review");
    await button(page, "Create board").click();
    await expect(
      page.getByRole("heading", { name: boardName }),
    ).toBeVisible();

    // Create two tasks in Todo.
    await button(page, "Add new task").click();
    await page.getByLabel("Title").fill("Card Alpha");
    await page.getByLabel("Description").fill("Initial description");
    await button(page, "Create task").click();
    await expect(page.locator(".card", { hasText: "Card Alpha" })).toBeVisible();

    await button(page, "Add new task").click();
    await page.getByLabel("Title").fill("Card Beta");
    await button(page, "Create task").click();
    await expect(page.locator(".card", { hasText: "Card Beta" })).toBeVisible();

    // Edit Card Alpha and move it into the empty column via the keyboard-accessible TaskDetails control.
    await page.locator(".card", { hasText: "Card Alpha" }).click();
    await button(page, "Edit task").click();
    await page.getByLabel("Title").fill("Card Alpha Edited");
    await button(page, "Save changes").click();
    await expect(
      page.locator(".card", { hasText: "Card Alpha Edited" }),
    ).toBeVisible();

    await page.locator(".card", { hasText: "Card Alpha Edited" }).click();
    await page.getByLabel("Status").selectOption({ label: "Empty Review" });
    await button(page, "Move task").click();

    await expect(page.locator(".lane").nth(1)).toContainText(
      "Card Alpha Edited",
    );
    // Wait until server key badge (e.g., PS-1) is rendered so persistence is confirmed.
    await expect(
      page.locator(".lane").nth(1).locator(".reference"),
    ).toContainText(/^[A-Z0-9]+-\d+$/);

    // Open a completely separate browser context (no shared cookies, sessionStorage, or localStorage).
    const secondContext = await browser.newContext();
    const secondPage = await secondContext.newPage();
    await secondPage.goto("/");
    await expect(secondPage.locator(".workspace:not([inert])")).toBeVisible();
    await button(secondPage, boardName).click();

    await expect(secondPage.locator(".lane").nth(0)).toContainText("Card Beta");
    await expect(secondPage.locator(".lane").nth(1)).toContainText(
      "Card Alpha Edited",
    );
    await expect(
      secondPage.locator(".lane").nth(1).locator(".reference"),
    ).toContainText(/^[A-Z0-9]+-\d+$/);
    await secondContext.close();
  });

  test("recovers from a simulated failed save via Retry saving without losing edits", async ({
    page,
  }) => {
    const cardTitle = `Recovered After 500 ${Date.now().toString(36)}`;
    await page.goto("/");
    await expect(page.locator(".workspace:not([inert])")).toBeVisible();

    if (await button(page, "Add new task").isDisabled()) {
      await button(page, "+ New board").click();
      await page
        .getByLabel("Board name", { exact: true })
        .fill("Recovery Test Board");
      await page.getByLabel("Column 1", { exact: true }).fill("Todo");
      await button(page, "Create board").click();
      await expect(
        page.getByRole("heading", { name: "Recovery Test Board" }),
      ).toBeVisible();
    }

    let failOnce = true;
    await page.route("**/boards/*/tasks", async (route) => {
      if (route.request().method() === "POST" && failOnce) {
        failOnce = false;
        await route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({ message: "Simulated server failure" }),
        });
        return;
      }
      await route.continue();
    });

    await button(page, "Add new task").click();
    await page.getByLabel("Title").fill(cardTitle);
    await button(page, "Create task").click();

    await expect(page.locator("aside.warning")).toContainText(
      "Simulated server failure",
    );
    await button(page, "Retry saving").click();
    await expect(page.locator("aside.warning")).toHaveCount(0);

    await page.reload();
    await expect(page.locator(".workspace:not([inert])")).toBeVisible();
    const more = page.locator("button.more").first();
    if ((await more.count()) > 0 && (await more.isVisible())) {
      await more.click();
    }
    await expect(page.locator(".card", { hasText: cardTitle })).toBeVisible();
  });

  test("explicit localStorage import previews saved boards, avoids duplicates on repeat, and leaves localStorage untouched", async ({
    page,
  }) => {
    const runTag = Date.now().toString(36);
    const localPayload = JSON.stringify({
      version: 1,
      boards: [
        {
          id: `local-b1-${runTag}`,
          name: `Legacy Browser Board ${runTag}`,
          columns: [
            {
              id: `local-c1-${runTag}`,
              name: "Todo",
              tasks: [
                {
                  id: `local-t1-${runTag}`,
                  title: "Keep local data safe",
                  description: "Migrated from localStorage",
                  subtasks: [
                    {
                      id: `local-s1-${runTag}`,
                      title: "Preview first",
                      isCompleted: true,
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });

    await page.addInitScript((raw) => {
      localStorage.setItem("kanban.workspace.v1", raw);
    }, localPayload);

    await page.goto("/");
    await expect(page.locator(".workspace:not([inert])")).toBeVisible();

    if ((await button(page, "Board actions").count()) > 0) {
      await button(page, "Board actions").click();
    }
    await button(page, "Backups").click();

    await expect(page.getByText("Saved browser boards")).toBeVisible();
    await expect(
      page.getByText("Found 1 board(s), 1 column(s), and 1 task(s)"),
    ).toBeVisible();

    // First import creates the board on the server.
    await button(page, "Import browser boards").click();
    await expect(
      page.getByText("Imported 1 board(s) to the server."),
    ).toBeVisible();

    // Second import with the same local data detects the prior batch and does not duplicate.
    await button(page, "Import browser boards").click();
    await expect(
      page.getByText(/already imported earlier/i),
    ).toBeVisible();

    // Local browser storage remains untouched.
    const stillLocal = await page.evaluate(() =>
      localStorage.getItem("kanban.workspace.v1"),
    );
    expect(stillLocal).toBe(localPayload);
  });
});
