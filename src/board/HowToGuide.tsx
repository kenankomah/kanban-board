"use client";
import { useState } from "react";

export interface GuideStep {
  number: number;
  id: string;
  title: string;
  summary: string;
  actions: string[];
  tip?: string;
}

export const GUIDE_STEPS: GuideStep[] = [
  {
    number: 1,
    id: "step-1-access",
    title: "Sign in or create a workspace",
    summary:
      "Start with an account on the collaborative server and organize your team in an isolated workspace.",
    actions: [
      "On the sign-in screen, choose Create account to register with your email, password, and optional workspace name — or click Sign up with Google to create an account and workspace in one step.",
      "Returning users can sign in with email and password, or click Continue with Google when Google OAuth is enabled on the server. Google accounts with a verified email matching an existing account link automatically.",
      "If you are testing the seeded local demo, sign in with alice@folio.local (workspace owner) or bob@folio.local using password demo-password-123.",
    ],
    tip: "Every new workspace starts isolated — members from other workspaces cannot see or guess your board IDs.",
  },
  {
    number: 2,
    id: "step-2-boards",
    title: "Create boards, columns, and tasks",
    summary:
      "Organize projects in the sidebar and build structured cards with keys, subtasks, and acceptance criteria.",
    actions: [
      "Select + New board in the sidebar, name your project, and add starter columns (such as Todo, In Progress, Review, and Done).",
      "Click + beside any column heading to add a task directly into that column, or use + New Column in the header to add a new lane.",
      "Open a task card to toggle subtasks, inspect priority and dependencies, add comments, or click Edit task to update details.",
    ],
    tip: "Click the pencil icon next to any column heading to rename it without losing its workflow category or tasks.",
  },
  {
    number: 3,
    id: "step-3-move-filter",
    title: "Move cards and filter your board",
    summary:
      "Reorder work with mouse, touch, keyboard drag-and-drop, or the task status dropdown, and narrow large boards quickly.",
    actions: [
      "Drag cards across or within columns using mouse or touch.",
      "For keyboard dragging: focus a card, press Space to lift it, use Arrow keys to move across columns or reorder, press Space to drop, or Escape to cancel.",
      "Open Board actions (•••) → Filter & highlight tasks to filter cards by keyword, column, priority, or blocked state.",
    ],
    tip: "Lanes with many cards preview three tasks by default — use Show more / Show fewer or the range picker for 100+ card lanes.",
  },
  {
    number: 4,
    id: "step-4-collaborate",
    title: "Invite teammates and collaborate live",
    summary:
      "Share workspaces with role-based permissions and watch edits sync across browsers in real time.",
    actions: [
      "Select your workspace at the bottom of the sidebar, or its initial in the header, then open Workspace & access to invite teammates using expiring single-use tokens.",
      "Choose a workspace from the same menu to switch. Owners can manage roles and remove members in Workspace & access.",
      "Open Board actions → Board activity to inspect the chronological audit log showing human, coding agent, and system changes.",
    ],
    tip: "Viewers can read boards, activity, and project memory safely without modifying tasks.",
  },
  {
    number: 5,
    id: "step-5-ai-planning",
    title: "Refine tasks with AI or import a Markdown brief",
    summary:
      "Turn rough cards into testable specifications or generate an entire dependency-checked board from a product brief.",
    actions: [
      "Open any task and click Refine with AI (with an optional focus note). Selectively accept or reject the proposed description, subtasks, and acceptance criteria.",
      "Open Board actions → Create board from brief, paste Markdown or upload a .md file, and click Generate draft board.",
      "Review flagged duplicates, inferred items, and dependency validation before clicking Commit board.",
    ],
    tip: "AgentLane checks for circular or missing dependencies automatically whenever you edit or remove draft cards.",
  },
  {
    number: 6,
    id: "step-6-ask-board",
    title: "Build project memory and Ask this board",
    summary:
      "Index specs, ADRs, notes, and runbooks so anyone on the board can ask grounded questions with clickable citations.",
    actions: [
      "Open Board actions → Ask this board and add project documents (choosing Board, Workspace, or Private visibility).",
      "Ask operational questions (like column counts or blocked tasks) for exact SQL answers, or ask conceptual 'why' questions for hybrid vector + keyword retrieval.",
      "Click any cited task or document pill to jump straight to the source.",
    ],
    tip: "If supporting evidence is missing from your board and documents, Ask this board abstains instead of guessing.",
  },
  {
    number: 7,
    id: "step-7-sprint-planner",
    title: "Preview AI sprint plans and generate summaries",
    summary:
      "Test proposed sprint changes directly on the board with dashed preview cards and generate SQL-verified digests.",
    actions: [
      "Click Plan in the header (or Board actions → Sprint planner & summaries), enter a sprint goal, and click Generate sprint plan.",
      "Click Preview on board to inspect dashed-outline proposed cards in place; reject individual items directly on the board or inside Review diff, then click Apply approved.",
      "Switch to the Summaries tab to generate deterministic 24-hour stand-ups or 7-day weekly digests with workflow state durations and task links.",
    ],
    tip: "Applying a sprint proposal checks the current board revision atomically so concurrent teammate edits are never overwritten.",
  },
  {
    number: 8,
    id: "step-8-github",
    title: "Link a GitHub repository and PR webhooks",
    summary:
      "Automatically attach PRs, commits, CI checks, and async diff summaries to tasks by mentioning task keys like PL-1.",
    actions: [
      "Open Board actions → GitHub integration, enter your repository owner, name, GitHub repository ID, and App installation ID, and click Link GitHub repository.",
      "Copy the one-time webhook secret and /webhooks/github endpoint into your GitHub App configuration.",
      "Mention a card's task key (for example PL-1) in PR titles, branches, commits, or checks — ready PRs move cards to Review and summarize diffs asynchronously.",
    ],
    tip: "Done always stays human-controlled: merged PRs post an audit comment and wait for human approval before moving to Done.",
  },
  {
    number: 9,
    id: "step-9-agents",
    title: "Connect coding agents (MCP) and browser assistants (WebMCP)",
    summary:
      "Let external coding agents claim unblocked tasks safely via stdio MCP or assist inside WebMCP-enabled browsers.",
    actions: [
      "Open Workspace & access → Agent tokens, pick the minimum scopes needed, and mint a revocable token for the standalone mcp/ stdio server.",
      "Coding agents call get_next_task, claim_task, add_comment, submit_for_review, and search_project_knowledge — while backend policies block moves to Done.",
      "In Chrome builds supporting WebMCP (document.modelContext), board-scoped browser tools activate automatically while a board is open and clean up on sign-out.",
    ],
  },
  {
    number: 10,
    id: "step-10-backups",
    title: "Export JSON backups, import files, or reset the demo",
    summary:
      "Keep portable JSON snapshots of your boards or restore the local demo sandbox to its clean starting state.",
    actions: [
      "Open Board actions → Backups to download a JSON backup or import an existing JSON backup file as new copies.",
      "Demo owners signed into the isolated demo-local workspace can restore starter boards anytime via Workspace & access → Workspaces → Reset demo workspace.",
    ],
  },
];

export function HowToGuide({ compact = false }: { compact?: boolean }) {
  const [activeStep, setActiveStep] = useState<number | "all">(
    compact ? 1 : "all",
  );

  const visibleSteps =
    activeStep === "all"
      ? GUIDE_STEPS
      : GUIDE_STEPS.filter((step) => step.number === activeStep);

  return (
    <div className="flex flex-col gap-4">
      <div
        className="flex flex-col gap-2.5"
        role="region"
        aria-label="Guide view mode"
      >
        <p className="summary">
          Follow these 10 steps in order, or jump straight to the workflow you
          need. Available before and after signing in.
        </p>
        <div className="row">
          <button
            type="button"
            className={activeStep === "all" ? "primary" : "secondary"}
            onClick={() => setActiveStep("all")}
          >
            All {GUIDE_STEPS.length} steps
          </button>
          <button
            type="button"
            className={activeStep !== "all" ? "primary" : "secondary"}
            onClick={() =>
              setActiveStep((current) => (current === "all" ? 1 : current))
            }
          >
            Step-by-step mode
          </button>
        </div>
      </div>

      <nav className="flex flex-wrap gap-1.5" aria-label="Guide steps">
        {GUIDE_STEPS.map((step) => {
          const isCurrent = activeStep === step.number;
          return (
            <button
              key={step.id}
              type="button"
              className="group rounded-full border border-solid border-line bg-surface px-[11px] py-[5px] text-left text-[0.82rem] text-ink aria-[current=step]:border-accent aria-[current=step]:bg-accent aria-[current=step]:text-on-accent"
              aria-current={isCurrent ? "step" : undefined}
              onClick={() => {
                if (activeStep === "all") {
                  document
                    .getElementById(step.id)
                    ?.scrollIntoView({ behavior: "smooth", block: "start" });
                } else {
                  setActiveStep(step.number);
                }
              }}
            >
              <span className="font-bold text-accent group-aria-[current=step]:text-on-accent">
                {step.number}.
              </span>{" "}
              {step.title}
            </button>
          );
        })}
      </nav>

      <ol className="m-0 flex list-none flex-col gap-3.5 p-0">
        {visibleSteps.map((step) => (
          <li
            key={step.id}
            id={step.id}
            className="guide-step-card flex flex-col gap-2 rounded-panel border border-solid border-line bg-surface px-4.5 py-4"
          >
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="inline-flex items-center rounded-full border border-solid border-line bg-paper px-[9px] py-0.5 text-[0.78rem] font-bold tracking-[0.03em] text-accent uppercase">
                Step {step.number}
              </span>
              <h2 className="font-serif text-[1.08rem] font-semibold">
                {step.title}
              </h2>
            </div>
            <p className="m-0 text-[0.92rem] text-muted">{step.summary}</p>
            <ul className="mx-0 mt-0.5 mb-0 flex flex-col gap-[5px] pl-5">
              {step.actions.map((action, idx) => (
                <li key={`${step.id}-a-${idx}`}>{action}</li>
              ))}
            </ul>
            {step.tip && (
              <p className="mx-0 mt-1 mb-0 rounded-r-md border-0 border-l-3 border-solid border-accent bg-paper px-2.5 py-2 text-[0.86rem]">
                <strong>Tip:</strong> {step.tip}
              </p>
            )}
          </li>
        ))}
      </ol>

      {activeStep !== "all" && (
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1.5">
          <button
            type="button"
            className="secondary"
            disabled={activeStep <= 1}
            onClick={() => setActiveStep(Math.max(1, activeStep - 1))}
          >
            ← Previous step
          </button>
          <span className="summary">
            Step {activeStep} of {GUIDE_STEPS.length}
          </span>
          <button
            type="button"
            className="primary"
            disabled={activeStep >= GUIDE_STEPS.length}
            onClick={() =>
              setActiveStep(Math.min(GUIDE_STEPS.length, activeStep + 1))
            }
          >
            Next step →
          </button>
        </div>
      )}
    </div>
  );
}
