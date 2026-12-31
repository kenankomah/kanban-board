import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

type MockWebMcpWindow = Window & {
  __webMcpMock?: {
    getToolNames: () => string[];
    getEvents: () => Array<{ type: string; name: string; via: string }>;
    executeTool: (
      name: string,
      input?: Record<string, unknown>,
    ) => Promise<unknown>;
  };
};

async function installMockDocumentModelContext(page: Page) {
  await page.addInitScript(() => {
    const tools = new Map<
      string,
      {
        name: string;
        execute: (
          input?: Record<string, unknown>,
        ) => unknown | Promise<unknown>;
      }
    >();
    const events: Array<{ type: string; name: string; via: string }> = [];

    const modelContext = {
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
        if (tools.has(tool.name)) {
          return Promise.reject(
            new Error(`Duplicate WebMCP tool: ${tool.name}`),
          );
        }
        tools.set(tool.name, tool);
        events.push({ type: "register", name: tool.name, via: "registerTool" });
        options?.signal?.addEventListener(
          "abort",
          () => {
            if (tools.get(tool.name) === tool) {
              tools.delete(tool.name);
              events.push({
                type: "unregister",
                name: tool.name,
                via: "signal",
              });
            }
          },
          { once: true },
        );
        return Promise.resolve();
      },
      waitForToolsUntil(promise: Promise<unknown>) {
        void promise.catch(() => {});
      },
    };

    Object.defineProperty(document, "modelContext", {
      value: modelContext,
      configurable: true,
    });

    (window as MockWebMcpWindow).__webMcpMock = {
      getToolNames: () => Array.from(tools.keys()),
      getEvents: () => [...events],
      executeTool: async (name: string, input = {}) => {
        const tool = tools.get(name);
        if (!tool) throw new Error(`Tool "${name}" is not registered.`);
        return await tool.execute(input);
      },
    };
  });
}

test.describe("Phase 7 — Optional WebMCP browser tools", () => {
  test("degrades gracefully without WebMCP and lets users filter tasks through ordinary board controls", async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(msg.text());
    });

    await page.goto("/");
    await expect(page.locator(".workspace:not([inert])")).toBeVisible();
    await expect(page.locator(".board-filter-bar")).toHaveCount(0);

    // Open ordinary Filter & highlight control from Board actions
    await page.getByRole("button", { name: "Board actions" }).click();
    await expect(page.getByText(/Browser tools active/i)).toHaveCount(0);
    await page
      .getByRole("button", { name: "Filter & highlight tasks" })
      .click();

    await expect(page.locator(".board-filter-bar")).toBeVisible();
    await page.getByLabel("Filter tasks").fill("onboarding");
    await expect(page.locator(".filter-count")).toContainText(/Showing 2 of/i);
    await expect(page.locator(".card")).toHaveCount(2);

    await page.getByRole("button", { name: "Clear filters" }).click();
    await expect(page.locator(".card").first()).toBeVisible();
    await page.getByRole("button", { name: "Hide filters" }).click();
    await expect(page.locator(".board-filter-bar")).toHaveCount(0);

    expect(errors).toEqual([]);
  });

  test("registers board-scoped tools via document.modelContext, drives ordinary React UI, cleans up on board switch, and remains accessible", async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(msg.text());
    });

    await installMockDocumentModelContext(page);
    await page.goto("/");
    await expect(page.locator(".workspace:not([inert])")).toBeVisible();

    // 1. All 4 board-scoped tools are registered on document.modelContext
    await expect
      .poll(() =>
        page.evaluate(() =>
          (window as MockWebMcpWindow).__webMcpMock?.getToolNames(),
        ),
      )
      .toEqual([
        "filter_board",
        "highlight_tasks",
        "open_task",
        "get_current_selection",
      ]);

    // 2. filter_board drives the ordinary BoardFilterBar UI
    const filterRes = (await page.evaluate(() =>
      (window as MockWebMcpWindow).__webMcpMock?.executeTool("filter_board", {
        query: "onboarding",
      }),
    )) as { ok: boolean; matchedTaskCount: number; matchedTaskIds: string[] };
    expect(filterRes.ok).toBe(true);
    expect(filterRes.matchedTaskCount).toBe(2);
    await expect(page.locator(".board-filter-bar")).toBeVisible();
    await expect(page.locator(".card")).toHaveCount(2);

    // 3. highlight_tasks highlights the matched card in the DOM and exposes Clear highlights
    const targetId = filterRes.matchedTaskIds[0];
    const highlightRes = (await page.evaluate(
      (id) =>
        (window as MockWebMcpWindow).__webMcpMock?.executeTool(
          "highlight_tasks",
          { taskIds: [id] },
        ),
      targetId,
    )) as { ok: boolean; highlightedTaskIds: string[] };
    expect(highlightRes.ok).toBe(true);
    expect(highlightRes.highlightedTaskIds).toEqual([targetId]);
    await expect(
      page.locator(`#task-${targetId}[data-highlighted="true"]`),
    ).toBeVisible();

    // Accessibility check while filter bar and card highlight are both active
    const axeResults = await new AxeBuilder({ page }).analyze();
    expect(axeResults.violations).toEqual([]);

    // 4. open_task opens the ordinary TaskDetails dialog, and get_current_selection reflects it
    const { openRes, selection } = await page.evaluate(async (taskId) => {
      const host = (window as MockWebMcpWindow).__webMcpMock!;
      // Read on the first DOM notification so a Playwright round trip can't hide stale bindings.
      const onOpen = new Promise<unknown>((resolve) => {
        const observer = new MutationObserver(() => {
          if (!document.querySelector("dialog[open]")) return;
          observer.disconnect();
          resolve(host.executeTool("get_current_selection"));
        });
        observer.observe(document.body, {
          subtree: true,
          attributes: true,
          attributeFilter: ["open"],
          childList: true,
        });
      });
      const openRes = await host.executeTool("open_task", { taskId });
      return { openRes, selection: await onOpen };
    }, targetId);
    expect(openRes).toMatchObject({ opened: true });
    await expect(page.getByRole("dialog")).toBeVisible();

    expect(selection).toMatchObject({
      board: { name: "Platform Launch" },
      openView: "view-task",
      selectedTask: { id: targetId },
      filterActive: true,
      highlightedTaskIds: [targetId],
    });

    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    const afterClose = await page.evaluate(() =>
      (window as MockWebMcpWindow).__webMcpMock?.executeTool(
        "get_current_selection",
      ),
    );
    expect(afterClose).toMatchObject({ openView: null, selectedTask: null });

    // 5. Board actions shows subtle active WebMCP host status
    await page.getByRole("button", { name: "Board actions" }).click();
    await expect(
      page.getByText(
        /Browser tools active \(4 WebMCP tools via document\.modelContext\)/i,
      ),
    ).toBeVisible();
    await page.keyboard.press("Escape");

    // 6. Switching boards aborts/unregisters old tools cleanly and binds fresh tools to the new board
    await page
      .getByRole("navigation", { name: "Project boards" })
      .getByRole("button", { name: /Marketing Plan/i })
      .click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Marketing Plan",
    );

    const afterSwitch = (await page.evaluate(() => ({
      names: (window as MockWebMcpWindow).__webMcpMock?.getToolNames(),
      events: (window as MockWebMcpWindow).__webMcpMock?.getEvents(),
    }))) as {
      names: string[];
      events: Array<{ type: string; name: string; via: string }>;
    };
    expect(afterSwitch.names).toEqual([
      "filter_board",
      "highlight_tasks",
      "open_task",
      "get_current_selection",
    ]);
    expect(
      afterSwitch.events.filter(
        (e) => e.type === "unregister" && e.via === "signal",
      ).length,
    ).toBeGreaterThanOrEqual(4);

    const nextSelection = (await page.evaluate(() =>
      (window as MockWebMcpWindow).__webMcpMock?.executeTool(
        "get_current_selection",
      ),
    )) as {
      board: { name: string };
      filterActive: boolean;
      highlightedTaskIds: string[];
    };
    expect(nextSelection.board.name).toBe("Marketing Plan");
    expect(nextSelection.filterActive).toBe(false);
    expect(nextSelection.highlightedTaskIds).toEqual([]);
    await expect(page.locator(".board-filter-bar")).toHaveCount(0);

    expect(errors).toEqual([]);
  });
});
