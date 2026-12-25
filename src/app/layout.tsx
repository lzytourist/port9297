import type { Metadata } from "next";
import "@cloudscape-design/global-styles/index.css";
import "./globals.css";
import ConsoleShell from "@/components/ConsoleShell";
import { THEME_SCRIPT } from "@/lib/theme";

export const metadata: Metadata = {
  title: "CloudLab Console",
  description: "A local, console-style UI for AWS Emulator, made for learning.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    // The theme script sets color-scheme on <html> and a class on <body> before React
    // hydrates them, so both differ from the server HTML on purpose. This covers only
    // their own attributes, not the elements inside them.
    <html lang="en" suppressHydrationWarning>
      <body suppressHydrationWarning>
        {/* First in the body, so it runs before anything is painted. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        <ConsoleShell>{children}</ConsoleShell>
      </body>
    </html>
  );
}
