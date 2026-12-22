// High-confidence secret patterns for tracked-file scanning. Kept separate
// from the CLI so the patterns can be unit-tested without writing real secrets.
// Only unmistakable provider token shapes and private-key blocks are matched:
// prose, CI fixture passwords and placeholders must not cause false positives.
// A line carrying `secret-scan:allow` is skipped (for documentation examples).

export const SECRET_PATTERNS = [
  {
    id: "private-key",
    description: "PEM private key block",
    pattern: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY-----/g,
  },
  {
    id: "aws-access-key-id",
    description: "AWS access key id",
    pattern: /\b(?:AKIA|ASIA|ABIA|ACCA)[0-9A-Z]{16}\b/g,
  },
  {
    id: "github-token",
    description: "GitHub personal access / app token",
    pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,})\b/g,
  },
  {
    id: "slack-token",
    description: "Slack API token",
    pattern: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g,
  },
  {
    id: "google-api-key",
    description: "Google API key",
    pattern: /\bAIza[0-9A-Za-z_-]{35}\b/g,
  },
  {
    id: "stripe-live-key",
    description: "Stripe live secret/restricted key",
    pattern: /\b(?:sk|rk)_live_[0-9A-Za-z]{16,}\b/g,
  },
  {
    id: "openai-key",
    description: "OpenAI project/service-account key",
    pattern: /\bsk-(?:proj-|svcacct-)[A-Za-z0-9_-]{20,}\b/g,
  },
  {
    id: "npm-token",
    description: "npm access token",
    pattern: /\bnpm_[A-Za-z0-9]{36}\b/g,
  },
];

const ALLOW_MARKER = /secret-scan:allow\b/;

/** Redact a finding so logs and CI artifacts never echo the secret itself. */
export function redactSecret(value) {
  if (value.length <= 8) return `${"*".repeat(value.length)} (len ${value.length})`;
  return `${value.slice(0, 4)}...${value.slice(-2)} (len ${value.length})`;
}

/**
 * Scan text line by line for high-confidence secrets.
 * @param {string} text
 * @returns {{rule: string, line: number, column: number, description: string, preview: string}[]}
 */
/**
 * Scan a unified git patch stream (`git log -p --unified=0`) for secrets added
 * in any commit. Only `+` lines (not `+++` file headers) are checked, and
 * findings carry the commit, file and new-file line number. This covers full
 * history even when the current working tree is clean.
 */
export function scanPatch(patchText) {
  const findings = [];
  let commit = null;
  let file = null;
  let line = 0;
  for (const raw of patchText.split(/\r?\n/)) {
    if (raw.startsWith("commit ")) {
      const m = /^commit ([0-9a-f]{7,40})\b/.exec(raw);
      if (m) commit = m[1];
      file = null;
      continue;
    }
    if (raw.startsWith("+++ ")) {
      const target = raw.slice(4).trim();
      file = target === "/dev/null" ? null : target.replace(/^b\//, "");
      continue;
    }
    if (raw.startsWith("--- ")) continue;
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(raw);
    if (hunk) {
      line = Number(hunk[1]);
      continue;
    }
    if (raw.startsWith("+++ ")) continue;
    if (raw.startsWith("-")) continue; // deleted old line: no new-file line
    if (!raw.startsWith("+") || raw.startsWith("+++")) {
      line++; // context line occupies a line in the new file
      continue;
    }
    const added = raw.slice(1);
    if (commit && file) {
      for (const finding of scanText(added)) {
        findings.push({ commit, file, line: line + finding.line - 1, column: finding.column, rule: finding.rule, description: finding.description, preview: finding.preview });
      }
    }
    line++;
  }
  return findings;
}

export function scanText(text) {
  const findings = [];
  const lines = text.split(/\r?\n/);
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    if (ALLOW_MARKER.test(line)) continue;
    for (const rule of SECRET_PATTERNS) {
      const regex = new RegExp(rule.pattern.source, rule.pattern.flags);
      let match;
      while ((match = regex.exec(line)) !== null) {
        findings.push({
          rule: rule.id,
          line: index + 1,
          column: match.index + 1,
          description: rule.description,
          preview: redactSecret(match[0]),
        });
        if (match[0].length === 0) regex.lastIndex++;
      }
    }
  }
  return findings;
}
