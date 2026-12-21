import type { SerializedLead } from "@/types/lead";

export interface LeadPagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface AdminLeadListResponse {
  success: true;
  data: SerializedLead[];
  pagination: LeadPagination;
}

export interface AdminStatsData {
  total: number;
  new: number;
  contacted: number;
  qualified: number;
  lost: number;
}

export interface AdminStatsResponse {
  success: true;
  data: AdminStatsData;
}

export interface AdminLeadUpdateResponse {
  success: true;
  message: string;
  data: SerializedLead;
  unchanged: boolean;
}

export interface AdminApiErrorResponse {
  success: false;
  message: string;
  errors?: Record<string, string>;
}
