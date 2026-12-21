import test from "node:test";
import assert from "node:assert/strict";
import { contentMatches, resolvePointer, validateSchema } from "./schema-validate.mjs";

const doc = {
  components: {
    schemas: {
      UserRef: {
        type: "object",
        additionalProperties: false,
        required: ["id", "name"],
        properties: { id: { type: "string" }, name: { type: "string", minLength: 1 } },
      },
      Envelope: {
        type: "object",
        required: ["data", "meta"],
        properties: {
          data: { type: "array", items: { $ref: "#/components/schemas/UserRef" }, minItems: 0 },
          meta: {
            type: "object",
            required: ["total"],
            properties: { total: { type: "integer", minimum: 0 } },
          },
        },
      },
    },
  },
};

test("resolvePointer walks local JSON pointers and rejects bad refs", () => {
  assert.equal(resolvePointer(doc, "#/components/schemas/UserRef"), doc.components.schemas.UserRef);
  assert.throws(() => resolvePointer(doc, "https://example.com/x.json"), /Unsupported \$ref/);
  assert.throws(() => resolvePointer(doc, "#/components/schemas/Missing"), /Unresolvable \$ref/);
});

test("validates a nested envelope with a local $ref", () => {
  const valid = { data: [{ id: "u1", name: "Ada" }], meta: { total: 1 } };
  assert.deepEqual(validateSchema({ $ref: "#/components/schemas/Envelope" }, valid, doc), []);
  const errors = validateSchema({ $ref: "#/components/schemas/Envelope" }, { data: [{ id: "u1" }], meta: { total: -1 } }, doc);
  assert(errors.some(e => e.includes('missing required property "name"')));
  assert(errors.some(e => e.includes("expected >= 0")));
});

test("reports required properties, wrong types and unexpected properties with paths", () => {
  const errors = validateSchema({ $ref: "#/components/schemas/UserRef" }, { id: 7, name: "", extra: true }, doc);
  assert(errors.some(e => e === "$.id: expected string, got number(7)"));
  assert(errors.some(e => e === "$.name: expected length >= 1, got 0"));
  assert(errors.some(e => e === '$.extra: unexpected property "extra"'));
  const missing = validateSchema({ $ref: "#/components/schemas/UserRef" }, {}, doc);
  assert.equal(missing.length, 2);
  assert(missing.every(e => e.includes("missing required property")));
});

test("supports nullable values, enums and array/string/number constraints", () => {
  const nullable = { type: "string", nullable: true };
  assert.deepEqual(validateSchema(nullable, null, doc), []);
  assert(validateSchema({ type: "string" }, null, doc).length === 1);
  assert(validateSchema({ type: "string", enum: ["up", "down"] }, "sideways", doc).some(e => e.includes("expected one of")));
  const arrSchema = { type: "array", items: { type: "integer" }, minItems: 1, maxItems: 2 };
  assert(validateSchema(arrSchema, [1], doc).length === 0);
  assert(validateSchema(arrSchema, [], doc).some(e => e.includes("at least 1")));
  assert(validateSchema(arrSchema, [1, 2, 3], doc).some(e => e.includes("at most 2")));
  assert(validateSchema(arrSchema, [1, "x"], doc).some(e => e.includes("$.length") || e.includes("$[1]")));
  assert(validateSchema({ type: "string", pattern: "^[A-Z]+$" }, "abc", doc).some(e => e.includes("pattern")));
  assert(validateSchema({ type: "number", maximum: 5 }, 8, doc).some(e => e.includes("<= 5")));
  assert(validateSchema({ type: "integer" }, 1.5, doc).some(e => e.includes("expected integer")));
});

test("validates date-time strings and anyValue/nullable schemas", () => {
  assert.deepEqual(validateSchema({ type: "string", format: "date-time" }, "2026-12-21T10:00:00.000Z", doc), []);
  assert(validateSchema({ type: "string", format: "date-time" }, "not-a-date", doc).some(e => e.includes("date-time")));
  assert.deepEqual(validateSchema({ nullable: true }, { any: ["shape", 1] }, doc), []);
  assert.deepEqual(validateSchema({ nullable: true }, null, doc), []);
});

test("allOf requires every branch; oneOf requires exactly one; anyOf requires at least one", () => {
  const all = { allOf: [{ type: "object", required: ["a"] }, { type: "object", required: ["b"] }] };
  assert.deepEqual(validateSchema(all, { a: 1, b: 2 }, doc), []);
  assert(validateSchema(all, { a: 1 }, doc).some(e => e.includes('"b"')));

  const one = { oneOf: [{ required: ["a"] }, { required: ["b"] }] };
  assert.deepEqual(validateSchema(one, { a: 1 }, doc), []);
  assert(validateSchema(one, {}, doc).some(e => e.includes("exactly one")));
  assert(validateSchema(one, { a: 1, b: 2 }, doc).some(e => e.includes("matched 2")));

  const any = { anyOf: [{ type: "string" }, { type: "integer" }] };
  assert.deepEqual(validateSchema(any, 3, doc), []);
  assert(validateSchema(any, true, doc).some(e => e.includes("does not match any schema in anyOf")));
});

test("additionalProperties schema validates unknown keys but known properties use their own schema", () => {
  const schema = {
    type: "object",
    properties: { name: { type: "string" } },
    additionalProperties: { type: "string" },
  };
  assert.deepEqual(validateSchema(schema, { name: "ok", extra: "also ok" }, doc), []);
  const errors = validateSchema(schema, { extra: 5 }, doc);
  assert(errors.some(e => e === "$.extra: expected string, got number(5)"));
});

test("contentMatches handles wildcards, parameters and +json media types", () => {
  assert.equal(contentMatches("text/plain", "text/plain; version=0.0.4; charset=utf-8"), true);
  assert.equal(contentMatches("text/event-stream", "text/event-stream; charset=utf-8"), true);
  assert.equal(contentMatches("*/*", "image/png"), true);
  assert.equal(contentMatches("application/json", "application/problem+json"), true);
  assert.equal(contentMatches("text/plain", "application/json"), false);
  assert.equal(contentMatches("*/*", ""), false);
});
