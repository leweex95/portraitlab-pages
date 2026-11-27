import { isProcessingResultReport } from "./types";
import type { CreateJobResponse, JobStatusResponse, ProcessingResultReport, StartJobResponse } from "./types";

const API_PREFIX = "/api/v1";
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const JOB_STATES = new Set([
  "CREATED", "UPLOADING", "READY", "QUEUED", "RUNNING", "COMPLETED", "FAILED", "CANCELLED", "EXPIRED",
]);

export class JobsApiError extends Error {
  constructor(readonly code: string, readonly status: number | null = null) {
    super(code);
    this.name = "JobsApiError";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isJob(value: unknown): value is CreateJobResponse["job"] {
  if (!isRecord(value)) return false;
  return (
    typeof value.job_id === "string" && UUID_PATTERN.test(value.job_id) &&
    typeof value.status === "string" && JOB_STATES.has(value.status) &&
    typeof value.created_at === "string" &&
    typeof value.expires_at === "string" &&
    (typeof value.processing_started_at === "string" || value.processing_started_at === null) &&
    (typeof value.completed_at === "string" || value.completed_at === null) &&
    (typeof value.error_code === "string" || value.error_code === null)
  );
}

export class JobsApiClient {
  constructor(
    private readonly baseUrl: URL,
    private readonly fetcher: typeof fetch = globalThis.fetch.bind(globalThis),
  ) {}

  async submitImages(token: string, imageA: File, imageB: File): Promise<StartJobResponse["job"]> {
    const job = await this.create(token);
    try {
      await this.upload(token, job.job_id, "image-a", imageA);
      await this.upload(token, job.job_id, "image-b", imageB);
      return await this.start(token, job.job_id);
    } catch (error) {
      await this.removeIncompleteJob(token, job.job_id);
      throw error;
    }
  }

  async getStatus(token: string, jobId: string): Promise<JobStatusResponse> {
    const payload = await this.request("GET", `/jobs/${encodeURIComponent(jobId)}`, token);
    if (!isRecord(payload) || !isJob(payload.job)) throw new JobsApiError("INVALID_API_RESPONSE");
    return payload.job;
  }

  async getResult(token: string, jobId: string): Promise<ProcessingResultReport> {
    const payload = await this.request("GET", `/jobs/${encodeURIComponent(jobId)}/result`, token);
    if (!isProcessingResultReport(payload) || payload.job_id !== jobId) {
      throw new JobsApiError("INVALID_API_RESPONSE");
    }
    return payload;
  }

  async deleteJob(token: string, jobId: string): Promise<void> {
    await this.request("DELETE", `/jobs/${encodeURIComponent(jobId)}`, token);
  }

  private async create(token: string): Promise<CreateJobResponse["job"]> {
    const payload = await this.request(
      "POST",
      "/jobs",
      token,
      { "Content-Type": "application/json" },
      JSON.stringify({ operation: { name: "face_quality", version: "1.0.0" } }),
    );
    if (!isRecord(payload) || !isJob(payload.job)) throw new JobsApiError("INVALID_API_RESPONSE");
    return payload.job;
  }

  private async upload(token: string, jobId: string, slot: "image-a" | "image-b", file: File): Promise<void> {
    await this.request(
      "PUT",
      `/jobs/${encodeURIComponent(jobId)}/images/${slot}`,
      token,
      { "Content-Type": file.type.toLowerCase() },
      file,
    );
  }

  private async start(token: string, jobId: string): Promise<StartJobResponse["job"]> {
    const payload = await this.request("POST", `/jobs/${encodeURIComponent(jobId)}/start`, token);
    if (!isRecord(payload) || !isJob(payload.job) || typeof payload.already_started !== "boolean") {
      throw new JobsApiError("INVALID_API_RESPONSE");
    }
    return payload.job;
  }

  private async removeIncompleteJob(token: string, jobId: string): Promise<void> {
    try {
      await this.fetcher(new URL(`${API_PREFIX}/jobs/${encodeURIComponent(jobId)}`, this.baseUrl.origin), {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
        credentials: "omit",
      });
    } catch {
      // The Worker also expires abandoned uploads; never mask the original submission error.
    }
  }

  private async request(
    method: "GET" | "POST" | "PUT" | "DELETE",
    path: string,
    token: string,
    extraHeaders: Record<string, string> = {},
    body?: BodyInit,
  ): Promise<unknown> {
    let response: Response;
    try {
      response = await this.fetcher(new URL(`${API_PREFIX}${path}`, this.baseUrl.origin), {
        method,
        headers: { Accept: "application/json", Authorization: `Bearer ${token}`, ...extraHeaders },
        body,
        cache: "no-store",
        credentials: "omit",
      });
    } catch {
      throw new JobsApiError("SERVICE_UNAVAILABLE");
    }

    let payload: unknown = null;
    if (response.status !== 204) {
      try {
        payload = await response.json();
      } catch {
        if (response.ok) throw new JobsApiError("INVALID_API_RESPONSE", response.status);
      }
    }
    if (!response.ok) {
      const code = isRecord(payload) && typeof payload.error === "string" ? payload.error : "REQUEST_FAILED";
      throw new JobsApiError(code, response.status);
    }
    return payload;
  }
}
