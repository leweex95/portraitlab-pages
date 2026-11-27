import { describe, expect, it } from "vitest";
import { parseApiBaseUrl, PublicConfigError } from "../src/api/config";

describe("public API configuration", () => {
  it("treats an unset address as not configured", () => {
    expect(parseApiBaseUrl(undefined)).toBeNull();
    expect(parseApiBaseUrl("  ")).toBeNull();
  });

  it("accepts HTTPS and local development URLs", () => {
    expect(parseApiBaseUrl("https://api.example.test/v1/")?.href).toBe(
      "https://api.example.test/v1",
    );
    expect(parseApiBaseUrl("http://localhost:8787")?.origin).toBe("http://localhost:8787");
  });

  it.each([
    "not-a-url",
    "http://api.example.test",
    "ftp://api.example.test",
    "https://user:secret@api.example.test",
    "https://api.example.test?token=secret",
    "https://api.example.test/#token",
  ])("rejects unsafe or malformed public URL configuration", (value) => {
    expect(() => parseApiBaseUrl(value)).toThrow(PublicConfigError);
  });
});
