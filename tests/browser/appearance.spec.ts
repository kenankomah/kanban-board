import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const appearance = (page: Page) =>
  page.getByRole("combobox", { name: "Appearance" });
const light = "rgb(246, 243, 234)";
const dark = "rgb(33, 30, 27)";

test("System follows the OS and explicit choices persist across pages and tabs", async ({
  page,
  context,
}) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");
  const body = page.locator("body");
  await expect(appearance(page)).toHaveValue("system");
  await expect(body).toHaveCSS("background-color", dark);
  await page.emulateMedia({ colorScheme: "light" });
  await expect(body).toHaveCSS("background-color", light);

  await appearance(page).selectOption("dark");
  await page.reload();
  await expect(appearance(page)).toHaveValue("dark");
  await expect(body).toHaveCSS("background-color", dark);
  const guide = await context.newPage();
  await guide.emulateMedia({ colorScheme: "dark" });
  await guide.goto("/guide");
  await expect(appearance(guide)).toHaveValue("dark");
  await appearance(guide).selectOption("light");
  await expect(guide.locator("body")).toHaveCSS("background-color", light);
  await expect(appearance(page)).toHaveValue("light");
  await appearance(page).selectOption("system");
  await expect(appearance(guide)).toHaveValue("system");
  await expect(guide.locator("body")).toHaveCSS("background-color", dark);
  await expect(body).toHaveCSS("background-color", light);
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
  await appearance(page).selectOption("dark");
  await expect(page.locator("body")).toHaveCSS("background-color", dark);
});

test("dark board and task dialog have accessible contrast", async ({
  page,
}) => {
  await page.goto("/");
  await appearance(page).selectOption("dark");
  await expect(page.locator("body")).toHaveCSS("background-color", dark);
  const contrast = async () =>
    (await new AxeBuilder({ page }).withRules(["color-contrast"]).analyze())
      .violations;
  expect(await contrast()).toEqual([]);
  await page.getByRole("button", { name: "Add new task" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  expect(await contrast()).toEqual([]);
});
