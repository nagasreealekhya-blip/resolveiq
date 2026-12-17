/** @type {import('next').NextConfig} */
// distDir is overridable so verification builds (e.g. E2E against a scratch API) never clobber
// the .next directory a running `next start` server is serving from.
module.exports = { reactStrictMode: true, distDir: process.env.NEXT_DIST_DIR || ".next" };
