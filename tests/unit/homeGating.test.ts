import { afterEach, describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import Home from "../../src/app/page";

const savedEnv = {
  KANBAN_API_URL: process.env.KANBAN_API_URL,
  NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL,
  KANBAN_ALLOW_LOCAL_MODE: process.env.KANBAN_ALLOW_LOCAL_MODE,
};

afterEach(() => {
  for (const [key, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

describe("Home local-mode gating", () => {
  it("blocks local-storage fallback by default when no API URL is configured", () => {
    delete process.env.KANBAN_API_URL;
    delete process.env.NEXT_PUBLIC_API_URL;
    delete process.env.KANBAN_ALLOW_LOCAL_MODE;

    const html = renderToString(createElement(Home));
    expect(html).toContain("Backend API not configured");
    expect(html).toContain("KANBAN_ALLOW_LOCAL_MODE=true");
    expect(html).not.toContain("Platform Launch");
  });

  it("enables local-storage mode only when KANBAN_ALLOW_LOCAL_MODE=true", () => {
    delete process.env.KANBAN_API_URL;
    delete process.env.NEXT_PUBLIC_API_URL;
    process.env.KANBAN_ALLOW_LOCAL_MODE = "true";

    const html = renderToString(createElement(Home));
    expect(html).not.toContain("Backend API not configured");
    expect(html).toContain("Platform Launch");
  });

  it("renders the API-backed app when KANBAN_API_URL is set without KANBAN_ALLOW_LOCAL_MODE", () => {
    process.env.KANBAN_API_URL = "http://127.0.0.1:4000";
    delete process.env.NEXT_PUBLIC_API_URL;
    delete process.env.KANBAN_ALLOW_LOCAL_MODE;

    const html = renderToString(createElement(Home));
    expect(html).not.toContain("Backend API not configured");
    expect(html).toContain("AgentLane");
  });
});
