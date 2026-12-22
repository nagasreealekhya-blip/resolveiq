/**
 * Backward-compatibility classifier for generated OpenAPI documents
 * (docs/openapi.json). Implements the versioning policy in
 * docs/api-documentation.md:
 *
 *  - Compatible: adding endpoints/operations, optional request fields/params,
 *    response fields/statuses/media types, enum values the client can ignore,
 *    documented response schemas, relaxing constraints.
 *  - Breaking: removing/renaming endpoints, operations, response properties,
 *    response statuses/media types, request properties/parameters; changing a
 *    schema type; adding required request input; narrowing request enums;
 *    dropping nullability; changing another request constraint.
 *  - Breaking changes require a new major version (info.version major bump)
 *    and are rejected otherwise, even when the removed item was deprecated.
 *
 * Local $refs are resolved within each document, with a visited-pair guard so
 * recursive schemas (Incident <-> Problem, etc.) terminate.
 */

const HTTP_METHODS = ["get", "post", "put", "patch", "delete", "head", "options"];

const isObject = value => value !== null && typeof value === "object" && !Array.isArray(value);
const keyOf = value => JSON.stringify(value);

function resolvePointer(doc, ref) {
  if (typeof ref !== "string" || !ref.startsWith("#/")) {
    throw new Error(`unsupported $ref (only local JSON pointers): ${String(ref)}`);
  }
  let current = doc;
  for (const raw of ref.slice(2).split("/")) {
    const key = decodeURIComponent(raw).replace(/~1/g, "/").replace(/~0/g, "~");
    if (current === null || typeof current !== "object" || !(key in current)) {
      throw new Error(`unresolvable $ref: ${ref}`);
    }
    current = current[key];
  }
  return current;
}

function emit(ctx, kind, path, message) {
  ctx[kind].push({ kind, path, message });
}

function compareSchema(baseSchema, curSchema, baseDoc, curDoc, dir, path, ctx) {
  if (baseSchema === undefined) {
    if (curSchema !== undefined) emit(ctx, "compatible", path, `${dir} schema added`);
    return;
  }
  if (curSchema === undefined) {
    emit(ctx, "breaking", path, `${dir} schema removed`);
    return;
  }
  if (!isObject(baseSchema) || !isObject(curSchema)) return;

  let base = baseSchema;
  let cur = curSchema;
  const baseRef = typeof base.$ref === "string" ? base.$ref : null;
  const curRef = typeof cur.$ref === "string" ? cur.$ref : null;
  if (baseRef || curRef) {
    if (baseRef && curRef) {
      const visitKey = `${baseRef}|${curRef}|${dir}`;
      if (ctx.visited.has(visitKey)) return;
      ctx.visited.add(visitKey);
      ctx.pairs.add(`${baseRef}|${curRef}`);
    }
    try {
      if (baseRef) base = resolvePointer(baseDoc, baseRef);
      if (curRef) cur = resolvePointer(curDoc, curRef);
    } catch (error) {
      emit(ctx, "breaking", path, `schema reference cannot be resolved: ${error.message}`);
      return;
    }
    if (!isObject(base) || !isObject(cur)) return;
  }

  // Type (number <-> integer narrowing/widening).
  const baseType = base.type === undefined ? null : keyOf(base.type);
  const curType = cur.type === undefined ? null : keyOf(cur.type);
  if (baseType !== curType) {
    const bt = base.type;
    const ct = cur.type;
    if (bt === undefined && ct !== undefined) emit(ctx, "breaking", path, `type constraint added: ${ct}`);
    else if (bt !== undefined && ct === undefined) emit(ctx, "compatible", path, `type constraint removed: ${bt}`);
    else if (bt === "number" && ct === "integer") emit(ctx, "breaking", path, "type narrowed number -> integer");
    else if (bt === "integer" && ct === "number") emit(ctx, "compatible", path, "type widened integer -> number");
    else emit(ctx, "breaking", path, `type changed ${bt} -> ${ct}`);
  }

  // Nullability.
  const baseNullable = base.nullable === true;
  const curNullable = cur.nullable === true;
  if (baseNullable && !curNullable) emit(ctx, "breaking", path, "nullability removed (nullable -> non-nullable)");
  else if (!baseNullable && curNullable) emit(ctx, "compatible", path, "nullability added");

  // Schema composition.
  for (const combiner of ["allOf", "oneOf", "anyOf"]) {
    const baseBranches = Array.isArray(base[combiner]) ? base[combiner] : null;
    const curBranches = Array.isArray(cur[combiner]) ? cur[combiner] : null;
    if (!baseBranches && !curBranches) continue;
    if (baseBranches && !curBranches) {
      emit(ctx, "breaking", path, `${combiner} composition removed`);
      continue;
    }
    if (!baseBranches && curBranches) {
      emit(ctx, "breaking", path, `${combiner} composition added`);
      continue;
    }
    if (baseBranches.length !== curBranches.length) {
      emit(ctx, "breaking", path, `${combiner} branch count changed ${baseBranches.length} -> ${curBranches.length}`);
    }
    for (let i = 0; i < Math.min(baseBranches.length, curBranches.length); i++) {
      compareSchema(baseBranches[i], curBranches[i], baseDoc, curDoc, dir, `${path}.${combiner}[${i}]`, ctx);
    }
  }

  // Enum: request enums are input validation (narrowing breaks clients);
  // response enums may gain or drop values that clients tolerate.
  const baseEnum = Array.isArray(base.enum) ? base.enum : null;
  const curEnum = Array.isArray(cur.enum) ? cur.enum : null;
  if (baseEnum && !curEnum) emit(ctx, "compatible", path, "enum restriction removed");
  else if (!baseEnum && curEnum) emit(ctx, "breaking", path, "enum restriction added");
  else if (baseEnum && curEnum) {
    const baseKeys = new Set(baseEnum.map(keyOf));
    const curKeys = new Set(curEnum.map(keyOf));
    for (const value of baseEnum) {
      if (curKeys.has(keyOf(value))) continue;
      if (dir === "request") emit(ctx, "breaking", path, `request enum value removed: ${keyOf(value)}`);
      else emit(ctx, "compatible", path, `response enum value removed: ${keyOf(value)}`);
    }
    for (const value of curEnum) {
      if (baseKeys.has(keyOf(value))) continue;
      if (dir === "request") emit(ctx, "compatible", path, `request enum value added: ${keyOf(value)}`);
      else emit(ctx, "compatible", path, `response enum value added: ${keyOf(value)}`);
    }
  }

  // Format: removing is broader; adding/changing is narrower.
  if (base.format !== cur.format) {
    if (cur.format === undefined) emit(ctx, "compatible", path, `format removed: ${base.format}`);
    else if (base.format === undefined) {
      if (dir === "request") emit(ctx, "breaking", path, `format constraint added: ${cur.format}`);
      else emit(ctx, "compatible", path, `response format specified: ${cur.format}`);
    } else emit(ctx, "breaking", path, `format changed ${base.format} -> ${cur.format}`);
  }

  // Scalar/collection constraints.
  const constraintKeys = [
    "minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "multipleOf",
    "minLength", "maxLength", "pattern", "minItems", "maxItems", "minProperties", "maxProperties",
  ];
  for (const key of constraintKeys) {
    const before = base[key];
    const after = cur[key];
    if (keyOf(before) === keyOf(after)) continue;
    if (before === undefined) {
      if (dir === "request") emit(ctx, "breaking", path, `${key} constraint added: ${keyOf(after)}`);
      else emit(ctx, "compatible", path, `response ${key} constraint added: ${keyOf(after)}`);
    } else if (after === undefined) {
      emit(ctx, "compatible", path, `${key} constraint removed`);
    } else if (dir === "request") {
      emit(ctx, "breaking", path, `${key} constraint changed ${keyOf(before)} -> ${keyOf(after)}`);
    } else {
      emit(ctx, "compatible", path, `response ${key} constraint changed ${keyOf(before)} -> ${keyOf(after)}`);
    }
  }

  // required
  const baseRequired = Array.isArray(base.required) ? base.required : [];
  const curRequired = Array.isArray(cur.required) ? cur.required : [];
  const baseReqSet = new Set(baseRequired);
  const curReqSet = new Set(curRequired);
  const baseProps = isObject(base.properties) ? base.properties : {};
  const curProps = isObject(cur.properties) ? cur.properties : {};
  // Nest emits `{type: "object", properties: {}}` for DTOs without @ApiProperty.
  // Filling in that previously empty schema is documentation enrichment, not a
  // contract narrowing: clients could not have relied on an undocumented shape.
  const baseUndocumentedObject =
    dir === "request" && base.type === "object" &&
    Object.keys(baseProps).length === 0 && base.required === undefined &&
    base.additionalProperties === undefined && !base.enum && !base.allOf && !base.oneOf && !base.anyOf;
  for (const name of curRequired) {
    if (baseReqSet.has(name)) continue;
    if (dir === "request") {
      if (baseUndocumentedObject) emit(ctx, "compatible", `${path}.required`, `request required property documented: ${name}`);
      else emit(ctx, "breaking", `${path}.required`, `required request property added: ${name}`);
    } else emit(ctx, "compatible", `${path}.required`, `required response property added: ${name}`);
  }
  for (const name of baseRequired) {
    if (curReqSet.has(name)) continue;
    if (dir === "request") emit(ctx, "compatible", `${path}.required`, `required request property relaxed: ${name}`);
    else emit(ctx, "compatible", `${path}.required`, `required response property relaxed: ${name}`);
  }

  // properties
  for (const name of Object.keys(baseProps)) {
    if (!(name in curProps)) {
      emit(ctx, "breaking", `${path}.${name}`, `${dir} property removed: ${name}`);
      continue;
    }
    compareSchema(baseProps[name], curProps[name], baseDoc, curDoc, dir, `${path}.${name}`, ctx);
  }
  for (const name of Object.keys(curProps)) {
    if (!(name in baseProps)) emit(ctx, "compatible", `${path}.${name}`, `${dir} property added: ${name}`);
  }

  // additionalProperties
  const baseAP = base.additionalProperties;
  const curAP = cur.additionalProperties;
  if (keyOf(baseAP) !== keyOf(curAP)) {
    const baseOpen = baseAP === undefined || baseAP === true || isObject(baseAP);
    const curOpen = curAP === undefined || curAP === true || isObject(curAP);
    if (baseOpen && !curOpen) {
      if (dir === "request") {
        if (baseUndocumentedObject) emit(ctx, "compatible", path, "request schema documented (additionalProperties closed)");
        else emit(ctx, "breaking", path, "additionalProperties closed");
      } else emit(ctx, "compatible", path, "response additionalProperties closed");
    } else if (!baseOpen && curOpen) {
      emit(ctx, "compatible", path, "additionalProperties opened");
    } else if (isObject(baseAP) && isObject(curAP)) {
      compareSchema(baseAP, curAP, baseDoc, curDoc, dir, `${path}.additionalProperties`, ctx);
    } else if (baseAP === undefined && curAP === false) {
      if (dir === "request") emit(ctx, "breaking", path, "additionalProperties closed");
    } else {
      emit(ctx, "compatible", path, `additionalProperties changed ${keyOf(baseAP)} -> ${keyOf(curAP)}`);
    }
  }

  // items
  if (base.items !== undefined || cur.items !== undefined) {
    if (base.items !== undefined && cur.items !== undefined) {
      compareSchema(base.items, cur.items, baseDoc, curDoc, dir, `${path}[]`, ctx);
    } else if (base.items !== undefined) {
      emit(ctx, "compatible", path, "items schema removed");
    } else if (dir === "request") {
      emit(ctx, "breaking", path, "items schema constraint added");
    } else {
      emit(ctx, "compatible", path, "response items schema specified");
    }
  }
}

function compareContent(baseContent, curContent, baseDoc, curDoc, dir, path, ctx) {
  const base = isObject(baseContent) ? baseContent : {};
  const cur = isObject(curContent) ? curContent : {};
  for (const mediaType of Object.keys(base)) {
    if (!(mediaType in cur)) {
      emit(ctx, "breaking", path, `${dir} media type removed: ${mediaType}`);
      continue;
    }
    const baseSchema = isObject(base[mediaType]) ? base[mediaType].schema : undefined;
    const curSchema = isObject(cur[mediaType]) ? cur[mediaType].schema : undefined;
    if (baseSchema === undefined && curSchema === undefined) continue;
    if (baseSchema !== undefined && curSchema === undefined) {
      emit(ctx, "breaking", path, `${dir} schema removed for ${mediaType}`);
    } else if (baseSchema === undefined && curSchema !== undefined) {
      emit(ctx, "compatible", path, `${dir} schema added for ${mediaType}`);
    } else {
      compareSchema(baseSchema, curSchema, baseDoc, curDoc, dir, `${path}.${mediaType}`, ctx);
    }
  }
  for (const mediaType of Object.keys(cur)) {
    if (!(mediaType in base)) emit(ctx, "compatible", path, `${dir} media type added: ${mediaType}`);
  }
}

function compareResponses(baseResponses, curResponses, baseDoc, curDoc, path, ctx) {
  const base = isObject(baseResponses) ? baseResponses : {};
  const cur = isObject(curResponses) ? curResponses : {};
  for (const status of Object.keys(base)) {
    const statusPath = `${path} -> ${status}`;
    if (!(status in cur)) {
      emit(ctx, "breaking", statusPath, "response status removed");
      continue;
    }
    const baseContent = isObject(base[status]) && isObject(base[status].content) ? base[status].content : undefined;
    const curContent = isObject(cur[status]) && isObject(cur[status].content) ? cur[status].content : undefined;
    if (baseContent === undefined && curContent === undefined) continue;
    if (baseContent === undefined && curContent !== undefined) {
      for (const mediaType of Object.keys(curContent)) {
        emit(ctx, "compatible", statusPath, `response content added: ${mediaType}`);
      }
      continue;
    }
    if (baseContent !== undefined && curContent === undefined) {
      emit(ctx, "breaking", statusPath, "response content removed");
      continue;
    }
    compareContent(baseContent, curContent, baseDoc, curDoc, "response", statusPath, ctx);
  }
  for (const status of Object.keys(cur)) {
    if (!(status in base)) emit(ctx, "compatible", path, `response status added: ${status}`);
  }
}

function parametersOf(entry) {
  const map = new Map();
  const itemParams = Array.isArray(entry.pathItem?.parameters) ? entry.pathItem.parameters : [];
  const opParams = Array.isArray(entry.op.parameters) ? entry.op.parameters : [];
  for (const parameter of [...itemParams, ...opParams]) {
    if (!isObject(parameter) || !parameter.in || !parameter.name) continue;
    map.set(`${parameter.in}:${parameter.name}`, parameter);
  }
  return map;
}

function compareParameters(baseEntry, curEntry, baseDoc, curDoc, path, ctx) {
  const base = parametersOf(baseEntry);
  const cur = parametersOf(curEntry);
  for (const [key, baseParam] of base) {
    if (!cur.has(key)) {
      emit(ctx, "breaking", `${path} parameter`, `parameter removed: ${key}`);
      continue;
    }
    const curParam = cur.get(key);
    const baseRequired = baseParam.required === true;
    const curRequired = curParam.required === true;
    if (!baseRequired && curRequired) {
      emit(ctx, "breaking", `${path} parameter`, `parameter became required: ${key}`);
    } else if (baseRequired && !curRequired) {
      emit(ctx, "compatible", `${path} parameter`, `parameter became optional: ${key}`);
    }
    if (baseParam.schema !== undefined && curParam.schema !== undefined) {
      compareSchema(baseParam.schema, curParam.schema, baseDoc, curDoc, "request", `${path} parameter ${key}`, ctx);
    } else if (baseParam.schema === undefined && curParam.schema !== undefined) {
      emit(ctx, "compatible", `${path} parameter`, `parameter schema documented: ${key}`);
    } else if (baseParam.schema !== undefined && curParam.schema === undefined) {
      emit(ctx, "breaking", `${path} parameter`, `parameter schema removed: ${key}`);
    }
  }
  for (const [key, curParam] of cur) {
    if (base.has(key)) continue;
    if (curParam.required === true) emit(ctx, "breaking", `${path} parameter`, `required parameter added: ${key}`);
    else emit(ctx, "compatible", `${path} parameter`, `optional parameter added: ${key}`);
  }
}

function compareRequestBody(baseEntry, curEntry, baseDoc, curDoc, path, ctx) {
  const base = baseEntry.op.requestBody;
  const cur = curEntry.op.requestBody;
  if (base === undefined && cur === undefined) return;
  if (base === undefined && cur !== undefined) {
    if (cur.required === true) emit(ctx, "breaking", path, "required request body added");
    else emit(ctx, "compatible", path, "optional request body added");
    return;
  }
  if (base !== undefined && cur === undefined) {
    emit(ctx, "breaking", path, "request body removed");
    return;
  }
  if (!isObject(base) || !isObject(cur)) return;
  const baseRequired = base.required === true;
  const curRequired = cur.required === true;
  if (!baseRequired && curRequired) emit(ctx, "breaking", `${path} requestBody`, "request body became required");
  else if (baseRequired && !curRequired) emit(ctx, "compatible", `${path} requestBody`, "request body became optional");
  const baseContent = isObject(base.content) ? base.content : undefined;
  const curContent = isObject(cur.content) ? cur.content : undefined;
  if (baseContent !== undefined && curContent !== undefined) {
    compareContent(baseContent, curContent, baseDoc, curDoc, "request", `${path} requestBody`, ctx);
  } else if (baseContent === undefined && curContent !== undefined) {
    for (const mediaType of Object.keys(curContent)) {
      emit(ctx, cur.required === true ? "breaking" : "compatible", `${path} requestBody`, `request content added: ${mediaType}`);
    }
  } else if (baseContent !== undefined && curContent === undefined) {
    emit(ctx, "breaking", `${path} requestBody`, "request content removed");
  }
}

function effectiveSecurity(doc, op) {
  const security = op.security !== undefined ? op.security : doc.security;
  return Array.isArray(security) ? keyOf(security) : "[]";
}

function parseMajor(version) {
  const match = /^(\d+)/.exec(String(version ?? ""));
  return match ? Number(match[1]) : null;
}

export function extractOperations(doc) {
  const map = new Map();
  const paths = isObject(doc?.paths) ? doc.paths : {};
  for (const [route, pathItem] of Object.entries(paths)) {
    if (!isObject(pathItem)) continue;
    for (const method of HTTP_METHODS) {
      const op = pathItem[method];
      if (!isObject(op)) continue;
      map.set(`${method.toUpperCase()} ${route}`, { route, method, op, pathItem });
    }
  }
  return map;
}

/**
 * Compare two OpenAPI documents.
 * @returns {{
 *   baseVersion: string|null, currentVersion: string|null, majorBumped: boolean,
 *   operations: {base: number, current: number, added: string[], removed: string[]},
 *   compatible: {kind:string,path:string,message:string}[],
 *   breaking: {kind:string,path:string,message:string}[],
 *   warnings: {kind:string,path:string,message:string}[],
 *   ok: boolean
 * }}
 */
export function diffContracts(baseDoc, curDoc) {
  const ctx = { visited: new Set(), pairs: new Set(), compatible: [], breaking: [], warnings: [] };
  const baseOps = extractOperations(baseDoc);
  const curOps = extractOperations(curDoc);
  const addedOps = [];
  const removedOps = [];

  for (const [id, baseEntry] of baseOps) {
    const curEntry = curOps.get(id);
    if (!curEntry) {
      removedOps.push(id);
      const deprecated = baseEntry.op.deprecated === true;
      emit(ctx, "breaking", id, deprecated ? "deprecated operation removed" : "operation removed");
      if (deprecated) emit(ctx, "warnings", id, "removed operation was marked deprecated");
      continue;
    }
    const baseDeprecated = baseEntry.op.deprecated === true;
    const curDeprecated = curEntry.op.deprecated === true;
    if (!baseDeprecated && curDeprecated) emit(ctx, "compatible", id, "operation marked deprecated");
    else if (baseDeprecated && !curDeprecated) emit(ctx, "compatible", id, "operation no longer deprecated");
    if (curDeprecated) emit(ctx, "warnings", id, "operation is deprecated");

    compareParameters(baseEntry, curEntry, baseDoc, curDoc, id, ctx);
    compareRequestBody(baseEntry, curEntry, baseDoc, curDoc, id, ctx);
    compareResponses(baseEntry.op.responses, curEntry.op.responses, baseDoc, curDoc, id, ctx);

    const baseSecurity = effectiveSecurity(baseDoc, baseEntry.op);
    const curSecurity = effectiveSecurity(curDoc, curEntry.op);
    if (baseSecurity !== curSecurity) {
      if (baseSecurity === "[]") emit(ctx, "breaking", id, "security requirement added");
      else if (curSecurity === "[]") emit(ctx, "compatible", id, "security requirement removed");
      else emit(ctx, "breaking", id, "security requirement changed");
    }
  }
  for (const id of curOps.keys()) {
    if (baseOps.has(id)) continue;
    addedOps.push(id);
    emit(ctx, "compatible", id, "operation added");
  }

  // Compare shared components that no operation comparison reached (for example
  // request DTOs that Nest emits as components without a documented requestBody).
  const baseComponents = isObject(baseDoc?.components?.schemas) ? baseDoc.components.schemas : {};
  const curComponents = isObject(curDoc?.components?.schemas) ? curDoc.components.schemas : {};
  for (const name of Object.keys(baseComponents)) {
    if (!(name in curComponents)) continue;
    const ref = `#/components/schemas/${name}`;
    if (ctx.pairs.has(`${ref}|${ref}`)) continue;
    compareSchema({ $ref: ref }, { $ref: ref }, baseDoc, curDoc, "request", `Component ${name}`, ctx);
  }

  const baseMajor = parseMajor(baseDoc?.info?.version);
  const curMajor = parseMajor(curDoc?.info?.version);
  const majorBumped = baseMajor !== null && curMajor !== null && curMajor > baseMajor;
  if (baseMajor !== null && curMajor !== null && curMajor < baseMajor) {
    emit(ctx, "breaking", "info.version", `major version regressed ${baseDoc.info.version} -> ${curDoc.info.version}`);
  }
  return {
    baseVersion: baseDoc?.info?.version ?? null,
    currentVersion: curDoc?.info?.version ?? null,
    majorBumped,
    operations: { base: baseOps.size, current: curOps.size, added: addedOps, removed: removedOps },
    compatible: ctx.compatible,
    breaking: ctx.breaking,
    warnings: ctx.warnings,
    ok: ctx.breaking.length === 0 || majorBumped,
  };
}
