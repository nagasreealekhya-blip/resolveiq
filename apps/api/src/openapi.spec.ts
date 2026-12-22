import { readFileSync } from "fs";
import * as path from "path";
import { applyResponseSchemas, COMPONENT_SCHEMAS, RESPONSE_SCHEMAS } from "./openapi-schemas";
import { applyRequestSchemas, REQUEST_SCHEMAS } from "./openapi-requests";

const committed: any = JSON.parse(readFileSync(path.resolve(__dirname, "../../../docs/openapi.json"), "utf8"));
const METHODS = ["get", "post", "put", "patch", "delete"];

/** Strip the committed document to route metadata only, so applyResponseSchemas builds responses fresh. */
function minimalDoc(): any {
  const paths: any = {};
  for (const [p, item] of Object.entries<any>(committed.paths)) {
    paths[p] = {};
    for (const method of METHODS) {
      if (!item[method]) continue;
      const status = Object.keys(item[method].responses || {}).find(code => /^2\d\d$/.test(code)) || "200";
      paths[p][method] = { operationId: item[method].operationId, responses: { [status]: { description: "" } } };
    }
  }
  return { openapi: "3.0.0", info: { title: "test", version: "1" }, paths, components: { schemas: {} } };
}

function operationsOf(doc: any): any[] {
  const ops: any[] = [];
  for (const item of Object.values<any>(doc.paths)) {
    for (const method of METHODS) if (item[method]) ops.push(item[method]);
  }
  return ops;
}

function collectRefs(node: any, refs: string[] = []): string[] {
  if (Array.isArray(node)) for (const item of node) collectRefs(item, refs);
  else if (node && typeof node === "object") {
    if (typeof node.$ref === "string") refs.push(node.$ref);
    for (const value of Object.values(node)) collectRefs(value, refs);
  }
  return refs;
}

const successResponse = (op: any) => {
  const entry = Object.entries<any>(op.responses).find(([code]) => /^2\d\d$/.test(code));
  return entry?.[1];
};

describe("OpenAPI response schemas", () => {
  it("declares a mapping for every documented operation and no stale ones", () => {
    const doc = minimalDoc();
    const ops = operationsOf(doc);
    expect(ops.length).toBe(148);
    expect(ops.map(op => op.operationId).sort()).toEqual(Object.keys(RESPONSE_SCHEMAS).sort());
  });

  it("attaches a success content schema plus a default error response to every operation", () => {
    const doc = minimalDoc();
    const out: any = applyResponseSchemas(doc);
    for (const op of operationsOf(out)) {
      const success = successResponse(op);
      expect(success.description.length).toBeGreaterThan(0);
      const contents = Object.entries<any>(success.content || {});
      expect(contents.length).toBeGreaterThan(0);
      for (const [, media] of contents) expect(media.schema && Object.keys(media.schema).length).toBeGreaterThan(0);
      expect(op.responses.default.content["application/json"].schema).toEqual({ $ref: "#/components/schemas/ErrorResponse" });
    }
  });

  it("uses the documented non-JSON media types for metrics, SSE and attachment downloads", () => {
    const out: any = applyResponseSchemas(minimalDoc());
    expect(successResponse(out.paths["/api/v1/metrics"].get).content["text/plain"]).toBeDefined();
    expect(successResponse(out.paths["/api/v1/notifications/stream"].get).content["text/event-stream"]).toBeDefined();
    expect(successResponse(out.paths["/api/v1/incidents/{id}/attachments/{attId}/download"].get).content["*/*"]).toBeDefined();
    expect(out.paths["/api/v1/health/ready"].get.responses["503"].content["application/json"].schema)
      .toEqual({ $ref: "#/components/schemas/ReadinessResponse" });
  });

  it("registers reusable components without leaving dangling local $refs", () => {
    const out: any = applyResponseSchemas(minimalDoc());
    const names = new Set(Object.keys(out.components.schemas));
    for (const name of Object.keys(COMPONENT_SCHEMAS)) expect(names.has(name)).toBe(true);
    const refs = collectRefs(out);
    expect(refs.length).toBeGreaterThan(100);
    for (const ref of refs) {
      expect(ref.startsWith("#/components/schemas/")).toBe(true);
      expect(names.has(ref.slice("#/components/schemas/".length))).toBe(true);
    }
  });

  it("fails on an unmapped operation instead of silently emitting a schema-less response", () => {
    const doc = minimalDoc();
    doc.paths["/api/v1/unmapped"] = { get: { operationId: "GhostController_list", responses: { "200": { description: "" } } } };
    expect(() => applyResponseSchemas(doc)).toThrow(/No OpenAPI response schema declared for GET \/api\/v1\/unmapped \(GhostController_list\)/);
  });

  it("fails on a stale mapping when a mapped operation disappears", () => {
    const doc = minimalDoc();
    doc.paths = { "/api/v1/health/live": doc.paths["/api/v1/health/live"] };
    expect(() => applyResponseSchemas(doc)).toThrow(/Stale OpenAPI response schema mapping/);
  });

  it("fails on a component name collision with a generated schema", () => {
    const doc = minimalDoc();
    doc.components.schemas.ErrorResponse = { type: "object" };
    expect(() => applyResponseSchemas(doc)).toThrow(/component collision: ErrorResponse/);
  });

  it("list envelope components require data and meta and forbid silent extra envelope fields except notifications", () => {
    const plain = COMPONENT_SCHEMAS.IncidentList as any;
    expect(plain.required).toEqual(["data", "meta"]);
    expect(plain.properties.data.items).toEqual({ $ref: "#/components/schemas/Incident" });
    const notifications = COMPONENT_SCHEMAS.NotificationList as any;
    expect(notifications.required).toEqual(["data", "meta", "unread"]);
    expect(notifications.properties.unread).toEqual({ type: "integer" });
  });
});

/** Route metadata retaining only requestBody refs, with empty placeholder components. */
function requestDoc(): any {
  const paths: any = {};
  const schemas: any = {};
  for (const [p, item] of Object.entries<any>(committed.paths)) {
    paths[p] = {};
    for (const method of METHODS) {
      const op = item[method];
      if (!op) continue;
      paths[p][method] = { operationId: op.operationId, ...(op.requestBody ? { requestBody: JSON.parse(JSON.stringify(op.requestBody)) } : {}) };
      const ref = op.requestBody?.content?.["application/json"]?.schema?.$ref;
      if (ref) schemas[ref.split("/").pop()] = { type: "object", properties: {} };
    }
  }
  return { openapi: "3.0.0", info: { title: "test", version: "1" }, paths, components: { schemas } };
}

describe("OpenAPI request schemas", () => {
  it("documents every requestBody DTO consumed by an operation and no stale mapping", () => {
    const doc = requestDoc();
    const out: any = applyRequestSchemas(doc);
    const used = new Set<string>();
    for (const item of Object.values<any>(out.paths)) {
      for (const method of METHODS) {
        const ref = item[method]?.requestBody?.content?.["application/json"]?.schema?.$ref;
        if (!ref) continue;
        const name = ref.split("/").pop();
        used.add(name);
        const schema = out.components.schemas[name];
        expect(Object.keys(schema.properties).length).toBeGreaterThan(0);
        expect(schema.additionalProperties).toBe(false);
      }
    }
    expect([...used].sort()).toEqual(Object.keys(REQUEST_SCHEMAS).sort());
    expect(used.size).toBe(56);
  });

  it("committed request DTOs declare required fields and validation constraints", () => {
    const dto = committed.components.schemas.CreateIncidentDto;
    expect(dto.required).toEqual(["title", "description"]);
    expect(dto.properties.title.minLength).toBe(1);
    expect(dto.properties.priority.enum).toEqual(["CRITICAL", "HIGH", "MEDIUM", "LOW"]);
    expect(committed.components.schemas.CreateSlaPolicyDto.required).toEqual(["name", "responseMinutes", "resolutionMinutes"]);
    expect(committed.components.schemas.VerifyMfaDto.required).toEqual(["challengeToken"]);
    expect(committed.components.schemas.MfaCodeDto.properties.code).toMatchObject({ minLength: 6, maxLength: 6 });
  });

  it("fails on an undocumented requestBody DTO, a schema-less body or a stale mapping", () => {
    const unknown = requestDoc();
    unknown.paths["/api/v1/health/live"].get.requestBody = {
      content: { "application/json": { schema: { $ref: "#/components/schemas/GhostDto" } } },
    };
    expect(() => applyRequestSchemas(unknown)).toThrow(/No OpenAPI request schema declared for requestBody DTO GhostDto/);

    const empty = requestDoc();
    empty.paths["/api/v1/health/live"].get.requestBody = { content: { "application/json": {} } };
    expect(() => applyRequestSchemas(empty)).toThrow(/requestBody without schema/);

    const stale = requestDoc();
    delete stale.paths["/api/v1/auth/login"];
    expect(() => applyRequestSchemas(stale)).toThrow(/Stale OpenAPI request schema mapping/);
  });
});
