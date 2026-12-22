// Dependency-free helpers for the shared-contracts consumer check.
// Acceptance rule: every symbol exported by packages/shared must be imported
// by at least two workspace applications (apps/api and apps/web), so a "shared"
// contract cannot silently become single-consumer dead weight.

export const SHARED_SPECIFIER = "@resolveiq/shared";

/** Exported symbol names from packages/shared source (values + types). */
export function parseSharedExports(text) {
  const names = new Set();
  const direct = /\bexport\s+(?:declare\s+)?(?:const|let|var|function|class|interface|type|enum)\s+([A-Za-z_$][\w$]*)/g;
  for (const m of text.matchAll(direct)) names.add(m[1]);
  const braced = /\bexport\s+(?:type\s+)?\{([^}]*)\}/g;
  for (const m of text.matchAll(braced)) {
    for (const raw of m[1].split(",")) {
      const part = raw.trim().replace(/^type\s+/, "");
      if (!part) continue;
      const alias = part.split(/\s+as\s+/);
      names.add((alias[1] || alias[0]).trim());
    }
  }
  return [...names].sort();
}

/** Names imported or re-exported from @resolveiq/shared in one source file. */
export function parseSharedImports(text) {
  const names = new Set();
  let wildcard = false;
  const escaped = SHARED_SPECIFIER.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const namespace = new RegExp(`\\b(?:import|export)\\s+(?:type\\s+)?\\*\\s+as\\s+[A-Za-z_$][\\w$]*\\s+from\\s+["']${escaped}["']`, "g");
  if (namespace.test(text)) wildcard = true;
  const braced = new RegExp(
    `\\b(?:import|export)\\s+(?:type\\s+)?(?:[A-Za-z_$][\\w$]*\\s*,\\s*)?\\{([^}]*)\\}\\s+from\\s+["']${escaped}["']`,
    "g",
  );
  for (const m of text.matchAll(braced)) {
    for (const raw of m[1].split(",")) {
      const part = raw.trim().replace(/^type\s+/, "");
      if (!part) continue;
      const alias = part.split(/\s+as\s+/);
      names.add((alias[0] || part).trim());
    }
  }
  return { names: [...names].sort(), wildcard };
}

/**
 * @param {string[]} exported sorted list of shared exports
 * @param {Record<string, string[]>} filesByApp app name -> source file contents
 */
export function consumerReport(exported, filesByApp) {
  const appsByExport = new Map(exported.map(name => [name, new Set()]));
  const unknown = new Set();
  for (const [app, texts] of Object.entries(filesByApp)) {
    const imported = new Set();
    for (const text of texts) {
      const { names, wildcard } = parseSharedImports(text);
      if (wildcard) for (const name of exported) imported.add(name);
      for (const name of names) {
        if (appsByExport.has(name)) imported.add(name);
        else unknown.add(name);
      }
    }
    for (const name of imported) appsByExport.get(name).add(app);
  }
  const rows = exported.map(name => ({ name, apps: [...appsByExport.get(name)].sort() }));
  const missing = rows.filter(row => row.apps.length < 2);
  return { rows, missing, unknown: [...unknown].sort() };
}
