"use client";

import { useEffect } from "react";
import { LEAD_STATUSES } from "@/lib/constants";
import {
  LeadStatusBadge,
  formatLeadStatusLabel,
} from "@/components/admin/LeadStatusBadge";
import type { LeadStatus, SerializedLead } from "@/types/lead";

interface LeadDetailsModalProps {
  lead: SerializedLead | null;
  onClose: () => void;
  onStatusChange: (leadId: string, nextStatus: LeadStatus) => Promise<void>;
  isUpdating: boolean;
  updateError: string | null;
}

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export function LeadDetailsModal({
  lead,
  onClose,
  onStatusChange,
  isUpdating,
  updateError,
}: LeadDetailsModalProps) {
  useEffect(() => {
    if (!lead) {
      return;
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [lead, onClose]);

  if (!lead) {
    return null;
  }

  const chronologicalHistory = [...lead.statusHistory].sort(
    (a, b) =>
      new Date(a.changedAt).getTime() - new Date(b.changedAt).getTime()
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="lead-details-title"
      onClick={onClose}
    >
      <div
        className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-5 dark:border-slate-800">
          <div>
            <h2
              id="lead-details-title"
              className="text-lg font-semibold text-slate-900 dark:text-slate-100"
            >
              {lead.name}
            </h2>
            <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">
              {lead.company}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close lead details"
            className="rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-600/30 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <svg
              className="h-5 w-5"
              fill="none"
              viewBox="0 0 24 24"
              strokeWidth={1.75}
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M6 18 18 6M6 6l12 12"
              />
            </svg>
          </button>
        </div>

        <div className="space-y-6 px-6 py-5">
          {updateError && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-200"
            >
              {updateError}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl bg-slate-50 p-4 dark:bg-slate-950/60">
            <div className="flex items-center gap-2.5">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Current status
              </span>
              <LeadStatusBadge status={lead.status} />
            </div>

            <div className="flex items-center gap-2">
              <label
                htmlFor="modal-lead-status"
                className="text-xs font-medium text-slate-600 dark:text-slate-400"
              >
                Update status
              </label>
              <select
                id="modal-lead-status"
                value={lead.status}
                disabled={isUpdating}
                onChange={(event) => {
                  const next = event.target.value as LeadStatus;
                  void onStatusChange(lead.id, next);
                }}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-900 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-600/20 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                {LEAD_STATUSES.map((statusOption) => (
                  <option key={statusOption} value={statusOption}>
                    {formatLeadStatusLabel(statusOption)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <dl className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Email
              </dt>
              <dd className="mt-1 break-all font-medium text-slate-900 dark:text-slate-100">
                {lead.email}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Phone
              </dt>
              <dd className="mt-1 font-medium text-slate-900 dark:text-slate-100">
                {lead.phone}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Budget
              </dt>
              <dd className="mt-1 font-medium text-slate-900 dark:text-slate-100">
                {lead.budget}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Company
              </dt>
              <dd className="mt-1 font-medium text-slate-900 dark:text-slate-100">
                {lead.company}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Created
              </dt>
              <dd className="mt-1 text-slate-700 dark:text-slate-300">
                {formatDateTime(lead.createdAt)}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Last updated
              </dt>
              <dd className="mt-1 text-slate-700 dark:text-slate-300">
                {formatDateTime(lead.updatedAt)}
              </dd>
            </div>
          </dl>

          <div>
            <h3 className="text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Message
            </h3>
            <p className="mt-2 whitespace-pre-wrap rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm leading-relaxed text-slate-800 dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-200">
              {lead.message}
            </p>
          </div>

          <div>
            <h3 className="text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Status History
            </h3>
            <ol className="mt-3 space-y-2.5">
              {chronologicalHistory.map((entry, index) => (
                <li
                  key={`${entry.status}-${entry.changedAt}-${index}`}
                  className="flex items-center justify-between gap-4 rounded-lg border border-slate-200 px-3.5 py-2.5 text-sm dark:border-slate-800"
                >
                  <LeadStatusBadge status={entry.status} />
                  <time
                    dateTime={entry.changedAt}
                    className="text-xs text-slate-600 dark:text-slate-400"
                  >
                    {formatDateTime(entry.changedAt)}
                  </time>
                </li>
              ))}
            </ol>
          </div>
        </div>

        <div className="flex justify-end border-t border-slate-200 px-6 py-4 dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-600/30 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
