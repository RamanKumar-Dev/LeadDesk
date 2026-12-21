import type { HydratedDocument, Model } from "mongoose";
import type { LEAD_BUDGETS, LEAD_STATUSES } from "@/lib/constants";

export type LeadStatus = (typeof LEAD_STATUSES)[number];

export type LeadBudget = (typeof LEAD_BUDGETS)[number];

export interface LeadStatusHistory {
  status: LeadStatus;
  changedAt: Date;
}

export interface Lead {
  name: string;
  email: string;
  phone: string;
  company: string;
  budget: LeadBudget;
  message: string;
  status: LeadStatus;
  statusHistory: LeadStatusHistory[];
  createdAt: Date;
  updatedAt: Date;
}

export type LeadDocument = HydratedDocument<Lead>;

export type LeadModel = Model<Lead>;

export interface SerializedLeadStatusHistory {
  status: LeadStatus;
  changedAt: string;
}

export interface SerializedLead {
  id: string;
  name: string;
  email: string;
  phone: string;
  company: string;
  budget: LeadBudget;
  message: string;
  status: LeadStatus;
  statusHistory: SerializedLeadStatusHistory[];
  createdAt: string;
  updatedAt: string;
}
