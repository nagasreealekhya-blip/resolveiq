import test from "node:test";
import assert from "node:assert/strict";
import { buildSbom, integrityToHashes, parseImporters, parseLockfile, sbomDrift } from "./sbom.mjs";

const LOCK = `lockfileVersion: '9.0'

importers:

  .:
    devDependencies:
      prisma:
        specifier: ^5.22.0
        version: 5.22.0

  apps/api:
    dependencies:
      '@nestjs/common':
        specifier: ^11.2.14
        version: 11.2.14
      zod:
        specifier: ^4.6.6
        version: 4.6.6

packages:

  '@nestjs/common@11.2.14':
    resolution: {integrity: sha512-AAAA}
    engines: {node: '>=20'}

  zod@4.6.6:
    resolution: {integrity: sha512-BBBB}
`;

test("parseLockfile extracts name, version and integrity from package entries", () => {
  const packages = parseLockfile(LOCK);
  assert.deepEqual(packages.map(p => `${p.name}@${p.version}`), ["@nestjs/common@11.2.14", "zod@4.6.6"]);
  assert.equal(packages[0].integrity, "sha512-AAAA");
});

test("parseImporters records direct dependency names and kinds", () => {
  const importers = parseImporters(LOCK);
  assert.deepEqual(importers["."], [{ name: "prisma", kind: "devDependencies" }]);
  assert.deepEqual(importers["apps/api"], [
    { name: "@nestjs/common", kind: "dependencies" },
    { name: "zod", kind: "dependencies" },
  ]);
});

test("integrityToHashes converts SRI base64 to hex and ignores malformed values", () => {
  const hashes = integrityToHashes("sha512-AAAA");
  assert.equal(hashes.length, 1);
  assert.equal(hashes[0].alg, "SHA-512");
  assert.equal(hashes[0].content.length, 6);
  assert.deepEqual(integrityToHashes("md5-abc"), []);
  assert.deepEqual(integrityToHashes(null), []);
});

test("buildSbom emits CycloneDX 1.5 with purls, hashes and workspace properties", () => {
  const sbom = buildSbom({ lockText: LOCK, rootName: "resolveiq", rootVersion: "1.0.0", timestamp: "2026-01-01T00:00:00.000Z" });
  assert.equal(sbom.bomFormat, "CycloneDX");
  assert.equal(sbom.specVersion, "1.5");
  assert.equal(sbom.components.length, 2);
  assert.equal(sbom.components[0].purl, "pkg:npm/%40nestjs/common@11.2.14");
  assert.equal(sbom.components[0]["bom-ref"], sbom.components[0].purl);
  assert.equal(sbom.components[1].purl, "pkg:npm/zod@4.6.6");
  assert.equal(sbom.metadata.component.name, "resolveiq");
  assert.equal(sbom.metadata.properties.length, 2);
});

test("parseLockfile ignores nested dependency keys and deduplicates peer variants in codepoint order", () => {
  const lock = `lockfileVersion: '9.0'

importers:

  .:
    dependencies:
      '@scope/pkg':
        specifier: ^1.0.0
        version: 1.0.0(peer@2.0.0)

packages:

  '@scope/pkg@1.0.0':
    resolution: {integrity: sha512-AAAA}

  '@scope/pkg@1.0.0(peer@2.0.0)':
    resolution: {integrity: sha512-AAAA}
    dependencies:
      '@types/node':
        specifier: '*'
        version: 22.0.0

  zod@4.6.6:
    resolution: {integrity: sha512-BBBB}
`;
  const packages = parseLockfile(lock);
  assert.deepEqual(packages.map(p => `${p.name}@${p.version}`), ["@scope/pkg@1.0.0", "zod@4.6.6"]);
  assert.equal(packages.every(p => !/^\s/.test(p.name)), true);
  assert.equal(packages[0].integrity, "sha512-AAAA");
});

test("sbomDrift ignores only the generation timestamp", () => {
  const a = buildSbom({ lockText: LOCK, rootName: "resolveiq", rootVersion: "1.0.0", timestamp: "2026-01-01T00:00:00.000Z" });
  const b = buildSbom({ lockText: LOCK, rootName: "resolveiq", rootVersion: "1.0.0", timestamp: "2026-12-31T23:59:59.000Z" });
  assert.deepEqual(sbomDrift(a, b), { ok: true, differences: [] });
});

test("sbomDrift reports a stale component version or integrity hash", () => {
  const a = buildSbom({ lockText: LOCK, rootName: "resolveiq", rootVersion: "1.0.0", timestamp: "2026-01-01T00:00:00.000Z" });
  const stale = structuredClone(a);
  stale.metadata.timestamp = "2026-12-31T23:59:59.000Z";
  stale.components[1].version = "0.0.0";
  const versionDrift = sbomDrift(a, stale);
  assert.equal(versionDrift.ok, false);
  assert(versionDrift.differences.some(d => d.includes("component[1] differs")));

  const tampered = structuredClone(a);
  tampered.components[0].hashes[0].content = "00";
  const hashDrift = sbomDrift(a, tampered);
  assert.equal(hashDrift.ok, false);
  assert(hashDrift.differences.some(d => d.includes("component[0] differs")));

  const extra = structuredClone(a);
  extra.components.push({ name: "left-pad", version: "1.0.0" });
  assert.equal(sbomDrift(a, extra).ok, false);
});
