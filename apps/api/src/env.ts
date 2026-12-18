import * as fs from "fs";
import * as path from "path";

/**
 * Minimal .env loader (no dotenv dependency): root and apps/api variants, plus
 * cwd-relative paths for containers. Existing process env always wins.
 */
export function loadEnv(): void {
  const candidates = [
    path.resolve(__dirname, "../../.env"),
    path.resolve(__dirname, "../../../.env"),
    path.resolve(process.cwd(), ".env"),
    path.resolve(process.cwd(), "../../.env"),
  ];
  for (const p of candidates) {
    try {
      const txt = fs.readFileSync(p, "utf8");
      for (const line of txt.split(/\r?\n/)) {
        const m = line.match(/^([^#=]+)=(.*)$/);
        if (m && process.env[m[1].trim()] === undefined) process.env[m[1].trim()] = m[2].trim().replace(/^"|"$/g, "");
      }
    } catch { /* missing file is fine */ }
  }
}
