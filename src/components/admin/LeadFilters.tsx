"use client";

import { LEAD_BUDGETS, LEAD_STATUSES } from "@/lib/constants";
import { formatLeadStatusLabel } from "@/components/admin/LeadStatusBadge";

interface LeadFiltersProps {
  search: string;
  status: string;
  budget: string;
  onSearchChange: (value: string) => void;
  onStatusChange: (value: string) => void;
  onBudgetChange: (value: string) => void;
  onClear: () => void;
  onExport: () => void;
  hasActiveFilters: boolean;
  isLoading: boolean;
  isExporting: boolean;
}

export function LeadFilters({
  search,
  status,
  budget,
  onSearchChange,
  onStatusChange,
  onBudgetChange,
  onClear,
  onExport,
  hasActiveFilters,
  isLoading,
  isExporting,
}: LeadFiltersProps) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-12 md:items-end">
        <div className="md:col-span-4">
          <label
            htmlFor="admin-lead-search"
            className="block text-xs font-medium text-slate-600 dark:text-slate-400"
          >
            Search leads
          </label>
          <input
            id="admin-lead-search"
            type="search"
            value={search}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder="Search by name, email, or phone..."
            className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-600/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
          />
        </div>

        <div className="md:col-span-3">
          <label
            htmlFor="admin-lead-status-filter"
            className="block text-xs font-medium text-slate-600 dark:text-slate-400"
          >
            Status
          </label>
          <select
            id="admin-lead-status-filter"
            value={status}
            onChange={(event) => onStatusChange(event.target.value)}
            className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-600/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          >
            <option value="">All statuses</option>
            {LEAD_STATUSES.map((statusOption) => (
              <option key={statusOption} value={statusOption}>
                {formatLeadStatusLabel(statusOption)}
              </option>
            ))}
          </select>
        </div>

        <div className="md:col-span-3">
          <label
            htmlFor="admin-lead-budget-filter"
            className="block text-xs font-medium text-slate-600 dark:text-slate-400"
          >
            Budget
          </label>
          <select
            id="admin-lead-budget-filter"
            value={budget}
            onChange={(event) => onBudgetChange(event.target.value)}
            className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-600/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          >
            <option value="">All budgets</option>
            {LEAD_BUDGETS.map((budgetOption) => (
              <option key={budgetOption} value={budgetOption}>
                {budgetOption}
              </option>
            ))}
          </select>
        </div>

        <div className="flex gap-2 md:col-span-2 md:justify-end">
          <button
            type="button"
            onClick={onClear}
            disabled={!hasActiveFilters || isLoading}
            className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-600/30 disabled:cursor-not-allowed disabled:opacity-50 md:flex-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Clear
          </button>
          <button
            type="button"
            onClick={onExport}
            disabled={isExporting}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-600/40 disabled:cursor-not-allowed disabled:opacity-60 md:flex-none dark:bg-indigo-500 dark:hover:bg-indigo-400"
          >
            {isExporting ? "Exporting..." : "Export CSV"}
          </button>
        </div>
      </div>
    </div>
  );
}
