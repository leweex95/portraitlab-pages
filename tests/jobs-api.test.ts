import { describe, expect, it, vi } from "vitest";
import { JobsApiClient } from "../src/api/jobs";
import { validResultReport } from "./helpers/result-report";

const API_URL = new URL("https://portraitlab-api.example.test");
const JOB_ID = "00000000-0000-4000-8000-000000000001";
const JOB = {
  job_id: JOB_ID,
  status: "QUEUED",
  created_at: "2026-11-27T12:00:00.000Z",
  expires_at: "2026-11-28T12:00:00.000Z",
  processing_started_at: null,
  completed_at: null,
  error_code: null,
};

function successFetcher(): typeof fetch {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    if (url.pathname === "/api/v1/jobs") return Response.json({ job: { ...JOB, status: "UPLOADING" } }, { status: 201 });
    if (url.pathname.endsWith("/start")) return Response.json({ job: JOB, already_started: false }, { status: 202 });
    return Response.json({ uploaded: true, size: (init?.body as Blob).size }, { status: 201 });
  }) as typeof fetch;
}

describe("authenticated image job submission", () => {
  it("creates, uploads both slots, and dispatches with bearer auth", async () => {
    const fetcher = successFetcher();
    const client = new JobsApiClient(API_URL, fetcher);
    const first = new File(["first"], "first.png", { type: "image/png" });
    const second = new File(["second"], "second.webp", { type: "image/webp" });

    await expect(client.submitImages("session-secret-in-memory", first, second)).resolves.toMatchObject(JOB);

    const calls = vi.mocked(fetcher).mock.calls;
    expect(calls).toHaveLength(4);
    expect(new URL(calls[0]![0].toString()).pathname).toBe("/api/v1/jobs");
    expect(calls[1]![1]?.method).toBe("PUT");
    expect(new URL(calls[1]![0].toString()).pathname).toBe(`/api/v1/jobs/${JOB_ID}/images/image-a`);
    expect(calls[2]![1]?.method).toBe("PUT");
    expect(new URL(calls[2]![0].toString()).pathname).toBe(`/api/v1/jobs/${JOB_ID}/images/image-b`);
    expect(new URL(calls[3]![0].toString()).pathname).toBe(`/api/v1/jobs/${JOB_ID}/start`);
    for (const [, init] of calls) {
      expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer session-secret-in-memory");
      expect(init?.credentials).toBe("omit");
    }
    expect(new Headers(calls[1]![1]?.headers).get("Content-Type")).toBe("image/png");
    expect(calls[1]![1]?.body).toBeInstanceOf(File);
    expect(JSON.parse(String(calls[0]![1]?.body))).toEqual({
      operation: { name: "face_quality", version: "1.0.0" },
    });
  });

  it("removes a partial upload job if upload or dispatch fails", async () => {
    let callIndex = 0;
    const fetcher = vi.fn(async () => {
      callIndex += 1;
      if (callIndex === 1) return Response.json({ job: { ...JOB, status: "UPLOADING" } }, { status: 201 });
      if (callIndex === 2) return Response.json({ uploaded: true }, { status: 201 });
      if (callIndex === 3) return Response.json({ error: "UPLOAD_TOO_LARGE" }, { status: 413 });
      return new Response(null, { status: 204 });
    }) as typeof fetch;
    const client = new JobsApiClient(API_URL, fetcher);
    const image = new File(["bytes"], "one.png", { type: "image/png" });

    await expect(client.submitImages("token", image, image)).rejects.toMatchObject({ code: "UPLOAD_TOO_LARGE" });
    expect(vi.mocked(fetcher).mock.calls).toHaveLength(4);
    expect(vi.mocked(fetcher).mock.calls[3]![1]?.method).toBe("DELETE");
    expect(new URL(vi.mocked(fetcher).mock.calls[3]![0].toString()).pathname).toBe(`/api/v1/jobs/${JOB_ID}`);
  });

  it("maps network and malformed response errors to stable safe codes", async () => {
    const offline = new JobsApiClient(API_URL, vi.fn(async () => {
      throw new Error("request headers must not leak");
    }) as typeof fetch);
    await expect(offline.submitImages("token", new File(["a"], "a.png", { type: "image/png" }), new File(["b"], "b.png", { type: "image/png" })))
      .rejects.toMatchObject({ code: "SERVICE_UNAVAILABLE" });

    const malformed = new JobsApiClient(API_URL, vi.fn(async () => Response.json({ job: {} })) as typeof fetch);
    await expect(malformed.submitImages("token", new File(["a"], "a.png", { type: "image/png" }), new File(["b"], "b.png", { type: "image/png" })))
      .rejects.toMatchObject({ code: "INVALID_API_RESPONSE" });
  });

  it("retrieves validated status and result with owner bearer auth", async () => {
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(input instanceof Request ? input.url : input.toString());
      if (url.pathname.endsWith("/result")) return Response.json(validResultReport);
      return Response.json({ job: JOB });
    }) as typeof fetch;
    const client = new JobsApiClient(API_URL, fetcher);

    await expect(client.getStatus("token", JOB_ID)).resolves.toMatchObject(JOB);
    await expect(client.getResult("token", JOB_ID)).resolves.toEqual(validResultReport);
    expect(new URL(vi.mocked(fetcher).mock.calls[0]![0].toString()).pathname).toBe(`/api/v1/jobs/${JOB_ID}`);
    expect(new URL(vi.mocked(fetcher).mock.calls[1]![0].toString()).pathname).toBe(`/api/v1/jobs/${JOB_ID}/result`);
    for (const [, init] of vi.mocked(fetcher).mock.calls) {
      expect(init?.method).toBe("GET");
      expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer token");
      expect(init?.credentials).toBe("omit");
    }
  });

  it("rejects malformed or cross-job result envelopes", async () => {
    const wrongJob = { ...validResultReport, job_id: "00000000-0000-4000-8000-000000000099" };
    const client = new JobsApiClient(API_URL, vi.fn(async () => Response.json(wrongJob)) as typeof fetch);
    await expect(client.getResult("token", JOB_ID)).rejects.toMatchObject({ code: "INVALID_API_RESPONSE" });
  });

  it("deletes a terminal job through the authenticated API", async () => {
    const fetcher = vi.fn(async () => new Response(null, { status: 204 })) as typeof fetch;
    const client = new JobsApiClient(API_URL, fetcher);
    await expect(client.deleteJob("token", JOB_ID)).resolves.toBeUndefined();
    const [url, init] = vi.mocked(fetcher).mock.calls[0]!;
    expect(new URL(url.toString()).pathname).toBe(`/api/v1/jobs/${JOB_ID}`);
    expect(init?.method).toBe("DELETE");
    expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer token");
  });
});
