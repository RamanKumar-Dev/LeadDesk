import Link from "next/link";
import { AdminLoginForm } from "@/components/AdminLoginForm";

export default function AdminLoginPage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-gradient-to-b from-slate-50 via-white to-slate-100 px-4 py-12 dark:from-slate-950 dark:via-slate-950 dark:to-slate-900">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-6">
          <span className="inline-flex items-center rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold tracking-wide text-indigo-700 ring-1 ring-indigo-200 ring-inset dark:bg-indigo-950/60 dark:text-indigo-300 dark:ring-indigo-800/70">
            LeadDesk Admin
          </span>
          <h1 className="mt-4 text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Sign in to continue
          </h1>
          <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
            Enter your configured administrator password to access LeadDesk.
          </p>
        </div>

        <AdminLoginForm />

        <div className="mt-6 border-t border-slate-200 pt-4 text-center dark:border-slate-800">
          <Link
            href="/"
            className="text-xs font-medium text-slate-600 transition hover:text-indigo-600 dark:text-slate-400 dark:hover:text-indigo-400"
          >
            &larr; Back to enquiry form
          </Link>
        </div>
      </div>
    </main>
  );
}
