import { test, expect, type Page } from "@playwright/test";
import { stat } from "node:fs/promises";
import AxeBuilder from "@axe-core/playwright";
const key = "kanban.workspace.v1";
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".workspace:not([inert])")).toBeVisible();
});
test("keyboard expansion reveals the first hidden card and collapse keeps focus visible", async ({
  page,
}) => {
  const lane = page.locator(".lane").last();
  const toggle = lane.locator(".more");
  await toggle.press("Enter");
  const firstRevealed = lane.locator(".card").nth(3);
  await expect(firstRevealed).toBeFocused();
  await expect(firstRevealed).toBeInViewport({ ratio: 0.95 });
  await page.keyboard.press("Tab");
  await expect(lane.locator(".card").nth(4)).toBeFocused();
  await toggle.press("Enter");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(toggle).toBeFocused();
  await expect(toggle).toBeInViewport({ ratio: 0.95 });
});

test("the sidebar switches and creates boards on desktop and phone layouts", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const sidebar = page.getByRole("navigation", { name: "Project boards" });
  const panel = await sidebar.boundingBox();
  const board = await page.getByRole("main").boundingBox();
  expect(panel && board && panel.x + panel.width <= board.x).toBe(true);
  await sidebar.getByRole("button", { name: "Roadmap" }).press("Enter");
  await expect(page.locator("h1")).toHaveText("Roadmap");
  await sidebar.getByRole("button", { name: "+ New board" }).click();
  await page.getByLabel("Board name").fill("Next release");
  await page.getByRole("textbox", { name: "Column 1" }).fill("Ideas");
  await button(page, "Create board").click();
  await expect(sidebar.locator('[aria-current="page"]')).toContainText(
    "Next release",
  );
  await page.setViewportSize({ width: 375, height: 812 });
  await expect(sidebar).toBeVisible();
  await expect(sidebar.locator('[aria-current="page"]')).toContainText(
    "Next release",
  );
  await sidebar.getByRole("button", { name: "Marketing Plan" }).click();
  await expect(page.locator("h1")).toHaveText("Marketing Plan");
});

test("navigation follows the divider on desktop and precedes the mobile logo", async ({
  page,
}) => {
  await page.setViewportSize({ width: 768, height: 480 });
  const toggle = page.getByRole("button", { name: /^(Hide|Show) navigation$/ });
  const panel = page.locator("#board-navigation");
  await expect(toggle).toHaveAttribute("aria-controls", "board-navigation");
  await expect.poll(async () => {
    const divider = (await panel.boundingBox())!;
    const desktop = (await toggle.boundingBox())!;
    return desktop.x + desktop.width / 2 - (divider.x + divider.width);
  }).toBeCloseTo(0, 0);

  await toggle.click();
  await expect(panel).toHaveCSS("width", "0px");
  await expect(toggle).toBeInViewport({ ratio: 1 });
  const collapsed = (await toggle.boundingBox())!;
  expect(collapsed.x + collapsed.width).toBeLessThanOrEqual(
    (await page.locator("h1").boundingBox())!.x,
  );

  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 320, height: 568 });
  await expect(panel).toHaveCSS("transition-duration", "0s");
  await expect(panel).toHaveCSS("height", "0px");
  const mobile = (await toggle.boundingBox())!;
  expect(mobile.x + mobile.width).toBeLessThanOrEqual(
    (await page.locator(".brand").boundingBox())!.x,
  );
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("navigation")).toBeInViewport();
});

test("desktop compact mode leaves the mobile header and sidebar available", async ({
  page,
}) => {
  await button(page, "Hide navigation").click();
  await expect(page.locator(".summary")).toBeHidden();
  await page.setViewportSize({ width: 375, height: 812 });
  await expect(page.locator(".summary")).toBeVisible();
  await expect(page.locator(".eyebrow")).toBeVisible();
  await button(page, "Show navigation").click();
  await button(page, "Marketing Plan").click();
  await expect(page.locator("h1")).toHaveText("Marketing Plan");
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.locator(".summary")).toBeVisible();
  await expect(button(page, "Marketing Plan")).toHaveAttribute(
    "aria-current",
    "page",
  );
});

test("column previews expand and quick add reveals the task in its column", async ({
  page,
}) => {
  const doing = page.locator(".lane").nth(1);
  await expect(doing.locator(".card")).toHaveCount(3);
  await button(page, "Show 3 more ↓").click();
  await expect(doing.locator(".card")).toHaveCount(6);
  await button(page, "Show fewer ↑").click();
  await expect(doing.locator(".card")).toHaveCount(3);
  await button(page, "Add task to Doing").click();
  await expect(page.getByLabel("Status")).toHaveValue("0-1");
  await page.getByLabel("Title").fill("Column shortcut");
  await button(page, "Create task").click();
  await expect(doing.locator(".card").last()).toBeFocused();
  await expect(doing.locator(".card").last()).toContainText("Column shortcut");
  await expect(page.locator(".summary")).toContainText("18 tasks");
});

test("editing a column targets its name and preserves its tasks", async ({
  page,
}) => {
  const lane = page.locator(".lane").nth(1);
  const tasks = await lane.locator(".card").allTextContents();
  await button(page, "Edit column Doing").press("Enter");
  const field = page.getByRole("textbox", { name: "Column 2" });
  await expect(field).toBeFocused();
  await page.keyboard.type("Todo");
  await expect(button(page, "Save changes")).toBeDisabled();
  await field.fill("In progress");
  await button(page, "Save changes").click();
  await expect(button(page, "Edit column In progress")).toBeFocused();
  await page.reload();
  await expect(lane.getByRole("heading")).toHaveText("In progress (6)");
  await expect(lane.locator(".card")).toHaveText(tasks);
});

for (const width of [320, 1280]) {
  test(`header adds a column at ${width}px without changing existing tasks`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 720 });
    const shortcut = button(page, "Add new column");
    await expect(shortcut).toBeInViewport({ ratio: 1 });
    await shortcut.press("Enter");
    const field = page.getByRole("textbox", { name: "Column 4" });
    await expect(field).toBeFocused();
    await field.fill("Review");
    await button(page, "Save changes").click();
    const addTask = button(page, "Add task to Review");
    await expect(addTask).toBeFocused();
    await expect(addTask).toBeInViewport();
    await expect(page.locator(".lane").first()).toContainText(
      "Build UI for onboarding flow",
    );
    await page.reload();
    await expect(
      page.getByRole("heading", { name: "Review (0)" }),
    ).toBeVisible();
  });
}

test("the sidebar creates a project and board actions add a column", async ({
  page,
}) => {
  await button(page, "+ New board").click();
  await page.getByLabel("Board name").fill("New project");
  await page.getByRole("textbox", { name: "Column 1" }).fill("Ideas");
  await button(page, "Create board").click();
  await expect(button(page, "New project")).toHaveAttribute(
    "aria-current",
    "page",
  );
  await button(page, "Board actions").click();
  await button(page, "+ New Column").click();
  await page.getByRole("textbox", { name: "Column 2" }).fill("Drafts");
  await button(page, "Save changes").click();
  await expect(button(page, "Add task to Drafts")).toBeVisible();
});

test("navigation toggles and task status support keyboard exploration", async ({
  page,
}) => {
  await button(page, "Hide navigation").focus();
  await page.keyboard.press("Enter");
  await expect(button(page, "Show navigation")).toBeFocused();
  await expect(page.getByRole("navigation")).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(button(page, "Hide navigation")).toBeFocused();
  await expect(page.getByRole("navigation")).toBeVisible();
  await page.locator(".card").first().click();
  const status = page.getByLabel("Status");
  await status.focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("dialog")).toBeVisible();
  await status.selectOption({ index: 2 });
  expect(await page.evaluate((k) => localStorage.getItem(k), key)).toBeNull();
  await button(page, "Cancel move").click();
  await expect(status).toHaveValue("0-0");
  await status.selectOption({ index: 2 });
  await button(page, "Move task").click();
  await expect(page.locator(".lane").nth(2)).toContainText(
    "Build UI for onboarding flow",
  );
});
test("draft survives Escape, backdrop and explicit close until discarded", async ({
  page,
}) => {
  await button(page, "Add new task").click();
  await page.getByLabel("Title").fill("Draft");
  await page.keyboard.press("Escape");
  await expect(button(page, "Keep editing")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByLabel("Title")).toHaveValue("Draft");
  await page.mouse.click(5, 5);
  await button(page, "Keep editing").click();
  await expect(page.getByLabel("Title")).toHaveValue("Draft");
  await button(page, "Close dialog").click();
  await button(page, "Discard changes").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await page.evaluate((k) => localStorage.getItem(k), key)).toBeNull();
});
test("keyboard removal focuses the next row, previous row or Add button", async ({
  page,
}) => {
  await button(page, "Add new task").click();
  const add = button(page, "+ Add Subtask");
  for (const title of ["First", "Middle", "Last"]) {
    await add.click();
    await page
      .getByRole("textbox", { name: /Subtask/ })
      .last()
      .fill(title);
  }
  await button(page, "Remove Subtask 2").press("Enter");
  await expect(page.getByRole("textbox", { name: "Subtask 2" })).toBeFocused();
  await button(page, "Remove Subtask 2").press("Enter");
  await expect(page.getByRole("textbox", { name: "Subtask 1" })).toBeFocused();
  await button(page, "Remove Subtask 1").press("Enter");
  await expect(add).toBeFocused();
  await page.keyboard.press("Escape");
  await button(page, "Board actions").click();
  await button(page, "Edit board").click();
  await button(page, "Remove Column 1").press("Enter");
  await expect(page.getByRole("textbox", { name: "Column 1" })).toBeFocused();
});
test("editing rejects duplicate columns including case and whitespace", async ({
  page,
}) => {
  await button(page, "Board actions").click();
  await button(page, "Edit board").click();
  const input = page.getByRole("textbox", { name: "Column 2" });
  await input.fill("  tODO ");
  await expect(input).toHaveAttribute("aria-invalid", "true");
  await expect(button(page, "Save changes")).toBeDisabled();
  await input.fill("Working");
  await button(page, "Save changes").click();
  await expect(
    page.getByRole("heading", { name: "Working (6)" }),
  ).toBeVisible();
});
test("duplicate columns remain readable in old saves but block new imports", async ({
  page,
}) => {
  const raw = JSON.stringify({
    boards: [
      {
        id: "legacy",
        name: "Legacy",
        columns: [
          { id: "one", name: "Todo", tasks: [] },
          { id: "two", name: "  ＴＯＤＯ ", tasks: [] },
        ],
      },
    ],
  });
  await page.evaluate(
    ([k, value]) => localStorage.setItem(k, value),
    [key, raw],
  );
  await page.reload();
  await expect(page.locator("h1")).toHaveText("Legacy");
  await button(page, "Board actions").click();
  await button(page, "Backups").click();
  await expect(page.getByText(/Legacy.*duplicate column names/)).toBeVisible();
  const download = page.waitForEvent("download");
  await button(page, "Download backup").click();
  await page
    .getByLabel("Import backup")
    .setInputFiles(await (await download).path());
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
    "Column names must be unique",
  );
  await expect(button(page, "Import as copies")).toHaveCount(0);
  expect(await page.evaluate((k) => localStorage.getItem(k), key)).toBe(raw);
});
test("oversized exports warn before downloading the full UTF-8 backup", async ({
  page,
}) => {
  await page.addInitScript((k) => {
    // Supply a real multibyte workspace independently of browser storage quotas.
    const task = {
      id: "t",
      title: "Large",
      description: "界".repeat(3_600_000),
      subtasks: [],
    };
    const column = { id: "c", name: "Todo", tasks: [task] };
    const raw = JSON.stringify({
      boards: [{ id: "b", name: "Large board", columns: [column] }],
    });
    const read = Storage.prototype.getItem;
    Storage.prototype.getItem = function (id) {
      return id === k ? raw : read.call(this, id);
    };
  }, key);
  await page.reload();
  await expect(page.locator("h1")).toHaveText("Large board");
  await button(page, "Board actions").click();
  await button(page, "Backups").click();
  let warning = "";
  page.once("dialog", async (dialog) => {
    warning = dialog.message();
    await dialog.accept();
  });
  const download = page.waitForEvent("download");
  await button(page, "Download backup").click();
  const path = await (await download).path();
  expect(warning).toContain("10 MiB import limit");
  expect((await stat(path)).size).toBeGreaterThan(10 * 1024 * 1024);
});
test("oversized backups clear the preview without reading the file", async ({
  page,
}) => {
  await button(page, "Board actions").click();
  await button(page, "Backups").click();
  const upload = page.getByLabel("Import backup");
  const backup = {
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({ boards: [{ id: "a", name: "A", columns: [] }] }),
    ),
  };
  await upload.setInputFiles({ ...backup, name: "small.json" });
  const confirm = button(page, "Import as copies");
  await expect(confirm).toBeVisible();
  await page.evaluate(() => {
    Object.defineProperty(File.prototype, "size", {
      value: 10 * 1024 * 1024 + 1,
    });
    File.prototype.text = async () => {
      throw new Error("Unexpected read");
    };
  });
  await upload.setInputFiles({ ...backup, name: "large.json" });
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
    "10 MiB",
  );
  await expect(confirm).toHaveCount(0);
});
test("backups validate input and import a copy without replacing boards", async ({
  page,
}) => {
  await button(page, "Board actions").click();
  await button(page, "Backups").click();
  const upload = page.getByLabel("Import backup");
  const file = (body: string) => ({
    name: "backup.json",
    mimeType: "application/json",
    buffer: Buffer.from(body),
  });
  await upload.setInputFiles(file("{}"));
  await expect(page.getByRole("dialog").getByRole("alert")).toBeVisible();
  const download = page.waitForEvent("download");
  await button(page, "Download backup").click();
  await upload.setInputFiles(await (await download).path());
  await button(page, "Import as copies").click();
  await expect(page.locator(".sidebar button:not(.create)")).toHaveCount(6);
  await expect(page.locator("h1")).toHaveText("Platform Launch (copy 1)");
  await expect
    .poll(() => page.evaluate((k) => localStorage.getItem(k), key))
    .toContain("copy 1");
  await page.reload();
  await expect(page.locator("h1")).toHaveText("Platform Launch (copy 1)");
  await expect(button(page, "Platform Launch")).toBeVisible();
});
test("a slow backup preview cannot replace a newer selection", async ({
  page,
}) => {
  await button(page, "Board actions").click();
  await button(page, "Backups").click();
  const upload = page.getByLabel("Import backup");
  const backup = (name: string) =>
    JSON.stringify({ boards: [{ id: "board", name, columns: [] }] });
  await page.evaluate((old) => {
    const read = File.prototype.text;
    File.prototype.text = function () {
      if (this.name !== "slow.json") return read.call(this);
      return new Promise<string>((resolve) => {
        window.addEventListener("finish-read", () => resolve(old), {
          once: true,
        });
      });
    };
  }, backup("Older"));
  await upload.setInputFiles({
    name: "slow.json",
    mimeType: "application/json",
    buffer: Buffer.from(backup("Older")),
  });
  await upload.setInputFiles({
    name: "new.json",
    mimeType: "application/json",
    buffer: Buffer.from(backup("Latest")),
  });
  const confirm = button(page, "Import as copies");
  await expect(confirm).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("finish-read")));
  await confirm.click();
  await expect(page.locator("h1")).toHaveText("Latest");
});
test("retrying repair after a failed write reuses the original archive", async ({
  page,
}) => {
  await page.evaluate((k) => {
    localStorage.setItem(k + ".recovery.previous", "earlier");
    localStorage.setItem(k, "broken");
  }, key);
  await page.reload();
  await page.evaluate((k) => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (id, value) {
      if (id === k) throw new DOMException("Full", "QuotaExceededError");
      write.call(this, id, value);
    };
  }, key);
  const archives = () =>
    page.evaluate(
      (k) =>
        Object.keys(localStorage)
          .filter((id) => id.startsWith(k + ".recovery."))
          .map((id) => localStorage.getItem(id))
          .sort(),
      key,
    );
  page.once("dialog", (d) => d.accept());
  await button(page, "Archive and repair").click();
  await expect(page.getByText(/Recovery failed/)).toBeVisible();
  expect(await page.evaluate((k) => localStorage.getItem(k), key)).toBe(
    "broken",
  );
  expect(await archives()).toEqual(["broken", "earlier"]);
  await page.reload();
  page.once("dialog", (d) => d.accept());
  await button(page, "Archive and repair").click();
  await expect(page.locator(".warning")).toHaveCount(0);
  expect(await archives()).toEqual(["broken", "earlier"]);
});
test("tablet, short landscape and enlarged text reflow", async ({
  page,
  browserName,
}) => {
  for (const size of [
    { width: 768, height: 1024 },
    { width: 640, height: 320 },
    { width: 320, height: 568 },
  ]) {
    await page.setViewportSize(size);
    await button(page, "Add new task").click();
    await page.getByLabel("Title").fill("Large task ".repeat(40));
    await expect(button(page, "Create task")).toBeEnabled();
    await button(page, "Create task").scrollIntoViewIfNeeded();
    await expect(button(page, "Create task")).toBeInViewport();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBeTruthy();
    await page.keyboard.press("Escape");
    await button(page, "Discard changes").click();
  }
  if (browserName === "chromium") {
    await page.addStyleTag({
      content:
        "body :is(input,button,label,h1,h2,p,select){font-size: 200% !important}",
    });
    await button(page, "Add new task").click();
    expect(
      await page
        .getByRole("dialog")
        .evaluate((d) => d.scrollWidth <= d.clientWidth),
    ).toBeTruthy();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  }
});

test("large lanes keep absolute drag order and reveal newly created tasks", async ({
  page,
}) => {
  await page.evaluate((k) => {
    const tasks = Array.from({ length: 205 }, (_, i) => ({
      id: "id" + i,
      title: "Work " + i,
      description: "",
      subtasks: [],
    }));
    localStorage.setItem(
      k,
      JSON.stringify({
        boards: [
          {
            id: "board",
            name: "Board",
            columns: [{ id: "todo", name: "Todo", tasks }],
          },
        ],
      }),
    );
  }, key);
  await page.reload();
  const select = page.getByLabel("Todo task range");
  await expect(page.locator(".card")).toHaveCount(100);
  await select.selectOption("1");
  const first = page.locator(".card").first();
  await expect(first).toContainText("Work 100");
  await first.focus();
  await page.keyboard.press("Space");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Space");
  await expect(first).toContainText("Work 101");
  await select.selectOption("0");
  await expect(first).toContainText("Work 0");
  await button(page, "Add new task").click();
  await page.getByLabel("Title").fill("Newest task");
  await button(page, "Create task").click();
  await expect(select).toHaveValue("2");
  await expect(page.locator(".card").last()).toBeFocused();
  await expect(page.locator(".card").last()).toContainText("Newest task");
  await select.selectOption("-1");
  await expect(page.locator(".card")).toHaveCount(206);
});
