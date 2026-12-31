import type { Metadata } from "next";
import Link from "next/link";
import { HowToGuide } from "../../board/HowToGuide";
import { ThemePicker } from "../../board/ThemePicker";

export const metadata: Metadata = {
  title: "AgentLane | Step-by-step how-to guide",
  description:
    "Step-by-step walkthrough for using AgentLane boards, collaboration, AI planning, project memory, GitHub webhooks, and coding agents.",
};

export default function GuidePage() {
  return (
    <div className="kanban min-h-0 flex-1 overflow-y-auto bg-paper px-gutter pt-7 pb-14">
      <header className="mx-auto mt-0 mb-5 flex w-[min(860px,100%)] flex-wrap items-end justify-between gap-3 border-0 border-b border-solid border-line pb-4.5">
        <div>
          <span className="brand">AgentLane</span>
          <h1 className="mt-1 mb-0 text-[clamp(1.5rem,2.8vw,2.1rem)] font-semibold">
            Step-by-step how-to guide
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <Link
            href="/"
            className="text-[0.9rem] font-semibold text-accent underline underline-offset-[3px]"
          >
            ← Back to sign in &amp; boards
          </Link>
          <ThemePicker compact />
        </div>
      </header>
      <main className="mx-auto my-0 w-[min(860px,100%)]">
        <HowToGuide />
      </main>
    </div>
  );
}
