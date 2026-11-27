import { describe, expect, it, vi } from "vitest";
import { AuthApiClient, AuthApiError, isAuthHandoff } from "../src/api/auth";

const API_URL = new URL("https://portraitlab-api.example.test/base");

describe("Worker authentication client", () => {
  it("builds an origin-rooted popup URL and validates its handoff shape", () => {
    const client = new AuthApiClient(API_URL, vi.fn() as typeof fetch);
    expect(client.startUrl).toBe("https://portraitlab-api.example.test/api/v1/auth/start");
    expect(isAuthHandoff({
      type: "portraitlab-auth",
      ok: true,
      token: "encoded-claims.signature",
      expiresAt: Date.now() + 60_000,
    })).toBe(true);
    expect(isAuthHandoff({ type: "portraitlab-auth", ok: false, code: "sign_in_failed" })).toBe(true);
    expect(isAuthHandoff({ type: "portraitlab-auth", ok: true, token: "x".repeat(5_000), expiresAt: 1 })).toBe(false);
    expect(isAuthHandoff({ type: "other", ok: true })).toBe(false);
  });

  it("uses an in-memory bearer token and never sends cookies", async () => {
    const fetcher = vi.fn(async () => Response.json({
      authenticated: true,
      expires_at: "2026-11-27T12:00:00.000Z",
    })) as typeof fetch;
    const client = new AuthApiClient(API_URL, fetcher);

    await expect(client.getSession("signed-token")).resolves.toEqual({
      authenticated: true,
      expires_at: "2026-11-27T12:00:00.000Z",
    });
    const [request, init] = vi.mocked(fetcher).mock.calls[0]!;
    expect(new URL(request.toString()).pathname).toBe("/api/v1/auth/session");
    expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer signed-token");
    expect(init?.credentials).toBe("omit");
    expect(init?.cache).toBe("no-store");
  });

  it("validates session responses and surfaces only safe error codes", async () => {
    const invalid = new AuthApiClient(API_URL, vi.fn(async () => Response.json({ authenticated: "yes" })) as typeof fetch);
    await expect(invalid.getSession(null)).rejects.toMatchObject({ code: "INVALID_AUTH_RESPONSE" });

    const offline = new AuthApiClient(API_URL, vi.fn(async () => {
      throw new Error("private fetch detail");
    }) as typeof fetch);
    await expect(offline.getSession(null)).rejects.toEqual(expect.objectContaining({
      code: "AUTH_SERVICE_UNAVAILABLE",
      name: "AuthApiError",
    } satisfies Partial<AuthApiError>));
  });

  it("revokes the session with a bearer-authenticated POST", async () => {
    const fetcher = vi.fn(async () => Response.json({ ok: true })) as typeof fetch;
    const client = new AuthApiClient(API_URL, fetcher);
    await expect(client.logout("signed-token")).resolves.toBeUndefined();
    const [, init] = vi.mocked(fetcher).mock.calls[0]!;
    expect(init?.method).toBe("POST");
    expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer signed-token");
    expect(init?.credentials).toBe("omit");
  });
});
