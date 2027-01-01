import { createHmac } from "node:crypto";
import { test, expect, type Page } from "@playwright/test";

const apiEnabled =
  process.env.KANBAN_E2E_API === "1" || Boolean(process.env.NEXT_PUBLIC_API_URL);
const apiBaseUrl = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:4001";
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });

const workspaceTrigger = (page: Page) =>
  page.getByRole("button", { name: /^Switch workspace:/ });

async function openWorkspaceAccess(page: Page) {
  await workspaceTrigger(page).click();
  await button(page, "Workspace & access").click();
}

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

  test("workspace switcher follows the sidebar and header across screen sizes", async ({
    page,
  }) => {
    const tag = Date.now().toString(36);
    await registerUser(page, {
      name: "Alex Morgan",
      email: `switch-${tag}@e2e.local`,
      password: "password-1234",
      workspace: `North Studio ${tag}`,
    });

    const trigger = workspaceTrigger(page);
    const panel = page.getByRole("group", { name: "Workspace and account" });
    await expect(
      page
        .locator(".sidebar")
        .getByRole("button", { name: /^Switch workspace:/ }),
    ).toBeVisible();
    await expect(trigger).toContainText("Alex Morgan");
    await trigger.press("Enter");
    await expect(panel).toBeVisible();
    await expect(panel.getByLabel("Appearance")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
    await expect(trigger).toBeFocused();

    await button(page, "+ New board").click();
    await page.getByLabel("Board name", { exact: true }).fill("Launch");
    await page.getByLabel("Column 1", { exact: true }).fill("Todo");
    await button(page, "Create board").click();
    await expect(page.getByRole("heading", { name: "Launch" })).toBeVisible();

    await openWorkspaceAccess(page);
    await expect(panel).toBeHidden();
    await page.getByRole("tab", { name: "Join / Create" }).click();
    await page
      .getByLabel("Workspace name", { exact: true })
      .fill(`Personal ${tag}`);
    await button(page, "Create workspace").click();
    await expect(trigger).toHaveAccessibleName(
      `Switch workspace: Personal ${tag}`,
    );

    await button(page, "Hide navigation").click();
    await expect(
      page
        .locator("header")
        .getByRole("button", { name: /^Switch workspace:/ }),
    ).toBeVisible();
    await trigger.click();
    await panel.getByRole("button", { name: /^North Studio/ }).click();
    await expect(trigger).toHaveAccessibleName(
      `Switch workspace: North Studio ${tag}`,
    );
    await expect(page.getByRole("heading", { name: "Launch" })).toBeVisible();
    await expect(panel).toBeHidden();

    await button(page, "Show navigation").click();
    await page.setViewportSize({ width: 320, height: 568 });
    await expect(button(page, "Board actions")).toBeInViewport({ ratio: 1 });
    const theme = page.locator("header").getByRole("button", { name: /^Appearance:/ });
    await expect(theme).toBeInViewport({ ratio: 1 });
    await theme.click();
    await button(page, "Dark").click();
    await expect(theme).toHaveAccessibleName("Appearance: Dark");
    await expect(page.locator("body")).toHaveCSS("background-color", "rgb(33, 30, 27)");
    await expect(
      page
        .locator("header")
        .getByRole("button", { name: /^Switch workspace:/ }),
    ).toBeVisible();
    await trigger.click();
    await expect(panel).toBeInViewport({ ratio: 1 });
    await page.locator(".brand").click();
    await expect(panel).toBeHidden();
    await button(page, "Hide navigation").click();
    await openWorkspaceAccess(page);
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(trigger).toBeFocused();
  });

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
    await openWorkspaceAccess(page);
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

    await openWorkspaceAccess(secondPage);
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

    await openWorkspaceAccess(page);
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

  test("Phase 3: refines a task with field-level accept/reject and creates a validated board from the CompanyLens Markdown brief", async ({
    page,
  }) => {
    const tag = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    await registerUser(page, {
      name: "AI Planner",
      email: `ai-${tag}@e2e.local`,
      password: "password-1234",
    });

    // 1. Create a board and task, then refine with AI and accept selected changes
    await button(page, "+ New board").click();
    await page.getByLabel("Board name", { exact: true }).fill(`AI Board ${tag}`);
    await page.getByLabel("Column 1", { exact: true }).fill("Todo");
    await button(page, "Create board").click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      `AI Board ${tag}`,
    );

    await button(page, "Add new task").click();
    await page.getByLabel("Title").fill("Verify company registration numbers");
    await page
      .getByLabel("Description")
      .fill("Preserve leading zeros as strings.");
    await button(page, "Create task").click();

    await page
      .locator(".card", { hasText: "Verify company registration numbers" })
      .click();
    await button(page, "Refine with AI").click();
    await expect(page.getByText("Proposed AI refinement")).toBeVisible();
    await button(page, "Apply selected changes").click();

    await page.reload();
    await expect(page.locator(".workspace:not([inert])")).toBeVisible();
    await page
      .locator(".card", { hasText: "Verify company registration numbers" })
      .click();
    await expect(page.getByText("Acceptance criteria")).toBeVisible();
    await page.keyboard.press("Escape");

    // 2. Create board from the CompanyLens brief, test live dependency validation on card removal, fix, and commit
    const briefMarkdown = [
      "# CompanyLens",
      "",
      "## Company identity",
      "Users can find UK companies by name or registration number.",
      "Store registration numbers as strings because leading zeros and alphabetic prefixes must survive.",
      "",
      "## Company profile",
      "Show the current company status, incorporation date and a link to the official register.",
      "",
      "## Filing timeline",
      "After profile lookup works, show filing dates and descriptions.",
      "A proposed strike-off and a completed dissolution are distinct events.",
      "",
      "## Architecture decision",
      "We chose PostgreSQL to keep relational company records and pgvector embeddings in one database.",
    ].join("\n");

    await button(page, "+ From brief").click();
    await page.getByLabel(/Markdown brief/i).fill(briefMarkdown);
    await button(page, "Generate draft board").click();

    await expect(page.getByText(/4\/4 sections covered/i)).toBeVisible();

    // Remove the Company profile card -> Filing timeline depends on it, so validation must block commit
    await page
      .getByRole("button", { name: /Remove draft card Deliver Company profile/i })
      .click();
    await expect(page.locator(".validation-alert")).toContainText(
      /depends on missing task/i,
    );
    await expect(
      page.getByRole("button", { name: /Create board \(3 tasks\)/i }),
    ).toBeDisabled();

    // Remove the broken dependency pill -> validation clears and Create board becomes enabled
    await page
      .getByRole("button", { name: /Remove dependency draft-2 from draft-3/i })
      .click();
    await expect(page.locator(".validation-alert")).toHaveCount(0);
    await page.getByRole("button", { name: /Create board \(3 tasks\)/i }).click();

    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "CompanyLens",
    );
    await page.reload();
    await expect(page.locator(".workspace:not([inert])")).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "CompanyLens",
    );
    await expect(
      page.locator(".card", { hasText: "Deliver Company identity" }),
    ).toBeVisible();
    await expect(
      page.locator(".card", { hasText: "Deliver Filing timeline" }),
    ).toBeVisible();
  });

  test("Phase 5: synchronizes human and agent mutations live across browsers without reload and drops access immediately on revocation", async ({
    browser,
    page,
    request,
  }) => {
    const tag = Date.now().toString(36);
    const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:4001";
    const ownerEmail = `p5-owner-${tag}@test.local`;
    const editorEmail = `p5-editor-${tag}@test.local`;

    await registerUser(page, {
      name: "Realtime Owner",
      email: ownerEmail,
      password: "strong-password-123",
    });

    // Create shared board
    await button(page, "+ Create New Board").click();
    await page.getByLabel("Board name", { exact: true }).fill(`Live Sync ${tag}`);
    await page.getByLabel("Column 1", { exact: true }).fill("Todo");
    await button(page, "Create board").click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      `Live Sync ${tag}`,
    );
    await expect(page.locator(".live-indicator")).toHaveText("Live");

    // Invite editor & mint an agent token from the Owner's Workspace & access panel
    await openWorkspaceAccess(page);
    await page.getByLabel("Collaborator email").fill(editorEmail);
    await button(page, "Create invitation").click();
    const inviteToken = await page
      .getByLabel("One-time invitation token")
      .inputValue();

    await page.getByRole("tab", { name: /Agent tokens/i }).click();
    await button(page, "Create agent token").click();
    const agentToken = await page
      .getByLabel("One-time agent token")
      .inputValue();
    await page.keyboard.press("Escape");

    // Open second independent browser context as Editor and accept invitation
    const editorCtx = await browser.newContext();
    const editorPage = await editorCtx.newPage();
    try {
      await registerUser(editorPage, {
        name: "Realtime Editor",
        email: editorEmail,
        password: "strong-password-123",
      });
      await openWorkspaceAccess(editorPage);
      await editorPage.getByRole("tab", { name: "Join / Create" }).click();
      await editorPage.getByLabel("Invitation token").fill(inviteToken);
      await button(editorPage, "Accept invitation").click();

      await expect(editorPage.getByRole("heading", { level: 1 })).toHaveText(
        `Live Sync ${tag}`,
      );
      await expect(editorPage.locator(".live-indicator")).toHaveText("Live");

      // 1. Owner creates a task -> Editor sees it LIVE without reload
      await button(page, "Add new task").click();
      await page.getByLabel("Title").fill(`Socket Task ${tag}`);
      await button(page, "Create task").click();

      await expect(
        editorPage.locator(".card", { hasText: `Socket Task ${tag}` }),
      ).toBeVisible();

      // 2. Agent claims & submits the task for review via API -> BOTH browsers update LIVE without reload
      const boardsRes = await request.get(`${apiUrl}/boards`, {
        headers: { Authorization: `Bearer ${agentToken}` },
      });
      expect(boardsRes.ok()).toBe(true);
      const boardsJson = (await boardsRes.json()) as {
        boards: Array<{
          id: string;
          name: string;
          columns: Array<{ tasks: Array<{ id: string; title: string }> }>;
        }>;
      };
      const sharedBoard = boardsJson.boards.find(
        (b) => b.name === `Live Sync ${tag}`,
      )!;
      const taskId = sharedBoard.columns
        .flatMap((c) => c.tasks)
        .find((t) => t.title === `Socket Task ${tag}`)!.id;

      const claimRes = await request.post(`${apiUrl}/tasks/${taskId}/claim`, {
        headers: { Authorization: `Bearer ${agentToken}` },
        data: { agentName: "Playwright MCP Agent" },
      });
      expect(claimRes.status()).toBe(200);

      const reviewRes = await request.post(
        `${apiUrl}/tasks/${taskId}/submit-for-review`,
        {
          headers: { Authorization: `Bearer ${agentToken}` },
          data: {
            summary: "Completed live-sync verification.",
            testsRun: ["playwright"],
            evidence: ["Live Socket.IO update verified"],
          },
        },
      );
      expect(reviewRes.status()).toBe(200);

      // Without reloading, Editor sees the card moved into the Review column
      const reviewLane = editorPage.locator(".lane", { hasText: "Review" });
      await expect(
        reviewLane.locator(".card", { hasText: `Socket Task ${tag}` }),
      ).toBeVisible();

      // Open Board Activity panel on Owner's page and verify human + agent attribution
      await page.getByRole("button", { name: "Board activity" }).click();
      await expect(page.getByRole("dialog", { name: "Board activity" })).toBeVisible();
      await expect(page.locator(".activity-item", { hasText: "task.submitted_for_review" })).toContainText("agent");
      await page.getByRole("button", { name: /^Agents \(/ }).click();
      await expect(page.locator(".activity-item", { hasText: "task.claimed" })).toBeVisible();
      await page.keyboard.press("Escape");

      // 3. Owner revokes Editor's membership -> Editor's browser drops the workspace LIVE without reload
      await openWorkspaceAccess(page);
      const editorRow = page.locator(".member-row", { hasText: editorEmail });
      await editorRow.getByRole("button", { name: "Revoke" }).click();
      await page.keyboard.press("Escape");

      await expect(
        editorPage
          .getByRole("navigation", { name: "Project boards" })
          .getByRole("button", { name: new RegExp(`Live Sync ${tag}`) }),
      ).toHaveCount(0);
    } finally {
      await editorCtx.close();
    }
  });

  test("Phase 6: indexes knowledge documents, routes SQL vs hybrid RAG in Ask this board with clickable citations, and abstains on missing evidence", async ({
    page,
  }) => {
    const tag = Date.now().toString(36);
    await registerUser(page, {
      name: "RAG Tester",
      email: `p6-rag-${tag}@test.local`,
      password: "strong-password-123",
    });

    // Create a board + task
    await button(page, "+ Create New Board").click();
    await page.getByLabel("Board name", { exact: true }).fill(`CompanyLens ${tag}`);
    await page.getByLabel("Column 1", { exact: true }).fill("Todo");
    await button(page, "Create board").click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      `CompanyLens ${tag}`,
    );

    await button(page, "Add new task").click();
    await page.getByLabel("Title").fill("Implement pgvector search");
    await button(page, "Create task").click();

    // Open Ask this board -> Knowledge docs and index a Markdown spec
    await page.getByRole("button", { name: "Ask this board" }).click();
    await expect(
      page.getByRole("dialog", { name: "Ask this board" }),
    ).toBeVisible();

    await page.getByRole("tab", { name: /Knowledge docs/i }).click();
    await page.getByLabel("Document title").fill("CompanyLens Architecture ADR");
    await page
      .getByLabel("Markdown content")
      .fill(
        [
          "# CompanyLens",
          "",
          "## Architecture decision",
          "We chose PostgreSQL to keep relational company records and searchable document embeddings in one database using pgvector.",
        ].join("\n"),
      );
    await button(page, "Index document").click();
    await expect(
      page.getByText(/Indexed "CompanyLens Architecture ADR"/i),
    ).toBeVisible();

    // 1. Ask an exact SQL board-state question
    await page.getByRole("tab", { name: "Ask", exact: true }).click();
    await page
      .getByLabel(/Ask about/i)
      .fill("How many tasks are in each column?");
    await button(page, "Ask board").click();
    await expect(page.locator(".ask-result")).toContainText("Exact SQL");
    await expect(page.locator(".ask-answer")).toContainText("1 active task");

    // 2. Ask a semantic RAG question -> grounded answer + server-constructed citation
    await page.getByLabel(/Ask about/i).fill("Why did we choose PostgreSQL?");
    await button(page, "Ask board").click();
    await expect(page.locator(".ask-result")).toContainText("Hybrid RAG");
    await expect(page.locator(".ask-answer")).toContainText("pgvector");
    await expect(page.locator(".citation-card")).toContainText(
      "CompanyLens Architecture ADR",
    );

    // 3. Ask an ungrounded question -> strict abstention with zero citations
    await page
      .getByLabel(/Ask about/i)
      .fill("What is the cafeteria lunch menu on Mars?");
    await button(page, "Ask board").click();
    await expect(page.locator(".ask-abstained")).toBeVisible();
    await expect(page.locator(".citation-card")).toHaveCount(0);
  });

  test("Phase 7: registers board-scoped WebMCP tools only while signed in with an active board and unregisters them on sign-out", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      const tools = new Map<
        string,
        {
          name: string;
          execute: (input?: Record<string, unknown>) => unknown | Promise<unknown>;
        }
      >();
      Object.defineProperty(document, "modelContext", {
        configurable: true,
        value: {
          registerTool(
            tool: {
              name: string;
              execute: (
                input?: Record<string, unknown>,
              ) => unknown | Promise<unknown>;
            },
            options?: { signal?: AbortSignal },
          ) {
            if (options?.signal?.aborted) return Promise.resolve();
            tools.set(tool.name, tool);
            options?.signal?.addEventListener(
              "abort",
              () => {
                if (tools.get(tool.name) === tool) tools.delete(tool.name);
              },
              { once: true },
            );
            return Promise.resolve();
          },
        },
      });
      (
        window as unknown as {
          __apiWebMcp?: {
            names: () => string[];
            exec: (name: string, input?: Record<string, unknown>) => Promise<unknown>;
          };
        }
      ).__apiWebMcp = {
        names: () => Array.from(tools.keys()),
        exec: async (name, input = {}) => {
          const t = tools.get(name);
          if (!t) throw new Error(`Missing tool ${name}`);
          return await t.execute(input);
        },
      };
    });

    await page.goto("/");
    // While unauthenticated on AuthScreen, zero board tools are registered
    await expect(
      page.getByRole("tab", { name: "Create account" }),
    ).toBeVisible();
    const beforeAuth = await page.evaluate(() =>
      (
        window as unknown as { __apiWebMcp?: { names: () => string[] } }
      ).__apiWebMcp?.names(),
    );
    expect(beforeAuth).toEqual([]);

    const tag = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    await registerUser(page, {
      name: "WebMCP Tester",
      email: `webmcp-${tag}@e2e.local`,
      password: "password-1234",
    });

    await button(page, "+ New board").click();
    await page.getByLabel("Board name", { exact: true }).fill(`WebMCP ${tag}`);
    await page.getByLabel("Column 1", { exact: true }).fill("Todo");
    await button(page, "Create board").click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      `WebMCP ${tag}`,
    );

    await button(page, "Add new task").click();
    await page.getByLabel("Title").fill("Verify WebMCP key resolution");
    await button(page, "Create task").click();
    const webMcpCard = page.locator(".card", {
      hasText: "Verify WebMCP key resolution",
    });
    await expect(webMcpCard).toBeVisible();
    // The optimistic ID can also end in digits. The first saved task on this board is #1.
    await expect(webMcpCard.locator(".reference")).toHaveText(/-1$/);

    await expect
      .poll(() =>
        page.evaluate(() =>
          (
            window as unknown as { __apiWebMcp?: { names: () => string[] } }
          ).__apiWebMcp?.names(),
        ),
      )
      .toEqual([
        "filter_board",
        "highlight_tasks",
        "open_task",
        "get_current_selection",
        "preview_board_changes",
      ]);

    const taskKey = await webMcpCard.locator(".reference").innerText();

    const opened = (await page.evaluate(
      (key) =>
        (
          window as unknown as {
            __apiWebMcp?: {
              exec: (
                name: string,
                input?: Record<string, unknown>,
              ) => Promise<unknown>;
            };
          }
        ).__apiWebMcp?.exec("open_task", { taskKey: key }),
      taskKey.trim(),
    )) as { opened: boolean };
    expect(opened.opened).toBe(true);
    await expect(
      page.getByRole("dialog", { name: "Verify WebMCP key resolution" }),
    ).toBeVisible();
    await page.keyboard.press("Escape");

    // Trigger non-destructive sprint preview via WebMCP preview_board_changes and clear it
    const previewRes = (await page.evaluate(() =>
      (
        window as unknown as {
          __apiWebMcp?: {
            exec: (
              name: string,
              input?: Record<string, unknown>,
            ) => Promise<unknown>;
          };
        }
      ).__apiWebMcp?.exec("preview_board_changes", {
        goal: "WebMCP preview sprint",
      }),
    )) as { ok: boolean; previewActive: boolean };
    expect(previewRes.ok).toBe(true);
    expect(previewRes.previewActive).toBe(true);
    await expect(page.locator(".sprint-preview-banner")).toBeVisible();
    await expect(page.locator(".card-preview").first()).toBeVisible();

    await page.evaluate(() =>
      (
        window as unknown as {
          __apiWebMcp?: {
            exec: (
              name: string,
              input?: Record<string, unknown>,
            ) => Promise<unknown>;
          };
        }
      ).__apiWebMcp?.exec("preview_board_changes", { clear: true }),
    );
    await expect(page.locator(".sprint-preview-banner")).toHaveCount(0);

    // Signing out unmounts BoardView and unregisters all board tools via AbortSignal
    await workspaceTrigger(page).click();
    await button(page, "Sign out").click();
    await expect(
      page.getByRole("tab", { name: "Create account" }),
    ).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(() =>
          (
            window as unknown as { __apiWebMcp?: { names: () => string[] } }
          ).__apiWebMcp?.names(),
        ),
      )
      .toEqual([]);
  });

  test("Phase 8: previews dashed sprint proposal cards with per-item rejection, applies approved subset transactionally, and generates deterministic summaries with task links", async ({
    page,
  }) => {
    const tag = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    await registerUser(page, {
      name: "Sprint Lead",
      email: `p8-${tag}@e2e.local`,
      password: "password-1234",
    });

    await button(page, "+ New board").click();
    await page.getByLabel("Board name", { exact: true }).fill(`Sprint ${tag}`);
    await page.getByLabel("Column 1", { exact: true }).fill("Todo");
    await button(page, "Create board").click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      `Sprint ${tag}`,
    );

    // 1. Generate a revisioned sprint proposal and preview dashed cards on the board
    await button(page, "Sprint planner and summaries").click();
    await page
      .getByLabel("Sprint goal")
      .fill("Launch automated billing reconciliation");
    await button(page, "Generate sprint plan").click();
    await expect(page.getByText(/Topological order verified/i)).toBeVisible();

    await button(page, "Preview on board").click();
    await expect(page.locator(".sprint-preview-banner")).toBeVisible();
    await expect(page.locator(".card-preview")).toHaveCount(3);

    // 2. Reject the first proposed card directly on the board -> breaks draft-2 dependency & blocks Apply
    await page
      .locator(".card-preview")
      .first()
      .getByRole("button", { name: /Reject/i })
      .click();
    await expect(
      page.locator(".sprint-preview-banner .validation-alert"),
    ).toContainText(/draft-1/i);
    await expect(
      page
        .locator(".sprint-preview-banner")
        .getByRole("button", { name: /Apply approved/i }),
    ).toBeDisabled();

    // 3. Open Review diff -> re-enable draft-1 and uncheck draft-3 -> validation clears -> Apply approved (2)
    await page
      .locator(".sprint-preview-banner")
      .getByRole("button", { name: "Review diff" })
      .click();
    const checkboxes = page.locator(".proposal-item input[type='checkbox']");
    await checkboxes.nth(0).check();
    await checkboxes.nth(2).uncheck();
    await expect(page.getByText(/Topological order verified/i)).toBeVisible();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: /Apply approved \(2\)/i })
      .click();

    await expect(page.locator(".sprint-preview-banner")).toHaveCount(0);
    await expect(page.locator(".card")).toHaveCount(2);

    // Confirm applied cards survive full reload
    await page.reload();
    await expect(page.locator(".workspace:not([inert])")).toBeVisible();
    await expect(page.locator(".card")).toHaveCount(2);

    // 4. Generate deterministic stand-up summary & jump to a cited card
    await button(page, "Sprint planner and summaries").click();
    await page.getByRole("tab", { name: /Summaries/i }).click();
    await button(page, "Generate stand-up (24h)").click();
    await expect(page.locator(".summary-card")).toBeVisible();
    await expect(page.locator(".summary-card")).toContainText("2 total tasks");
    await expect(page.locator(".summary-card")).toContainText(
      "Deterministic time in state",
    );

    // Click a linked task citation -> opens View task dialog
    await page.locator(".summary-card .citation-link").first().click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page.getByText(/Acceptance criteria/i)).toBeVisible();
  });

  test("Phase 9: links GitHub repo via UI, auto-moves task to Review on signed PR webhook, shows commit SHA & omitted-file diff summary, and keeps Done human-controlled on merge", async ({
    page,
    request,
  }) => {
    const tag = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const repoId = `88${Date.now().toString().slice(-7)}`;
    const installId = `55${Date.now().toString().slice(-5)}`;

    await registerUser(page, {
      name: "GitHub Integrator",
      email: `p9-${tag}@e2e.local`,
      password: "password-1234",
    });

    // Create a board with Todo, In Progress, Review, Done
    await button(page, "+ New board").click();
    await page.getByLabel("Board name", { exact: true }).fill(`Ship ${tag}`);
    await page.getByLabel("Column 1", { exact: true }).fill("Todo");
    await button(page, "+ Add Column").click();
    await page.getByLabel("Column 2", { exact: true }).fill("In Progress");
    await button(page, "+ Add Column").click();
    await page.getByLabel("Column 3", { exact: true }).fill("Review");
    await button(page, "+ Add Column").click();
    await page.getByLabel("Column 4", { exact: true }).fill("Done");
    await button(page, "Create board").click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      `Ship ${tag}`,
    );

    // Add a task in Todo
    await button(page, "Add task to Todo").click();
    await page
      .getByLabel("Title")
      .fill("Verify raw-body webhook HMAC signatures");
    await page
      .getByLabel("Description")
      .fill("Ensure timingSafeEqual verifies raw request bytes.");
    await button(page, "Create task").click();

    const firstCard = page.locator(".lane").first().locator(".card").first();
    await expect(firstCard).toBeVisible();
    await expect(firstCard.locator(".reference")).toHaveText(/^[A-Z0-9]+-1$/);
    const taskKey = (
      await firstCard.locator(".reference").textContent()
    )?.trim();
    expect(taskKey).toMatch(/^[A-Z0-9]+-1$/);

    // Link GitHub repository through Board actions -> GitHub integration
    await button(page, "Board actions").click();
    await button(page, "GitHub integration").click();
    await page.getByLabel("Repository owner").fill("acme");
    await page.getByLabel("Repository name").fill(`ship-${tag}`);
    await page.getByLabel("GitHub repository ID").fill(repoId);
    await page.getByLabel("App installation ID").fill(installId);
    await button(page, "Link GitHub repository").click();

    const secretEl = page.getByTestId("github-webhook-secret");
    await expect(secretEl).toBeVisible();
    const webhookSecret = ((await secretEl.textContent()) ?? "").trim();
    expect(webhookSecret.length).toBeGreaterThanOrEqual(12);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);

    // Send signed raw-body pull_request webhook with diff files (including omitted lockfile)
    const commitSha = "9876543210abcdef9876543210abcdef98765432";
    const prRaw = JSON.stringify({
      action: "opened",
      installation: { id: Number(installId) },
      repository: { id: Number(repoId), full_name: `acme/ship-${tag}` },
      pull_request: {
        number: 77,
        title: `feat: ${taskKey} verify webhook HMAC signatures`,
        state: "open",
        draft: false,
        merged: false,
        html_url: `https://github.com/acme/ship-${tag}/pull/77`,
        user: { login: "dev-bot" },
        head: { sha: commitSha, ref: `feat/${taskKey?.toLowerCase()}-hmac` },
        files: [
          {
            filename: "api/src/github/verify.ts",
            additions: 40,
            deletions: 4,
            patch:
              "+ export function verifyRawBodyHmac(rawBody: Buffer) { return timingSafeEqual(a, b); }",
          },
          {
            filename: "package-lock.json",
            additions: 600,
            deletions: 300,
            patch: "+ omitted lockfile",
          },
        ],
      },
    });
    const prSig =
      "sha256=" +
      createHmac("sha256", webhookSecret)
        .update(Buffer.from(prRaw, "utf8"))
        .digest("hex");

    const webhookRes = await request.post(`${apiBaseUrl}/webhooks/github`, {
      data: prRaw,
      headers: {
        "Content-Type": "application/json",
        "X-GitHub-Delivery": `e2e-pr-open-${tag}`,
        "X-GitHub-Event": "pull_request",
        "X-Hub-Signature-256": prSig,
      },
    });
    expect(webhookRes.status()).toBe(200);

    // Card moves LIVE into Review column via Socket.IO
    const reviewLane = page
      .locator(".lane")
      .filter({ has: page.getByRole("heading", { name: /^Review/i }) });
    await expect(reviewLane.locator(".card")).toHaveCount(1);

    // Open task details -> see GitHub PR link, commit SHA, and omitted-file diff summary
    await reviewLane.locator(".card").first().click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText("GitHub activity")).toBeVisible();
    await expect(
      dialog.getByText(`feat: ${taskKey} verify webhook HMAC signatures`),
    ).toBeVisible();
    await expect(dialog.getByText(commitSha.slice(0, 7)).first()).toBeVisible();
    await expect(dialog.locator(".github-omitted-note")).toContainText(
      "package-lock.json",
    );
    await expect(dialog.locator(".github-diff-card")).toContainText(
      /PR #77 diff summary/i,
    );

    // Send signed PR merged webhook -> Done MUST remain human-controlled
    const mergeRaw = JSON.stringify({
      action: "closed",
      installation: { id: Number(installId) },
      repository: { id: Number(repoId), full_name: `acme/ship-${tag}` },
      pull_request: {
        number: 77,
        title: `feat: ${taskKey} verify webhook HMAC signatures`,
        state: "closed",
        draft: false,
        merged: true,
        html_url: `https://github.com/acme/ship-${tag}/pull/77`,
        user: { login: "dev-bot" },
        head: { sha: commitSha, ref: `feat/${taskKey?.toLowerCase()}-hmac` },
      },
    });
    const mergeSig =
      "sha256=" +
      createHmac("sha256", webhookSecret)
        .update(Buffer.from(mergeRaw, "utf8"))
        .digest("hex");

    const mergeRes = await request.post(`${apiBaseUrl}/webhooks/github`, {
      data: mergeRaw,
      headers: {
        "Content-Type": "application/json",
        "X-GitHub-Delivery": `e2e-pr-merge-${tag}`,
        "X-GitHub-Event": "pull_request",
        "X-Hub-Signature-256": mergeSig,
      },
    });
    expect(mergeRes.status()).toBe(200);

    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    const doneLane = page
      .locator(".lane")
      .filter({ has: page.getByRole("heading", { name: /^Done/i }) });
    await expect(doneLane.locator(".card")).toHaveCount(0);
    await expect(reviewLane.locator(".card")).toHaveCount(1);
  });

  test("Feature previews pause during the demo and preserve the sign-in form", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.clock.install();
    await page.goto("/");
    const previews = page.getByRole("region", { name: "Feature previews" });
    await expect(previews.getByText("See work move.")).toBeVisible();
    await page.clock.runFor(12000);
    await expect(previews.getByText("Start with a brief.")).toBeVisible();
    await page.getByLabel("Email").fill("demo@example.com");
    const watch = button(page, "Watch full demo");
    await watch.click();
    const demo = page.getByRole("dialog", { name: "AgentLane demo" });
    await expect(demo.getByText(/Move “Build signup flow”/)).toBeVisible();
    await page.clock.runFor(12000);
    await expect(demo.getByText(/Choose Create board from brief/)).toBeVisible();
    await demo.getByRole("button", { name: "GitHub" }).click();
    await page.clock.runFor(12000);
    await demo.getByRole("button", { name: "Replay" }).click();
    await expect(demo.getByText(/Move “Build signup flow”/)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(watch).toBeFocused();
    await expect(previews.getByText("Start with a brief.")).toBeVisible();
    await expect(page.getByLabel("Email")).toHaveValue("demo@example.com");
    await button(page, "Pause").click();
    await page.clock.runFor(13000);
    await expect(previews.getByText("Start with a brief.")).toBeVisible();
  });

  test("Reduced motion keeps the mobile tour manual and registration accessible", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    await expect(button(page, "Play")).toBeVisible();
    const email = page.getByLabel("Email");
    const start = await email.boundingBox();
    await button(page, "Previous feature").click();
    await expect(page.getByText("Follow the code.")).toBeVisible();
    await button(page, "Next feature").click();
    await button(page, "Sprints").click();
    await expect(page.getByText("Plan your sprint.")).toBeVisible();
    expect((await email.boundingBox())?.y).toBe(start?.y);
    await button(page, "Watch full demo").click();
    const demo = page.getByRole("dialog");
    await expect(demo.getByRole("button", { name: "Play" })).toBeVisible();
    await demo.getByRole("slider").press("End");
    await expect(demo.getByText(/In a linked repository/)).toBeVisible();
    await button(page, "Close dialog").click();
    await page.getByRole("tab", { name: "Create account" }).click();
    await page.getByLabel("Workspace name (optional)").fill("Test workspace");
    await expect(button(page, "Create account")).toBeVisible();
    expect(
      await page.locator("main").evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
  });

  test("Pre-login guide: step-by-step how-to guide is available before signing in via both modal and /guide page", async ({
    page,
  }) => {
    // Keep the visual baseline independent of local OAuth credentials.
    await page.route("**/auth/providers", (route) =>
      route.fulfill({ json: { google: { enabled: false, startPath: "/auth/google/start" } } }),
    );
    await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
    // 1. Open unauthenticated sign-in screen and open the inline step-by-step guide modal
    await page.goto("/");
    await expect(
      page.getByRole("heading", { name: "Sign in to your workspace" }),
    ).toBeVisible();

    // Match the existing Windows Chromium baselines and system fonts.
    if (process.platform === "win32")
      await expect(page).toHaveScreenshot("sign-in.png");

    await page.getByRole("button", { name: /^Appearance:/ }).click();
    await page.getByRole("button", { name: "Dark", exact: true }).click();
    if (process.platform === "win32")
      await expect(page).toHaveScreenshot("sign-in-dark.png");

    await button(page, "How to use AgentLane").click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText("Step 1 of 10")).toBeVisible();
    await expect(
      dialog.getByRole("heading", {
        name: /Sign in or create a workspace/i,
      }),
    ).toBeVisible();

    // Advance to Step 2 in step-by-step mode, then switch to All 10 steps
    await dialog.getByRole("button", { name: "Next step →" }).click();
    await expect(dialog.getByText("Step 2 of 10")).toBeVisible();
    await dialog.getByRole("button", { name: "All 10 steps" }).click();
    await expect(dialog.locator(".guide-step-card")).toHaveCount(10);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);

    // 2. Navigate directly to the standalone /guide page while still signed out
    await page.getByRole("link", { name: "Open full guide page" }).click();
    await expect(page).toHaveURL(/\/guide$/);
    await expect(
      page.getByRole("heading", { level: 1, name: "Step-by-step how-to guide" }),
    ).toBeVisible();
    await expect(page.locator(".guide-step-card")).toHaveCount(10);

    await expect(page.getByLabel("Appearance")).toHaveValue("dark");
    if (process.platform === "win32")
      await expect(page).toHaveScreenshot("guide-dark.png");
    await page.getByLabel("Appearance").selectOption("system");
    if (process.platform === "win32")
      await expect(page).toHaveScreenshot("guide.png");

    // Return to sign-in screen cleanly
    await page
      .getByRole("link", { name: /Back to sign in & boards/i })
      .click();
    await expect(
      page.getByRole("heading", { name: "Sign in to your workspace" }),
    ).toBeVisible();
  });
});
