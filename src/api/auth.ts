import type { SessionStatusResponse } from "./types";

const API_PREFIX = "/api/v1";
const MAX_SESSION_TOKEN_LENGTH = 4096;

export class AuthApiError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = "AuthApiError";
  }
}

export interface AuthHandoff {
  type: "portraitlab-auth";
  ok: boolean;
  token?: string;
  expiresAt?: number;
  code?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isAuthHandoff(value: unknown): value is AuthHandoff {
  if (!isRecord(value) || value.type !== "portraitlab-auth" || typeof value.ok !== "boolean") {
    return false;
  }
  if (!value.ok) return value.code === undefined || typeof value.code === "string";
  return (
    typeof value.token === "string" &&
    value.token.length > 0 &&
    value.token.length <= MAX_SESSION_TOKEN_LENGTH &&
    typeof value.expiresAt === "number" &&
    Number.isFinite(value.expiresAt)
  );
}

export class AuthApiClient {
  readonly origin: string;

  constructor(
    private readonly baseUrl: URL,
    private readonly fetcher: typeof fetch = globalThis.fetch.bind(globalThis),
  ) {
    this.origin = baseUrl.origin;
  }

  get startUrl(): string {
    return new URL(`${API_PREFIX}/auth/start`, this.baseUrl.origin).href;
  }

  async getSession(token: string | null): Promise<SessionStatusResponse> {
    const response = await this.request("GET", "/auth/session", token);
    if (
      !isRecord(response) ||
      typeof response.authenticated !== "boolean" ||
      !(typeof response.expires_at === "string" || response.expires_at === null)
    ) {
      throw new AuthApiError("INVALID_AUTH_RESPONSE");
    }
    return { authenticated: response.authenticated, expires_at: response.expires_at };
  }

  async logout(token: string): Promise<void> {
    const response = await this.request("POST", "/auth/logout", token);
    if (!isRecord(response) || response.ok !== true) {
      throw new AuthApiError("LOGOUT_FAILED");
    }
  }

  private async request(method: "GET" | "POST", path: string, token: string | null): Promise<unknown> {
    const headers = new Headers({ Accept: "application/json" });
    if (token) headers.set("Authorization", `Bearer ${token}`);
    if (method === "POST") headers.set("Content-Type", "application/json");

    let response: Response;
    try {
      response = await this.fetcher(new URL(`${API_PREFIX}${path}`, this.baseUrl.origin), {
        method,
        headers,
        cache: "no-store",
        credentials: "omit",
      });
    } catch {
      throw new AuthApiError("AUTH_SERVICE_UNAVAILABLE");
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      throw new AuthApiError("INVALID_AUTH_RESPONSE");
    }
    if (!response.ok) throw new AuthApiError("AUTH_SERVICE_UNAVAILABLE");
    return payload;
  }
}
