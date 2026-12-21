import { beforeEach, describe, expect, it, vi } from "vitest";
import mongoose from "mongoose";

vi.mock("@/lib/mongodb", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/mongodb")>();
  return {
    ...actual,
    connectToDatabase: vi.fn(),
  };
});

vi.mock("@/models/Lead", () => ({
  default: {
    create: vi.fn(),
  },
}));

import { POST } from "@/app/api/leads/route";
import { connectToDatabase } from "@/lib/mongodb";
import Lead from "@/models/Lead";

const validPayload = {
  name: "Raman Kumar",
  email: "Raman@Example.COM",
  phone: "9876543210",
  company: "Example Technologies",
  budget: "₹1L – ₹5L",
  message: "I am interested in your services for our upcoming launch.",
};

function createJsonRequest(body: unknown): Request {
  return new Request("http://localhost:3000/api/leads", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("POST /api/leads", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("creates a lead for a valid request and returns HTTP 201 with id and status", async () => {
    const fakeId = new mongoose.Types.ObjectId("65f1a2b3c4d5e6f7a8b9c0d1");
    vi.mocked(connectToDatabase).mockResolvedValueOnce(mongoose);
    vi.mocked(Lead.create).mockResolvedValueOnce({
      _id: fakeId,
      name: "Raman Kumar",
      status: "new",
    } as never);

    const response = await POST(createJsonRequest(validPayload));
    const body = await response.json();

    expect(response.status).toBe(201);
    expect(body).toEqual({
      success: true,
      message: "Your enquiry has been submitted successfully.",
      data: {
        id: fakeId.toString(),
        name: "Raman Kumar",
        status: "new",
      },
    });

    expect(connectToDatabase).toHaveBeenCalledTimes(1);
    expect(Lead.create).toHaveBeenCalledWith({
      name: "Raman Kumar",
      email: "raman@example.com",
      phone: "9876543210",
      company: "Example Technologies",
      budget: "₹1L – ₹5L",
      message: "I am interested in your services for our upcoming launch.",
    });
  });

  it("returns HTTP 400 for an invalid email", async () => {
    const response = await POST(
      createJsonRequest({ ...validPayload, email: "invalid-email" })
    );
    const body = await response.json();

    expect(response.status).toBe(400);
    expect(body.success).toBe(false);
    expect(body.message).toBe("Validation failed.");
    expect(body.errors?.email).toBeDefined();
    expect(connectToDatabase).not.toHaveBeenCalled();
    expect(Lead.create).not.toHaveBeenCalled();
  });

  it("returns HTTP 400 for an invalid Indian phone number", async () => {
    const response = await POST(
      createJsonRequest({ ...validPayload, phone: "5123456789" })
    );
    const body = await response.json();

    expect(response.status).toBe(400);
    expect(body.success).toBe(false);
    expect(body.errors?.phone).toBeDefined();
    expect(Lead.create).not.toHaveBeenCalled();
  });

  it("returns HTTP 400 when required fields are missing", async () => {
    const response = await POST(createJsonRequest({}));
    const body = await response.json();

    expect(response.status).toBe(400);
    expect(body.success).toBe(false);
    expect(body.errors?.name).toBeDefined();
    expect(body.errors?.email).toBeDefined();
    expect(body.errors?.phone).toBeDefined();
    expect(body.errors?.company).toBeDefined();
    expect(body.errors?.budget).toBeDefined();
    expect(body.errors?.message).toBeDefined();
    expect(Lead.create).not.toHaveBeenCalled();
  });

  it("returns HTTP 400 for an invalid budget option", async () => {
    const response = await POST(
      createJsonRequest({ ...validPayload, budget: "₹1Cr+" })
    );
    const body = await response.json();

    expect(response.status).toBe(400);
    expect(body.success).toBe(false);
    expect(body.errors?.budget).toBeDefined();
    expect(Lead.create).not.toHaveBeenCalled();
  });

  it("returns HTTP 400 for client-supplied server-managed fields", async () => {
    const response = await POST(
      createJsonRequest({ ...validPayload, status: "qualified" })
    );
    const body = await response.json();

    expect(response.status).toBe(400);
    expect(body.success).toBe(false);
    expect(Lead.create).not.toHaveBeenCalled();
  });

  it("returns HTTP 400 for malformed JSON", async () => {
    const request = new Request("http://localhost:3000/api/leads", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{not valid json",
    });

    const response = await POST(request);
    const body = await response.json();

    expect(response.status).toBe(400);
    expect(body).toEqual({
      success: false,
      message: "Invalid JSON payload.",
    });
    expect(connectToDatabase).not.toHaveBeenCalled();
  });

  it("returns HTTP 500 without leaking internal details on database failure", async () => {
    vi.mocked(connectToDatabase).mockResolvedValueOnce(mongoose);
    vi.mocked(Lead.create).mockRejectedValueOnce(
      new Error("MongoServerError: secret internal failure")
    );

    const response = await POST(createJsonRequest(validPayload));
    const body = await response.json();

    expect(response.status).toBe(500);
    expect(body).toEqual({
      success: false,
      message: "Something went wrong. Please try again later.",
    });
    expect(JSON.stringify(body)).not.toContain("secret internal failure");
  });
});
