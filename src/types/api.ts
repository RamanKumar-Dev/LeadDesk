import type { LeadStatus } from "@/types/lead";

export interface CreateLeadResponseData {
  id: string;
  name?: string;
  status: LeadStatus;
  duplicate: boolean;
}

export interface CreateLeadSuccessResponse {
  success: true;
  message: string;
  data?: CreateLeadResponseData;
}

export interface ApiErrorResponse {
  success: false;
  message: string;
  errors?: Record<string, string>;
}

export type CreateLeadApiResponse =
  | CreateLeadSuccessResponse
  | ApiErrorResponse;
