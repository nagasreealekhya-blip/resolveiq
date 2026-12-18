const path = require("path");
/** @type {import('next').NextConfig} */
// distDir is overridable so verification builds (e.g. E2E against a scratch API) never clobber
// the .next directory a running `next start` server is serving from.
// `standalone` (Docker image only) emits a minimal self-contained server + node_modules.
// It is opt-in because creating the standalone symlinks fails on Windows without
// developer mode / symlink privileges, which would break local builds.
const standalone = process.env.NEXT_STANDALONE === "1";
module.exports = {
  reactStrictMode: true,
  poweredByHeader: false, // don't advertise the framework
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // The CSP is set per-request by middleware.ts (nonce). These are the static
  // companion headers; HSTS is only honoured by browsers over HTTPS.
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
        { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
        { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
      ],
    }];
  },
  ...(standalone
    ? { output: "standalone", outputFileTracingRoot: path.join(__dirname, "../../") }
    : {}),
};
