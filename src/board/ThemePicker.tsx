"use client";

import { useSyncExternalStore } from "react";

const key = "agentlane.theme";

function apply(value: string | null) {
  const root = document.documentElement;
  if (value === "light" || value === "dark") root.dataset.theme = value;
  else delete root.dataset.theme;
}

function subscribe(notify: () => void) {
  function sync(event: StorageEvent) {
    if (event.key !== key && event.key !== null) return;
    apply(event.newValue);
    notify();
  }
  window.addEventListener("storage", sync);
  window.addEventListener("appearancechange", notify);
  return () => {
    window.removeEventListener("storage", sync);
    window.removeEventListener("appearancechange", notify);
  };
}

function choose(value: string) {
  apply(value);
  window.dispatchEvent(new Event("appearancechange"));
  try {
    if (value === "system") localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Keep the current page usable when browser storage is unavailable.
  }
}

export function ThemePicker({ compact = false }: { compact?: boolean }) {
  const theme = useSyncExternalStore(
    subscribe,
    () => document.documentElement.dataset.theme ?? "system",
    () => "system",
  );

  return (
    <label className="flex flex-wrap items-center justify-between gap-1.5 text-sm font-semibold text-ink">
      <span className={compact ? "sr-only" : undefined}>Appearance</span>
      {compact && (
        <svg
          aria-hidden="true"
          width="16"
          height="16"
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
        >
          <circle cx="10" cy="10" r="8" />
          <path d="M10 2a8 8 0 0 0 0 16Z" fill="currentColor" />
        </svg>
      )}
      <select
        className="mt-0 min-h-9 w-auto cursor-pointer rounded-md border-line bg-paper px-2 py-1 text-sm pointer-coarse:min-h-11"
        title="Appearance"
        value={theme}
        onChange={(event) => choose(event.target.value)}
      >
        <option value="light">Light</option>
        <option value="dark">Dark</option>
        <option value="system">System</option>
      </select>
    </label>
  );
}
