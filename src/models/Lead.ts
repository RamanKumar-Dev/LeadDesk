import mongoose, { Schema } from "mongoose";
import {
  INDIAN_MOBILE_REGEX,
  LEAD_BUDGETS,
  LEAD_FIELD_LIMITS,
  LEAD_STATUSES,
} from "@/lib/constants";
import type {
  Lead as LeadRecord,
  LeadModel,
  LeadStatus,
  LeadStatusHistory,
} from "@/types/lead";

const StatusHistorySchema = new Schema<LeadStatusHistory>(
  {
    status: {
      type: String,
      enum: {
        values: LEAD_STATUSES,
        message: "Status history entry must be a valid lead status.",
      },
      required: [true, "Status history entry requires a status."],
    },
    changedAt: {
      type: Date,
      required: [true, "Status history entry requires a timestamp."],
      default: Date.now,
    },
  },
  {
    _id: false,
  }
);

function buildInitialStatusHistory(this: {
  status?: LeadStatus;
  createdAt?: Date;
}): LeadStatusHistory[] {
  return [
    {
      status: this.status ?? "new",
      changedAt: this.createdAt ?? new Date(),
    },
  ];
}

export const LeadSchema = new Schema<LeadRecord>(
  {
    name: {
      type: String,
      required: [true, "Name is required."],
      trim: true,
      minlength: [
        LEAD_FIELD_LIMITS.NAME_MIN,
        `Name must be at least ${LEAD_FIELD_LIMITS.NAME_MIN} characters.`,
      ],
      maxlength: [
        LEAD_FIELD_LIMITS.NAME_MAX,
        `Name must be at most ${LEAD_FIELD_LIMITS.NAME_MAX} characters.`,
      ],
    },
    email: {
      type: String,
      required: [true, "Email is required."],
      lowercase: true,
      trim: true,
    },
    phone: {
      type: String,
      required: [true, "Phone number is required."],
      trim: true,
      validate: {
        validator: (value: string) => INDIAN_MOBILE_REGEX.test(value),
        message:
          "Phone number must be a valid 10-digit Indian mobile number starting with 6, 7, 8, or 9.",
      },
    },
    company: {
      type: String,
      required: [true, "Company name is required."],
      trim: true,
    },
    budget: {
      type: String,
      required: [true, "Budget is required."],
      enum: {
        values: LEAD_BUDGETS,
        message: `Budget must be one of: ${LEAD_BUDGETS.join(", ")}.`,
      },
    },
    message: {
      type: String,
      required: [true, "Message is required."],
      trim: true,
      maxlength: [
        LEAD_FIELD_LIMITS.MESSAGE_MAX,
        `Message must be at most ${LEAD_FIELD_LIMITS.MESSAGE_MAX} characters.`,
      ],
    },
    status: {
      type: String,
      required: [true, "Status is required."],
      enum: {
        values: LEAD_STATUSES,
        message: `Status must be one of: ${LEAD_STATUSES.join(", ")}.`,
      },
      default: "new",
    },
    statusHistory: {
      type: [StatusHistorySchema],
      required: true,
      default: buildInitialStatusHistory,
    },
  },
  {
    timestamps: true,
    collection: "leads",
  }
);

// Non-unique indexes to support 24-hour deduplication lookups (email OR phone)
// while allowing repeat submissions outside the 24-hour window.
LeadSchema.index({ email: 1 });
LeadSchema.index({ phone: 1 });

// Supports default newest-first listing and date-range queries.
LeadSchema.index({ createdAt: -1 });

// Supports filtering leads by workflow status and budget tier.
LeadSchema.index({ status: 1 });
LeadSchema.index({ budget: 1 });

// Compound index optimizes common dashboard query: filter by status, sort newest first.
LeadSchema.index({ status: 1, createdAt: -1 });

export const Lead: LeadModel =
  (mongoose.models.Lead as LeadModel | undefined) ||
  mongoose.model<LeadRecord>("Lead", LeadSchema);

export default Lead;
