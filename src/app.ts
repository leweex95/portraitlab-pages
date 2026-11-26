export function renderApp(root: HTMLElement): void {
  root.innerHTML = `
    <main id="main" class="app-shell" aria-labelledby="app-title">
      <header class="app-header">
        <p class="eyebrow">Private image analysis</p>
        <h1 id="app-title">PortraitLab</h1>
      </header>
      <p class="setup-notice" role="status" aria-live="polite">
        The application is being set up. Sign-in and image processing are not available yet.
      </p>
      <p class="privacy-note">
        Visual similarity is not identity verification. Only analyze images you are authorized to use.
      </p>
    </main>
  `;
}
