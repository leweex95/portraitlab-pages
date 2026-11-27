import { AuthApiClient, AuthApiError, isAuthHandoff } from "./api/auth";
import type { PreparedImage, ImageDecoder } from "./uploads";
import { ImageFileError, prepareImageFile, releasePreparedImage, SUPPORTED_IMAGE_TYPES } from "./uploads";

type ImageSlot = "image-a" | "image-b";

export interface AppOptions {
  apiBaseUrl: URL | null;
  invalidApiConfiguration?: boolean;
  fetcher?: typeof fetch;
  windowRef?: Window;
  decodeImage?: ImageDecoder;
  onSubmit?: (
    images: { imageA: File; imageB: File; operation: "face_quality" },
    token: string,
  ) => Promise<string | void>;
}

const SLOT_LABELS: Record<ImageSlot, string> = {
  "image-a": "Image A",
  "image-b": "Image B",
};
const SESSION_TOKEN_PATTERN = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const MAX_SESSION_TOKEN_LENGTH = 4096;

const AUTH_MESSAGES: Record<string, string> = {
  account_not_allowed: "This GitHub account is not authorized to use PortraitLab.",
  auth_not_configured: "Sign-in is not configured yet. Please try again later.",
  auth_unavailable: "Sign-in is temporarily unavailable. Please try again later.",
  sign_in_cancelled: "Sign-in was cancelled.",
  sign_in_failed: "Sign-in could not be completed. Please try again.",
  AUTH_SERVICE_UNAVAILABLE: "The sign-in service could not be reached. Please try again.",
  INVALID_AUTH_RESPONSE: "The sign-in service returned an unexpected response.",
  LOGOUT_FAILED: "Sign-out could not be confirmed. Your local session has been cleared.",
};

function authMessage(code: string | undefined): string {
  return code ? AUTH_MESSAGES[code] ?? "Sign-in could not be completed. Please try again." : "";
}

function formatBytes(size: number): string {
  if (size < 1024 * 1024) return `${Math.max(1, Math.round(size / 1024))} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function formatExpiry(expiration: number | null): string {
  if (expiration === null) return "";
  return new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(expiration);
}

function errorText(error: unknown): string {
  if (error instanceof ImageFileError) {
    const messages: Record<ImageFileError["code"], string> = {
      UNSUPPORTED_IMAGE_TYPE: "Choose a JPEG, PNG, WebP, or supported AVIF image.",
      IMAGE_TOO_LARGE: "Choose a non-empty image no larger than 10 MB.",
      MALFORMED_IMAGE: "This file could not be decoded as an image.",
      IMAGE_DIMENSIONS_INVALID: "Image dimensions exceed the supported limits.",
      IMAGE_PREVIEW_UNAVAILABLE: "A local preview could not be created in this browser.",
    };
    return messages[error.code];
  }
  return "The image could not be prepared. Choose another file and try again.";
}

export class PortraitApp {
  private readonly api: AuthApiClient | null;
  private readonly windowRef: Window;
  private readonly slots: Record<ImageSlot, PreparedImage | null> = {
    "image-a": null,
    "image-b": null,
  };
  private readonly slotVersions: Record<ImageSlot, number> = { "image-a": 0, "image-b": 0 };
  private token: string | null = null;
  private expiresAt: number | null = null;
  private authExpiryTimer: number | null = null;
  private authenticated = false;
  private authLoading = true;
  private authError = "";
  private pendingPopup: Window | null = null;
  private popupPollTimer: number | null = null;
  private submitting = false;
  private disposed = false;
  readonly ready: Promise<void>;

  constructor(
    private readonly root: HTMLElement,
    private readonly options: AppOptions,
  ) {
    this.windowRef = options.windowRef ?? window;
    this.api = options.apiBaseUrl
      ? new AuthApiClient(options.apiBaseUrl, options.fetcher)
      : null;
    this.renderShell();
    this.bindEvents();
    this.windowRef.addEventListener("message", this.onMessage);
    this.ready = this.initialize();
  }

  dispose(): void {
    this.disposed = true;
    this.windowRef.removeEventListener("message", this.onMessage);
    if (this.popupPollTimer !== null) this.windowRef.clearInterval(this.popupPollTimer);
    this.popupPollTimer = null;
    this.pendingPopup = null;
    this.clearSession();
    for (const slot of Object.keys(this.slots) as ImageSlot[]) {
      releasePreparedImage(this.slots[slot]);
      this.slots[slot] = null;
    }
  }

  private renderShell(): void {
    const apiNotice = this.options.invalidApiConfiguration
      ? "The public API address is invalid. Sign-in is unavailable."
      : this.api
        ? "Your images stay in this browser until you start an analysis."
        : "The public API address is not configured. Sign-in and job submission are unavailable.";

    this.root.innerHTML = `
      <main id="main" class="app-shell" aria-labelledby="app-title">
        <header class="app-header">
          <div>
            <p class="eyebrow">Private image analysis</p>
            <h1 id="app-title">PortraitLab</h1>
          </div>
          <span class="operation-badge">Face quality · v1</span>
        </header>

        <section class="intro-panel" aria-labelledby="intro-title">
          <div class="intro-copy">
            <p class="eyebrow">A careful look at image quality</p>
            <h2 id="intro-title">Review two portraits, one image at a time.</h2>
            <p>Check face detection and practical photo-quality signals without matching identities.</p>
          </div>
          <div class="intro-mark" aria-hidden="true">P</div>
        </section>

        <section class="auth-panel panel" aria-labelledby="auth-title">
          <div class="section-heading">
            <div>
              <p class="eyebrow">Account</p>
              <h2 id="auth-title">Sign in to continue</h2>
            </div>
            <span class="auth-indicator" data-auth-indicator aria-hidden="true"></span>
          </div>
          <p id="auth-status" class="status-line" role="status" aria-live="polite"></p>
          <p id="auth-error" class="inline-error" role="alert" hidden></p>
          <div class="button-row">
            <button id="sign-in" class="button button-primary" type="button">Continue with GitHub</button>
            <button id="sign-out" class="button button-secondary" type="button" hidden>Sign out</button>
          </div>
          <p class="service-note">${apiNotice}</p>
        </section>

        <form id="analysis-form" class="analysis-form" novalidate>
          <div class="section-heading upload-heading">
            <div>
              <p class="eyebrow">Your images</p>
              <h2>Choose two images</h2>
            </div>
            <p class="size-guidance">JPEG, PNG, WebP, or supported AVIF · up to 10 MB each</p>
          </div>

          <div class="upload-grid">
            ${this.renderSlotShell("image-a")}
            ${this.renderSlotShell("image-b")}
          </div>

          <section class="config-panel panel" aria-labelledby="config-title">
            <div>
              <p class="eyebrow">Processing</p>
              <h2 id="config-title">Analysis configuration</h2>
              <p class="muted-copy">Images are assessed independently. No image comparison is performed.</p>
            </div>
            <label class="operation-control" for="operation-name">
              <span>Operation</span>
              <select id="operation-name" disabled>
                <option value="face_quality">Face detection + image quality · 1.0.0</option>
              </select>
            </label>
          </section>

          <label class="authorization-check" for="authorized-use">
            <input id="authorized-use" type="checkbox" />
            <span>I am authorized to use both images for this analysis.</span>
          </label>

          <div class="submit-row">
            <div>
              <p id="submit-status" class="status-line" role="status" aria-live="polite"></p>
              <p id="submit-error" class="inline-error" role="alert" hidden></p>
            </div>
            <button id="submit-analysis" class="button button-primary" type="submit" disabled>
              Prepare analysis
            </button>
          </div>
        </form>

        <aside class="privacy-note panel" aria-labelledby="privacy-title">
          <h2 id="privacy-title">Privacy and scope</h2>
          <p>Face detection locates face regions; it does not identify a person or verify identity. Quality indicators are estimates, not guarantees. Only analyze images you are authorized to use.</p>
        </aside>
      </main>
    `;

    this.renderAuth();
    this.renderSlot("image-a");
    this.renderSlot("image-b");
    this.updateSubmitState();
  }

  private renderSlotShell(slot: ImageSlot): string {
    const label = SLOT_LABELS[slot];
    const id = slot === "image-a" ? "a" : "b";
    const acceptedTypes = SUPPORTED_IMAGE_TYPES.join(",");
    return `
      <section class="upload-card panel" aria-labelledby="slot-${id}-title">
        <div class="slot-heading">
          <h3 id="slot-${id}-title">${label}</h3>
          <span class="slot-number" aria-hidden="true">0${id === "a" ? "1" : "2"}</span>
        </div>
        <div class="drop-zone" data-drop-slot="${slot}">
          <div class="drop-icon" aria-hidden="true">＋</div>
          <p class="drop-title">Drop an image here</p>
          <p class="muted-copy">or choose a file from your device</p>
          <label class="button button-secondary file-picker" for="file-${id}">
            Choose ${label.toLowerCase()}
            <input
              class="visually-hidden"
              id="file-${id}"
              data-file-slot="${slot}"
              type="file"
              accept="${acceptedTypes}"
              aria-describedby="slot-${id}-help slot-${id}-error"
            />
          </label>
          <p id="slot-${id}-help" class="visually-hidden">Maximum file size 10 megabytes. Image dimensions are limited.</p>
        </div>
        <p id="slot-${id}-error" class="inline-error slot-error" role="alert" hidden></p>
        <div class="image-preview" data-preview-slot="${slot}" aria-live="polite"></div>
      </section>
    `;
  }

  private bindEvents(): void {
    this.root.querySelector<HTMLButtonElement>("#sign-in")?.addEventListener("click", this.startSignIn);
    this.root.querySelector<HTMLButtonElement>("#sign-out")?.addEventListener("click", () => {
      void this.signOut();
    });
    this.root.querySelector<HTMLFormElement>("#analysis-form")?.addEventListener("submit", (event) => {
      void this.submit(event);
    });
    this.root.querySelector<HTMLInputElement>("#authorized-use")?.addEventListener("change", () => {
      this.updateSubmitState();
    });

    this.root.querySelectorAll<HTMLInputElement>("[data-file-slot]").forEach((input) => {
      input.addEventListener("change", (event) => void this.handleInput(event));
    });
    this.root.querySelectorAll<HTMLElement>("[data-drop-slot]").forEach((zone) => {
      zone.addEventListener("dragover", (event) => {
        event.preventDefault();
        zone.classList.add("is-dragging");
      });
      zone.addEventListener("dragleave", () => zone.classList.remove("is-dragging"));
      zone.addEventListener("drop", (event) => {
        event.preventDefault();
        zone.classList.remove("is-dragging");
        const file = (event as DragEvent).dataTransfer?.files.item(0);
        const slot = zone.dataset.dropSlot as ImageSlot | undefined;
        if (file && slot) void this.loadFile(slot, file);
      });
    });
  }

  private async initialize(): Promise<void> {
    const fragment = new URLSearchParams(this.windowRef.location.hash.slice(1));
    const handedOffToken = fragment.get("portraitlab_session");
    const handedOffError = fragment.get("portraitlab_error");
    if (handedOffToken || handedOffError) {
      this.windowRef.history.replaceState(
        null,
        "",
        `${this.windowRef.location.pathname}${this.windowRef.location.search}`,
      );
      if (handedOffError) this.authError = authMessage(handedOffError);
      if (handedOffToken) {
        const expiresAt = Number(fragment.get("expires"));
        if (this.validHandoffToken(handedOffToken, expiresAt)) {
          await this.refreshSession(handedOffToken);
          return;
        }
        this.authError = authMessage("sign_in_failed");
      }
    }
    await this.refreshSession(null);
  }

  private readonly onMessage = (event: MessageEvent): void => {
    if (!this.pendingPopup || event.source !== this.pendingPopup || event.origin !== this.api?.origin) return;
    this.pendingPopup = null;
    if (this.popupPollTimer !== null) this.windowRef.clearInterval(this.popupPollTimer);
    this.popupPollTimer = null;
    const handoff: unknown = event.data;
    if (!isAuthHandoff(handoff)) {
      this.authError = authMessage("sign_in_failed");
      this.authLoading = false;
      this.renderAuth();
      return;
    }
    if (!handoff.ok) {
      this.authError = authMessage(handoff.code);
      this.authLoading = false;
      this.renderAuth();
      return;
    }
    if (!this.validHandoffToken(handoff.token!, handoff.expiresAt!)) {
      this.authError = authMessage("sign_in_failed");
      this.authLoading = false;
      this.renderAuth();
      return;
    }
    void this.refreshSession(handoff.token!);
  };

  private validHandoffToken(token: string, expiresAt: number): boolean {
    const now = Date.now();
    return token.length <= MAX_SESSION_TOKEN_LENGTH && SESSION_TOKEN_PATTERN.test(token) &&
      Number.isFinite(expiresAt) && expiresAt > now && expiresAt <= now + 11 * 60_000;
  }

  private readonly startSignIn = (): void => {
    if (!this.api || this.authLoading || this.authenticated) return;
    this.authError = "";
    this.authLoading = true;
    this.renderAuth();
    try {
      const popup = this.windowRef.open(this.api.startUrl, "portraitlab-github-login", "popup,width=520,height=680,resizable,scrollbars");
      if (!popup) {
        this.authLoading = false;
        this.authError = "The sign-in window was blocked. Allow pop-ups for this site and try again.";
      } else {
        this.pendingPopup = popup;
        this.popupPollTimer = this.windowRef.setInterval(() => {
          if (!this.pendingPopup?.closed) return;
          this.pendingPopup = null;
          if (this.popupPollTimer !== null) this.windowRef.clearInterval(this.popupPollTimer);
          this.popupPollTimer = null;
          this.authLoading = false;
          this.authError = authMessage("sign_in_cancelled");
          this.renderAuth();
        }, 500);
      }
    } catch {
      this.authLoading = false;
      this.authError = "The sign-in window could not be opened. Please try again.";
    }
    this.renderAuth();
  };

  private async refreshSession(token: string | null): Promise<void> {
    if (!this.api) {
      this.authLoading = false;
      this.renderAuth();
      return;
    }
    this.authLoading = true;
    this.renderAuth();
    try {
      const status = await this.api.getSession(token);
      if (this.disposed) return;
      if (token && status.authenticated && status.expires_at) {
        const expiration = Date.parse(status.expires_at);
        if (Number.isFinite(expiration) && expiration > Date.now()) {
          this.token = token;
          this.expiresAt = expiration;
          this.authenticated = true;
          this.authError = "";
          if (this.authExpiryTimer !== null) this.windowRef.clearTimeout(this.authExpiryTimer);
          this.authExpiryTimer = this.windowRef.setTimeout(() => {
            this.clearSession();
            this.authError = "Your session expired. Sign in again before submitting.";
            this.renderAuth();
            this.updateSubmitState();
          }, Math.max(0, expiration - Date.now()));
        } else {
          this.clearSession();
          this.authError = authMessage("INVALID_AUTH_RESPONSE");
        }
      } else {
        this.clearSession();
      }
    } catch (error) {
      if (this.disposed) return;
      this.clearSession();
      this.authError = error instanceof AuthApiError ? authMessage(error.code) : authMessage("AUTH_SERVICE_UNAVAILABLE");
    } finally {
      if (!this.disposed) {
        this.authLoading = false;
        this.renderAuth();
        this.updateSubmitState();
      }
    }
  }

  private async signOut(): Promise<void> {
    const token = this.token;
    this.authLoading = true;
    this.authError = "";
    this.renderAuth();
    try {
      if (this.api && token) await this.api.logout(token);
    } catch (error) {
      this.authError = error instanceof AuthApiError ? authMessage(error.code) : authMessage("LOGOUT_FAILED");
    } finally {
      this.clearSession();
      this.authLoading = false;
      this.renderAuth();
      this.updateSubmitState();
    }
  }

  private clearSession(): void {
    if (this.authExpiryTimer !== null) this.windowRef.clearTimeout(this.authExpiryTimer);
    this.authExpiryTimer = null;
    this.token = null;
    this.expiresAt = null;
    this.authenticated = false;
  }

  private renderAuth(): void {
    const status = this.root.querySelector<HTMLElement>("#auth-status");
    const error = this.root.querySelector<HTMLElement>("#auth-error");
    const signIn = this.root.querySelector<HTMLButtonElement>("#sign-in");
    const signOut = this.root.querySelector<HTMLButtonElement>("#sign-out");
    const indicator = this.root.querySelector<HTMLElement>("[data-auth-indicator]");
    if (!status || !error || !signIn || !signOut || !indicator) return;

    if (this.authLoading) status.textContent = "Checking your sign-in status…";
    else if (this.authenticated) status.textContent = `Signed in. Session expires at ${formatExpiry(this.expiresAt)}.`;
    else status.textContent = "Not signed in. Sign in with the authorized GitHub account to continue.";

    error.textContent = this.authError;
    error.hidden = !this.authError;
    signIn.disabled = !this.api || this.authLoading || this.authenticated;
    signOut.hidden = !this.authenticated;
    signOut.disabled = this.authLoading;
    indicator.classList.toggle("is-authenticated", this.authenticated);
  }

  private async handleInput(event: Event): Promise<void> {
    const input = event.currentTarget as HTMLInputElement;
    const slot = input.dataset.fileSlot as ImageSlot | undefined;
    const file = input.files?.item(0) ?? null;
    input.value = "";
    if (slot && file) await this.loadFile(slot, file);
  }

  private async loadFile(slot: ImageSlot, file: File): Promise<void> {
    const version = ++this.slotVersions[slot];
    this.setSlotError(slot, "");
    let prepared: PreparedImage;
    try {
      prepared = await prepareImageFile(file, this.options.decodeImage);
    } catch (error) {
      if (version === this.slotVersions[slot]) this.setSlotError(slot, errorText(error));
      return;
    }
    if (this.disposed || version !== this.slotVersions[slot]) {
      releasePreparedImage(prepared);
      return;
    }
    releasePreparedImage(this.slots[slot]);
    this.slots[slot] = prepared;
    this.renderSlot(slot);
    this.updateSubmitState();
  }

  private removeSlot(slot: ImageSlot): void {
    this.slotVersions[slot] += 1;
    releasePreparedImage(this.slots[slot]);
    this.slots[slot] = null;
    this.setSlotError(slot, "");
    this.renderSlot(slot);
    this.updateSubmitState();
  }

  private setSlotError(slot: ImageSlot, message: string): void {
    const suffix = slot === "image-a" ? "a" : "b";
    const error = this.root.querySelector<HTMLElement>(`#slot-${suffix}-error`);
    if (!error) return;
    error.textContent = message;
    error.hidden = !message;
  }

  private renderSlot(slot: ImageSlot): void {
    const preview = this.root.querySelector<HTMLElement>(`[data-preview-slot="${slot}"]`);
    if (!preview) return;
    preview.replaceChildren();
    const image = this.slots[slot];
    if (!image) {
      const placeholder = document.createElement("p");
      placeholder.className = "preview-placeholder";
      placeholder.textContent = "No image selected";
      preview.append(placeholder);
      return;
    }

    const figure = document.createElement("figure");
    figure.className = "preview-figure";
    const img = document.createElement("img");
    img.src = image.previewUrl;
    img.alt = `${SLOT_LABELS[slot]} preview: ${image.file.name}`;
    const caption = document.createElement("figcaption");
    const fileName = document.createElement("span");
    fileName.className = "preview-name";
    fileName.textContent = image.file.name;
    const details = document.createElement("span");
    details.className = "preview-details";
    details.textContent = `${image.width} × ${image.height} px · ${formatBytes(image.file.size)}`;
    caption.append(fileName, details);
    figure.append(img, caption);

    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "text-button remove-image";
    remove.textContent = `Remove ${SLOT_LABELS[slot].toLowerCase()}`;
    remove.setAttribute("aria-label", `Remove ${SLOT_LABELS[slot]}: ${image.file.name}`);
    remove.addEventListener("click", () => this.removeSlot(slot));
    preview.append(figure, remove);
  }

  private updateSubmitState(): void {
    const submit = this.root.querySelector<HTMLButtonElement>("#submit-analysis");
    const status = this.root.querySelector<HTMLElement>("#submit-status");
    if (!submit || !status) return;
    const hasBothImages = Boolean(this.slots["image-a"] && this.slots["image-b"]);
    const authorized = this.root.querySelector<HTMLInputElement>("#authorized-use")?.checked ?? false;
    submit.disabled = !this.authenticated || !hasBothImages || !authorized || !this.options.onSubmit || this.submitting;

    if (!this.authenticated) status.textContent = "Sign in before you can submit an analysis.";
    else if (!hasBothImages) status.textContent = "Add two valid images to continue.";
    else if (!authorized) status.textContent = "Confirm you are authorized to use both images.";
    else if (!this.options.onSubmit) status.textContent = "Secure job submission will be enabled when the job service is connected. No images have been uploaded.";
    else status.textContent = "Ready to submit both images for face detection and image-quality assessment.";
  }

  private async submit(event: Event): Promise<void> {
    event.preventDefault();
    const imageA = this.slots["image-a"];
    const imageB = this.slots["image-b"];
    const authorized = this.root.querySelector<HTMLInputElement>("#authorized-use")?.checked ?? false;
    if (!this.authenticated || !this.token || !imageA || !imageB || !authorized || !this.options.onSubmit) return;

    const error = this.root.querySelector<HTMLElement>("#submit-error");
    if (error) error.hidden = true;
    this.submitting = true;
    this.updateSubmitState();
    let successMessage = "";
    try {
      const jobId = await this.options.onSubmit(
        { imageA: imageA.file, imageB: imageB.file, operation: "face_quality" },
        this.token,
      );
      successMessage = jobId ? `Analysis queued. Job reference: ${jobId}` : "Analysis request submitted.";
    } catch (submitError) {
      if (error) {
        error.textContent = submitError instanceof Error && "code" in submitError
          ? this.jobErrorText(String(submitError.code))
          : "The analysis could not be started. Please check your connection and try again.";
        error.hidden = false;
      }
    } finally {
      this.submitting = false;
      this.updateSubmitState();
      if (successMessage) {
        const status = this.root.querySelector<HTMLElement>("#submit-status");
        if (status) status.textContent = successMessage;
      }
    }
  }

  private jobErrorText(code: string): string {
    const messages: Record<string, string> = {
      BOTH_IMAGES_REQUIRED: "Both images are required. Please choose them again.",
      WORKFLOW_NOT_CONFIGURED: "Processing is not configured yet. Your images were not queued.",
      SERVICE_UNAVAILABLE: "The processing service could not be reached. Please try again.",
      UNAUTHORIZED: "Your session is no longer valid. Sign in again before submitting.",
      CONTENT_TYPE_MISMATCH: "One image format was not accepted. Choose a supported image and retry.",
      INVALID_API_RESPONSE: "The processing service returned an unexpected response.",
    };
    return messages[code] ?? "The analysis could not be started. Please try again.";
  }
}

export function mountApp(root: HTMLElement, options: AppOptions): PortraitApp {
  return new PortraitApp(root, options);
}
