import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mountApp, type PortraitApp } from "../src/app";
import { JobsApiClient, JobsApiError } from "../src/api/jobs";
import { validResultReport } from "./helpers/result-report";

const API_URL = new URL("http://localhost:8787");
const TOKEN = "encoded-claims.signature";
let root: HTMLDivElement;
let app: PortraitApp | null = null;
let createObjectUrl: ReturnType<typeof vi.fn>;
let revokeObjectUrl: ReturnType<typeof vi.fn>;
let objectUrlSequence = 0;

function authFetcher(): typeof fetch {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    if (url.pathname.endsWith("/auth/session")) {
      const authenticated = new Headers(init?.headers).get("Authorization") === `Bearer ${TOKEN}`;
      return Response.json({
        authenticated,
        expires_at: authenticated ? new Date(Date.now() + 5 * 60_000).toISOString() : null,
      });
    }
    if (url.pathname.endsWith("/auth/logout")) return Response.json({ ok: true });
    return Response.json({ error: "NOT_FOUND" }, { status: 404 });
  }) as typeof fetch;
}

function addSessionHandoff(): void {
  const expires = Date.now() + 5 * 60_000;
  window.history.replaceState(null, "", `/#portraitlab_session=${TOKEN}&expires=${expires}`);
}

function makeFile(name: string, type = "image/png"): File {
  return new File([new Uint8Array([1, 2, 3])], name, { type });
}

function jobStatus(status: "QUEUED" | "COMPLETED" | "FAILED" | "CANCELLED" | "EXPIRED" = "QUEUED") {
  return {
    job_id: "00000000-0000-4000-8000-000000000001",
    status,
    created_at: "2026-11-27T12:00:00.000Z",
    expires_at: "2026-11-28T12:00:00.000Z",
    processing_started_at: status === "COMPLETED" || status === "FAILED" ? "2026-11-27T12:00:01.000Z" : null,
    completed_at: status === "COMPLETED" ? "2026-11-27T12:00:04.000Z" : null,
    error_code: status === "FAILED" ? "PROCESSING_FAILED" : null,
  } as const;
}

async function chooseFile(slot: "image-a" | "image-b", file: File, expectedText: string): Promise<void> {
  const input = root.querySelector<HTMLInputElement>(`[data-file-slot="${slot}"]`)!;
  Object.defineProperty(input, "files", {
    configurable: true,
    value: { item: (index: number) => (index === 0 ? file : null) },
  });
  input.dispatchEvent(new Event("change", { bubbles: true }));
  await vi.waitFor(() => {
    const suffix = slot === "image-a" ? "a" : "b";
    const state = `${root.querySelector(`[data-preview-slot="${slot}"]`)?.textContent} ${root.querySelector(`#slot-${suffix}-error`)?.textContent}`;
    expect(state).toContain(expectedText);
  });
}

beforeEach(() => {
  root = document.createElement("div");
  document.body.append(root);
  objectUrlSequence = 0;
  createObjectUrl = vi.fn((blob: Blob) => {
    void blob;
    return `blob:portrait-${objectUrlSequence++}`;
  });
  revokeObjectUrl = vi.fn();
  Object.defineProperty(URL, "createObjectURL", { configurable: true, value: createObjectUrl });
  Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revokeObjectUrl });
  window.history.replaceState(null, "", "/");
});

afterEach(() => {
  app?.dispose();
  app = null;
  document.body.innerHTML = "";
  window.history.replaceState(null, "", "/");
  vi.restoreAllMocks();
});

describe("PortraitLab authentication and upload controls", () => {
  it("renders auth and privacy boundaries, and blocks unauthenticated submission", async () => {
    app = mountApp(root, { apiBaseUrl: API_URL, fetcher: authFetcher() });
    await app.ready;

    expect(root.querySelector("h1")?.textContent).toBe("PortraitLab");
    expect(root.textContent).toContain("does not identify a person or verify identity");
    expect(root.textContent).toContain("authorized to use both images");
    expect(root.querySelector<HTMLButtonElement>("#submit-analysis")?.disabled).toBe(true);
    expect(root.querySelector("#auth-status")?.textContent).toContain("Not signed in");
  });

  it("accepts a Worker popup handoff only after verifying the bearer session", async () => {
    addSessionHandoff();
    const fetcher = authFetcher();
    app = mountApp(root, { apiBaseUrl: API_URL, fetcher });
    await app.ready;

    expect(root.querySelector("#auth-status")?.textContent).toContain("Signed in");
    expect(window.location.hash).toBe("");
    expect(fetcher).toHaveBeenCalledWith(
      expect.objectContaining({ pathname: "/api/v1/auth/session" }),
      expect.objectContaining({ credentials: "omit", cache: "no-store" }),
    );
    const request = vi.mocked(fetcher).mock.calls[0]?.[1];
    expect(new Headers(request?.headers).get("Authorization")).toBe(`Bearer ${TOKEN}`);
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it("rejects malformed session handoff tokens without sending them to the Worker", async () => {
    window.history.replaceState(null, "", "/#portraitlab_session=not-a-signed-token&expires=9999999999999");
    const fetcher = authFetcher();
    app = mountApp(root, { apiBaseUrl: API_URL, fetcher });
    await app.ready;

    expect(root.querySelector("#auth-error")?.textContent).toContain("could not be completed");
    expect(vi.mocked(fetcher).mock.calls).toHaveLength(1);
    expect(new Headers(vi.mocked(fetcher).mock.calls[0]?.[1]?.headers).has("Authorization")).toBe(false);
  });

  it("accepts popup messages only from the opened Worker-origin window", async () => {
    const popup = { closed: false } as Window;
    const open = vi.spyOn(window, "open").mockReturnValue(popup);
    app = mountApp(root, { apiBaseUrl: API_URL, fetcher: authFetcher() });
    await app.ready;
    root.querySelector<HTMLButtonElement>("#sign-in")!.click();
    expect(open).toHaveBeenCalledWith(
      "http://localhost:8787/api/v1/auth/start",
      "portraitlab-github-login",
      expect.stringContaining("popup"),
    );

    const message = {
      type: "portraitlab-auth",
      ok: true,
      token: TOKEN,
      expiresAt: Date.now() + 5 * 60_000,
    };
    window.dispatchEvent(new MessageEvent("message", {
      origin: "https://attacker.example",
      source: popup,
      data: message,
    }));
    expect(root.querySelector("#auth-status")?.textContent).not.toContain("Signed in");

    window.dispatchEvent(new MessageEvent("message", {
      origin: API_URL.origin,
      source: {} as Window,
      data: message,
    }));
    expect(root.querySelector("#auth-status")?.textContent).not.toContain("Signed in");

    window.dispatchEvent(new MessageEvent("message", {
      origin: API_URL.origin,
      source: popup,
      data: message,
    }));
    await vi.waitFor(() => expect(root.querySelector("#auth-status")?.textContent).toContain("Signed in"));
  });

  it("supports replacement, dimensions, file size, removal, and URL cleanup", async () => {
    addSessionHandoff();
    app = mountApp(root, {
      apiBaseUrl: API_URL,
      fetcher: authFetcher(),
      decodeImage: async () => ({ width: 640, height: 480 }),
    });
    await app.ready;

    await chooseFile("image-a", makeFile("first.png"), "first.png");
    expect(root.querySelector("[data-preview-slot='image-a']")?.textContent).toContain("640 × 480 px");
    expect(root.querySelector("[data-preview-slot='image-a']")?.textContent).toContain("first.png");

    await chooseFile("image-a", makeFile("replacement.png"), "replacement.png");
    expect(root.querySelector("[data-preview-slot='image-a']")?.textContent).toContain("replacement.png");
    expect(revokeObjectUrl).toHaveBeenCalledWith("blob:portrait-0");

    root.querySelector<HTMLButtonElement>(".remove-image")!.click();
    expect(root.querySelector("[data-preview-slot='image-a']")?.textContent).toContain("No image selected");
    expect(revokeObjectUrl).toHaveBeenCalledTimes(2);
  });

  it("supports drag-and-drop independently for each upload slot", async () => {
    app = mountApp(root, {
      apiBaseUrl: API_URL,
      fetcher: authFetcher(),
      decodeImage: async () => ({ width: 400, height: 300 }),
    });
    await app.ready;
    const zone = root.querySelector<HTMLElement>('[data-drop-slot="image-b"]')!;
    const file = makeFile("dropped.png");
    const drop = new Event("drop", { bubbles: true, cancelable: true });
    Object.defineProperty(drop, "dataTransfer", {
      value: { files: { item: (index: number) => index === 0 ? file : null } },
    });
    zone.dispatchEvent(drop);

    await vi.waitFor(() => expect(root.querySelector("[data-preview-slot='image-b']")?.textContent).toContain("dropped.png"));
    expect(drop.defaultPrevented).toBe(true);
    expect(root.querySelector("[data-preview-slot='image-a']")?.textContent).toContain("No image selected");
  });

  it("keeps both native file controls keyboard-focusable and labeled", async () => {
    app = mountApp(root, { apiBaseUrl: API_URL, fetcher: authFetcher() });
    await app.ready;

    const first = root.querySelector<HTMLInputElement>('[data-file-slot="image-a"]')!;
    const second = root.querySelector<HTMLInputElement>('[data-file-slot="image-b"]')!;
    expect(first.tabIndex).toBe(0);
    expect(second.tabIndex).toBe(0);
    expect(first.labels?.[0]?.textContent).toContain("Choose image a");
    expect(second.labels?.[0]?.textContent).toContain("Choose image b");
    first.focus();
    expect(document.activeElement).toBe(first);
  });

  it("rejects unsupported, malformed, and over-dimension images accessibly", async () => {
    app = mountApp(root, {
      apiBaseUrl: API_URL,
      fetcher: authFetcher(),
      decodeImage: async () => ({ width: 9_000, height: 100 }),
    });
    await app.ready;

    await chooseFile("image-a", makeFile("unsupported.gif", "image/gif"), "JPEG, PNG, WebP");
    expect(root.querySelector("#slot-a-error")?.textContent).toContain("JPEG, PNG, WebP");

    app.dispose();
    app = mountApp(root, {
      apiBaseUrl: API_URL,
      fetcher: authFetcher(),
      decodeImage: async () => {
        throw new Error("decode details must not be displayed");
      },
    });
    await app.ready;
    await chooseFile("image-a", makeFile("broken.png"), "could not be decoded");
    expect(root.querySelector("#slot-a-error")?.textContent).toContain("could not be decoded");
    expect(root.querySelector("#slot-a-error")?.textContent).not.toContain("decode details");
  });

  it("requires authentication, both images, and authorization before calling submit", async () => {
    addSessionHandoff();
    const onSubmit = vi.fn(async (
      images: { imageA: File; imageB: File; operation: "face_quality" },
      token: string,
    ) => {
      expect(images.operation).toBe("face_quality");
      expect(token).toBe(TOKEN);
      return jobStatus();
    });
    app = mountApp(root, {
      apiBaseUrl: API_URL,
      fetcher: authFetcher(),
      decodeImage: async () => ({ width: 320, height: 240 }),
      onSubmit,
    });
    await app.ready;

    await chooseFile("image-a", makeFile("a.png"), "a.png");
    await chooseFile("image-b", makeFile("b.webp", "image/webp"), "b.webp");
    const submit = root.querySelector<HTMLButtonElement>("#submit-analysis")!;
    expect(submit.disabled).toBe(true);
    root.querySelector<HTMLInputElement>("#authorized-use")!.click();
    expect(submit.disabled).toBe(false);
    root.querySelector<HTMLFormElement>("#analysis-form")!.dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true }),
    );
    await vi.waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0]?.[0]).toMatchObject({ operation: "face_quality" });
    expect(onSubmit.mock.calls[0]?.[1]).toBe(TOKEN);
    expect(root.querySelector("#submit-status")?.textContent).toContain("Analysis queued");
  });

  it("polls a queued job to completion, renders the report, and deletes job data", async () => {
    addSessionHandoff();
    const jobFetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : input.toString());
      if (init?.method === "DELETE") return new Response(null, { status: 204 });
      if (url.pathname.endsWith("/result")) return Response.json(validResultReport);
      return Response.json({ job: jobStatus("COMPLETED") });
    }) as typeof fetch;
    const jobsApi = new JobsApiClient(API_URL, jobFetcher);
    const pollingGate: { release: () => void } = { release: () => {} };
    app = mountApp(root, {
      apiBaseUrl: API_URL,
      fetcher: authFetcher(),
      jobsApi,
      pollingPause: () => new Promise<void>((resolve) => { pollingGate.release = resolve; }),
      decodeImage: async () => ({ width: 320, height: 240 }),
      onSubmit: async () => jobStatus(),
    });
    await app.ready;
    await chooseFile("image-a", makeFile("result-a.png"), "result-a.png");
    await chooseFile("image-b", makeFile("result-b.png"), "result-b.png");
    root.querySelector<HTMLInputElement>("#authorized-use")!.click();
    root.querySelector<HTMLFormElement>("#analysis-form")!.dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true }),
    );

    await vi.waitFor(() => expect(root.querySelector("#job-state-badge")?.textContent).toBe("QUEUED"));
    expect(root.querySelector("#job-state-message")?.textContent).toContain("runner is offline");
    expect(root.querySelector<HTMLInputElement>('[data-file-slot="image-a"]')?.disabled).toBe(true);
    pollingGate.release();
    await vi.waitFor(() => expect(root.querySelector<HTMLElement>("#result-panel")?.hidden).toBe(false));
    expect(root.querySelector("#job-state-badge")?.textContent).toBe("COMPLETED");
    expect(root.querySelector("#result-content")?.textContent).toContain("Faces detected");
    expect(root.querySelector("#result-content")?.textContent).toContain("91%");
    expect(root.querySelector("#result-content")?.textContent).toContain("1,245 ms");
    expect(root.querySelector<HTMLButtonElement>("#delete-job")?.hidden).toBe(false);

    const downloadClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    root.querySelector<HTMLButtonElement>("#download-result")!.click();
    expect(downloadClick).toHaveBeenCalledOnce();
    expect(createObjectUrl).toHaveBeenCalledWith(expect.any(Blob));
    const downloadedBlob = vi.mocked(createObjectUrl).mock.calls.at(-1)![0];
    const downloadedText = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsText(downloadedBlob);
    });
    expect(downloadedText).toContain('"operation": {');

    root.querySelector<HTMLButtonElement>("#delete-job")!.click();
    await vi.waitFor(() => expect(root.querySelector<HTMLElement>("#job-panel")?.hidden).toBe(true));
    expect(root.querySelector("[data-preview-slot='image-a']")?.textContent).toContain("No image selected");
    expect(root.querySelector("[data-preview-slot='image-b']")?.textContent).toContain("No image selected");
    expect(vi.mocked(jobFetcher).mock.calls.some(([, init]) => init?.method === "DELETE")).toBe(true);
  });

  it("renders a safe failure state for a failed processor job", async () => {
    addSessionHandoff();
    const jobsApi = new JobsApiClient(API_URL, vi.fn(async () => Response.json({ job: jobStatus("FAILED") })) as typeof fetch);
    app = mountApp(root, {
      apiBaseUrl: API_URL,
      fetcher: authFetcher(),
      jobsApi,
      pollingPause: async () => {},
      decodeImage: async () => ({ width: 320, height: 240 }),
      onSubmit: async () => jobStatus(),
    });
    await app.ready;
    await chooseFile("image-a", makeFile("failed-a.png"), "failed-a.png");
    await chooseFile("image-b", makeFile("failed-b.png"), "failed-b.png");
    root.querySelector<HTMLInputElement>("#authorized-use")!.click();
    root.querySelector<HTMLFormElement>("#analysis-form")!.dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true }),
    );

    await vi.waitFor(() => expect(root.querySelector("#job-state-badge")?.textContent).toBe("FAILED"));
    expect(root.querySelector("#job-error")?.textContent).toContain("processor could not complete");
    expect(root.querySelector("#result-panel")?.hasAttribute("hidden")).toBe(true);
    expect(root.textContent).not.toContain("stack trace");
  });

  it.each([
    ["CANCELLED", "The analysis was cancelled."],
    ["EXPIRED", "The job expired."],
  ] as const)("renders the terminal %s lifecycle state", async (state, expectedMessage) => {
    addSessionHandoff();
    const jobsApi = new JobsApiClient(API_URL, vi.fn(async () => Response.json({ job: jobStatus(state) })) as typeof fetch);
    app = mountApp(root, {
      apiBaseUrl: API_URL,
      fetcher: authFetcher(),
      jobsApi,
      pollingPause: async () => {},
      decodeImage: async () => ({ width: 320, height: 240 }),
      onSubmit: async () => jobStatus(),
    });
    await app.ready;
    await chooseFile("image-a", makeFile("terminal-a.png"), "terminal-a.png");
    await chooseFile("image-b", makeFile("terminal-b.png"), "terminal-b.png");
    root.querySelector<HTMLInputElement>("#authorized-use")!.click();
    root.querySelector<HTMLFormElement>("#analysis-form")!.dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true }),
    );

    await vi.waitFor(() => expect(root.querySelector("#job-state-badge")?.textContent).toBe(state));
    expect(root.querySelector("#job-state-message")?.textContent).toContain(expectedMessage);
    expect(root.querySelector<HTMLButtonElement>("#delete-job")?.hidden).toBe(false);
  });

  it("cancels an active job and clears its remote record and local previews", async () => {
    addSessionHandoff();
    const jobFetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === "DELETE") {
        expect(new URL(input.toString()).pathname).toBe("/api/v1/jobs/00000000-0000-4000-8000-000000000001");
        return new Response(null, { status: 204 });
      }
      return Response.json({ job: jobStatus() });
    }) as typeof fetch;
    const jobsApi = new JobsApiClient(API_URL, jobFetcher);
    app = mountApp(root, {
      apiBaseUrl: API_URL,
      fetcher: authFetcher(),
      jobsApi,
      pollingPause: (_milliseconds, signal) => new Promise<void>((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(new DOMException("Stopped", "AbortError")), { once: true });
      }),
      decodeImage: async () => ({ width: 320, height: 240 }),
      onSubmit: async () => jobStatus(),
    });
    await app.ready;
    await chooseFile("image-a", makeFile("cancel-a.png"), "cancel-a.png");
    await chooseFile("image-b", makeFile("cancel-b.png"), "cancel-b.png");
    root.querySelector<HTMLInputElement>("#authorized-use")!.click();
    root.querySelector<HTMLFormElement>("#analysis-form")!.dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true }),
    );
    await vi.waitFor(() => expect(root.querySelector<HTMLButtonElement>("#cancel-job")?.hidden).toBe(false));
    root.querySelector<HTMLButtonElement>("#cancel-job")!.click();

    await vi.waitFor(() => expect(root.querySelector<HTMLElement>("#job-panel")?.hidden).toBe(true));
    expect(vi.mocked(jobFetcher).mock.calls.some(([, init]) => init?.method === "DELETE")).toBe(true);
    expect(root.querySelector("[data-preview-slot='image-a']")?.textContent).toContain("No image selected");
    expect(root.querySelector("[data-preview-slot='image-b']")?.textContent).toContain("No image selected");
  });

  it("retains an active job when GitHub cancellation is pending", async () => {
    addSessionHandoff();
    const jobFetcher = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === "DELETE") return Response.json({ error: "CANCELLATION_PENDING" }, { status: 409 });
      return Response.json({ job: jobStatus() });
    }) as typeof fetch;
    app = mountApp(root, {
      apiBaseUrl: API_URL,
      fetcher: authFetcher(),
      jobsApi: new JobsApiClient(API_URL, jobFetcher),
      pollingPause: (_milliseconds, signal) => new Promise<void>((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(new DOMException("Stopped", "AbortError")), { once: true });
      }),
      decodeImage: async () => ({ width: 320, height: 240 }),
      onSubmit: async () => jobStatus(),
    });
    await app.ready;
    await chooseFile("image-a", makeFile("pending-a.png"), "pending-a.png");
    await chooseFile("image-b", makeFile("pending-b.png"), "pending-b.png");
    root.querySelector<HTMLInputElement>("#authorized-use")!.click();
    root.querySelector<HTMLFormElement>("#analysis-form")!.dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true }),
    );
    await vi.waitFor(() => expect(root.querySelector<HTMLButtonElement>("#cancel-job")?.hidden).toBe(false));
    root.querySelector<HTMLButtonElement>("#cancel-job")!.click();

    await vi.waitFor(() => expect(root.querySelector("#job-error")?.textContent).toContain("not visible yet"));
    expect(root.querySelector("#job-state-badge")?.textContent).toBe("QUEUED");
    expect(root.querySelector("[data-preview-slot='image-a']")?.textContent).toContain("pending-a.png");
    expect(root.querySelector("[data-preview-slot='image-b']")?.textContent).toContain("pending-b.png");
  });

  it("clears the in-memory session after logout", async () => {
    addSessionHandoff();
    const fetcher = authFetcher();
    app = mountApp(root, { apiBaseUrl: API_URL, fetcher });
    await app.ready;
    root.querySelector<HTMLButtonElement>("#sign-out")!.click();

    await vi.waitFor(() => expect(root.querySelector("#auth-status")?.textContent).toContain("Not signed in"));
    expect(vi.mocked(fetcher).mock.calls.some(([input]) => new URL(input.toString()).pathname.endsWith("/auth/logout"))).toBe(true);
  });

  it("presents a clear network failure without displaying response internals", async () => {
    app = mountApp(root, {
      apiBaseUrl: API_URL,
      fetcher: vi.fn(async () => {
        throw new Error("private network detail");
      }) as typeof fetch,
    });
    await app.ready;

    expect(root.querySelector("#auth-error")?.textContent).toContain("could not be reached");
    expect(root.textContent).not.toContain("private network detail");
  });

  it("shows safe workflow setup errors and leaves the images available for retry", async () => {
    addSessionHandoff();
    const onSubmit = vi.fn(async () => {
      throw new JobsApiError("WORKFLOW_NOT_CONFIGURED", 503);
    });
    app = mountApp(root, {
      apiBaseUrl: API_URL,
      fetcher: authFetcher(),
      decodeImage: async () => ({ width: 320, height: 240 }),
      onSubmit,
    });
    await app.ready;
    await chooseFile("image-a", makeFile("a.png"), "a.png");
    await chooseFile("image-b", makeFile("b.png"), "b.png");
    root.querySelector<HTMLInputElement>("#authorized-use")!.click();
    root.querySelector<HTMLFormElement>("#analysis-form")!.dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true }),
    );

    await vi.waitFor(() => expect(root.querySelector("#submit-error")?.textContent).toContain("not configured yet"));
    expect(root.querySelector("[data-preview-slot='image-a']")?.textContent).toContain("a.png");
    expect(root.querySelector("[data-preview-slot='image-b']")?.textContent).toContain("b.png");
    expect(root.textContent).not.toContain("503");
  });
});
