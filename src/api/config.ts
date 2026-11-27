/** Public configuration only; this module must never read or embed credentials. */

export class PublicConfigError extends Error {
  constructor() {
    super("Invalid public API base URL configuration.");
    this.name = "PublicConfigError";
  }
}

/**
 * Parse a public API origin/path. HTTPS is required except for loopback development;
 * credentials, query strings, and fragments are never accepted.
 */
export function parseApiBaseUrl(value: string | undefined): URL | null {
  if (!value?.trim()) return null;

  let parsed: URL;
  try {
    parsed = new URL(value.trim());
  } catch {
    throw new PublicConfigError();
  }

  const localHttp =
    parsed.protocol === "http:" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname);
  if (
    (parsed.protocol !== "https:" && !localHttp) ||
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash
  ) {
    throw new PublicConfigError();
  }

  parsed.pathname = parsed.pathname.replace(/\/+$/, "") || "/";
  return parsed;
}
