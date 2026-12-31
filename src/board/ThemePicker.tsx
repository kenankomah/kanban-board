"use client";

import { useId, useSyncExternalStore } from "react";

function SystemIcon({ size }: { size: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
    >
      <circle cx="10" cy="10" r="8" />
      <path d="M10 2a8 8 0 0 0 0 16Z" fill="currentColor" />
    </svg>
  );
}

const key = "agentlane.theme";
const themes = [
  {
    value: "light",
    label: "Light",
    icon: (
      <ThemeIcon path="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0Z" />
    ),
  },
  {
    value: "dark",
    label: "Dark",
    icon: <ThemeIcon path="M20.8 14A9 9 0 0 1 10 3.2 9 9 0 1 0 20.8 14Z" />,
  },
  {
    value: "system",
    label: "System",
    icon: <SystemIcon size={20} />,
  },
];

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

function useTheme() {
  return useSyncExternalStore(
    subscribe,
    () => document.documentElement.dataset.theme ?? "system",
    () => "system",
  );
}

function ThemeIcon({ path }: { path: string }) {
  return (
    <svg
      aria-hidden="true"
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={path} />
    </svg>
  );
}

export function ThemeButton() {
  const id = useId();
  const theme = useTheme();
  const active = themes.find((option) => option.value === theme)!;
  const label = `Appearance: ${active.label}`;

  return (
    <>
      <button
        type="button"
        popoverTarget={id}
        title={label}
        aria-label={label}
        className="grid size-11 shrink-0 place-items-center rounded-control text-ink hover:bg-sidebar-hover hover:text-accent"
      >
        {active.icon}
      </button>
      <div
        id={id}
        popover="auto"
        role="group"
        aria-label="Appearance"
        className="fixed inset-auto top-15 right-gutter m-0 max-h-[calc(100dvh-5rem)] w-44 overflow-y-auto rounded-panel border border-solid border-line bg-surface p-1.5 text-ink shadow-dialog short:top-12"
      >
        {themes.map(({ value, label, icon }) => (
          <button
            key={value}
            type="button"
            popoverTarget={id}
            popoverTargetAction="hide"
            className="account-action flex items-center gap-3 aria-pressed:bg-selected aria-pressed:text-selected-ink"
            aria-pressed={value === theme}
            onClick={() => choose(value)}
          >
            {icon}
            {label}
            {value === theme && (
              <span aria-hidden="true" className="ml-auto">
                ✓
              </span>
            )}
          </button>
        ))}
      </div>
    </>
  );
}

export function ThemePicker() {
  const theme = useTheme();

  return (
    <label className="flex flex-wrap items-center justify-between gap-1.5 text-sm font-semibold text-ink">
      <span className="sr-only">Appearance</span>
      <SystemIcon size={16} />
      <select
        className="mt-0 min-h-9 w-auto cursor-pointer rounded-md border-line bg-paper px-2 py-1 text-sm pointer-coarse:min-h-11"
        title="Appearance"
        value={theme}
        onChange={(event) => choose(event.target.value)}
      >
        {themes.map(({ value, label }) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
    </label>
  );
}
