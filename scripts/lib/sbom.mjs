// Dependency-free CycloneDX 1.5 SBOM generator for the pnpm lockfile.
// Parses the `importers` and `packages` sections of pnpm-lock.yaml and emits a
// deterministic component list (name/version/purl/SHA-512 integrity hash) plus
// the direct dependencies of every workspace package. Kept in lib so the
// parser is unit-testable without network or external tooling.

export function parseLockfile(text) {
  const lines = text.split(/\r?\n/);
  const byKey = new Map();
  let section = null;
  let current = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\S/.test(line)) {
      section = line.replace(/:.*$/, "");
      current = null;
      continue;
    }
    if (section !== "packages") continue;
    // Package entries are indented exactly two spaces (`  'name@version':` or
    // `  name@version:`). Nested dependency/peer keys are deeper-indented and
    // must not be mistaken for packages.
    const key = /^  (?:'([^']+)'|([^\s'][^:]*)):\s*$/.exec(line);
    if (key) {
      const entryKey = (key[1] ?? key[2] ?? "").trim();
      const raw = entryKey.replace(/\(.*$/, ""); // strip peer suffix
      const at = raw.lastIndexOf("@");
      if (at > 0 && raw.slice(at + 1)) {
        const name = raw.slice(0, at);
        const version = raw.slice(at + 1);
        const dedupeKey = `${name}@${version}`;
        current = byKey.get(dedupeKey);
        if (!current) {
          current = { name, version, integrity: null };
          byKey.set(dedupeKey, current);
        }
      } else current = null;
      continue;
    }
    if (current) {
      const integrity = /^\s+resolution:\s*\{?.*integrity:\s*([^,}\s]+)/.exec(line)?.[1];
      if (integrity) current.integrity = integrity;
    }
  }
  return [...byKey.values()].sort((a, b) => {
    const ka = `${a.name}@${a.version}`;
    const kb = `${b.name}@${b.version}`;
    return ka < kb ? -1 : ka > kb ? 1 : 0;
  });
}

export function parseImporters(text) {
  const lines = text.split(/\r?\n/);
  const importers = {};
  let inImporters = false;
  let importer = null;
  let kind = null;
  for (const line of lines) {
    if (/^importers:/.test(line)) {
      inImporters = true;
      continue;
    }
    if (!inImporters) continue;
    if (/^\S/.test(line)) break;
    const imp = /^  ([^ ].*):\s*$/.exec(line);
    if (imp) {
      importer = imp[1];
      importers[importer] = [];
      kind = null;
      continue;
    }
    if (!importer) continue;
    if (/^    (dependencies|devDependencies|optionalDependencies):\s*$/.test(line)) {
      kind = line.trim().slice(0, -1);
      continue;
    }
    const dep = /^      '?([^']+)'?:\s*$/.exec(line);
    if (dep && kind) {
      const name = dep[1];
      importers[importer].push({ name, kind });
      continue;
    }
    if (/^    \S/.test(line) && !/^(dependencies|devDependencies|optionalDependencies):/.test(line.trim())) kind = null;
  }
  return importers;
}

const INTEGRITY_ALGORITHMS = { "sha512-": "SHA-512", "sha384-": "SHA-384", "sha256-": "SHA-256", "sha1-": "SHA-1" };

/** Convert an SRI string (base64 digest) into CycloneDX hexadecimal hashes. */
export function integrityToHashes(integrity) {
  if (!integrity) return [];
  const out = [];
  for (const part of integrity.split(/\s+/)) {
    for (const [prefix, alg] of Object.entries(INTEGRITY_ALGORITHMS)) {
      if (part.startsWith(prefix)) {
        try {
          out.push({ alg, content: Buffer.from(part.slice(prefix.length), "base64").toString("hex") });
        } catch { /* ignore malformed integrity */ }
      }
    }
  }
  return out;
}

export function buildSbom({ lockText, rootName = "resolveiq", rootVersion = "1.0.0", timestamp = new Date().toISOString() }) {
  const packages = parseLockfile(lockText);
  const importers = parseImporters(lockText);
  const components = packages.map(p => {
    const hashes = integrityToHashes(p.integrity);
    // purl npm: scoped packages keep the `/` between namespace and name and
    // encode only the leading `@` (`pkg:npm/%40scope/name@version`).
    const purl = `pkg:npm/${p.name.startsWith("@") ? "%40" + p.name.slice(1) : p.name}@${p.version}`;
    return {
      type: "library",
      "bom-ref": purl,
      name: p.name,
      version: p.version,
      purl,
      ...(hashes.length ? { hashes } : {}),
      scope: "required",
    };
  });
  return {
    bomFormat: "CycloneDX",
    specVersion: "1.5",
    version: 1,
    metadata: {
      timestamp,
      tools: [{ vendor: "ResolveIQ", name: "scripts/sbom.mjs", version: "1.0.0" }],
      component: {
        type: "application",
        "bom-ref": `pkg:npm/${rootName}@${rootVersion}`,
        name: rootName,
        version: rootVersion,
        purl: `pkg:npm/${rootName}@${rootVersion}`,
      },
      properties: Object.entries(importers).map(([name, deps]) => ({
        name: `resolveiq:importer:${name}`,
        value: deps.map(d => `${d.kind}:${d.name}`).join(","),
      })),
    },
    components,
  };
}

/**
 * Compare a freshly generated SBOM with the committed artifact.
 * The generation timestamp is intentionally ignored so the check is deterministic;
 * every other field (root component, workspace dependency properties, components,
 * versions, purls and integrity hashes) must match exactly.
 */
export function sbomDrift(actual, committed) {
  const withoutTimestamp = sbom => ({
    ...sbom,
    metadata: { ...(sbom.metadata || {}), timestamp: undefined },
  });
  const a = withoutTimestamp(actual);
  const b = withoutTimestamp(committed);
  const differences = [];
  for (const key of ["bomFormat", "specVersion", "version"]) {
    if (a[key] !== b[key]) differences.push(`${key} differs`);
  }
  for (const key of ["component", "properties"]) {
    if (JSON.stringify(a.metadata?.[key]) !== JSON.stringify(b.metadata?.[key])) {
      differences.push(`metadata.${key} differs`);
    }
  }
  const ac = a.components || [];
  const bc = b.components || [];
  if (ac.length !== bc.length) differences.push(`component count differs (${ac.length} vs ${bc.length})`);
  const max = Math.max(ac.length, bc.length);
  for (let i = 0; i < max; i++) {
    if (JSON.stringify(ac[i]) !== JSON.stringify(bc[i])) {
      differences.push(`component[${i}] differs (${ac[i]?.name || "missing"} vs ${bc[i]?.name || "missing"})`);
      break;
    }
  }
  return { ok: differences.length === 0, differences };
}
