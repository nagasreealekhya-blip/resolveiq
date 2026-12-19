"use client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { ToastProvider } from "../components/ui";

/** Client-only providers live here so the root layout can stay a server component (needed for nonce-based CSP). */
export function Providers({ children }: { children: React.ReactNode }) {
  const [qc] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: 1 } } }));
  // `data-hydrated` is set once React has attached: E2E waits for it instead of guessing a delay
  // (WebKit on slow hosts hydrates seconds after `load`, and early clicks are silently lost).
  useEffect(() => { document.documentElement.dataset.hydrated = "true"; }, []);
  return <QueryClientProvider client={qc}><ToastProvider>{children}</ToastProvider></QueryClientProvider>;
}
