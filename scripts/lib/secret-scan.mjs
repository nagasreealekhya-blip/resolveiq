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
