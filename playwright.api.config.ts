import { defineConfig } from "@playwright/test";

const apiBaseUrl = "http://127.0.0.1:4001";
const appBaseUrl = "http://127.0.0.1:3188";
process.env.KANBAN_E2E_API = "1";

export default defineConfig({
  testDir: "tests/browser",
  testMatch: /api-persistence\.spec\.ts/,
  timeout: 60000,
  expect: { timeout: 10000 },
  fullyParallel: false,
  workers: 1,
  use: { baseURL: appBaseUrl, trace: "retain-on-failure" },
  projects: [
    {
      name: "chromium",
      use: { browserName: "chromium", channel: process.env.CHROME_CHANNEL },
    },
  ],
  webServer: [
    {
      command: "node api/dist/api/src/main.js",
      url: `${apiBaseUrl}/health`,
      timeout: 60000,
      env: {
        ...process.env,
        API_HOST: "127.0.0.1",
        API_PORT: "4001",
        CORS_ORIGIN: appBaseUrl,
        LOCAL_DEMO_ENABLED: "true",
        LOCAL_DEMO_WORKSPACE_SLUG: "e2e-p1",
        GOOGLE_CLIENT_ID: "",
        GOOGLE_CLIENT_SECRET: "",
        DATABASE_URL:
          process.env.DATABASE_URL ??
          "postgresql://kanban:kanban_dev_password@127.0.0.1:5432/kanban?schema=public",
      },
    },
    {
      command:
        "node node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 3188",
      url: appBaseUrl,
      timeout: 120000,
      env: {
        ...process.env,
        KANBAN_API_URL: apiBaseUrl,
        NEXT_PUBLIC_API_URL: apiBaseUrl,
      },
    },
  ],
});
