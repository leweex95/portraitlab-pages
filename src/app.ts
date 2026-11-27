export interface AppStatus {
  apiConfigured: boolean;
  invalidApiConfiguration: boolean;
}

export function renderApp(
  root: HTMLElement,
  status: AppStatus = { apiConfigured: false, invalidApiConfiguration: false },
): void {
  const setupMessage = status.invalidApiConfiguration
    ? "The public API configuration is invalid. Sign-in and image processing are unavailable."
    : status.apiConfigured
      ? "The application is being set up. Sign-in and image processing are not available yet."
      : "The public API address is not configured. Sign-in and image processing are not available yet.";

  root.innerHTML = `
    <main id="main" class="app-shell" aria-labelledby="app-title">
      <header class="app-header">
        <p class="eyebrow">Private image analysis</p>
        <h1 id="app-title">PortraitLab</h1>
      </header>
      <p class="setup-notice" role="status" aria-live="polite">
        ${setupMessage}
      </p>
      <p class="privacy-note">
        Face detection locates face regions only. If image-similarity metrics are included, they will compare image appearance, not verify identity. Only analyze images you are authorized to use.
      </p>
    </main>
  `;
}
