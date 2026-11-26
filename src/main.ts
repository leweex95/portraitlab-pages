import "./styles/main.css";
import { renderApp } from "./app";

const root = document.querySelector<HTMLElement>("#app");
if (!root) {
  throw new Error("Application root element is missing.");
}
renderApp(root);
