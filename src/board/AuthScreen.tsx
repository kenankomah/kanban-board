"use client";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { Dialog } from "./Dialog";
import { HowToGuide } from "./HowToGuide";
import { useWorkspaceActions } from "./WorkspaceProvider";

export function AuthScreen() {
  const store = useWorkspaceActions();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [workspaceName, setWorkspaceName] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [showGuide, setShowGuide] = useState(false);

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

  return (
    <main className="grid min-h-0 flex-1 place-items-center overflow-y-auto px-5 py-8">
      <section className="auth-card" aria-labelledby="auth-heading">
        <div className="flex flex-col gap-1.5">
          <span className="brand">AgentLane</span>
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
        <div className="mt-1 flex flex-col gap-2.5 border-0 border-t border-solid border-line pt-3.5">
          <p className="summary">
            New to AgentLane? Read the walkthrough before signing in.
          </p>
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <button
              type="button"
              className="secondary min-h-9.5 px-3.5 py-2 text-[14px]"
              onClick={() => setShowGuide(true)}
            >
              How to use AgentLane
            </button>
            <Link
              href="/guide"
              className="text-[0.9rem] font-semibold text-accent underline underline-offset-[3px]"
            >
              Open full guide page
            </Link>
          </div>
        </div>
      </section>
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
