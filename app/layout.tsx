import "./globals.css";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Print X Portal", description: "Print X company portal — MIS / BI" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
