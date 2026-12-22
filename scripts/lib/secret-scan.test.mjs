import test from "node:test";
import assert from "node:assert/strict";
import { SECRET_PATTERNS, redactSecret, scanPatch, scanText } from "./secret-scan.mjs";

// Fixtures are assembled at runtime so this file never contains a literal
// token that a tracked-file secret scan would flag.
const fakeTokens = () => ({
  "private-key": "-----BEGIN " + "RSA PRIVATE KEY-----",
  "aws-access-key-id": "AKIA" + "IOSFODNN7EXAMPLE",
  "github-token": "ghp_" + "a".repeat(36),
  "github-pat": "github_pat_" + "A".repeat(30),
  "slack-token": "xoxb-" + "1234567890-abcdefghij",
  "google-api-key": "AIza" + "A".repeat(35),
  "stripe-live-key": "sk_live_" + "a".repeat(24),
  "openai-key": "sk-proj-" + "a".repeat(24),
  "npm-token": "npm_" + "a".repeat(36),
});

test("every configured rule detects its token shape", () => {
  const tokens = fakeTokens();
  const expectations = [
    ["private-key", tokens["private-key"]],
    ["aws-access-key-id", tokens["aws-access-key-id"]],
    ["github-token", tokens["github-token"]],
    ["github-token", tokens["github-pat"]],
    ["slack-token", tokens["slack-token"]],
    ["google-api-key", tokens["google-api-key"]],
    ["stripe-live-key", tokens["stripe-live-key"]],
    ["openai-key", tokens["openai-key"]],
    ["npm-token", tokens["npm-token"]],
  ];
  for (const [rule, token] of expectations) {
    const findings = scanText(`value = "${token}"`);
    assert.equal(findings.length, 1, `expected one finding for ${rule}`);
    assert.equal(findings[0].rule, rule);
  }
  assert.equal(SECRET_PATTERNS.length, 8);
});

test("ordinary content, placeholders and CI fixture values are not flagged", () => {
  const clean = [
    "JWT_SECRET=ci-test-secret-at-least-32-characters-long",
    "MFA_ENCRYPTION_KEY=0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
    "DATABASE_URL=postgresql://postgres:postgres@localhost:5432/resolveiq",
    "-----BEGIN PRIVATE KEY (placeholder in documentation)",
    "AKIA" + "short",
    "sk_live_placeholder_not_a_real_key",
    "authorization: Bearer <token>",
    "prefix sk-proj-abc",
  ];
  assert.deepEqual(scanText(clean.join("\n")), []);
});

test("line allow marker suppresses findings on that line only", () => {
  const token = "ghp_" + "b".repeat(36);
  const text = [
    `EXAMPLE_TOKEN=${token}  secret-scan:allow`,
    "clean line",
    `REAL_TOKEN=${token}`,
  ].join("\n");
  const findings = scanText(text);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].line, 3);
  assert.equal(findings[0].rule, "github-token");
});

test("findings carry 1-based line and column and start-of-line matches at column 1", () => {
  const token = "AIza" + "B".repeat(35);
  const findings = scanText(["first line", `  x=${token} and ${token}`].join("\r\n"));
  assert.equal(findings.length, 2);
  assert.equal(findings[0].line, 2);
  assert.equal(findings[0].column, 5);
  assert.equal(findings[1].line, 2);
  assert.equal(findings[1].column, token.length + 10);
});

test("previews are redacted and expose only length and the edges", () => {
  const token = "sk_live_" + "z".repeat(24);
  assert.equal(redactSecret(token).includes("z".repeat(10)), false);
  assert.equal(redactSecret(token), `sk_l...zz (len ${token.length})`);
  assert.equal(redactSecret("short"), "***** (len 5)");
  const [finding] = scanText(token);
  assert.equal(finding.preview.includes(token), false);
});

test("history patch scan reports added lines with commit, file and line, ignoring removals/context", () => {
  const token = "ghp_" + "d".repeat(36);
  const patch = [
    "commit 1111111111111111111111111111111111111111",
    "diff --git a/config.txt b/config.txt",
    "--- a/config.txt",
    "+++ b/config.txt",
    "@@ -1,2 +1,4 @@",
    " context line",
    `+TOKEN=${token}`,
    `+second ${token}`,
    " unchanged",
    "commit 2222222222222222222222222222222222222222",
    "diff --git a/old.txt b/old.txt",
    "--- a/old.txt",
    "+++ /dev/null",
    "@@ -1 +0,0 @@",
    `-REMOVED=${token}`,
  ].join("\n");
  const findings = scanPatch(patch);
  assert.equal(findings.length, 2);
  assert.equal(findings[0].commit, "1111111111111111111111111111111111111111");
  assert.equal(findings[0].file, "config.txt");
  assert.equal(findings[0].line, 2);
  assert.equal(findings[0].rule, "github-token");
  assert.equal(findings[1].line, 3);
  assert.equal(findings[1].preview.includes(token), false);
});

test("history patch scan ignores non-secret commits and line allow markers", () => {
  const token = "AIza" + "E".repeat(35);
  const patch = [
    "commit 3333333333333333333333333333333333333333",
    "diff --git a/docs.md b/docs.md",
    "+++ b/docs.md",
    "@@ -10,0 +11,2 @@",
    " clean context",
    `+EXAMPLE=${token} secret-scan:allow`,
  ].join("\n");
  assert.deepEqual(scanPatch(patch), []);
});

test("scanning is stateless across repeated calls (global regex reuse is safe)", () => {
  const token = "npm_" + "c".repeat(36);
  assert.equal(scanText(token).length, 1);
  assert.equal(scanText(token).length, 1);
  assert.equal(scanText("nothing here").length, 0);
});
