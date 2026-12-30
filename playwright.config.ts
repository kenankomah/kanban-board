import { defineConfig } from "@playwright/test";
const baseURL = "http://127.0.0.1:3187";
export default defineConfig({
  testDir: "tests/browser",
  use: {
    baseURL,
    channel: process.env.CHROME_CHANNEL,
    trace: "retain-on-failure",
  },
  webServer: {
    command:
      "node node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 3187",
    url: baseURL,
  },
});
