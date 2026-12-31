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
      setError(
        err instanceof Error ? err.message : "Authentication failed.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="auth-shell">
      <section className="auth-card" aria-labelledby="auth-heading">
        <div className="auth-header">
          <span className="brand">Folio</span>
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
          className="auth-tabs"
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
        <form onSubmit={submit}>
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
        <div className="auth-guide-bar">
          <p className="summary">
            New to Folio? Read the walkthrough before signing in.
          </p>
          <div className="auth-guide-actions">
            <button
              type="button"
              className="secondary"
              onClick={() => setShowGuide(true)}
            >
              How to use Folio
            </button>
            <Link href="/guide" className="guide-inline-link">
              Open full guide page
            </Link>
          </div>
        </div>
      </section>
      {showGuide && (
        <Dialog
          wide
          title="How to use Folio — step-by-step guide"
          close={() => setShowGuide(false)}
        >
          <HowToGuide compact />
        </Dialog>
      )}
    </main>
  );
}
