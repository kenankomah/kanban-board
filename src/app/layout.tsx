import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "AgentLane | Project boards",
  icons: { icon: "/agentlane.svg" },
  description:
    "Plan sprints with AI, organize tasks on Kanban boards and track progress with your team.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="m-0 flex h-dvh flex-col bg-paper font-sans text-[15px] leading-[1.45] text-ink">
        {children}
      </body>
    </html>
  );
}
