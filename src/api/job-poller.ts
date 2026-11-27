import { JobsApiError } from "./jobs";
import type { JobStatusResponse } from "./types";

export interface JobPollOptions {
  signal: AbortSignal;
  onStatus?: (status: JobStatusResponse) => void;
  onRetry?: () => void;
  initialDelayMs?: number;
  maxDelayMs?: number;
  pause?: (milliseconds: number, signal: AbortSignal) => Promise<void>;
}

const TERMINAL_STATES = new Set<JobStatusResponse["status"]>([
  "COMPLETED", "FAILED", "CANCELLED", "EXPIRED",
]);

function wait(milliseconds: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException("Polling stopped", "AbortError"));
      return;
    }
    const timer = globalThis.setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, milliseconds);
    const onAbort = (): void => {
      globalThis.clearTimeout(timer);
      reject(new DOMException("Polling stopped", "AbortError"));
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

function isRetryable(error: unknown): boolean {
  if (!(error instanceof JobsApiError)) return false;
  return error.status === null || error.status === 429 || error.status >= 500;
}

export async function monitorJobStatus(
  initialStatus: JobStatusResponse,
  readStatus: () => Promise<JobStatusResponse>,
  options: JobPollOptions,
): Promise<JobStatusResponse | null> {
  const initialDelay = Math.max(100, options.initialDelayMs ?? 1_000);
  const maximumDelay = Math.max(initialDelay, options.maxDelayMs ?? 15_000);
  const pause = options.pause ?? wait;
  let delay = initialDelay;
  let current = initialStatus;

  options.onStatus?.(current);
  while (!options.signal.aborted && !TERMINAL_STATES.has(current.status)) {
    try {
      await pause(delay, options.signal);
    } catch (error) {
      if (options.signal.aborted || (error instanceof DOMException && error.name === "AbortError")) {
        return null;
      }
      throw error;
    }
    if (options.signal.aborted) return null;

    try {
      current = await readStatus();
      options.onStatus?.(current);
      delay = initialDelay;
    } catch (error) {
      if (!isRetryable(error)) throw error;
      options.onRetry?.();
      delay = Math.min(delay * 2, maximumDelay);
    }
  }

  return options.signal.aborted ? null : current;
}
