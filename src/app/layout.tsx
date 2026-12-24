import type { Metadata } from "next";
import "@cloudscape-design/global-styles/index.css";
import "./globals.css";
import ConsoleShell from "@/components/ConsoleShell";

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
    <html lang="en">
      <body>
        <ConsoleShell>{children}</ConsoleShell>
      </body>
    </html>
  );
}
