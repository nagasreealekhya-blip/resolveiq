// Regenerates docs/openapi.json from the compiled API (dist/) — the contract
// artifact CI checks for drift and uploads. Requires: pnpm --filter @apps/api build
// Usage: node scripts/gen-openapi.mjs   (env DATABASE_URL/JWT_SECRET via root .env)
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { createRequire } from "module";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const apiDir = path.join(root, "apps", "api");
if (!fs.existsSync(path.join(apiDir, "dist", "main.js"))) {
  console.error("apps/api/dist missing — run: corepack pnpm --filter @apps/api build");
  process.exit(2);
}
if (!process.env.DATABASE_URL) {
  for (const line of fs.readFileSync(path.join(root, ".env"), "utf8").split(/\r?\n/)) {
    const m = line.match(/^([^#=]+)=(.*)$/);
    if (m && process.env[m[1].trim()] === undefined) process.env[m[1].trim()] = m[2].trim().replace(/^"|"$/g, "");
  }
}
process.env.JWT_SECRET ||= "gen-openapi-local-secret-at-least-32-chars";

const requireApi = createRequire(path.join(apiDir, "package.json"));
requireApi("reflect-metadata");
const { NestFactory } = requireApi("@nestjs/core");
const { AppModule } = requireApi(path.join(apiDir, "dist", "app.module.js"));
const { openApiDocument } = requireApi(path.join(apiDir, "dist", "openapi.js"));

const app = await NestFactory.create(AppModule, { logger: false });
app.setGlobalPrefix("api/v1");
await app.init();
const doc = openApiDocument(app);
await app.close();

const out = path.join(root, "docs", "openapi.json");
fs.writeFileSync(out, JSON.stringify(doc, null, 2) + "\n");
const paths = Object.keys(doc.paths || {});
const expected = paths.filter(p => ["/incidents", "/service-requests", "/changes", "/knowledge-base", "/auth/login", "/assets", "/risks", "/ai/classify"].some(s => p.endsWith(s) || p.includes(s)));
console.log(`openapi.json written: ${paths.length} paths (${expected.length} spot-checked core routes)`);
if (paths.length < 60 || expected.length < 6) {
  console.error("Contract check failed: unexpected path coverage");
  process.exit(1);
}
