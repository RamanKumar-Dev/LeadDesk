import mongoose, { Schema, type Model, type Types } from "mongoose";
import type { LeadBudget, LeadStatus } from "@/types/lead";

export const WEBHOOK_EVENT_STATUSES = [
  "pending",
  "processing",
  "delivered",
  "failed",
] as const;

export type WebhookEventStatus = (typeof WEBHOOK_EVENT_STATUSES)[number];

export interface QualifiedLeadWebhookPayload {
  event: "lead.qualified";
  eventId: string;
  timestamp: string;
  data: {
    leadId: string;
    name: string;
    email: string;
    phone: string;
    company: string;
    budget: LeadBudget;
    message: string;
    status: LeadStatus;
  };
}

export interface WebhookEventRecord {
  eventId: string;
  event: string;
  leadId: Types.ObjectId;
  payload: QualifiedLeadWebhookPayload;
  status: WebhookEventStatus;
  attempts: number;
  maxAttempts: number;
  nextAttemptAt: Date;
  lastAttemptAt: Date | null;
  deliveredAt: Date | null;
  leaseExpiresAt: Date | null;
  lastError: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export type WebhookEventModel = Model<WebhookEventRecord>;

export const WebhookEventSchema = new Schema<WebhookEventRecord>(
  {
    eventId: {
      type: String,
      required: true,
      trim: true,
    },
    event: {
      type: String,
      required: true,
      trim: true,
      default: "lead.qualified",
    },
    leadId: {
      type: Schema.Types.ObjectId,
      ref: "Lead",
      required: true,
    },
    payload: {
      type: Schema.Types.Mixed,
      required: true,
    },
    status: {
      type: String,
      enum: {
        values: WEBHOOK_EVENT_STATUSES,
        message: "Invalid webhook event status.",
      },
      required: true,
      default: "pending",
    },
    attempts: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
    },
    maxAttempts: {
      type: Number,
      required: true,
      min: 1,
      default: 5,
    },
    nextAttemptAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
    lastAttemptAt: {
      type: Date,
      default: null,
    },
    deliveredAt: {
      type: Date,
      default: null,
    },
    leaseExpiresAt: {
      type: Date,
      default: null,
    },
    lastError: {
      type: String,
      default: null,
      maxlength: 500,
    },
  },
  {
    timestamps: true,
    collection: "webhook_events",
  }
);

// Guarantees unique event IDs across all webhook outbox entries.
WebhookEventSchema.index({ eventId: 1 }, { unique: true });

// Supports fast worker polling of due pending events.
WebhookEventSchema.index({ status: 1, nextAttemptAt: 1 });

// Supports fast recovery of crashed/expired processing leases.
WebhookEventSchema.index({ status: 1, leaseExpiresAt: 1 });

export const WebhookEvent: WebhookEventModel =
  (mongoose.models.WebhookEvent as WebhookEventModel | undefined) ||
  mongoose.model<WebhookEventRecord>("WebhookEvent", WebhookEventSchema);

export default WebhookEvent;
