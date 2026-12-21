import { z } from "zod";

const serverEnvSchema = z.object({
  MONGODB_URI: z
    .string()
    .min(1, "MONGODB_URI is required")
    .refine(
      (value) =>
        value.startsWith("mongodb://") || value.startsWith("mongodb+srv://"),
      "MONGODB_URI must start with mongodb:// or mongodb+srv://"
    ),
  ADMIN_PASSWORD: z.string().min(8, "ADMIN_PASSWORD must be at least 8 characters"),
  SESSION_SECRET: z
    .string()
    .min(32, "SESSION_SECRET must be at least 32 characters"),
  WEBHOOK_URL: z
    .string()
    .min(1)
    .refine((value) => {
      try {
        const parsed = new URL(value);
        return parsed.protocol === "http:" || parsed.protocol === "https:";
      } catch {
        return false;
      }
    }, "WEBHOOK_URL must be a valid HTTP or HTTPS URL")
    .optional(),
  CRON_SECRET: z.string().min(16, "CRON_SECRET must be at least 16 characters"),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

export class EnvConfigError extends Error {
  public readonly missingKeys: string[];

  constructor(message: string, missingKeys: string[] = []) {
    super(message);
    this.name = "EnvConfigError";
    this.missingKeys = missingKeys;
  }
}

function getEnvValue(key: keyof ServerEnv): string | undefined {
  const raw = process.env[key];
  if (typeof raw !== "string") {
    return undefined;
  }
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/**
 * Validates and returns the MongoDB connection URI.
 * Validated lazily so routes and build steps that do not touch MongoDB
 * can execute without requiring every secret upfront.
 */
export function getMongoUri(): string {
  const result = serverEnvSchema.shape.MONGODB_URI.safeParse(
    getEnvValue("MONGODB_URI")
  );

  if (!result.success) {
    throw new EnvConfigError(
      "MONGODB_URI environment variable is missing or invalid.",
      ["MONGODB_URI"]
    );
  }

  return result.data;
}

/**
 * Validates and returns the full server environment configuration.
 * Intended strictly for server-side execution.
 */
export function getServerEnv(): ServerEnv {
  const result = serverEnvSchema.safeParse({
    MONGODB_URI: getEnvValue("MONGODB_URI"),
    ADMIN_PASSWORD: getEnvValue("ADMIN_PASSWORD"),
    SESSION_SECRET: getEnvValue("SESSION_SECRET"),
    WEBHOOK_URL: getEnvValue("WEBHOOK_URL"),
    CRON_SECRET: getEnvValue("CRON_SECRET"),
  });

  if (!result.success) {
    const invalidKeys = Array.from(
      new Set(result.error.issues.map((issue) => String(issue.path[0] ?? "unknown")))
    );
    throw new EnvConfigError(
      `Invalid or missing environment variables: ${invalidKeys.join(", ")}`,
      invalidKeys
    );
  }

  return result.data;
}
