import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Kanban | Project boards",
  description:
    "Organize tasks, follow progress and manage subtasks across project boards.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
