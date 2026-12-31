import crypto from "node:crypto";
import {
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import type { Request, Response } from "express";
import { isAllowedOrigin } from "../realtime/cors.util";
import { generateOpaqueToken } from "./crypto.util";
import { readCookie } from "./session-auth.guard";

export const GOOGLE_OAUTH_COOKIE_NAME = "kanban_google_oauth";
const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo";
const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
const ALLOWED_GOOGLE_ISSUERS = new Set([
  "https://accounts.google.com",
  "accounts.google.com",
]);

export interface GoogleVerifiedProfile {
  googleId: string;
  email: string;
  emailVerified: boolean;
  name: string;
}

export interface GoogleOAuthStatePayload {
  state: string;
  nonce: string;
  codeVerifier: string;
  mode: "login" | "register";
  workspaceName?: string;
  redirectTo: string;
  callbackUrl: string;
  exp: number;
}

function constantTimeEqual(a: string, b: string): boolean {
  const hashA = crypto.createHash("sha256").update(a).digest();
  const hashB = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export function computePkceChallenge(codeVerifier: string): string {
  return crypto.createHash("sha256").update(codeVerifier).digest("base64url");
}

function decodeJwtPayload(jwt: string): Record<string, unknown> {
  const parts = jwt.split(".");
  if (parts.length !== 3 || !parts[1]) {
    throw new UnauthorizedException("Invalid Google ID token format.");
  }
  try {
    const raw = Buffer.from(parts[1], "base64url").toString("utf8");
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("Non-object payload");
    }
    return parsed as Record<string, unknown>;
  } catch {
    throw new UnauthorizedException("Could not decode Google ID token.");
  }
}

@Injectable()
export class GoogleOAuthService {
  getConfig(): { clientId: string; clientSecret: string } | null {
    const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
    if (!clientId || !clientSecret) return null;
    return { clientId, clientSecret };
  }

  isConfigured(): boolean {
    return this.getConfig() !== null;
  }

  defaultAppRedirectUrl(): string {
    const configuredAppUrl = process.env.APP_URL?.trim();
    if (configuredAppUrl) {
      try {
        const parsed = new URL(configuredAppUrl);
        if (parsed.protocol === "http:" || parsed.protocol === "https:") {
          return `${parsed.origin}${parsed.pathname}`;
        }
      } catch {
        // fall through to CORS_ORIGIN default
      }
    }
    const firstCors = (process.env.CORS_ORIGIN ?? "")
      .split(",")
      .map((s) => s.trim())
      .find(Boolean);
    return firstCors ? `${firstCors.replace(/\/+$/, "")}/` : "http://127.0.0.1:3000/";
  }

  resolveSafeRedirectUrl(requested: string | undefined): string {
    const fallback = this.defaultAppRedirectUrl();
    if (!requested?.trim()) return fallback;
    try {
      const parsed = new URL(requested.trim());
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        return fallback;
      }
      if (!isAllowedOrigin(parsed.origin)) {
        return fallback;
      }
      return `${parsed.origin}${parsed.pathname}`;
    } catch {
      return fallback;
    }
  }

  resolveCallbackUrl(req: Request): string {
    const configured = process.env.GOOGLE_CALLBACK_URL?.trim();
    if (configured) return configured;
    const forwardedProto = req.headers["x-forwarded-proto"];
    const proto =
      typeof forwardedProto === "string" && forwardedProto.trim()
        ? forwardedProto.split(",")[0].trim()
        : req.protocol || "http";
    const forwardedHost = req.headers["x-forwarded-host"];
    const host =
      typeof forwardedHost === "string" && forwardedHost.trim()
        ? forwardedHost.split(",")[0].trim()
        : req.get("host") || "127.0.0.1:4000";
    return `${proto}://${host}/auth/google/callback`;
  }

  signStateCookie(payload: GoogleOAuthStatePayload, secret: string): string {
    const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString(
      "base64url",
    );
    const sig = crypto
      .createHmac("sha256", secret)
      .update(encoded)
      .digest("base64url");
    return `${encoded}.${sig}`;
  }

  verifyStateCookie(
    rawCookie: string | null,
    secret: string,
  ): GoogleOAuthStatePayload | null {
    if (!rawCookie) return null;
    const dot = rawCookie.lastIndexOf(".");
    if (dot <= 0 || dot >= rawCookie.length - 1) return null;
    const encoded = rawCookie.slice(0, dot);
    const sig = rawCookie.slice(dot + 1);
    const expectedSig = crypto
      .createHmac("sha256", secret)
      .update(encoded)
      .digest("base64url");
    if (!constantTimeEqual(sig, expectedSig)) return null;

    try {
      const parsed = JSON.parse(
        Buffer.from(encoded, "base64url").toString("utf8"),
      ) as Partial<GoogleOAuthStatePayload>;
      if (
        typeof parsed.state !== "string" ||
        typeof parsed.nonce !== "string" ||
        typeof parsed.codeVerifier !== "string" ||
        typeof parsed.redirectTo !== "string" ||
        typeof parsed.callbackUrl !== "string" ||
        typeof parsed.exp !== "number" ||
        parsed.exp <= Date.now()
      ) {
        return null;
      }
      return {
        state: parsed.state,
        nonce: parsed.nonce,
        codeVerifier: parsed.codeVerifier,
        mode: parsed.mode === "login" ? "login" : "register",
        ...(typeof parsed.workspaceName === "string" && parsed.workspaceName.trim()
          ? { workspaceName: parsed.workspaceName.trim().slice(0, 120) }
          : {}),
        redirectTo: this.resolveSafeRedirectUrl(parsed.redirectTo),
        callbackUrl: parsed.callbackUrl,
        exp: parsed.exp,
      };
    } catch {
      return null;
    }
  }

  clearStateCookie(res: Response): void {
    const secure = process.env.SESSION_COOKIE_SECURE === "true";
    res.clearCookie(GOOGLE_OAUTH_COOKIE_NAME, {
      httpOnly: true,
      sameSite: "lax",
      secure,
      path: "/auth/google",
    });
  }

  buildErrorRedirectUrl(
    redirectTo: string,
    message: string,
    mode?: "login" | "register",
  ): string {
    const target = new URL(this.resolveSafeRedirectUrl(redirectTo));
    target.searchParams.set("authError", message);
    if (mode === "register") {
      target.searchParams.set("authMode", "register");
    }
    return target.toString();
  }

  createAuthorizationRedirect(params: {
    req: Request;
    res: Response;
    mode?: string;
    workspaceName?: string;
    redirectTo?: string;
  }): string {
    const config = this.getConfig();
    if (!config) {
      throw new ServiceUnavailableException(
        "Google authentication is not configured on this server. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in api/.env.",
      );
    }

    const mode: "login" | "register" =
      params.mode === "login" ? "login" : "register";
    const safeRedirectTo = this.resolveSafeRedirectUrl(params.redirectTo);
    const callbackUrl = this.resolveCallbackUrl(params.req);
    const state = generateOpaqueToken(32);
    const nonce = generateOpaqueToken(32);
    const codeVerifier = generateOpaqueToken(48);
    const codeChallenge = computePkceChallenge(codeVerifier);
    const trimmedWorkspace = params.workspaceName?.trim().slice(0, 120);

    const payload: GoogleOAuthStatePayload = {
      state,
      nonce,
      codeVerifier,
      mode,
      ...(trimmedWorkspace ? { workspaceName: trimmedWorkspace } : {}),
      redirectTo: safeRedirectTo,
      callbackUrl,
      exp: Date.now() + OAUTH_STATE_TTL_MS,
    };

    const secure = process.env.SESSION_COOKIE_SECURE === "true";
    const signed = this.signStateCookie(payload, config.clientSecret);
    params.res.cookie(GOOGLE_OAUTH_COOKIE_NAME, signed, {
      httpOnly: true,
      sameSite: "lax",
      secure,
      path: "/auth/google",
      maxAge: OAUTH_STATE_TTL_MS,
    });

    const authUrl = new URL(GOOGLE_AUTH_URL);
    authUrl.searchParams.set("client_id", config.clientId);
    authUrl.searchParams.set("redirect_uri", callbackUrl);
    authUrl.searchParams.set("response_type", "code");
    authUrl.searchParams.set("scope", "openid email profile");
    authUrl.searchParams.set("state", state);
    authUrl.searchParams.set("nonce", nonce);
    authUrl.searchParams.set("code_challenge", codeChallenge);
    authUrl.searchParams.set("code_challenge_method", "S256");
    authUrl.searchParams.set("prompt", "select_account");
    return authUrl.toString();
  }

  readAndValidateCallbackState(
    req: Request,
    res: Response,
    returnedState: string | undefined,
  ):
    | { ok: true; statePayload: GoogleOAuthStatePayload }
    | { ok: false; errorRedirectUrl: string } {
    const config = this.getConfig();
    this.clearStateCookie(res);

    if (!config) {
      return {
        ok: false,
        errorRedirectUrl: this.buildErrorRedirectUrl(
          this.defaultAppRedirectUrl(),
          "Google authentication is not configured on this server.",
        ),
      };
    }

    const rawCookie = readCookie(req.headers.cookie, GOOGLE_OAUTH_COOKIE_NAME);
    const statePayload = this.verifyStateCookie(rawCookie, config.clientSecret);
    if (!statePayload) {
      return {
        ok: false,
        errorRedirectUrl: this.buildErrorRedirectUrl(
          this.defaultAppRedirectUrl(),
          "Google sign-in session expired or was invalid. Please try again.",
        ),
      };
    }

    if (
      !returnedState ||
      !constantTimeEqual(returnedState, statePayload.state)
    ) {
      return {
        ok: false,
        errorRedirectUrl: this.buildErrorRedirectUrl(
          statePayload.redirectTo,
          "Google sign-in state verification failed. Please try again.",
          statePayload.mode,
        ),
      };
    }

    return { ok: true, statePayload };
  }

  async exchangeCodeForProfile(params: {
    code: string;
    codeVerifier: string;
    redirectUri: string;
    expectedNonce: string;
  }): Promise<GoogleVerifiedProfile> {
    const config = this.getConfig();
    if (!config) {
      throw new ServiceUnavailableException(
        "Google authentication is not configured on this server.",
      );
    }

    const body = new URLSearchParams({
      grant_type: "authorization_code",
      code: params.code,
      client_id: config.clientId,
      client_secret: config.clientSecret,
      redirect_uri: params.redirectUri,
      code_verifier: params.codeVerifier,
    });

    const tokenRes = await fetch(GOOGLE_TOKEN_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body: body.toString(),
      signal: AbortSignal.timeout(15_000),
    });

    if (!tokenRes.ok) {
      throw new UnauthorizedException(
        "Failed to exchange Google authorization code.",
      );
    }

    const tokenPayload = (await tokenRes.json()) as {
      access_token?: unknown;
      id_token?: unknown;
    };

    if (typeof tokenPayload.id_token !== "string" || !tokenPayload.id_token) {
      throw new UnauthorizedException(
        "Google token response did not include an ID token.",
      );
    }

    const claims = decodeJwtPayload(tokenPayload.id_token);
    const iss = typeof claims.iss === "string" ? claims.iss : "";
    const aud = claims.aud;
    const exp = typeof claims.exp === "number" ? claims.exp : 0;
    const nonce = typeof claims.nonce === "string" ? claims.nonce : "";
    const sub = typeof claims.sub === "string" ? claims.sub.trim() : "";

    if (!ALLOWED_GOOGLE_ISSUERS.has(iss)) {
      throw new UnauthorizedException("Invalid Google ID token issuer.");
    }
    const audMatches =
      aud === config.clientId ||
      (Array.isArray(aud) && aud.includes(config.clientId));
    if (!audMatches) {
      throw new UnauthorizedException("Google ID token audience mismatch.");
    }
    if (exp * 1000 <= Date.now()) {
      throw new UnauthorizedException("Google ID token has expired.");
    }
    if (!nonce || !constantTimeEqual(nonce, params.expectedNonce)) {
      throw new UnauthorizedException("Google ID token nonce mismatch.");
    }
    if (!sub) {
      throw new UnauthorizedException("Google ID token is missing subject ID.");
    }

    let email = typeof claims.email === "string" ? claims.email.trim() : "";
    let emailVerified = claims.email_verified === true;
    let name = typeof claims.name === "string" ? claims.name.trim() : "";

    if (
      (!email || !name) &&
      typeof tokenPayload.access_token === "string" &&
      tokenPayload.access_token
    ) {
      const userInfoRes = await fetch(GOOGLE_USERINFO_URL, {
        headers: {
          Authorization: `Bearer ${tokenPayload.access_token}`,
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(10_000),
      });
      if (userInfoRes.ok) {
        const info = (await userInfoRes.json()) as {
          sub?: unknown;
          email?: unknown;
          email_verified?: unknown;
          name?: unknown;
        };
        if (typeof info.sub === "string" && info.sub.trim() !== sub) {
          throw new UnauthorizedException("Google user profile mismatch.");
        }
        if (!email && typeof info.email === "string") {
          email = info.email.trim();
        }
        if (!emailVerified && info.email_verified === true) {
          emailVerified = true;
        }
        if (!name && typeof info.name === "string") {
          name = info.name.trim();
        }
      }
    }

    if (!email) {
      throw new UnauthorizedException(
        "Google account did not provide an email address.",
      );
    }
    if (!emailVerified) {
      throw new UnauthorizedException(
        "Your Google email address must be verified before signing up.",
      );
    }

    return {
      googleId: sub,
      email,
      emailVerified: true,
      name: name || email.split("@")[0] || "Google User",
    };
  }
}
