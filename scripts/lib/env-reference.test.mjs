import test from "node:test";
import assert from "node:assert/strict";
import { missingEnvDocs, parseEnvExample } from "./env-reference.mjs";

test("parseEnvExample finds active and commented optional keys, deduplicated and sorted", () => {
  const text = [
    "# comment without assignment",
    'DATABASE_URL="postgresql://localhost/db"',
    "PORT=4000",
    "# LLM_PROVIDER=\"openai-compatible\"",
    "#   LLM_API_KEY=\"\"",
    "DATABASE_URL=duplicate",
    "  lower_case=ignored",
    "",
  ].join("\n");
  assert.deepEqual(parseEnvExample(text), ["DATABASE_URL", "LLM_API_KEY", "LLM_PROVIDER", "PORT"]);
});

test("missingEnvDocs reports undocumented keys only", () => {
  const markdown = "Set `DATABASE_URL` and PORT. Other values are optional.";
  assert.deepEqual(missingEnvDocs(["DATABASE_URL", "PORT", "SMTP_HOST"], markdown), ["SMTP_HOST"]);
  assert.deepEqual(missingEnvDocs(["DATABASE_URL"], markdown), []);
  assert.deepEqual(parseEnvExample(""), []);
});
