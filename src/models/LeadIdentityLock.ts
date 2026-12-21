import mongoose, { Schema, type Model, type Types } from "mongoose";

export interface LeadIdentityLock {
  key: string;
  leadId: Types.ObjectId;
  leadCreatedAt: Date;
  expiresAt: Date;
}

export type LeadIdentityLockModel = Model<LeadIdentityLock>;

export const LeadIdentityLockSchema = new Schema<LeadIdentityLock>(
  {
    key: {
      type: String,
      required: true,
      trim: true,
    },
    leadId: {
      type: Schema.Types.ObjectId,
      ref: "Lead",
      required: true,
    },
    leadCreatedAt: {
      type: Date,
      required: true,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
  },
  {
    timestamps: false,
    collection: "lead_identity_locks",
  }
);

// Enforces mutual exclusion across concurrent requests sharing the same
// normalized email OR phone identity key.
LeadIdentityLockSchema.index({ key: 1 }, { unique: true });

// Garbage-collects stale lock records after the 24-hour window plus buffer.
// Application logic always checks leadCreatedAt directly against the 24h cutoff.
LeadIdentityLockSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const LeadIdentityLockModelRef: LeadIdentityLockModel =
  (mongoose.models.LeadIdentityLock as LeadIdentityLockModel | undefined) ||
  mongoose.model<LeadIdentityLock>("LeadIdentityLock", LeadIdentityLockSchema);

export default LeadIdentityLockModelRef;
