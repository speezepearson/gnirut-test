import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { ConvexAuthProvider } from "@convex-dev/auth/react";
import { ConvexReactClient } from "convex/react";
import App from "./App";
import "./styles.css";

function convexUrl(): string {
  const configured = import.meta.env.VITE_CONVEX_URL as string | undefined;
  const onLocalhost =
    window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1";
  if (configured && (onLocalhost || !configured.includes("127.0.0.1"))) {
    return configured;
  }
  // Remote browser hitting a local dev backend: Vite proxies /api for us.
  return window.location.origin;
}

const convex = new ConvexReactClient(convexUrl());

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ConvexAuthProvider client={convex}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </ConvexAuthProvider>
  </StrictMode>,
);
