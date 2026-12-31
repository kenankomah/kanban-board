import type { NextFunction, Request, Response } from "express";

export type RateLimitBucket = "auth" | "ai" | "webhook" | "general";

export interface RateLimitOptions {
  windowMs?: number;
  generalMax?: number;
  authMax?: number;
  aiMax?: number;
  webhookMax?: number;
  disabled?: boolean;
}

interface BucketEntry {
  timestamps: number[];
}

function positiveIntEnv(name: string, fallback: number): number {
  const raw = Number(process.env[name]);
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : fallback;
}

export function classifyRateLimitBucket(
  method: string,
  path: string,
): RateLimitBucket | null {
  if (method === "OPTIONS" || path === "/health") return null;
  if (
    path.startsWith("/auth/login") ||
    path.startsWith("/auth/register") ||
    path.startsWith("/auth/google")
  ) {
    return "auth";
  }
  if (path.startsWith("/webhooks/github")) {
    return "webhook";
  }
  if (
    path.startsWith("/ai/") ||
    path.endsWith("/refine") ||
    path.endsWith("/ask") ||
    path.includes("/sprint-proposals") ||
    path.endsWith("/summaries/generate")
  ) {
    return "ai";
  }
  return "general";
}

/**
 * Sliding-window in-memory rate limiter with route-bucketed limits and
 * standard X-RateLimit-* / Retry-After headers.
 */
export function createRateLimitMiddleware(options: RateLimitOptions = {}) {
  const store = new Map<string, BucketEntry>();

  const middleware = (req: Request, res: Response, next: NextFunction) => {
    const isDisabled =
      options.disabled ?? process.env.API_RATE_LIMIT_DISABLED === "true";
    if (isDisabled) {
      next();
      return;
    }

    const bucket = classifyRateLimitBucket(req.method, req.path);
    if (!bucket) {
      next();
      return;
    }

    const windowMs =
      options.windowMs ??
      positiveIntEnv("API_RATE_LIMIT_WINDOW_MS", 60_000);

    const limit =
      bucket === "auth"
        ? (options.authMax ??
          positiveIntEnv("API_AUTH_RATE_LIMIT_MAX_REQUESTS", 30))
        : bucket === "ai"
          ? (options.aiMax ??
            positiveIntEnv("API_AI_RATE_LIMIT_MAX_REQUESTS", 40))
          : bucket === "webhook"
            ? (options.webhookMax ??
              positiveIntEnv("API_WEBHOOK_RATE_LIMIT_MAX_REQUESTS", 120))
            : (options.generalMax ??
              positiveIntEnv("API_RATE_LIMIT_MAX_REQUESTS", 600));

    const forwarded = req.headers["x-forwarded-for"];
    const clientIp =
      typeof forwarded === "string" && forwarded.trim()
        ? forwarded.split(",")[0].trim()
        : (req.ip ?? req.socket?.remoteAddress ?? "unknown");

    const key = `${bucket}:${clientIp}`;
    const now = Date.now();
    const cutoff = now - windowMs;

    const existing = store.get(key);
    const timestamps = existing
      ? existing.timestamps.filter((ts) => ts > cutoff)
      : [];

    const resetEpochSeconds = Math.ceil((now + windowMs) / 1000);

    if (timestamps.length >= limit) {
      const oldest = timestamps[0] ?? now;
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((oldest + windowMs - now) / 1000),
      );
      res.setHeader("X-RateLimit-Limit", String(limit));
      res.setHeader("X-RateLimit-Remaining", "0");
      res.setHeader("X-RateLimit-Reset", String(resetEpochSeconds));
      res.setHeader("Retry-After", String(retryAfterSeconds));
      res.status(429).json({
        statusCode: 429,
        error: "Too Many Requests",
        bucket,
        retryAfterSeconds,
        message: `Rate limit exceeded for ${bucket} requests (${limit} per ${Math.round(windowMs / 1000)}s). Retry after ${retryAfterSeconds}s.`,
      });
      return;
    }

    timestamps.push(now);
    store.set(key, { timestamps });

    // Periodic lazy prune so long-running processes stay bounded in memory
    if (store.size > 5_000) {
      for (const [entryKey, entry] of store.entries()) {
        if (
          entry.timestamps.length === 0 ||
          entry.timestamps[entry.timestamps.length - 1] <= cutoff
        ) {
          store.delete(entryKey);
        }
      }
    }

    res.setHeader("X-RateLimit-Limit", String(limit));
    res.setHeader(
      "X-RateLimit-Remaining",
      String(Math.max(0, limit - timestamps.length)),
    );
    res.setHeader("X-RateLimit-Reset", String(resetEpochSeconds));
    next();
  };

  return Object.assign(middleware, {
    reset: () => store.clear(),
  });
}
