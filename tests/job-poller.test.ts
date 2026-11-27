import { describe, expect, it, vi } from "vitest";
import { JobsApiError } from "../src/api/jobs";
import { monitorJobStatus } from "../src/api/job-poller";
import type { JobStatusResponse } from "../src/api/types";

function status(state: JobStatusResponse["status"]): JobStatusResponse {
  return {
    job_id: "00000000-0000-4000-8000-000000000001",
    status: state,
    created_at: "2026-11-27T12:00:00.000Z",
    expires_at: "2026-11-28T12:00:00.000Z",
    processing_started_at: state === "RUNNING" || state === "COMPLETED" ? "2026-11-27T12:00:01.000Z" : null,
    completed_at: state === "COMPLETED" ? "2026-11-27T12:00:04.000Z" : null,
    error_code: state === "FAILED" ? "PROCESSING_FAILED" : null,
  };
}

describe("job status polling", () => {
  it("polls queued/running states until terminal, then stops", async () => {
    const sequence = [status("RUNNING"), status("COMPLETED")];
    const readStatus = vi.fn(async () => sequence.shift()!);
    const updates: JobStatusResponse["status"][] = [];
    const pauses: number[] = [];

    const result = await monitorJobStatus(status("QUEUED"), readStatus, {
      signal: new AbortController().signal,
      onStatus: (job) => updates.push(job.status),
      initialDelayMs: 250,
      maxDelayMs: 1_000,
      pause: async (milliseconds) => { pauses.push(milliseconds); },
    });

    expect(result?.status).toBe("COMPLETED");
    expect(updates).toEqual(["QUEUED", "RUNNING", "COMPLETED"]);
    expect(readStatus).toHaveBeenCalledTimes(2);
    expect(pauses).toEqual([250, 250]);
  });

  it("backs off on transient service failures and resets after recovery", async () => {
    const sequence: Array<JobStatusResponse | Error> = [
      new JobsApiError("SERVICE_UNAVAILABLE", 503),
      status("RUNNING"),
      status("FAILED"),
    ];
    const readStatus = vi.fn(async () => {
      const next = sequence.shift()!;
      if (next instanceof Error) throw next;
      return next;
    });
    const pauses: number[] = [];
    const onRetry = vi.fn();

    const result = await monitorJobStatus(status("QUEUED"), readStatus, {
      signal: new AbortController().signal,
      onRetry,
      initialDelayMs: 250,
      maxDelayMs: 500,
      pause: async (milliseconds) => { pauses.push(milliseconds); },
    });

    expect(result?.status).toBe("FAILED");
    expect(pauses).toEqual([250, 500, 250]);
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it("does not retry authorization or other permanent client errors", async () => {
    const readStatus = vi.fn(async () => { throw new JobsApiError("UNAUTHORIZED", 401); });
    const onRetry = vi.fn();
    await expect(monitorJobStatus(status("QUEUED"), readStatus, {
      signal: new AbortController().signal,
      onRetry,
      pause: async () => {},
    })).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(onRetry).not.toHaveBeenCalled();
  });

  it("stops cleanly when the caller aborts polling", async () => {
    const controller = new AbortController();
    const readStatus = vi.fn(async () => status("RUNNING"));
    const result = await monitorJobStatus(status("QUEUED"), readStatus, {
      signal: controller.signal,
      pause: async () => { controller.abort(); },
    });
    expect(result).toBeNull();
    expect(readStatus).not.toHaveBeenCalled();
  });
});
