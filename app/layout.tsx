import "./globals.css";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Print X Business Intelligence", description: "Print X Business Intelligence" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
