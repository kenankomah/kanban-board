import { afterEach, describe, expect, it, vi } from "vitest";
import { KanbanApiClient } from "../../src/board/apiClient";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Google auth client helpers (unit)", () => {
  it("fetches auth provider availability from /auth/providers", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      expect(url).toBe("http://127.0.0.1:4000/auth/providers");
      return new Response(
        JSON.stringify({
          google: { enabled: true, startPath: "/auth/google/start" },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    const client = new KanbanApiClient("http://127.0.0.1:4000/");
    const providers = await client.getAuthProviders();
    expect(providers).toEqual({
      google: { enabled: true, startPath: "/auth/google/start" },
    });
  });

  it("builds Google OAuth start URL with mode, optional workspaceName, and redirectTo", () => {
    const client = new KanbanApiClient("http://127.0.0.1:4000");
    const registerUrl = new URL(
      client.buildGoogleAuthStartUrl({
        mode: "register",
        workspaceName: "  CompanyLens  ",
        redirectTo: "http://127.0.0.1:3000/",
      }),
    );

    expect(registerUrl.origin + registerUrl.pathname).toBe(
      "http://127.0.0.1:4000/auth/google/start",
    );
    expect(registerUrl.searchParams.get("mode")).toBe("register");
    expect(registerUrl.searchParams.get("workspaceName")).toBe("CompanyLens");
    expect(registerUrl.searchParams.get("redirectTo")).toBe(
      "http://127.0.0.1:3000/",
    );

    const loginUrl = new URL(
      client.buildGoogleAuthStartUrl({
        mode: "login",
        workspaceName: "   ",
        redirectTo: "http://127.0.0.1:3000/",
      }),
    );
    expect(loginUrl.searchParams.get("mode")).toBe("login");
    expect(loginUrl.searchParams.has("workspaceName")).toBe(false);
  });
});
