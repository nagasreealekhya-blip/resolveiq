import test from "node:test";
import assert from "node:assert/strict";
import { diffContracts, extractOperations } from "./api-compat.mjs";

const clone = value => JSON.parse(JSON.stringify(value));

const makeDoc = () => ({
  openapi: "3.0.0",
  info: { title: "Test API", version: "1.0.0" },
  paths: {
    "/things": {
      get: {
        operationId: "listThings",
        parameters: [{ name: "dryRun", in: "query", required: false, schema: { type: "boolean" } }],
        responses: {
          200: { description: "ok", content: { "application/json": { schema: { $ref: "#/components/schemas/ThingList" } } } },
        },
      },
      post: {
        operationId: "createThing",
        requestBody: {
          required: true,
          content: { "application/json": { schema: { $ref: "#/components/schemas/CreateThing" } } },
        },
        responses: {
          201: { description: "created", content: { "application/json": { schema: { $ref: "#/components/schemas/Thing" } } } },
        },
      },
    },
    "/things/{id}": {
      get: {
        operationId: "getThing",
        responses: {
          200: { description: "ok", content: { "application/json": { schema: { $ref: "#/components/schemas/Thing" } } } },
        },
      },
    },
  },
  components: {
    schemas: {
      Thing: {
        type: "object",
        required: ["id"],
        properties: {
          id: { type: "string" },
          name: { type: "string" },
          status: { type: "string", enum: ["OPEN", "CLOSED"] },
          owner: { $ref: "#/components/schemas/Owner" },
        },
      },
      Owner: { type: "object", properties: { id: { type: "string" } } },
      ThingList: {
        type: "object",
        required: ["data", "meta"],
        properties: {
          data: { type: "array", items: { $ref: "#/components/schemas/Thing" } },
          meta: { type: "object", properties: { total: { type: "integer" } } },
        },
      },
      CreateThing: {
        type: "object",
        required: ["name"],
        properties: {
          name: { type: "string", minLength: 1 },
          priority: { type: "string", enum: ["LOW", "HIGH"] },
        },
      },
      UnusedDto: { type: "object", properties: { note: { type: "string" } } },
    },
  },
});

const addHealth = doc => {
  doc.paths["/health"] = { get: { operationId: "health", responses: { 200: { description: "ok" } } } };
  return doc;
};

test("extractOperations enumerates methods and ignores non-operations", () => {
  const doc = makeDoc();
  doc.paths["/things"].parameters = [{ name: "x", in: "header", schema: { type: "string" } }];
  const ops = extractOperations(doc);
  assert.equal(ops.size, 3);
  assert(ops.has("GET /things"));
  assert(ops.has("POST /things"));
  assert(ops.has("GET /things/{id}"));
});

test("identical contracts have zero changes and pass", () => {
  const report = diffContracts(makeDoc(), makeDoc());
  assert.equal(report.ok, true);
  assert.equal(report.majorBumped, false);
  assert.deepEqual(report.compatible, []);
  assert.deepEqual(report.breaking, []);
  assert.equal(report.operations.base, 3);
  assert.equal(report.operations.current, 3);
});

test("additive response fields, response enum values, request fields and params are compatible", () => {
  const base = makeDoc();
  const cur = makeDoc();
  cur.paths["/things"].get.parameters.push({ name: "verbose", in: "query", required: false, schema: { type: "boolean" } });
  cur.components.schemas.Thing.properties.extra = { type: "string" };
  cur.components.schemas.Thing.properties.status.enum.push("PENDING");
  cur.components.schemas.CreateThing.properties.notes = { type: "string", nullable: true };
  cur.components.schemas.CreateThing.properties.priority.enum.push("CRITICAL");
  const report = diffContracts(base, cur);
  assert.equal(report.ok, true);
  assert.equal(report.breaking.length, 0);
  assert(report.compatible.some(c => c.message === "response property added: extra"));
  assert(report.compatible.some(c => c.message === "response enum value added: \"PENDING\""));
  assert(report.compatible.some(c => c.message === "request property added: notes"));
  assert(report.compatible.some(c => c.message === "request enum value added: \"CRITICAL\""));
  assert(report.compatible.some(c => c.message === "optional parameter added: query:verbose"));
});

test("adding response schema content or a new response status is compatible, removing is breaking", () => {
  const base = addHealth(makeDoc());
  const cur = addHealth(makeDoc());
  cur.paths["/health"].get.responses[200].content = {
    "application/json": { schema: { type: "object", properties: { status: { type: "string" } } } },
  };
  cur.paths["/health"].get.responses[503] = { description: "down" };
  const added = diffContracts(base, cur);
  assert.equal(added.ok, true);
  assert(added.compatible.some(c => c.message === "response content added: application/json"));
  assert(added.compatible.some(c => c.message === "response status added: 503"));

  const removedContent = addHealth(makeDoc());
  delete removedContent.paths["/health"].get.responses[200];
  removedContent.paths["/health"].get.responses[503] = { description: "down" };
  const report = diffContracts(base, removedContent);
  assert.equal(report.ok, false);
  assert(report.breaking.some(c => c.message === "response status removed"));
});

test("removing response properties/status/media or changing response type is breaking", () => {
  const base = makeDoc();
  const cur = makeDoc();
  delete cur.components.schemas.Thing.properties.name;
  cur.components.schemas.Thing.properties.id.type = "integer";
  delete cur.paths["/things/{id}"].get.responses[200];
  cur.paths["/things"].post.responses[201].content["application/problem+json"] =
    cur.paths["/things"].post.responses[201].content["application/json"];
  delete cur.paths["/things"].post.responses[201].content["application/json"];
  const report = diffContracts(base, cur);
  assert.equal(report.ok, false);
  assert(report.breaking.some(c => c.message === "response property removed: name"));
  assert(report.breaking.some(c => c.message === "type changed string -> integer"));
  assert(report.breaking.some(c => c.message === "response status removed"));
  assert(report.breaking.some(c => c.message === "response media type removed: application/json"));
  assert(report.compatible.some(c => c.message === "response media type added: application/problem+json"));
});

test("request narrowing is breaking: required fields/params, removed fields, removed enum values", () => {
  const base = makeDoc();
  const cur = makeDoc();
  cur.components.schemas.CreateThing.required.push("priority");
  delete cur.components.schemas.CreateThing.properties.name;
  cur.components.schemas.CreateThing.properties.priority.enum = ["LOW"];
  cur.paths["/things"].get.parameters[0].required = true;
  cur.paths["/things"].get.parameters.push({ name: "tenant", in: "query", required: true, schema: { type: "string" } });
  const report = diffContracts(base, cur);
  assert.equal(report.ok, false);
  assert(report.breaking.some(c => c.message === "required request property added: priority"));
  assert(report.breaking.some(c => c.message === "request property removed: name"));
  assert(report.breaking.some(c => c.message === "request enum value removed: \"HIGH\""));
  assert(report.breaking.some(c => c.message === "parameter became required: query:dryRun"));
  assert(report.breaking.some(c => c.message === "required parameter added: query:tenant"));
});

test("removing a parameter or a required request body is breaking", () => {
  const base = makeDoc();
  const cur = makeDoc();
  cur.paths["/things"].get.parameters = [];
  delete cur.paths["/things"].post.requestBody;
  const report = diffContracts(base, cur);
  assert.equal(report.ok, false);
  assert(report.breaking.some(c => c.message === "parameter removed: query:dryRun"));
  assert(report.breaking.some(c => c.message === "request body removed"));
});

test("removing operations is breaking even when deprecated, unless the major version bumps", () => {
  const base = makeDoc();
  base.paths["/things/{id}"].get.deprecated = true;
  const cur = makeDoc();
  delete cur.paths["/things/{id}"];
  const report = diffContracts(base, cur);
  assert.equal(report.ok, false);
  assert.deepEqual(report.operations.removed, ["GET /things/{id}"]);
  assert(report.breaking.some(c => c.message === "deprecated operation removed"));
  assert(report.warnings.some(c => c.message === "removed operation was marked deprecated"));

  const nextMajor = clone(cur);
  nextMajor.info.version = "2.0.0";
  const allowed = diffContracts(base, nextMajor);
  assert.equal(allowed.majorBumped, true);
  assert.equal(allowed.ok, true);
  assert.equal(allowed.breaking.length, 1);
});

test("major version regression is breaking, and deprecating an operation is compatible with a warning", () => {
  const regressed = makeDoc();
  regressed.info.version = "0.9.0";
  const regression = diffContracts(makeDoc(), regressed);
  assert.equal(regression.ok, false);
  assert(regression.breaking.some(c => c.message.includes("major version regressed")));

  const deprecated = makeDoc();
  deprecated.paths["/things/{id}"].get.deprecated = true;
  const report = diffContracts(makeDoc(), deprecated);
  assert.equal(report.ok, true);
  assert(report.compatible.some(c => c.message === "operation marked deprecated"));
  assert(report.warnings.some(c => c.message === "operation is deprecated"));
});

test("nullable removal and request constraint addition are breaking; constraint removal is compatible", () => {
  const base = addHealth(makeDoc());
  base.components.schemas.Thing.properties.extra = { type: "string", nullable: true };
  base.components.schemas.CreateThing.properties.priority.pattern = "^[A-Z]+$";
  const cur = addHealth(makeDoc());
  cur.components.schemas.Thing.properties.extra = { type: "string" };
  delete cur.components.schemas.CreateThing.properties.priority.pattern;
  delete cur.components.schemas.Thing.properties.owner;
  cur.components.schemas.CreateThing.properties.name.minLength = 2;
  const report = diffContracts(base, cur);
  assert.equal(report.ok, false);
  assert(report.breaking.some(c => c.message === "nullability removed (nullable -> non-nullable)"));
  assert(report.breaking.some(c => c.message === "minLength constraint changed 1 -> 2"));
  assert(report.compatible.some(c => c.message === "pattern constraint removed"));
});

test("recursive $ref chains terminate and still detect a nested breaking change", () => {
  const makeNodeDoc = () => ({
    openapi: "3.0.0",
    info: { title: "Test API", version: "1.0.0" },
    paths: {
      "/node": {
        get: {
          operationId: "getNode",
          responses: {
            200: { description: "ok", content: { "application/json": { schema: { $ref: "#/components/schemas/Node" } } } },
          },
        },
      },
    },
    components: {
      schemas: {
        Node: {
          type: "object",
          required: ["id"],
          properties: {
            id: { type: "string" },
            children: { type: "array", items: { $ref: "#/components/schemas/Node" } },
            parent: { allOf: [{ $ref: "#/components/schemas/Node" }], nullable: true },
          },
        },
      },
    },
  });
  assert.equal(diffContracts(makeNodeDoc(), makeNodeDoc()).compatible.length, 0);

  const changed = makeNodeDoc();
  changed.components.schemas.Node.properties.id.type = "integer";
  const report = diffContracts(makeNodeDoc(), changed);
  assert.equal(report.ok, false);
  assert.equal(report.breaking.length, 1);
  assert(report.breaking[0].message === "type changed string -> integer");
});

test("shared components not referenced by any operation are compared conservatively", () => {
  const cur = makeDoc();
  delete cur.components.schemas.UnusedDto.properties.note;
  cur.components.schemas.UnusedDto.properties.extra = { type: "string" };
  const report = diffContracts(makeDoc(), cur);
  assert.equal(report.ok, false);
  assert(report.breaking.some(c => c.path === "Component UnusedDto.note" && c.message === "request property removed: note"));
  assert(report.compatible.some(c => c.path === "Component UnusedDto.extra" && c.message === "request property added: extra"));
});

test("security requirement changes and response schema removal are classified", () => {
  const base = makeDoc();
  const cur = makeDoc();
  cur.paths["/things"].get.security = [{ cookieAuth: [] }];
  delete cur.paths["/things"].get.responses[200].content["application/json"].schema;
  const report = diffContracts(base, cur);
  assert.equal(report.ok, false);
  assert(report.breaking.some(c => c.message === "security requirement added"));
  assert(report.breaking.some(c => c.message === "response schema removed for application/json"));

  const publicAgain = clone(cur);
  publicAgain.paths["/things"].get.security = [];
  const allowed = diffContracts(cur, publicAgain);
  assert.equal(allowed.ok, true);
  assert(allowed.compatible.some(c => c.message === "security requirement removed"));
});

test("documenting a previously empty Nest DTO schema is compatible, later narrowing is breaking", () => {
  const base = makeDoc();
  base.components.schemas.DocumentedDto = { type: "object", properties: {} };
  const cur = makeDoc();
  cur.components.schemas.DocumentedDto = {
    type: "object",
    required: ["name"],
    additionalProperties: false,
    properties: { name: { type: "string", minLength: 1 }, note: { type: "string" } },
  };
  const documented = diffContracts(base, cur);
  assert.equal(documented.ok, true);
  assert.equal(documented.breaking.length, 0);
  assert(documented.compatible.some(c => c.message === "request required property documented: name"));
  assert(documented.compatible.some(c => c.message === "request schema documented (additionalProperties closed)"));
  assert(documented.compatible.some(c => c.message === "request property added: note"));

  const narrowed = clone(cur);
  narrowed.components.schemas.DocumentedDto.required.push("note");
  const report = diffContracts(cur, narrowed);
  assert.equal(report.ok, false);
  assert(report.breaking.some(c => c.message === "required request property added: note"));
});

test("changing an inline response schema where the base response had no content is additive", () => {
  const base = addHealth(makeDoc());
  const cur = addHealth(makeDoc());
  cur.paths["/health"].get.responses[200].content = {
    "text/plain": { schema: { type: "string" } },
  };
  const report = diffContracts(base, cur);
  assert.equal(report.ok, true);
  assert(report.compatible.some(c => c.message === "response content added: text/plain"));
});
