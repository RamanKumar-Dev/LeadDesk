import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "LeadDesk",
  description: "Lead management system for customer enquiries and sales leads.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
