import { test, expect, type Page } from "@playwright/test";

const apiEnabled =
  process.env.KANBAN_E2E_API === "1" || Boolean(process.env.NEXT_PUBLIC_API_URL);
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });

async function registerUser(
  page: Page,
  opts: { name: string; email: string; password: string; workspace?: string },
) {
  await page.goto("/");
  await page.getByRole("tab", { name: "Create account" }).click();
  await page.getByLabel("Full name").fill(opts.name);
  await page.getByLabel("Email").fill(opts.email);
  await page.getByLabel("Password").fill(opts.password);
  if (opts.workspace) {
    await page.getByLabel("Workspace name (optional)").fill(opts.workspace);
  }
  await button(page, "Create account").click();
  await expect(page.locator(".workspace:not([inert])")).toBeVisible();
}

test.describe("Phase 1 & 2 PostgreSQL + NestJS API persistence and access", () => {
  test.skip(
    !apiEnabled,
    "Skipped in local storage mode (run npm run test:e2e:api for API checks).",
  );

  test("two users collaborate via invitation with editor edits, activity audit, and viewer downgrade", async ({
    browser,
    page,
  }) => {
    const tag = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const ownerEmail = `owner-${tag}@e2e.local`;
    const collabEmail = `collab-${tag}@e2e.local`;
    const boardName = `Sync Board ${tag}`;

    await registerUser(page, {
      name: "Alice Owner",
      email: ownerEmail,
      password: "password-1234",
      workspace: `Alice Space ${tag}`,
    });

    // Create a board with an empty column and two tasks.
    await button(page, "+ New board").click();
    await page.getByLabel("Board name", { exact: true }).fill(boardName);
    await page.getByLabel("Column 1", { exact: true }).fill("Todo");
    await button(page, "+ Add Column").click();
    await page.getByLabel("Column 2", { exact: true }).fill("Empty Review");
    await button(page, "Create board").click();
    await expect(page.getByRole("heading", { name: boardName })).toBeVisible();

    await button(page, "Add new task").click();
    await page.getByLabel("Title").fill("Card Alpha");
    await page.getByLabel("Description").fill("Initial description");
    await button(page, "Create task").click();
    await expect(page.locator(".card", { hasText: "Card Alpha" })).toBeVisible();

    await button(page, "Add new task").click();
    await page.getByLabel("Title").fill("Card Beta");
    await button(page, "Create task").click();
    await expect(page.locator(".card", { hasText: "Card Beta" })).toBeVisible();

    // Invite collaborator as editor via Workspace & access dialog.
    await button(page, "Workspace & access").click();
    await page.getByLabel("Collaborator email").fill(collabEmail);
    await page
      .getByRole("combobox", { name: "Role", exact: true })
      .selectOption("editor");
    await button(page, "Create invitation").click();
    const tokenInput = page.getByLabel("One-time invitation token");
    await expect(tokenInput).toBeVisible();
    const inviteToken = await tokenInput.inputValue();
    expect(inviteToken.length).toBeGreaterThan(10);
    await page.keyboard.press("Escape");

    // Second independent browser context registers as Bob, accepts invite, edits and moves Card Alpha.
    const secondContext = await browser.newContext();
    const secondPage = await secondContext.newPage();
    await registerUser(secondPage, {
      name: "Bob Editor",
      email: collabEmail,
      password: "password-1234",
      workspace: `Bob Private ${tag}`,
    });

    await button(secondPage, "Workspace & access").click();
    await secondPage.getByRole("tab", { name: "Join / Create" }).click();
    await secondPage.getByLabel("Invitation token").fill(inviteToken);
    await button(secondPage, "Accept invitation").click();

    // Bob now sees Alice's shared board.
    await expect(
      secondPage.getByRole("heading", { name: boardName }),
    ).toBeVisible();

    await secondPage.locator(".card", { hasText: "Card Alpha" }).click();
    await button(secondPage, "Edit task").click();
    await secondPage.getByLabel("Title").fill("Card Alpha Edited");
    await button(secondPage, "Save changes").click();
    await expect(
      secondPage.locator(".card", { hasText: "Card Alpha Edited" }),
    ).toBeVisible();

    await secondPage.locator(".card", { hasText: "Card Alpha Edited" }).click();
    await secondPage
      .getByLabel("Status")
      .selectOption({ label: "Empty Review" });
    await button(secondPage, "Move task").click();

    await expect(secondPage.locator(".lane").nth(1)).toContainText(
      "Card Alpha Edited",
    );
    await expect(
      secondPage.locator(".lane").nth(1).locator(".reference"),
    ).toContainText(/^[A-Z0-9]+-\d+$/);

    // Owner reloads and sees Bob's persisted move + Activity entry + downgrades Bob to viewer.
    await page.reload();
    await expect(page.locator(".workspace:not([inert])")).toBeVisible();
    await expect(page.locator(".lane").nth(0)).toContainText("Card Beta");
    await expect(page.locator(".lane").nth(1)).toContainText(
      "Card Alpha Edited",
    );

    await button(page, "Workspace & access").click();
    await page.getByRole("tab", { name: /^Activity/ }).click();
    await expect(page.locator(".activity-list")).toContainText("task.updated");
    await expect(page.locator(".activity-list")).toContainText(collabEmail);

    await page.getByRole("tab", { name: "Members" }).click();
    await page
      .getByRole("combobox", { name: `Role for ${collabEmail}`, exact: true })
      .selectOption("viewer");

    // Bob reloads and now sees read-only viewer UI.
    await secondPage.reload();
    await expect(secondPage.locator(".workspace:not([inert])")).toBeVisible();
    await expect(secondPage.getByText("Read-only viewer")).toBeVisible();
    await expect(button(secondPage, "Add new task")).toBeDisabled();

    await secondContext.close();
  });

  test("recovers from a simulated failed save via Retry saving without losing edits", async ({
    page,
  }) => {
    const tag = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    await registerUser(page, {
      name: "Retry Tester",
      email: `retry-${tag}@e2e.local`,
      password: "password-1234",
    });

    await button(page, "+ New board").click();
    await page.getByLabel("Board name", { exact: true }).fill("Recovery Board");
    await page.getByLabel("Column 1", { exact: true }).fill("Todo");
    await button(page, "Create board").click();
    await expect(
      page.getByRole("heading", { name: "Recovery Board" }),
    ).toBeVisible();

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

    const cardTitle = `Recovered After 500 ${tag}`;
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
    await expect(page.locator(".card", { hasText: cardTitle })).toBeVisible();
  });

  test("explicit localStorage import previews saved boards, avoids duplicates on repeat, and leaves localStorage untouched", async ({
    page,
  }) => {
    const tag = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const localPayload = JSON.stringify({
      version: 1,
      boards: [
        {
          id: `local-b1-${tag}`,
          name: `Legacy Browser Board ${tag}`,
          columns: [
            {
              id: `local-c1-${tag}`,
              name: "Todo",
              tasks: [
                {
                  id: `local-t1-${tag}`,
                  title: "Keep local data safe",
                  description: "Migrated from localStorage",
                  subtasks: [
                    {
                      id: `local-s1-${tag}`,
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

    await registerUser(page, {
      name: "Import Tester",
      email: `import-${tag}@e2e.local`,
      password: "password-1234",
    });

    await button(page, "Backups").click();

    await expect(page.getByText("Saved browser boards")).toBeVisible();
    await expect(
      page.getByText("Found 1 board(s), 1 column(s), and 1 task(s)"),
    ).toBeVisible();

    await button(page, "Import browser boards").click();
    await expect(
      page.getByText("Imported 1 board(s) to the server."),
    ).toBeVisible();

    await button(page, "Import browser boards").click();
    await expect(page.getByText(/already imported earlier/i)).toBeVisible();

    const stillLocal = await page.evaluate(() =>
      localStorage.getItem("kanban.workspace.v1"),
    );
    expect(stillLocal).toBe(localPayload);
  });
});
