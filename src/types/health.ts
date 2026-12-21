export type DatabaseStatus = "connected" | "disconnected";

export interface HealthCheckSuccessResponse {
  status: "ok";
  database: "connected";
  latencyMs: number;
  timestamp: string;
}

export interface HealthCheckErrorResponse {
  status: "error";
  database: "disconnected";
  error: string;
  timestamp: string;
}

export type HealthCheckResponse =
  | HealthCheckSuccessResponse
  | HealthCheckErrorResponse;
