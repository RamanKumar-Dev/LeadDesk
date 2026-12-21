import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import mongoose from "mongoose";
import { EnvConfigError } from "@/lib/env";
import {
  DatabaseConnectionError,
  connectToDatabase,
  resetDatabaseCache,
  sanitizeMongoErrorMessage,
} from "@/lib/mongodb";

describe("mongodb helper", () => {
  const originalMongoUri = process.env.MONGODB_URI;

  beforeEach(() => {
    resetDatabaseCache();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    if (originalMongoUri === undefined) {
      delete process.env.MONGODB_URI;
    } else {
      process.env.MONGODB_URI = originalMongoUri;
    }
    resetDatabaseCache();
  });

  it("redacts credentials from MongoDB connection error messages", () => {
    const raw =
      "Failed to connect to mongodb+srv://alice:s3cr3tPass@cluster0.example.mongodb.net/leaddesk";
    expect(sanitizeMongoErrorMessage(raw)).toBe(
      "Failed to connect to mongodb+srv://[REDACTED]:[REDACTED]@cluster0.example.mongodb.net/leaddesk"
    );
  });

  it("throws EnvConfigError when MONGODB_URI is missing", async () => {
    delete process.env.MONGODB_URI;
    await expect(connectToDatabase()).rejects.toBeInstanceOf(EnvConfigError);
  });

  it("caches both connection promise and resolved connection", async () => {
    process.env.MONGODB_URI =
      "mongodb+srv://user:pass@cluster0.example.mongodb.net/leaddesk";

    const connectSpy = vi
      .spyOn(mongoose, "connect")
      .mockResolvedValue(mongoose);
    const readyStateSpy = vi
      .spyOn(mongoose.connection, "readyState", "get")
      .mockReturnValue(1);

    const [first, second] = await Promise.all([
      connectToDatabase(),
      connectToDatabase(),
    ]);
    const third = await connectToDatabase();

    expect(first).toBe(mongoose);
    expect(second).toBe(mongoose);
    expect(third).toBe(mongoose);
    expect(connectSpy).toHaveBeenCalledTimes(1);

    readyStateSpy.mockRestore();
  });

  it("clears the cached promise after a failed connection so retries work", async () => {
    process.env.MONGODB_URI =
      "mongodb+srv://user:pass@cluster0.example.mongodb.net/leaddesk";

    const connectSpy = vi
      .spyOn(mongoose, "connect")
      .mockRejectedValueOnce(new Error("ECONNREFUSED"))
      .mockResolvedValueOnce(mongoose);

    await expect(connectToDatabase()).rejects.toBeInstanceOf(
      DatabaseConnectionError
    );

    const readyStateSpy = vi
      .spyOn(mongoose.connection, "readyState", "get")
      .mockReturnValue(1);

    const conn = await connectToDatabase();
    expect(conn).toBe(mongoose);
    expect(connectSpy).toHaveBeenCalledTimes(2);

    readyStateSpy.mockRestore();
  });
});
