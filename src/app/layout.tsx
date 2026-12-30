import type { Metadata } from "next";
import "./globals.css";
import "../board/board.css";

export const metadata: Metadata = {
  title: "Folio | Project boards",
  icons: { icon: "/folio.svg" },
  description:
    "Organize tasks, follow progress and manage subtasks across project boards.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
