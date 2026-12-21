import { LeadForm } from "@/components/LeadForm";

export default function HomePage() {
  return (
    <main className="min-h-screen bg-gradient-to-b from-slate-50 via-white to-slate-100 dark:from-slate-950 dark:via-slate-950 dark:to-slate-900">
      <div className="mx-auto flex min-h-screen max-w-6xl items-center px-4 py-12 sm:px-6 lg:px-8 lg:py-16">
        <div className="grid w-full grid-cols-1 items-start gap-10 lg:grid-cols-12 lg:gap-12">
          <section className="lg:col-span-5 lg:pt-6">
            <span className="inline-flex items-center rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold tracking-wide text-indigo-700 ring-1 ring-indigo-200 ring-inset dark:bg-indigo-950/60 dark:text-indigo-300 dark:ring-indigo-800/70">
              LeadDesk
            </span>

            <h1 className="mt-5 text-3xl font-semibold tracking-tight text-slate-900 sm:text-4xl dark:text-slate-100">
              Tell us about your project.
            </h1>

            <p className="mt-4 text-base leading-relaxed text-slate-600 dark:text-slate-300">
              Share your requirements, timeline, and budget range. Our team
              reviews every enquiry carefully so we can follow up with a clear
              plan.
            </p>

            <dl className="mt-8 space-y-5 border-t border-slate-200 pt-6 dark:border-slate-800">
              <div>
                <dt className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Structured intake
                </dt>
                <dd className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                  Every enquiry is validated and logged with a tracking
                  reference for smooth follow-up.
                </dd>
              </div>
              <div>
                <dt className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Clear budget alignment
                </dt>
                <dd className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                  Choose a realistic budget tier upfront so our recommendations
                  match your scope.
                </dd>
              </div>
              <div>
                <dt className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Protected submission
                </dt>
                <dd className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                  Your enquiry is validated server-side before being saved
                  securely.
                </dd>
              </div>
            </dl>
          </section>

          <section className="lg:col-span-7" aria-label="Project enquiry form">
            <LeadForm />
          </section>
        </div>
      </div>
    </main>
  );
}
