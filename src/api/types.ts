/** Versioned Worker API shapes used by the frontend. */

export type JobState =
  | "CREATED"
  | "UPLOADING"
  | "READY"
  | "QUEUED"
  | "RUNNING"
  | "COMPLETED"
  | "FAILED"
  | "CANCELLED"
  | "EXPIRED";

export interface ApiErrorResponse {
  error: string;
  correlation_id?: string | null;
}

export interface HealthResponse {
  ok: true;
  service: "portraitlab-api";
}

export interface SessionStatusResponse {
  authenticated: boolean;
  expires_at: string | null;
}

export interface JobStatusResponse {
  job_id: string;
  status: JobState;
  created_at: string;
  expires_at: string;
  processing_started_at: string | null;
  completed_at: string | null;
  error_code: string | null;
}

export interface CreateJobResponse {
  job: JobStatusResponse;
}

export interface StartJobResponse {
  job: JobStatusResponse;
  already_started: boolean;
}
