import { afterEach, describe, expect, it } from "vitest";
import { renderApp } from "../src/app";

afterEach(() => {
  document.body.innerHTML = "";
});

describe("initial application shell", () => {
  it("renders the product name and an explicit setup status", () => {
    const root = document.createElement("div");
    document.body.append(root);

    renderApp(root);

    expect(root.querySelector("h1")?.textContent).toBe("PortraitLab");
    expect(root.querySelector('[role="status"]')?.textContent).toContain("not available yet");
  });

  it("states the non-identity and authorized-use boundaries", () => {
    const root = document.createElement("div");

    renderApp(root);

    expect(root.textContent).toContain("not verify identity");
    expect(root.textContent).toContain("Face detection locates face regions");
    expect(root.textContent).toContain("authorized to use");
  });

  it("keeps setup and invalid-configuration states accessible", () => {
    const root = document.createElement("div");

    renderApp(root, { apiConfigured: false, invalidApiConfiguration: true });

    expect(root.querySelector('[role="status"]')?.textContent).toContain("configuration is invalid");
  });
});
