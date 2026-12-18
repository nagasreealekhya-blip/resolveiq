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
  distDir: process.env.NEXT_DIST_DIR || ".next",
  ...(standalone
    ? { output: "standalone", outputFileTracingRoot: path.join(__dirname, "../../") }
    : {}),
};
