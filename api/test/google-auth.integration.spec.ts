import "dotenv/config";
import "reflect-metadata";
import crypto from "node:crypto";
import { Test } from "@nestjs/testing";
import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { AppModule } from "../src/app.module";
import { computePkceChallenge } from "../src/auth/google-oauth.service";
import { classifyRateLimitBucket } from "../src/common/rate-limit.middleware";
import { PrismaService } from "../src/prisma/prisma.service";

function makeFakeJwt(payload: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT" })).toString(
    "base64url",
  );
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${header}.${body}.fake-signature`;
}

describe("Google OAuth 2.0 sign-up and sign-in (PostgreSQL integration)", () => {
  const runId = crypto.randomUUID().slice(0, 8);
  const createdEmails: string[] = [];
  const originalEnv = {
    GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET,
    GOOGLE_CALLBACK_URL: process.env.GOOGLE_CALLBACK_URL,
    APP_URL: process.env.APP_URL,
  };

  let app: INestApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    if (originalEnv.GOOGLE_CLIENT_ID === undefined) {
      delete process.env.GOOGLE_CLIENT_ID;
    } else {
      process.env.GOOGLE_CLIENT_ID = originalEnv.GOOGLE_CLIENT_ID;
    }
    if (originalEnv.GOOGLE_CLIENT_SECRET === undefined) {
      delete process.env.GOOGLE_CLIENT_SECRET;
    } else {
      process.env.GOOGLE_CLIENT_SECRET = originalEnv.GOOGLE_CLIENT_SECRET;
    }
    if (originalEnv.GOOGLE_CALLBACK_URL === undefined) {
      delete process.env.GOOGLE_CALLBACK_URL;
    } else {
      process.env.GOOGLE_CALLBACK_URL = originalEnv.GOOGLE_CALLBACK_URL;
    }
    if (originalEnv.APP_URL === undefined) {
      delete process.env.APP_URL;
    } else {
      process.env.APP_URL = originalEnv.APP_URL;
    }
  });

  afterAll(async () => {
    if (prisma && createdEmails.length > 0) {
      const users = await prisma.user.findMany({
        where: { email: { in: createdEmails } },
        include: { memberships: { select: { workspaceId: true } } },
      });
      const workspaceIds = Array.from(
        new Set(users.flatMap((u) => u.memberships.map((m) => m.workspaceId))),
      );
      if (workspaceIds.length > 0) {
        await prisma.workspace.deleteMany({
          where: { id: { in: workspaceIds } },
        });
      }
      await prisma.user.deleteMany({ where: { email: { in: createdEmails } } });
    }
    if (app) {
      await app.close();
    }
  });

  function enableTestGoogleOAuth() {
    process.env.GOOGLE_CLIENT_ID = "test-google-client-id.apps.googleusercontent.com";
    process.env.GOOGLE_CLIENT_SECRET = "test-google-client-secret-value";
    process.env.GOOGLE_CALLBACK_URL = "http://127.0.0.1:4000/auth/google/callback";
    process.env.APP_URL = "http://127.0.0.1:3000/";
  }

  it("reports provider status cleanly and rejects /auth/google/start with 503 when unconfigured", async () => {
    delete process.env.GOOGLE_CLIENT_ID;
    delete process.env.GOOGLE_CLIENT_SECRET;

    const disabled = await request(app.getHttpServer())
      .get("/auth/providers")
      .expect(200);
    expect(disabled.body).toEqual({
      google: { enabled: false, startPath: "/auth/google/start" },
    });

    await request(app.getHttpServer()).get("/auth/google/start").expect(503);

    enableTestGoogleOAuth();
    const enabled = await request(app.getHttpServer())
      .get("/auth/providers")
      .expect(200);
    expect(enabled.body).toEqual({
      google: { enabled: true, startPath: "/auth/google/start" },
    });

    expect(classifyRateLimitBucket("GET", "/auth/google/start")).toBe("auth");
    expect(classifyRateLimitBucket("GET", "/auth/google/callback")).toBe("auth");
  });

  it("completes full Google OAuth 2.0 + PKCE sign-up, creates passwordless user + workspace, and sets HttpOnly session cookie", async () => {
    enableTestGoogleOAuth();
    const email = `google-new-${runId}@example.com`;
    const googleSub = `google-sub-new-${runId}`;
    createdEmails.push(email);

    const agent = request.agent(app.getHttpServer());
    const startRes = await agent
      .get("/auth/google/start")
      .query({
        mode: "register",
        workspaceName: "Google Launchpad",
        redirectTo: "http://127.0.0.1:3000/",
      })
      .expect(302);

    const authUrl = new URL(startRes.headers.location as string);
    expect(authUrl.origin + authUrl.pathname).toBe(
      "https://accounts.google.com/o/oauth2/v2/auth",
    );
    expect(authUrl.searchParams.get("client_id")).toBe(
      process.env.GOOGLE_CLIENT_ID,
    );
    expect(authUrl.searchParams.get("redirect_uri")).toBe(
      process.env.GOOGLE_CALLBACK_URL,
    );
    expect(authUrl.searchParams.get("response_type")).toBe("code");
    expect(authUrl.searchParams.get("code_challenge_method")).toBe("S256");

    const state = authUrl.searchParams.get("state")!;
    const nonce = authUrl.searchParams.get("nonce")!;
    const codeChallenge = authUrl.searchParams.get("code_challenge")!;
    expect(state.length).toBeGreaterThan(20);
    expect(nonce.length).toBeGreaterThan(20);

    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "https://oauth2.googleapis.com/token") {
        const params = new URLSearchParams(String(init?.body ?? ""));
        expect(params.get("code")).toBe("auth-code-123");
        expect(params.get("client_id")).toBe(process.env.GOOGLE_CLIENT_ID);
        expect(params.get("client_secret")).toBe(
          process.env.GOOGLE_CLIENT_SECRET,
        );
        expect(params.get("redirect_uri")).toBe(process.env.GOOGLE_CALLBACK_URL);
        const verifier = params.get("code_verifier") ?? "";
        expect(computePkceChallenge(verifier)).toBe(codeChallenge);

        return new Response(
          JSON.stringify({
            access_token: "google-access-token",
            id_token: makeFakeJwt({
              iss: "https://accounts.google.com",
              aud: process.env.GOOGLE_CLIENT_ID,
              exp: Math.floor(Date.now() / 1000) + 3600,
              nonce,
              sub: googleSub,
              email,
              email_verified: true,
              name: "Grace Google",
            }),
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const callbackRes = await agent
      .get("/auth/google/callback")
      .query({ code: "auth-code-123", state })
      .expect(302);

    expect(callbackRes.headers.location).toBe("http://127.0.0.1:3000/");

    const meRes = await agent.get("/auth/me").expect(200);
    expect(meRes.body.user).toMatchObject({
      email,
      name: "Grace Google",
    });
    expect(meRes.body.workspaces).toHaveLength(1);
    expect(meRes.body.workspaces[0]).toMatchObject({
      name: "Google Launchpad",
      role: "owner",
    });

    // Verify stored user is passwordless and has immutable googleId
    const dbUser = await prisma.user.findUnique({ where: { email } });
    expect(dbUser?.googleId).toBe(googleSub);
    expect(dbUser?.passwordHash).toBeNull();

    // Password login for a passwordless Google user cleanly fails with 401
    await request(app.getHttpServer())
      .post("/auth/login")
      .send({ email, password: "any-password-123" })
      .expect(401);

    // Returning Google sign-in reuses existing account without creating duplicate workspaces
    const secondAgent = request.agent(app.getHttpServer());
    const start2 = await secondAgent
      .get("/auth/google/start")
      .query({ mode: "login" })
      .expect(302);
    const authUrl2 = new URL(start2.headers.location as string);
    const state2 = authUrl2.searchParams.get("state")!;
    const nonce2 = authUrl2.searchParams.get("nonce")!;

    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            id_token: makeFakeJwt({
              iss: "https://accounts.google.com",
              aud: process.env.GOOGLE_CLIENT_ID,
              exp: Math.floor(Date.now() / 1000) + 3600,
              nonce: nonce2,
              sub: googleSub,
              email,
              email_verified: true,
              name: "Grace Google",
            }),
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );

    await secondAgent
      .get("/auth/google/callback")
      .query({ code: "auth-code-456", state: state2 })
      .expect(302);
    const me2 = await secondAgent.get("/auth/me").expect(200);
    expect(me2.body.user.id).toBe(meRes.body.user.id);
    expect(me2.body.workspaces).toHaveLength(1);
  });

  it("links an existing email/password account on verified Google sign-in and blocks conflicting Google IDs or unverified emails", async () => {
    enableTestGoogleOAuth();
    const email = `google-link-${runId}@example.com`;
    createdEmails.push(email);

    // Register normal email/password account first
    const pwdAgent = request.agent(app.getHttpServer());
    const reg = await pwdAgent
      .post("/auth/register")
      .send({
        email,
        name: "Existing Owner",
        password: "strong-password-123",
        workspaceName: "Original Workspace",
      })
      .expect(201);
    const existingUserId = reg.body.user.id as string;

    // 1. Unverified Google email must be rejected without linking
    const unverifiedAgent = request.agent(app.getHttpServer());
    const startUnverified = await unverifiedAgent
      .get("/auth/google/start")
      .query({ mode: "register" })
      .expect(302);
    const urlUnverified = new URL(startUnverified.headers.location as string);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            id_token: makeFakeJwt({
              iss: "https://accounts.google.com",
              aud: process.env.GOOGLE_CLIENT_ID,
              exp: Math.floor(Date.now() / 1000) + 3600,
              nonce: urlUnverified.searchParams.get("nonce")!,
              sub: `unverified-sub-${runId}`,
              email,
              email_verified: false,
              name: "Unverified",
            }),
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );
    const unverifiedCb = await unverifiedAgent
      .get("/auth/google/callback")
      .query({
        code: "code-unverified",
        state: urlUnverified.searchParams.get("state")!,
      })
      .expect(302);
    const unverifiedRedirect = new URL(unverifiedCb.headers.location as string);
    expect(unverifiedRedirect.searchParams.get("authError")).toMatch(/verified/i);
    await unverifiedAgent.get("/auth/me").expect(401);

    // 2. Verified Google sign-in links onto existing account cleanly
    const linkedSub = `linked-sub-${runId}`;
    const linkAgent = request.agent(app.getHttpServer());
    const startLink = await linkAgent
      .get("/auth/google/start")
      .query({ mode: "register" })
      .expect(302);
    const urlLink = new URL(startLink.headers.location as string);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            id_token: makeFakeJwt({
              iss: "https://accounts.google.com",
              aud: process.env.GOOGLE_CLIENT_ID,
              exp: Math.floor(Date.now() / 1000) + 3600,
              nonce: urlLink.searchParams.get("nonce")!,
              sub: linkedSub,
              email,
              email_verified: true,
              name: "Existing Owner",
            }),
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );
    await linkAgent
      .get("/auth/google/callback")
      .query({ code: "code-link", state: urlLink.searchParams.get("state")! })
      .expect(302);

    const linkedMe = await linkAgent.get("/auth/me").expect(200);
    expect(linkedMe.body.user.id).toBe(existingUserId);
    expect(linkedMe.body.workspaces[0].name).toBe("Original Workspace");

    // 3. Different Google sub claiming the same email is rejected
    const conflictAgent = request.agent(app.getHttpServer());
    const startConflict = await conflictAgent
      .get("/auth/google/start")
      .query({ mode: "register" })
      .expect(302);
    const urlConflict = new URL(startConflict.headers.location as string);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            id_token: makeFakeJwt({
              iss: "https://accounts.google.com",
              aud: process.env.GOOGLE_CLIENT_ID,
              exp: Math.floor(Date.now() / 1000) + 3600,
              nonce: urlConflict.searchParams.get("nonce")!,
              sub: `other-sub-${runId}`,
              email,
              email_verified: true,
              name: "Impostor",
            }),
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );
    const conflictCb = await conflictAgent
      .get("/auth/google/callback")
      .query({
        code: "code-conflict",
        state: urlConflict.searchParams.get("state")!,
      })
      .expect(302);
    const conflictRedirect = new URL(conflictCb.headers.location as string);
    expect(conflictRedirect.searchParams.get("authError")).toMatch(
      /another Google account/i,
    );
    await conflictAgent.get("/auth/me").expect(401);
  });

  it("defends against state tampering, user cancellation, and open redirects", async () => {
    enableTestGoogleOAuth();

    // 1. Open redirect attempt is ignored and falls back to APP_URL
    const agent = request.agent(app.getHttpServer());
    const start = await agent
      .get("/auth/google/start")
      .query({
        mode: "register",
        redirectTo: "https://evil.example/phish",
      })
      .expect(302);
    const authUrl = new URL(start.headers.location as string);
    const state = authUrl.searchParams.get("state")!;

    // Cancel callback -> redirected safely to APP_URL, NOT evil.example
    const cancelCb = await agent
      .get("/auth/google/callback")
      .query({ error: "access_denied", state })
      .expect(302);
    const cancelRedirect = new URL(cancelCb.headers.location as string);
    expect(cancelRedirect.origin).toBe("http://127.0.0.1:3000");
    expect(cancelRedirect.searchParams.get("authError")).toBe(
      "Google sign-in was cancelled.",
    );
    expect(cancelRedirect.searchParams.get("authMode")).toBe("register");

    // 2. State mismatch on callback -> rejected cleanly with no session cookie
    const agent2 = request.agent(app.getHttpServer());
    await agent2
      .get("/auth/google/start")
      .query({ mode: "register" })
      .expect(302);
    const badStateCb = await agent2
      .get("/auth/google/callback")
      .query({ code: "some-code", state: "tampered-state" })
      .expect(302);
    const badStateRedirect = new URL(badStateCb.headers.location as string);
    expect(badStateRedirect.searchParams.get("authError")).toMatch(
      /state verification failed/i,
    );
    await agent2.get("/auth/me").expect(401);
  });
});
