import { test, expect } from "@playwright/test";

test("touch drag transfers a card across lanes", async ({
  browser,
  browserName,
}) => {
  test.skip(
    browserName !== "chromium",
    "Touch injection uses the Chromium DevTools Protocol",
  );
  const page = await browser.newPage({
    hasTouch: true,
    viewport: { width: 1152, height: 800 },
  });
  try {
    await page.goto("/");
    await expect(page.locator(".workspace:not([inert])")).toBeVisible();
    const card = page.locator(".card").first();
    const from = await card.boundingBox();
    const to = await page.locator(".lane").nth(1).boundingBox();
    if (!from || !to) throw new Error("Missing drag targets");
    const session = await page.context().newCDPSession(page);
    const x = from.x + from.width / 2,
      y = from.y + from.height / 2;
    await session.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x, y }],
    });
    await expect(card).toHaveCSS("position", "fixed");
    for (let i = 1; i <= 10; i++) {
      await session.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x: x + ((to.x + to.width / 2 - x) * i) / 10, y }],
      });
      await page.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => resolve()),
          ),
      );
    }
    await session.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    await expect(page.locator(".lane").nth(1)).toContainText(
      "Build UI for onboarding flow",
    );
  } finally {
    await page.close();
  }
});

test("visual layouts at desktop and phone widths", async ({
  page,
  browserName,
}) => {
  test.skip(
    browserName !== "chromium" || process.platform !== "win32",
    "Baseline uses Windows Chromium and system fonts",
  );
  for (const colorScheme of ["light", "dark"] as const) {
    const suffix = colorScheme === "light" ? "" : "-dark";
    await page.emulateMedia({ colorScheme });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/");
    await expect(page.locator(".workspace:not([inert])")).toBeVisible();
    await expect(page).toHaveScreenshot(`board${suffix}.png`, { maxDiffPixelRatio: 0.01 });
    await page.setViewportSize({ width: 360, height: 640 });
    await page.getByRole("button", { name: "Add new task" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page).toHaveScreenshot(`task-form${suffix}.png`, {
      maxDiffPixelRatio: 0.01,
    });
  }
});

test("profile board and check a persisted edit", async ({
  page,
  browserName,
}, testInfo) => {
  test.skip(
    browserName !== "chromium",
    "Repeatable load sample on a single engine",
  );
  const count = Number(process.env.KANBAN_PROFILE_SIZE ?? 1000);
  const session = await page.context().newCDPSession(page);
  await session.send("Performance.enable");
  await page.addInitScript((count) => {
    const tasks = Array.from({ length: count }, (_, i) => ({
      id: "task-" + i,
      title: "Task " + i,
      description: "",
      subtasks: [],
    }));
    localStorage.setItem(
      "kanban.workspace.v1",
      JSON.stringify({
        activeId: "board",
        boards: [
          {
            id: "board",
            name: "Performance sample",
            columns: [{ id: "todo", name: "Todo", tasks }],
          },
        ],
      }),
    );
  }, count);
  const start = Date.now();
  await page.goto("/");
  await expect(page.locator(".card")).toHaveCount(Math.min(100, count), {
    timeout: 30000,
  });
  await expect(page.locator(".lane h2")).toContainText(String(count));
  const loaded = Date.now();
  await page.locator(".card").first().click();
  await page.getByRole("button", { name: "Edit task" }).click();
  await page.getByLabel("Title").fill("Profile edit");
  const edit = Date.now();
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.waitForFunction(() =>
    localStorage.getItem("kanban.workspace.v1")?.includes("Profile edit"),
  );
  const result = { loadMs: loaded - start, saveMs: Date.now() - edit };
  const { metrics } = await session.send("Performance.getMetrics");
  const heapMB = Math.round(
    (metrics.find((m) => m.name === "JSHeapUsedSize")?.value ?? 0) / 1048576,
  );
  console.log(count + " task sample", { ...result, heapMB });
  // Broad end-to-end guardrails include automation and cold navigation on CI.
  if (count === 1000) {
    expect(result.loadMs).toBeLessThan(5000);
    expect(result.saveMs).toBeLessThan(2000);
  }
  await testInfo.attach("timings", {
    body: JSON.stringify({ ...result, count, heapMB }),
    contentType: "application/json",
  });
});
