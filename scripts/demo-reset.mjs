#!/usr/bin/env node
/**
 * One-command demo reset: drop + migrate a DEMO database, then seed base + demo data.
 *
 *   node scripts/demo-reset.mjs            # requires the DB name to contain "demo"
 *   node scripts/demo-reset.mjs --force    # explicit override for another non-prod DB
 *
 * Safety: always refuses NODE_ENV=production and any database whose name contains
 * "prod". Without --force it only touches a database whose name contains "demo".
 * This destroys all data in the target database - that is the point.
 */
import { execSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

// Minimal .env loading (no dependency); existing environment wins.
for (const file of [".env", "apps/api/.env"]) {
  if (!existsSync(file)) continue;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!m || m[1] in process.env) continue;
    process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

function fail(msg) {
  console.error(`demo-reset: ${msg}`);
  process.exit(1);
}

const url = process.env.DATABASE_URL;
if (!url) fail("DATABASE_URL is not set (.env not found?)");
if (process.env.NODE_ENV === "production") fail("refusing to run with NODE_ENV=production");
const name = new URL(url).pathname.replace(/^\//, "");
if (/prod/i.test(name)) fail(`refusing to reset production-looking database "${name}"`);
const force = process.argv.includes("--force");
if (!/demo/i.test(name) && !force) fail(`database "${name}" does not look like a demo database - pass --force to override`);

function run(cmd) {
  console.log(`\n> ${cmd}`);
  execSync(cmd, { stdio: "inherit", shell: true, env: process.env });
}

console.log(`Resetting demo database "${name}" (all data in it will be dropped).`);
run("corepack pnpm exec prisma migrate reset --force --skip-seed --schema prisma/schema.prisma");
run("corepack pnpm --filter @apps/api db:seed");
run("corepack pnpm --filter @apps/api db:seed:demo");
console.log(`\nDemo reset complete for "${name}".`);
