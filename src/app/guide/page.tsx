import type { Metadata } from "next";
import Link from "next/link";
import { HowToGuide } from "../../board/HowToGuide";

export const metadata: Metadata = {
  title: "Folio | Step-by-step how-to guide",
  description:
    "Step-by-step walkthrough for using Folio boards, collaboration, AI planning, project memory, GitHub webhooks, and coding agents.",
};

export default function GuidePage() {
  return (
    <div className="kanban guide-page">
      <header className="guide-page-header">
        <div>
          <span className="brand">Folio</span>
          <h1>Step-by-step how-to guide</h1>
        </div>
        <Link href="/" className="guide-back-link">
          ← Back to sign in &amp; boards
        </Link>
      </header>
      <main className="guide-page-main">
        <HowToGuide />
      </main>
    </div>
  );
}
