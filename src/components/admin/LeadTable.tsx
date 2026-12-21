"use client";

import { LEAD_STATUSES } from "@/lib/constants";
import { EmptyState } from "@/components/admin/EmptyState";
import {
  LeadStatusBadge,
  formatLeadStatusLabel,
} from "@/components/admin/LeadStatusBadge";
import type { LeadPagination } from "@/types/admin";
import type { LeadStatus, SerializedLead } from "@/types/lead";

interface LeadTableProps {
  leads: SerializedLead[];
  pagination: LeadPagination;
  isLoading: boolean;
  updatingLeadId: string | null;
  hasActiveFilters: boolean;
  onPageChange: (page: number) => void;
  onSelectLead: (lead: SerializedLead) => void;
  onStatusChange: (leadId: string, nextStatus: LeadStatus) => Promise<void>;
  onClearFilters: () => void;
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function LeadTable({
  leads,
  pagination,
  isLoading,
  updatingLeadId,
  hasActiveFilters,
  onPageChange,
  onSelectLead,
  onStatusChange,
  onClearFilters,
}: LeadTableProps) {
  if (isLoading) {
    return (
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="divide-y divide-slate-200 dark:divide-slate-800">
          {Array.from({ length: 5 }).map((_, index) => (
            <div key={index} className="flex items-center justify-between gap-4 p-4">
              <div className="h-4 w-36 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
              <div className="hidden h-4 w-44 animate-pulse rounded bg-slate-200 sm:block dark:bg-slate-800" />
              <div className="hidden h-4 w-28 animate-pulse rounded bg-slate-200 md:block dark:bg-slate-800" />
              <div className="h-6 w-20 animate-pulse rounded-full bg-slate-200 dark:bg-slate-800" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (leads.length === 0) {
    return (
      <EmptyState
        title={hasActiveFilters ? "No matching leads" : "No leads yet"}
        description={
          hasActiveFilters
            ? "Try adjusting your search query or clearing the active filters."
            : "Customer enquiries submitted through the public form will appear here."
        }
        action={
          hasActiveFilters ? (
            <button
              type="button"
              onClick={onClearFilters}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Clear filters
            </button>
          ) : undefined
        }
      />
    );
  }

  return (
    <div className="space-y-4">
      {/* Desktop Table */}
      <div className="hidden overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs md:block dark:border-slate-800 dark:bg-slate-900">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-left text-sm dark:divide-slate-800">
            <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:bg-slate-950/60 dark:text-slate-400">
              <tr>
                <th scope="col" className="px-4 py-3">Name</th>
                <th scope="col" className="px-4 py-3">Email</th>
                <th scope="col" className="px-4 py-3">Phone</th>
                <th scope="col" className="px-4 py-3">Company</th>
                <th scope="col" className="px-4 py-3">Budget</th>
                <th scope="col" className="px-4 py-3">Status</th>
                <th scope="col" className="px-4 py-3">Created</th>
                <th scope="col" className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {leads.map((lead) => {
                const isUpdating = updatingLeadId === lead.id;
                return (
                  <tr
                    key={lead.id}
                    className="transition hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                  >
                    <td className="whitespace-nowrap px-4 py-3 font-medium text-slate-900 dark:text-slate-100">
                      {lead.name}
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                      {lead.email}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-slate-600 dark:text-slate-300">
                      {lead.phone}
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                      {lead.company}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-slate-600 dark:text-slate-300">
                      {lead.budget}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <select
                        aria-label={`Change status for ${lead.name}`}
                        value={lead.status}
                        disabled={isUpdating}
                        onChange={(event) => {
                          void onStatusChange(
                            lead.id,
                            event.target.value as LeadStatus
                          );
                        }}
                        className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-800 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-600/20 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                      >
                        {LEAD_STATUSES.map((statusOption) => (
                          <option key={statusOption} value={statusOption}>
                            {formatLeadStatusLabel(statusOption)}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-500 dark:text-slate-400">
                      {formatDate(lead.createdAt)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => onSelectLead(lead)}
                        className="text-xs font-semibold text-indigo-600 transition hover:text-indigo-800 focus:outline-none focus:underline dark:text-indigo-400 dark:hover:text-indigo-300"
                      >
                        View details
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Mobile Cards */}
      <div className="space-y-3 md:hidden">
        {leads.map((lead) => {
          const isUpdating = updatingLeadId === lead.id;
          return (
            <article
              key={lead.id}
              className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="font-semibold text-slate-900 dark:text-slate-100">
                    {lead.name}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    {lead.company}
                  </p>
                </div>
                <LeadStatusBadge status={lead.status} />
              </div>

              <dl className="mt-3 space-y-1 text-xs text-slate-600 dark:text-slate-300">
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500">Email</dt>
                  <dd className="truncate">{lead.email}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500">Phone</dt>
                  <dd>{lead.phone}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500">Budget</dt>
                  <dd>{lead.budget}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500">Created</dt>
                  <dd>{formatDate(lead.createdAt)}</dd>
                </div>
              </dl>

              <div className="mt-4 flex items-center justify-between gap-3 border-t border-slate-200 pt-3 dark:border-slate-800">
                <select
                  aria-label={`Change status for ${lead.name}`}
                  value={lead.status}
                  disabled={isUpdating}
                  onChange={(event) => {
                    void onStatusChange(
                      lead.id,
                      event.target.value as LeadStatus
                    );
                  }}
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                >
                  {LEAD_STATUSES.map((statusOption) => (
                    <option key={statusOption} value={statusOption}>
                      {formatLeadStatusLabel(statusOption)}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => onSelectLead(lead)}
                  className="text-xs font-semibold text-indigo-600 dark:text-indigo-400"
                >
                  View details
                </button>
              </div>
            </article>
          );
        })}
      </div>

      {/* Pagination */}
      {pagination.totalPages > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600 shadow-xs dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
          <span>
            Page <strong className="text-slate-900 dark:text-slate-100">{pagination.page}</strong> of{" "}
            <strong className="text-slate-900 dark:text-slate-100">{pagination.totalPages}</strong>{" "}
            ({pagination.total} total)
          </span>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onPageChange(pagination.page - 1)}
              disabled={pagination.page <= 1}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Previous
            </button>
            <button
              type="button"
              onClick={() => onPageChange(pagination.page + 1)}
              disabled={pagination.page >= pagination.totalPages}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
