import mongoose, { type ConnectOptions, type Mongoose } from "mongoose";
import { EnvConfigError, getMongoUri } from "@/lib/env";

interface MongooseCache {
  conn: Mongoose | null;
  promise: Promise<Mongoose> | null;
}

declare global {
  var __leaddeskMongooseCache: MongooseCache | undefined;
}

const CONNECTION_OPTIONS: ConnectOptions = {
  bufferCommands: false,
  maxPoolSize: 10,
  serverSelectionTimeoutMS: 5000,
  socketTimeoutMS: 45000,
};

function getCache(): MongooseCache {
  if (!globalThis.__leaddeskMongooseCache) {
    globalThis.__leaddeskMongooseCache = {
      conn: null,
      promise: null,
    };
  }
  return globalThis.__leaddeskMongooseCache;
}

/**
 * Redacts credentials from MongoDB URIs if present in error messages.
 */
export function sanitizeMongoErrorMessage(message: string): string {
  return message.replace(
    /(mongodb(?:\+srv)?:\/\/)([^:@\s]+):([^@\s]+)@/gi,
    "$1[REDACTED]:[REDACTED]@"
  );
}

export class DatabaseConnectionError extends Error {
  constructor(message: string, cause?: unknown) {
    super(message, cause !== undefined ? { cause } : undefined);
    this.name = "DatabaseConnectionError";
  }
}

/**
 * Establishes or reuses a cached Mongoose connection.
 * Caching both the resolved connection and the in-flight promise prevents
 * connection storms during Next.js hot reloads and concurrent requests.
 */
export async function connectToDatabase(): Promise<Mongoose> {
  const cache = getCache();

  if (cache.conn && mongoose.connection.readyState === 1) {
    return cache.conn;
  }

  // If the connection dropped after previously succeeding, clear stale state.
  if (cache.conn && mongoose.connection.readyState !== 1) {
    cache.conn = null;
  }

  if (!cache.promise) {
    let uri: string;
    try {
      uri = getMongoUri();
    } catch (error) {
      if (error instanceof EnvConfigError) {
        throw error;
      }
      throw new DatabaseConnectionError(
        "Failed to read MongoDB configuration.",
        error
      );
    }

    cache.promise = mongoose
      .connect(uri, CONNECTION_OPTIONS)
      .then((mongooseInstance) => mongooseInstance)
      .catch((error: unknown) => {
        // Clear failed promise so subsequent requests can retry connecting.
        cache.promise = null;
        cache.conn = null;
        const rawMessage =
          error instanceof Error ? error.message : "Unknown connection error";
        throw new DatabaseConnectionError(
          `MongoDB connection failed: ${sanitizeMongoErrorMessage(rawMessage)}`,
          error
        );
      });
  }

  try {
    cache.conn = await cache.promise;
    return cache.conn;
  } catch (error) {
    cache.promise = null;
    cache.conn = null;
    throw error;
  }
}

/**
 * Verifies live connectivity by issuing a ping command against MongoDB.
 * Returns the round-trip latency in milliseconds.
 */
export async function pingDatabase(): Promise<number> {
  const start = Date.now();
  const connection = await connectToDatabase();
  const db = connection.connection.db;

  if (!db) {
    throw new DatabaseConnectionError(
      "MongoDB connection is established, but no database handle is available."
    );
  }

  try {
    await db.admin().ping();
  } catch (error: unknown) {
    const rawMessage =
      error instanceof Error ? error.message : "Unknown ping error";
    throw new DatabaseConnectionError(
      `MongoDB ping failed: ${sanitizeMongoErrorMessage(rawMessage)}`,
      error
    );
  }

  return Date.now() - start;
}

/**
 * Resets the cached connection references. Useful for automated tests.
 */
export function resetDatabaseCache(): void {
  const cache = getCache();
  cache.conn = null;
  cache.promise = null;
}
