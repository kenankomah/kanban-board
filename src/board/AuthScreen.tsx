"use client";
import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import type { AuthProvidersResponse } from "../../shared/contracts";
import { Dialog } from "./Dialog";
import { HowToGuide } from "./HowToGuide";
import { ProductTour } from "./ProductTour";
import { ThemeButton } from "./ThemePicker";
import { useWorkspaceActions } from "./WorkspaceProvider";

function GoogleLogo() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 18 18"
      aria-hidden="true"
      className="shrink-0"
    >
      <path
        fill="#4285F4"
        d="M17.64 9.205c0-.639-.057-1.252-.164-1.841H9v3.481h4.844a4.14 4.14 0 0 1-1.796 2.716v2.259h2.908c1.702-1.567 2.684-3.875 2.684-6.615Z"
      />
      <path
        fill="#34A853"
        d="M9 18c2.43 0 4.467-.806 5.956-2.18l-2.908-2.259c-.806.54-1.837.86-3.048.86-2.344 0-4.328-1.584-5.036-3.711H.957v2.332A8.997 8.997 0 0 0 9 18Z"
      />
      <path
        fill="#FBBC05"
        d="M3.964 10.71A5.41 5.41 0 0 1 3.682 9c0-.593.102-1.17.282-1.71V4.958H.957A8.996 8.996 0 0 0 0 9c0 1.452.348 2.827.957 4.042l3.007-2.332Z"
      />
      <path
        fill="#EA4335"
        d="M9 3.58c1.321 0 2.508.454 3.44 1.345l2.582-2.58C13.463.891 11.426 0 9 0A8.997 8.997 0 0 0 .957 4.958L3.964 7.29C4.672 5.163 6.656 3.58 9 3.58Z"
      />
    </svg>
  );
}

function readInitialAuthParams(): {
  mode: "login" | "register";
  error: string;
} {
  if (typeof window === "undefined") {
    return { mode: "login", error: "" };
  }
  const params = new URLSearchParams(window.location.search);
  return {
    mode: params.get("authMode") === "register" ? "register" : "login",
    error: params.get("authError") ?? "",
  };
}

export function AuthScreen() {
  const store = useWorkspaceActions();
  const [initialParams] = useState(readInitialAuthParams);
  const [mode, setMode] = useState<"login" | "register">(initialParams.mode);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [workspaceName, setWorkspaceName] = useState("");
  const [error, setError] = useState(initialParams.error);
  const [submitting, setSubmitting] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const [googleProvider, setGoogleProvider] = useState<
    AuthProvidersResponse["google"] | null
  >(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.has("authError") || params.has("authMode")) {
      params.delete("authError");
      params.delete("authMode");
      const nextSearch = params.toString();
      const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ""}${window.location.hash}`;
      window.history.replaceState({}, "", nextUrl);
    }
  }, []);

  useEffect(() => {
    const apiClient = store.apiClient;
    if (!apiClient) return;
    let active = true;
    apiClient
      .getAuthProviders()
      .then((res) => {
        if (active) setGoogleProvider(res.google);
      })
      .catch(() => {
        if (active) {
          setGoogleProvider({
            enabled: false,
            startPath: "/auth/google/start",
          });
        }
      });
    return () => {
      active = false;
    };
  }, [store.apiClient]);

  function startGoogleAuth() {
    setError("");
    const apiClient = store.apiClient;
    if (!apiClient) return;
    if (!googleProvider?.enabled) {
      setError(
        `Google ${mode === "register" ? "sign-up" : "sign-in"} is not configured yet. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in api/.env (redirect URI: ${apiClient.getBaseUrl()}/auth/google/callback) and restart the API.`,
      );
      return;
    }
    setSubmitting(true);
    const redirectTo = `${window.location.origin}/`;
    const url = apiClient.buildGoogleAuthStartUrl({
      mode,
      workspaceName: mode === "register" ? workspaceName : undefined,
      redirectTo,
      startPath: googleProvider.startPath,
    });
    window.location.assign(url);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      if (mode === "login") {
        await store.login?.({ email, password });
      } else {
        await store.register?.({
          email,
          name,
          password,
          workspaceName: workspaceName.trim() || undefined,
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed.");
    } finally {
      setSubmitting(false);
    }
  }

  const showGoogleOption =
    mode === "register" || Boolean(googleProvider?.enabled);

  return (
    <main className="overflow-y-auto">
      <div className="auth-landscape">
        <svg
          className="auth-birds"
          viewBox="0 0 80 46"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          aria-hidden="true"
        >
          <path d="M1 25q9-5 16 3 5-10 16-10M47 9q7-4 12 1 5-8 13-7M55 39q6-3 11 1 5-8 11-8" />
        </svg>
        <div className="flex flex-wrap items-center justify-between gap-3 py-3 min-[810px]:py-4">
          <span className="brand">AgentLane</span>
          <button
            type="button"
            className="ml-auto text-sm text-accent underline underline-offset-4 max-sm:order-last max-sm:basis-full max-sm:text-left"
            onClick={() => setShowGuide(true)}
          >
            How to use AgentLane
          </button>
          <ThemeButton />
        </div>
        <div className="auth-layout">
          <ProductTour suspended={showGuide} />
          <section className="auth-card" aria-labelledby="auth-heading">
            <div className="flex flex-col gap-1.5">
              <h1 id="auth-heading">
                {mode === "login"
                  ? "Sign in to your workspace"
                  : "Create an account"}
              </h1>
              <p className="summary">
                Organize projects, collaborate live, and plan sprints with AI.
              </p>
            </div>
            <div
              className="auth-tabs grid grid-cols-2 gap-1.5 rounded-lg border border-solid border-line bg-paper p-1"
              role="tablist"
              aria-label="Authentication mode"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === "login"}
                className={mode === "login" ? "primary" : "secondary"}
                onClick={() => {
                  setMode("login");
                  setError("");
                }}
              >
                Sign in
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === "register"}
                className={mode === "register" ? "primary" : "secondary"}
                onClick={() => {
                  setMode("register");
                  setError("");
                }}
              >
                Create account
              </button>
            </div>
            {showGoogleOption && (
              <div className="flex flex-col gap-3">
                <button
                  type="button"
                  className="secondary flex w-full items-center justify-center gap-2.5"
                  disabled={submitting}
                  onClick={startGoogleAuth}
                >
                  <GoogleLogo />
                  <span>
                    {mode === "register"
                      ? "Sign up with Google"
                      : "Continue with Google"}
                  </span>
                </button>
                <div
                  className="flex items-center gap-3 text-[0.78rem] font-medium text-muted"
                  aria-hidden="true"
                >
                  <span className="h-px flex-1 bg-line" />
                  <span>or continue with email</span>
                  <span className="h-px flex-1 bg-line" />
                </div>
              </div>
            )}
            <form className="gap-3" onSubmit={submit}>
              {mode === "register" && (
                <label>
                  Full name
                  <input
                    type="text"
                    required
                    autoComplete="name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </label>
              )}
              <label>
                Email
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </label>
              <label>
                Password
                <input
                  type="password"
                  required
                  minLength={mode === "register" ? 8 : 1}
                  autoComplete={
                    mode === "login" ? "current-password" : "new-password"
                  }
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </label>
              {mode === "register" && (
                <label>
                  Workspace name (optional)
                  <input
                    type="text"
                    value={workspaceName}
                    onChange={(e) => setWorkspaceName(e.target.value)}
                    placeholder="e.g. CompanyLens"
                  />
                </label>
              )}
              {error && <p role="alert">{error}</p>}
              <button className="primary" type="submit" disabled={submitting}>
                {submitting
                  ? "Please wait…"
                  : mode === "login"
                    ? "Sign in"
                    : "Create account"}
              </button>
            </form>
            <p className="text-center text-sm text-muted">
              New to AgentLane?{" "}
              <Link
                href="/guide"
                className="font-semibold text-accent underline underline-offset-[3px]"
              >
                Open full guide page <span aria-hidden="true">↗</span>
              </Link>
            </p>
          </section>
        </div>
      </div>
      {showGuide && (
        <Dialog
          wide
          title="How to use AgentLane — step-by-step guide"
          close={() => setShowGuide(false)}
        >
          <HowToGuide compact />
        </Dialog>
      )}
    </main>
  );
}
