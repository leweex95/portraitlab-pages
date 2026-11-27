import "./styles/main.css";
import { parseApiBaseUrl, PublicConfigError } from "./api/config";
import { renderApp } from "./app";

const root = document.querySelector<HTMLElement>("#app");
if (!root) {
  throw new Error("Application root element is missing.");
}
try {
  const apiBaseUrl = parseApiBaseUrl(import.meta.env.VITE_API_BASE_URL);
  renderApp(root, { apiConfigured: apiBaseUrl !== null, invalidApiConfiguration: false });
} catch (error) {
  renderApp(root, {
    apiConfigured: false,
    invalidApiConfiguration: error instanceof PublicConfigError,
  });
}
