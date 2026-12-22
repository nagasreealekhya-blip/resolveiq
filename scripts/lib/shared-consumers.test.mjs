import test from "node:test";
import assert from "node:assert/strict";
import { consumerReport, parseSharedExports, parseSharedImports } from "./shared-consumers.mjs";

test("parseSharedExports collects values, types and re-exports", () => {
  const names = parseSharedExports(`
    export const A = ["x"] as const;
    export type B = (typeof A)[number];
    export interface C { x: number }
    export function helper() {}
    export type { D as E } from "./other";
  `);
  assert.deepEqual(names, ["A", "B", "C", "E", "helper"]);
});

test("parseSharedImports handles multiline, type-only, aliases and re-exports", () => {
  const text = `
    import type { ApiError, Paged as Page } from "@resolveiq/shared";
    import {
      ROLES,
      type WorkflowTrigger,
    } from "@resolveiq/shared";
    export { PRIORITIES } from "@resolveiq/shared";
    import fs from "fs";
  `;
  assert.deepEqual(parseSharedImports(text), {
    names: ["ApiError", "PRIORITIES", "Paged", "ROLES", "WorkflowTrigger"],
    wildcard: false,
  });
});

test("parseSharedImports recognises namespace imports as wildcard consumers", () => {
  assert.deepEqual(parseSharedImports(`import * as shared from "@resolveiq/shared";`), {
    names: [],
    wildcard: true,
  });
});

test("consumerReport requires at least two distinct app consumers", () => {
  const report = consumerReport(["A", "B", "C"], {
    api: [`import { A, B } from "@resolveiq/shared";`],
    web: [`import { A } from "@resolveiq/shared";`],
    scripts: [`import { B, C } from "@resolveiq/shared";`],
  });
  assert.deepEqual(report.missing.map(m => m.name), ["C"]);
  assert.deepEqual(report.rows.find(r => r.name === "A").apps, ["api", "web"]);
  assert.deepEqual(report.missing[0].apps, ["scripts"]);
  assert.deepEqual(report.unknown, []);
});

test("consumerReport flags imports of symbols the shared package does not export", () => {
  const report = consumerReport(["A"], {
    api: [`import { A, Missing } from "@resolveiq/shared";`],
    web: [`import { A } from "@resolveiq/shared";`],
  });
  assert.deepEqual(report.unknown, ["Missing"]);
  assert.deepEqual(report.missing, []);
});

test("consumerReport treats a namespace import in one app as consuming all exports", () => {
  const report = consumerReport(["A", "B"], {
    api: [`import * as shared from "@resolveiq/shared";`],
    web: [`import { A } from "@resolveiq/shared";`],
  });
  assert.deepEqual(report.missing.map(m => m.name), ["B"]);
});
