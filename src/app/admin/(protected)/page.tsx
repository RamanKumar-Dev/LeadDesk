import { requireAdmin } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function AdminHomePage() {
  const admin = await requireAdmin();

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-8 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
        Authenticated as {admin.role}
      </h1>
      <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
        Your LeadDesk admin session is active and verified via an HttpOnly
        signed cookie. Lead management views will be added in subsequent modules.
      </p>
    </section>
  );
}
