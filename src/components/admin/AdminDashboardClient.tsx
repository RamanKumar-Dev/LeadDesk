"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { DashboardStats } from "@/components/admin/DashboardStats";
import { LeadDetailsModal } from "@/components/admin/LeadDetailsModal";
import { LeadFilters } from "@/components/admin/LeadFilters";
import { LeadTable } from "@/components/admin/LeadTable";
import type {
  AdminApiErrorResponse,
  AdminLeadListResponse,
  AdminLeadUpdateResponse,
  AdminStatsData,
  AdminStatsResponse,
  LeadPagination,
} from "@/types/admin";
import type { LeadStatus, SerializedLead } from "@/types/lead";

const PAGE_LIMIT = 10;
const SEARCH_DEBOUNCE_MS = 350;

const INITIAL_PAGINATION: LeadPagination = {
  page: 1,
  limit: PAGE_LIMIT,
  total: 0,
  totalPages: 0,
};

export function AdminDashboardClient() {
  const [stats, setStats] = useState<AdminStatsData | null>(null);
  const [statsLoading, setStatsLoading] = useState(true);
  const [leads, setLeads] = useState<SerializedLead[]>([]);
  const [pagination, setPagination] =
    useState<LeadPagination>(INITIAL_PAGINATION);
  const [leadsLoading, setLeadsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [budgetFilter, setBudgetFilter] = useState("");
  const [page, setPage] = useState(1);

  const [selectedLead, setSelectedLead] = useState<SerializedLead | null>(null);
  const [updatingLeadId, setUpdatingLeadId] = useState<string | null>(null);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);

  const fetchIdRef = useRef(0);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, SEARCH_DEBOUNCE_MS);

    return () => clearTimeout(timer);
  }, [searchInput]);

  const fetchStats = useCallback(async () => {
    setStatsLoading(true);
    try {
      const response = await fetch("/api/admin/stats", { cache: "no-store" });
      if (!response.ok) {
        return;
      }
      const payload = (await response.json()) as AdminStatsResponse;
      if (payload.success) {
        setStats(payload.data);
      }
    } catch {
      // Surface primary errors via the leads banner to avoid duplicate noise.
    } finally {
      setStatsLoading(false);
    }
  }, []);

  const fetchLeads = useCallback(async () => {
    const currentFetchId = ++fetchIdRef.current;
    setLeadsLoading(true);
    setError(null);

    const params = new URLSearchParams({
      page: String(page),
      limit: String(PAGE_LIMIT),
    });
    if (debouncedSearch) {
      params.set("search", debouncedSearch);
    }
    if (statusFilter) {
      params.set("status", statusFilter);
    }
    if (budgetFilter) {
      params.set("budget", budgetFilter);
    }

    try {
      const response = await fetch(`/api/admin/leads?${params.toString()}`, {
        cache: "no-store",
      });
      const payload = (await response.json()) as
        | AdminLeadListResponse
        | AdminApiErrorResponse;

      if (currentFetchId !== fetchIdRef.current) {
        return;
      }

      if (!response.ok || !payload.success) {
        setError(
          payload.success
            ? "Unable to load leads."
            : payload.message || "Unable to load leads."
        );
        return;
      }

      setLeads(payload.data);
      setPagination(payload.pagination);
    } catch {
      if (currentFetchId === fetchIdRef.current) {
        setError("Network error while loading leads. Please try again.");
      }
    } finally {
      if (currentFetchId === fetchIdRef.current) {
        setLeadsLoading(false);
      }
    }
  }, [page, debouncedSearch, statusFilter, budgetFilter]);

  useEffect(() => {
    let cancelled = false;
    async function loadInitialStats() {
      try {
        const response = await fetch("/api/admin/stats", { cache: "no-store" });
        if (!response.ok || cancelled) {
          return;
        }
        const payload = (await response.json()) as AdminStatsResponse;
        if (payload.success && !cancelled) {
          setStats(payload.data);
        }
      } catch {
        // Surface primary errors via the leads banner to avoid duplicate noise.
      } finally {
        if (!cancelled) {
          setStatsLoading(false);
        }
      }
    }
    void loadInitialStats();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const currentFetchId = ++fetchIdRef.current;

    const params = new URLSearchParams({
      page: String(page),
      limit: String(PAGE_LIMIT),
    });
    if (debouncedSearch) {
      params.set("search", debouncedSearch);
    }
    if (statusFilter) {
      params.set("status", statusFilter);
    }
    if (budgetFilter) {
      params.set("budget", budgetFilter);
    }

    async function loadLeads() {
      try {
        const response = await fetch(`/api/admin/leads?${params.toString()}`, {
          cache: "no-store",
        });
        const payload = (await response.json()) as
          | AdminLeadListResponse
          | AdminApiErrorResponse;

        if (cancelled || currentFetchId !== fetchIdRef.current) {
          return;
        }

        if (!response.ok || !payload.success) {
          setError(
            payload.success
              ? "Unable to load leads."
              : payload.message || "Unable to load leads."
          );
          return;
        }

        setLeads(payload.data);
        setPagination(payload.pagination);
      } catch {
        if (!cancelled && currentFetchId === fetchIdRef.current) {
          setError("Network error while loading leads. Please try again.");
        }
      } finally {
        if (!cancelled && currentFetchId === fetchIdRef.current) {
          setLeadsLoading(false);
        }
      }
    }

    void loadLeads();
    return () => {
      cancelled = true;
    };
  }, [page, debouncedSearch, statusFilter, budgetFilter]);

  const hasActiveFilters =
    searchInput.trim().length > 0 ||
    statusFilter.length > 0 ||
    budgetFilter.length > 0;

  function handleClearFilters() {
    setSearchInput("");
    setDebouncedSearch("");
    setStatusFilter("");
    setBudgetFilter("");
    setPage(1);
  }

  async function handleStatusChange(leadId: string, nextStatus: LeadStatus) {
    if (updatingLeadId) {
      return;
    }

    setUpdatingLeadId(leadId);
    setUpdateError(null);
    setError(null);

    try {
      const response = await fetch(`/api/admin/leads/${leadId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });

      const payload = (await response.json()) as
        | AdminLeadUpdateResponse
        | AdminApiErrorResponse;

      if (!response.ok || !payload.success) {
        const message = payload.success
          ? "Failed to update lead status."
          : payload.message || "Failed to update lead status.";
        setUpdateError(message);
        setError(message);
        return;
      }

      setLeads((prev) =>
        prev.map((item) => (item.id === leadId ? payload.data : item))
      );
      setSelectedLead((prev) =>
        prev && prev.id === leadId ? payload.data : prev
      );

      await Promise.all([fetchStats(), fetchLeads()]);
    } catch {
      const message = "Network error while updating lead status.";
      setUpdateError(message);
      setError(message);
    } finally {
      setUpdatingLeadId(null);
    }
  }

  async function handleExportCsv() {
    if (isExporting) {
      return;
    }

    setIsExporting(true);
    setError(null);

    const params = new URLSearchParams();
    if (debouncedSearch) {
      params.set("search", debouncedSearch);
    }
    if (statusFilter) {
      params.set("status", statusFilter);
    }
    if (budgetFilter) {
      params.set("budget", budgetFilter);
    }

    const queryString = params.toString();
    const url = queryString
      ? `/api/admin/export?${queryString}`
      : "/api/admin/export";

    try {
      const response = await fetch(url, { cache: "no-store" });

      if (!response.ok) {
        let message = "Unable to export leads. Please try again.";
        if (response.status === 401) {
          message = "Your session has expired. Please sign in again.";
        } else {
          try {
            const payload = (await response.json()) as AdminApiErrorResponse;
            if (payload.message) {
              message = payload.message;
            }
          } catch {
            // Keep generic error message.
          }
        }
        setError(message);
        return;
      }

      const blob = await response.blob();
      const disposition = response.headers.get("Content-Disposition") ?? "";
      const filenameMatch = disposition.match(/filename="([^"]+)"/);
      const filename = filenameMatch?.[1] ?? "leaddesk-leads.csv";

      const objectUrl = URL.createObjectURL(blob);
      try {
        const anchor = document.createElement("a");
        anchor.href = objectUrl;
        anchor.download = filename;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    } catch {
      setError("Network error while exporting leads. Please try again.");
    } finally {
      setIsExporting(false);
    }
  }

  return (
    <div className="space-y-6">
      <DashboardStats stats={stats} isLoading={statsLoading} />

      <section id="leads" aria-label="Leads management" className="space-y-4">
        <LeadFilters
          search={searchInput}
          status={statusFilter}
          budget={budgetFilter}
          onSearchChange={setSearchInput}
          onStatusChange={(value) => {
            setStatusFilter(value);
            setPage(1);
          }}
          onBudgetChange={(value) => {
            setBudgetFilter(value);
            setPage(1);
          }}
          onClear={handleClearFilters}
          onExport={() => {
            void handleExportCsv();
          }}
          hasActiveFilters={hasActiveFilters}
          isLoading={leadsLoading}
          isExporting={isExporting}
        />

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-200"
          >
            {error}
          </div>
        )}

        <LeadTable
          leads={leads}
          pagination={pagination}
          isLoading={leadsLoading}
          updatingLeadId={updatingLeadId}
          hasActiveFilters={hasActiveFilters}
          onPageChange={setPage}
          onSelectLead={(lead) => {
            setUpdateError(null);
            setSelectedLead(lead);
          }}
          onStatusChange={handleStatusChange}
          onClearFilters={handleClearFilters}
        />
      </section>

      <LeadDetailsModal
        lead={selectedLead}
        onClose={() => {
          setUpdateError(null);
          setSelectedLead(null);
        }}
        onStatusChange={handleStatusChange}
        isUpdating={updatingLeadId === selectedLead?.id}
        updateError={updateError}
      />
    </div>
  );
}
