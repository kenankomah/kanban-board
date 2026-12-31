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
      <head>
        {/* Apply explicit preferences before the first paint. CSS handles System. */}
        <script
          dangerouslySetInnerHTML={{
            __html: `try {
              const theme = localStorage.getItem("agentlane.theme");
              if (theme === "light" || theme === "dark") document.documentElement.dataset.theme = theme;
            } catch {}`,
          }}
        />
      </head>
      <body className="m-0 flex h-dvh flex-col bg-paper font-sans text-[15px] leading-[1.45] text-ink">
        {children}
      </body>
    </html>
  );
}
