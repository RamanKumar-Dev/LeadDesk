import mongoose, { Schema, type Model } from "mongoose";

export interface RateLimitRecord {
  key: string;
  timestamps: Date[];
  lastAllowed: boolean;
  expiresAt: Date;
}

export type RateLimitModel = Model<RateLimitRecord>;

export const RateLimitSchema = new Schema<RateLimitRecord>(
  {
    key: {
      type: String,
      required: true,
      trim: true,
    },
    timestamps: {
      type: [Date],
      required: true,
      default: [],
    },
    lastAllowed: {
      type: Boolean,
      required: true,
      default: false,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
  },
  {
    timestamps: false,
    collection: "rate_limits",
  }
);

// Guarantees a single rate-limit bucket document per normalized client key.
RateLimitSchema.index({ key: 1 }, { unique: true });

// Garbage-collects inactive buckets after the rolling window expires.
// Enforcement always filters timestamps directly against the rolling-hour cutoff.
RateLimitSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const RateLimit: RateLimitModel =
  (mongoose.models.RateLimit as RateLimitModel | undefined) ||
  mongoose.model<RateLimitRecord>("RateLimit", RateLimitSchema);

export default RateLimit;
