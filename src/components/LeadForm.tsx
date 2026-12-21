"use client";

import { useState, type ChangeEvent, type FormEvent } from "react";
import { LEAD_BUDGETS, LEAD_FIELD_LIMITS } from "@/lib/constants";
import { createLeadSchema, formatValidationErrors } from "@/lib/validation";
import type {
  CreateLeadApiResponse,
  CreateLeadResponseData,
} from "@/types/api";

interface LeadFormValues {
  name: string;
  email: string;
  phone: string;
  company: string;
  budget: string;
  message: string;
  website: string;
}

type FieldName = keyof LeadFormValues;
type FieldErrors = Partial<Record<Exclude<FieldName, "website">, string>>;

const INITIAL_VALUES: LeadFormValues = {
  name: "",
  email: "",
  phone: "",
  company: "",
  budget: "",
  message: "",
  website: "",
};

const FIELD_KEYS: ReadonlySet<string> = new Set<FieldName>([
  "name",
  "email",
  "phone",
  "company",
  "budget",
  "message",
  "website",
]);

function isFieldName(key: string): key is FieldName {
  return FIELD_KEYS.has(key);
}

function isVisibleFieldName(key: string): key is Exclude<FieldName, "website"> {
  return isFieldName(key) && key !== "website";
}

function mapServerErrors(errors: Record<string, string>): {
  fieldErrors: FieldErrors;
  formError: string | null;
} {
  const fieldErrors: FieldErrors = {};
  let formError: string | null = null;

  for (const [key, message] of Object.entries(errors)) {
    if (isVisibleFieldName(key)) {
      fieldErrors[key] = message;
    } else if (!formError) {
      formError = message;
    }
  }

  return { fieldErrors, formError };
}

function getInputClassName(hasError: boolean): string {
  const base =
    "mt-1.5 block w-full rounded-lg border bg-white px-3.5 py-2.5 text-sm text-slate-900 shadow-xs transition placeholder:text-slate-400 focus:outline-none focus:ring-2 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500";
  if (hasError) {
    return `${base} border-red-500 focus:border-red-500 focus:ring-red-500/20 dark:border-red-400`;
  }
  return `${base} border-slate-300 focus:border-indigo-600 focus:ring-indigo-600/20 dark:border-slate-700 dark:focus:border-indigo-400`;
}

export function LeadForm() {
  const [values, setValues] = useState<LeadFormValues>(INITIAL_VALUES);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submittedLead, setSubmittedLead] =
    useState<CreateLeadResponseData | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  function handleFieldChange(
    event: ChangeEvent<
      HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
    >
  ): void {
    const { name, value } = event.target;
    if (!isFieldName(name)) {
      return;
    }

    setValues((prev) => ({ ...prev, [name]: value }));

    if (isVisibleFieldName(name) && fieldErrors[name]) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next[name];
        return next;
      });
    }

    if (formError) {
      setFormError(null);
    }

    if (successMessage) {
      setSuccessMessage(null);
      setSubmittedLead(null);
    }
  }

  async function handleSubmit(
    event: FormEvent<HTMLFormElement>
  ): Promise<void> {
    event.preventDefault();

    if (isSubmitting) {
      return;
    }

    setFormError(null);
    setSuccessMessage(null);
    setSubmittedLead(null);

    const { website, ...enquiryValues } = values;
    const parsed = createLeadSchema.safeParse(enquiryValues);

    if (!parsed.success) {
      const groupedErrors = formatValidationErrors(parsed.error);
      const nextFieldErrors: FieldErrors = {};

      for (const [key, messages] of Object.entries(groupedErrors)) {
        const firstMessage = messages[0];
        if (firstMessage && isVisibleFieldName(key)) {
          nextFieldErrors[key] = firstMessage;
        }
      }

      setFieldErrors(nextFieldErrors);
      setFormError("Please fix the highlighted fields and try again.");
      return;
    }

    setFieldErrors({});
    setIsSubmitting(true);

    try {
      const response = await fetch("/api/leads", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          ...parsed.data,
          website,
        }),
      });

      let payload: CreateLeadApiResponse | null = null;
      try {
        payload = (await response.json()) as CreateLeadApiResponse;
      } catch {
        payload = null;
      }

      if (response.ok && payload && payload.success) {
        setSuccessMessage(payload.message);
        setSubmittedLead(payload.data ?? null);
        setValues(INITIAL_VALUES);
        setFieldErrors({});
        return;
      }

      if (payload && !payload.success) {
        if (payload.errors) {
          const mapped = mapServerErrors(payload.errors);
          setFieldErrors(mapped.fieldErrors);
          setFormError(mapped.formError ?? payload.message);
        } else {
          setFormError(payload.message);
        }
        return;
      }

      setFormError("Unable to submit your enquiry. Please try again later.");
    } catch {
      setFormError(
        "Network error. Please check your connection and try again."
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8 dark:border-slate-800 dark:bg-slate-900">
      <div className="mb-6">
        <h2 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          Send us your enquiry
        </h2>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Fields marked with{" "}
          <span className="text-red-600 dark:text-red-400">*</span> are
          required.
        </p>
      </div>

      {successMessage && (
        <div
          role="status"
          aria-live="polite"
          className="mb-6 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-200"
        >
          <p className="font-medium">{successMessage}</p>
          {submittedLead && (
            <p className="mt-1 text-xs text-emerald-800 dark:text-emerald-300">
              {submittedLead.name ? `Thank you, ${submittedLead.name}. ` : ""}
              Reference ID:{" "}
              <span className="font-mono font-medium">{submittedLead.id}</span>
            </p>
          )}
        </div>
      )}

      {formError && (
        <div
          role="alert"
          className="mb-6 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-200"
        >
          {formError}
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        noValidate
        className="relative space-y-5 overflow-hidden"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -left-[9999px] h-px w-px overflow-hidden opacity-0"
        >
          <label htmlFor="lead-website">Website</label>
          <input
            id="lead-website"
            name="website"
            type="text"
            tabIndex={-1}
            autoComplete="off"
            value={values.website}
            onChange={handleFieldChange}
          />
        </div>
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <div>
            <label
              htmlFor="lead-name"
              className="block text-sm font-medium text-slate-800 dark:text-slate-200"
            >
              Full Name{" "}
              <span aria-hidden="true" className="text-red-600 dark:text-red-400">
                *
              </span>
            </label>
            <input
              id="lead-name"
              name="name"
              type="text"
              autoComplete="name"
              required
              disabled={isSubmitting}
              value={values.name}
              onChange={handleFieldChange}
              placeholder="Raman Kumar"
              aria-invalid={Boolean(fieldErrors.name)}
              aria-describedby={fieldErrors.name ? "lead-name-error" : undefined}
              className={getInputClassName(Boolean(fieldErrors.name))}
            />
            {fieldErrors.name && (
              <p
                id="lead-name-error"
                className="mt-1.5 text-xs font-medium text-red-600 dark:text-red-400"
              >
                {fieldErrors.name}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="lead-company"
              className="block text-sm font-medium text-slate-800 dark:text-slate-200"
            >
              Company Name{" "}
              <span aria-hidden="true" className="text-red-600 dark:text-red-400">
                *
              </span>
            </label>
            <input
              id="lead-company"
              name="company"
              type="text"
              autoComplete="organization"
              required
              disabled={isSubmitting}
              value={values.company}
              onChange={handleFieldChange}
              placeholder="Example Technologies"
              aria-invalid={Boolean(fieldErrors.company)}
              aria-describedby={
                fieldErrors.company ? "lead-company-error" : undefined
              }
              className={getInputClassName(Boolean(fieldErrors.company))}
            />
            {fieldErrors.company && (
              <p
                id="lead-company-error"
                className="mt-1.5 text-xs font-medium text-red-600 dark:text-red-400"
              >
                {fieldErrors.company}
              </p>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <div>
            <label
              htmlFor="lead-email"
              className="block text-sm font-medium text-slate-800 dark:text-slate-200"
            >
              Email Address{" "}
              <span aria-hidden="true" className="text-red-600 dark:text-red-400">
                *
              </span>
            </label>
            <input
              id="lead-email"
              name="email"
              type="email"
              autoComplete="email"
              required
              disabled={isSubmitting}
              value={values.email}
              onChange={handleFieldChange}
              placeholder="raman@example.com"
              aria-invalid={Boolean(fieldErrors.email)}
              aria-describedby={
                fieldErrors.email ? "lead-email-error" : undefined
              }
              className={getInputClassName(Boolean(fieldErrors.email))}
            />
            {fieldErrors.email && (
              <p
                id="lead-email-error"
                className="mt-1.5 text-xs font-medium text-red-600 dark:text-red-400"
              >
                {fieldErrors.email}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="lead-phone"
              className="block text-sm font-medium text-slate-800 dark:text-slate-200"
            >
              Phone Number{" "}
              <span aria-hidden="true" className="text-red-600 dark:text-red-400">
                *
              </span>
            </label>
            <input
              id="lead-phone"
              name="phone"
              type="tel"
              inputMode="numeric"
              autoComplete="tel-national"
              maxLength={LEAD_FIELD_LIMITS.PHONE_LENGTH}
              required
              disabled={isSubmitting}
              value={values.phone}
              onChange={handleFieldChange}
              placeholder="9876543210"
              aria-invalid={Boolean(fieldErrors.phone)}
              aria-describedby={
                fieldErrors.phone ? "lead-phone-error" : "lead-phone-hint"
              }
              className={getInputClassName(Boolean(fieldErrors.phone))}
            />
            {fieldErrors.phone ? (
              <p
                id="lead-phone-error"
                className="mt-1.5 text-xs font-medium text-red-600 dark:text-red-400"
              >
                {fieldErrors.phone}
              </p>
            ) : (
              <p
                id="lead-phone-hint"
                className="mt-1.5 text-xs text-slate-500 dark:text-slate-400"
              >
                10-digit Indian mobile number (starts with 6–9).
              </p>
            )}
          </div>
        </div>

        <div>
          <label
            htmlFor="lead-budget"
            className="block text-sm font-medium text-slate-800 dark:text-slate-200"
          >
            Project Budget{" "}
            <span aria-hidden="true" className="text-red-600 dark:text-red-400">
              *
            </span>
          </label>
          <select
            id="lead-budget"
            name="budget"
            required
            disabled={isSubmitting}
            value={values.budget}
            onChange={handleFieldChange}
            aria-invalid={Boolean(fieldErrors.budget)}
            aria-describedby={
              fieldErrors.budget ? "lead-budget-error" : undefined
            }
            className={getInputClassName(Boolean(fieldErrors.budget))}
          >
            <option value="" disabled>
              Select your project budget
            </option>
            {LEAD_BUDGETS.map((budgetOption) => (
              <option key={budgetOption} value={budgetOption}>
                {budgetOption}
              </option>
            ))}
          </select>
          {fieldErrors.budget && (
            <p
              id="lead-budget-error"
              className="mt-1.5 text-xs font-medium text-red-600 dark:text-red-400"
            >
              {fieldErrors.budget}
            </p>
          )}
        </div>

        <div>
          <div className="flex items-baseline justify-between gap-2">
            <label
              htmlFor="lead-message"
              className="block text-sm font-medium text-slate-800 dark:text-slate-200"
            >
              Message{" "}
              <span aria-hidden="true" className="text-red-600 dark:text-red-400">
                *
              </span>
            </label>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {values.message.trim().length}/{LEAD_FIELD_LIMITS.MESSAGE_MAX}
            </span>
          </div>
          <textarea
            id="lead-message"
            name="message"
            rows={4}
            required
            disabled={isSubmitting}
            value={values.message}
            onChange={handleFieldChange}
            placeholder="Tell us about your project goals, timeline, and key requirements..."
            aria-invalid={Boolean(fieldErrors.message)}
            aria-describedby={
              fieldErrors.message ? "lead-message-error" : "lead-message-hint"
            }
            className={getInputClassName(Boolean(fieldErrors.message))}
          />
          {fieldErrors.message ? (
            <p
              id="lead-message-error"
              className="mt-1.5 text-xs font-medium text-red-600 dark:text-red-400"
            >
              {fieldErrors.message}
            </p>
          ) : (
            <p
              id="lead-message-hint"
              className="mt-1.5 text-xs text-slate-500 dark:text-slate-400"
            >
              Minimum {LEAD_FIELD_LIMITS.MESSAGE_MIN} characters.
            </p>
          )}
        </div>

        <button
          type="submit"
          disabled={isSubmitting}
          className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-5 py-3 text-sm font-semibold text-white shadow-xs transition hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-600/40 focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-indigo-500 dark:hover:bg-indigo-400 dark:focus:ring-offset-slate-900"
        >
          {isSubmitting && (
            <span
              aria-hidden="true"
              className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white"
            />
          )}
          {isSubmitting ? "Submitting enquiry..." : "Submit Enquiry"}
        </button>
      </form>
    </div>
  );
}
