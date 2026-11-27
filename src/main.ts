import "./styles/main.css";
import { parseApiBaseUrl, PublicConfigError } from "./api/config";
import { mountApp } from "./app";
import { JobsApiClient } from "./api/jobs";

const root = document.querySelector<HTMLElement>("#app");
if (!root) {
  throw new Error("Application root element is missing.");
}
try {
  const apiBaseUrl = parseApiBaseUrl(import.meta.env.VITE_API_BASE_URL);
  const jobsApi = apiBaseUrl ? new JobsApiClient(apiBaseUrl) : null;
  mountApp(root, {
    apiBaseUrl,
    jobsApi: jobsApi ?? undefined,
    onSubmit: jobsApi
        ? async ({ imageA, imageB }, token) => {
          return jobsApi.submitImages(token, imageA, imageB);
        }
      : undefined,
  });
} catch (error) {
  mountApp(root, {
    apiBaseUrl: null,
    invalidApiConfiguration: error instanceof PublicConfigError,
  });
}
