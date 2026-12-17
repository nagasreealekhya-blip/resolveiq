import "./globals.css";
import { Providers } from "./providers";

// Nonce-based CSP requires dynamic rendering: Next.js only applies the per-request nonce
// to scripts it renders per request, not to statically prerendered HTML.
export const dynamic = "force-dynamic";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body><Providers>{children}</Providers></body></html>;
}
