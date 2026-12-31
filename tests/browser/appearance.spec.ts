import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const selector = (page: Page) =>
  page.getByRole("combobox", { name: "Appearance" });
const appearance = (page: Page) =>
  page.getByRole("button", { name: /^Appearance:/ });
async function choose(page: Page, name: string) {
  await appearance(page).click();
  await page.getByRole("button", { name, exact: true }).click();
  await expect(appearance(page)).toHaveAccessibleName(`Appearance: ${name}`);
}
const light = "rgb(246, 243, 234)";
const dark = "rgb(33, 30, 27)";

test("System follows the OS and explicit choices persist across pages and tabs", async ({
  page,
  context,
}) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");
  const body = page.locator("body");
  await expect(appearance(page)).toHaveAccessibleName("Appearance: System");
  await expect(body).toHaveCSS("background-color", dark);
  await page.emulateMedia({ colorScheme: "light" });
  await expect(body).toHaveCSS("background-color", light);

  await choose(page, "Dark");
  await page.reload();
  await expect(appearance(page)).toHaveAccessibleName("Appearance: Dark");
  await expect(body).toHaveCSS("background-color", dark);
  const guide = await context.newPage();
  await guide.emulateMedia({ colorScheme: "dark" });
  await guide.goto("/guide");
  await expect(selector(guide)).toHaveValue("dark");
  await selector(guide).selectOption("light");
  await expect(guide.locator("body")).toHaveCSS("background-color", light);
  await expect(appearance(page)).toHaveAccessibleName("Appearance: Light");
  await choose(page, "System");
  await expect(selector(guide)).toHaveValue("system");
  await expect(guide.locator("body")).toHaveCSS("background-color", dark);
  await expect(body).toHaveCSS("background-color", light);
});

test("the header keeps appearance controls accessible with navigation hidden", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Hide navigation" }).click();
  const trigger = appearance(page);
  const panel = page.getByRole("group", { name: "Appearance" });
  await trigger.press("Enter");
  await expect(panel.getByRole("button", { pressed: true })).toHaveText(
    /System/,
  );
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(trigger).toBeFocused();

  await page.setViewportSize({ width: 320, height: 568 });
  await trigger.click();
  await expect(panel).toBeInViewport({ ratio: 1 });
  await page.locator(".brand").click();
  await expect(panel).toBeHidden();
  await choose(page, "Light");
  await expect(panel).toBeHidden();
});

test("the saved theme applies before the app hydrates", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.addInitScript(() =>
    localStorage.setItem("agentlane.theme", "dark"),
  );
  await page.route("**/_next/static/**/*.js", (route) => route.abort());
  await page.goto("/guide");
  await expect(page.locator("body")).toHaveCSS("background-color", dark);
});

test("the guide can change appearance without access to storage", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "localStorage", {
      get() {
        throw new DOMException("Blocked", "SecurityError");
      },
    });
  });
  await page.goto("/guide");
  await selector(page).selectOption("dark");
  await expect(page.locator("body")).toHaveCSS("background-color", dark);
});

test("dark board and task dialog have accessible contrast", async ({
  page,
}) => {
  await page.goto("/");
  await choose(page, "Dark");
  await expect(page.locator("body")).toHaveCSS("background-color", dark);
  const contrast = async () =>
    (await new AxeBuilder({ page }).withRules(["color-contrast"]).analyze())
      .violations;
  expect(await contrast()).toEqual([]);
  await page.getByRole("button", { name: "Add new task" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  expect(await contrast()).toEqual([]);
});
