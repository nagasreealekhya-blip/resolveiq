import type { Metadata } from "next";
import "./globals.css";
import { Providers } from "./providers";

export const metadata: Metadata = {
  title: { default: "ResolveIQ", template: "%s · ResolveIQ" },
  description: "AI-powered IT service management and incident resolution.",
};

// Nonce-based CSP requires dynamic rendering: Next.js only applies the per-request nonce
// to scripts it renders per request, not to statically prerendered HTML.
export const dynamic = "force-dynamic";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body><Providers>{children}</Providers></body></html>;
}
