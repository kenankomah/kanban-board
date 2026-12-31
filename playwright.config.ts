import { defineConfig } from "@playwright/test";
const baseURL = "http://127.0.0.1:3187";
export default defineConfig({
  testDir: "tests/browser",
  timeout: 60000,
  expect: { timeout: 10000 },
  fullyParallel: true,
  workers: 3,
  use: { baseURL, trace: "retain-on-failure" },
  projects: [
    {
      name: "chromium",
      use: { browserName: "chromium", channel: process.env.CHROME_CHANNEL },
    },
    { name: "firefox", use: { browserName: "firefox" } },
    { name: "webkit", use: { browserName: "webkit" } },
  ],
  webServer: {
    command:
      "node node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 3187",
    url: baseURL,
    timeout: 120000,
    env: {
      ...process.env,
      KANBAN_ALLOW_LOCAL_MODE: "true",
      KANBAN_API_URL: "",
      NEXT_PUBLIC_API_URL: "",
    },
  },
});
