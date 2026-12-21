export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col items-start justify-center px-6 py-16">
      <span className="rounded-full bg-slate-900 px-3 py-1 text-xs font-medium tracking-wide text-white dark:bg-slate-100 dark:text-slate-900">
        LeadDesk
      </span>
      <h1 className="mt-4 text-4xl font-semibold tracking-tight">
        Lead management, built for clarity.
      </h1>
      <p className="mt-3 text-base text-slate-600 dark:text-slate-300">
        Project initialization and database configuration are complete. Verify
        database connectivity via the health endpoint at{" "}
        <code className="rounded bg-slate-200 px-1.5 py-0.5 text-sm dark:bg-slate-800">
          /api/health
        </code>
        .
      </p>
    </main>
  );
}
