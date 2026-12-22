// Checks that every variable declared in .env.example is documented in
// docs/configuration.md. Dependency-free so CI can run it without install.

/** Extract variable names from .env.example, including commented-out optional examples. */
export function parseEnvExample(text) {
  const keys = new Set();
  for (const line of String(text).split(/\r?\n/)) {
    const match = /^\s*#?\s*([A-Z][A-Z0-9_]*)\s*=/.exec(line);
    if (match) keys.add(match[1]);
  }
  return [...keys].sort();
}

/** Return env keys not mentioned as a code token or standalone identifier in the Markdown. */
export function missingEnvDocs(keys, markdown) {
  const text = String(markdown);
  const missing = [];
  for (const key of keys) {
    const pattern = new RegExp(`\`${key}\`|\\b${key}\\b`);
    if (!pattern.test(text)) missing.push(key);
  }
  return missing;
}
