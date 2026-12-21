import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Admin | LeadDesk",
  description: "LeadDesk administrative portal.",
};

/**
 * Shared layout wrapper for /admin routes (including /admin/login).
 * Authentication redirects are enforced in src/proxy.ts and
 * src/app/admin/(protected)/layout.tsx so /admin/login never redirect-loops.
 */
export default function AdminSectionLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return <>{children}</>;
}
