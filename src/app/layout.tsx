import type { Metadata } from "next";
import "./globals.css";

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
      <body className="m-0 flex h-dvh flex-col bg-paper font-sans text-[15px] leading-[1.45] text-ink">
        {children}
      </body>
    </html>
  );
}
