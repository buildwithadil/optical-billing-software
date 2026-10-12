import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/inter/wght.css";
import App from "./App";
import "./styles/fonts.css";
import "./styles/tailwind.css";

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    void navigator.serviceWorker.register("/sw.js");
  });
}

const root = document.getElementById("root");

if (!root) {
  throw new Error("The application root is missing");
}

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>
);
