// Minimal OpenAPI 3.0 JSON-Schema subset validator for runtime response contracts.
// Covers exactly the keywords emitted by apps/api/src/openapi-schemas.ts:
// $ref, type, nullable, required, properties, additionalProperties, items,
// enum, allOf/oneOf/anyOf, string/number/array/object constraints.
// Kept dependency-free so the contract script has no extra install step.

const isPlainObject = value => value !== null && typeof value === "object" && !Array.isArray(value);

export function resolvePointer(doc, pointer) {
  if (typeof pointer !== "string" || !pointer.startsWith("#/")) {
    throw new Error(`Unsupported $ref (only local JSON pointers are supported): ${pointer}`);
  }
  let current = doc;
  for (const raw of pointer.slice(2).split("/")) {
    const key = decodeURIComponent(raw).replace(/~1/g, "/").replace(/~0/g, "~");
    if (current === null || typeof current !== "object" || !(key in current)) {
      throw new Error(`Unresolvable $ref: ${pointer}`);
    }
    current = current[key];
  }
  return current;
}

function matchesType(type, value) {
  switch (type) {
    case "string": return typeof value === "string";
    case "number": return typeof value === "number" && Number.isFinite(value);
    case "integer": return typeof value === "number" && Number.isInteger(value);
    case "boolean": return typeof value === "boolean";
    case "array": return Array.isArray(value);
    case "object": return isPlainObject(value);
    case "null": return value === null;
    default: return true;
  }
}

function describe(value) {
  if (value === null) return "null";
  if (Array.isArray(value)) return `array(${value.length})`;
  if (typeof value === "string") return `string(${JSON.stringify(value.length > 24 ? value.slice(0, 24) + "…" : value)})`;
  if (typeof value === "object") return "object";
  return `${typeof value}(${String(value)})`;
}

/**
 * Validate a decoded JSON value against an OpenAPI schema node.
 * Returns a list of human-readable errors (empty means valid).
 */
export function validateSchema(schema, value, doc, path = "$", errors = []) {
  if (!isPlainObject(schema)) return errors;

  if (schema.$ref) {
    const target = resolvePointer(doc, schema.$ref);
    validateSchema(target, value, doc, path, errors);
    return errors;
  }

  if (value === null && schema.nullable === true) return errors;

  if (schema.type !== undefined) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!types.some(type => matchesType(type, value))) {
      errors.push(`${path}: expected ${types.join("|")}, got ${describe(value)}`);
      return errors;
    }
  }

  if (Array.isArray(schema.enum) && !schema.enum.some(option => Object.is(option, value))) {
    errors.push(`${path}: expected one of ${JSON.stringify(schema.enum)}, got ${JSON.stringify(value)}`);
  }
  if (Object.prototype.hasOwnProperty.call(schema, "const") && !Object.is(schema.const, value)) {
    errors.push(`${path}: expected constant ${JSON.stringify(schema.const)}`);
  }

  for (const combiner of ["allOf", "anyOf", "oneOf"]) {
    const branches = schema[combiner];
    if (!Array.isArray(branches) || branches.length === 0) continue;
    if (combiner === "allOf") {
      for (const branch of branches) validateSchema(branch, value, doc, path, errors);
    } else {
      const outcomes = branches.map(branch => validateSchema(branch, value, doc, path, []));
      const matches = outcomes.filter(outcome => outcome.length === 0).length;
      if (combiner === "anyOf" && matches === 0) {
        errors.push(`${path}: value does not match any schema in anyOf`);
      }
      if (combiner === "oneOf" && matches !== 1) {
        errors.push(`${path}: expected exactly one matching schema in oneOf, matched ${matches}`);
      }
    }
  }

  if (isPlainObject(value)) {
    if (Array.isArray(schema.required)) {
      for (const key of schema.required) {
        if (!Object.prototype.hasOwnProperty.call(value, key)) errors.push(`${path}: missing required property "${key}"`);
      }
    }
    const properties = isPlainObject(schema.properties) ? schema.properties : {};
    for (const [key, propSchema] of Object.entries(properties)) {
      if (Object.prototype.hasOwnProperty.call(value, key)) {
        validateSchema(propSchema, value[key], doc, `${path}.${key}`, errors);
      }
    }
    if (schema.additionalProperties === false) {
      for (const key of Object.keys(value)) {
        if (!Object.prototype.hasOwnProperty.call(properties, key)) {
          errors.push(`${path}.${key}: unexpected property "${key}"`);
        }
      }
    } else if (isPlainObject(schema.additionalProperties)) {
      for (const [key, val] of Object.entries(value)) {
        if (!Object.prototype.hasOwnProperty.call(properties, key)) {
          validateSchema(schema.additionalProperties, val, doc, `${path}.${key}`, errors);
        }
      }
    }
  }

  if (Array.isArray(value)) {
    if (isPlainObject(schema.items)) {
      value.forEach((item, index) => validateSchema(schema.items, item, doc, `${path}[${index}]`, errors));
    }
    if (Number.isInteger(schema.minItems) && value.length < schema.minItems) {
      errors.push(`${path}: expected at least ${schema.minItems} item(s), got ${value.length}`);
    }
    if (Number.isInteger(schema.maxItems) && value.length > schema.maxItems) {
      errors.push(`${path}: expected at most ${schema.maxItems} item(s), got ${value.length}`);
    }
  }

  if (typeof value === "string") {
    if (Number.isInteger(schema.minLength) && value.length < schema.minLength) {
      errors.push(`${path}: expected length >= ${schema.minLength}, got ${value.length}`);
    }
    if (Number.isInteger(schema.maxLength) && value.length > schema.maxLength) {
      errors.push(`${path}: expected length <= ${schema.maxLength}, got ${value.length}`);
    }
    if (typeof schema.pattern === "string" && !new RegExp(schema.pattern).test(value)) {
      errors.push(`${path}: does not match pattern ${schema.pattern}`);
    }
    if (schema.format === "date-time" && Number.isNaN(Date.parse(value))) {
      errors.push(`${path}: expected date-time string, got ${JSON.stringify(value)}`);
    }
  }

  if (typeof value === "number") {
    if (typeof schema.minimum === "number" && value < schema.minimum) {
      errors.push(`${path}: expected >= ${schema.minimum}, got ${value}`);
    }
    if (typeof schema.maximum === "number" && value > schema.maximum) {
      errors.push(`${path}: expected <= ${schema.maximum}, got ${value}`);
    }
  }

  return errors;
}

/** True when an actual Content-Type satisfies a declared OpenAPI media type. */
export function contentMatches(declared, actual) {
  const d = String(declared || "").split(";")[0].trim().toLowerCase();
  const a = String(actual || "").split(";")[0].trim().toLowerCase();
  if (!d) return false;
  if (d === "*/*") return a.length > 0;
  if (d.endsWith("/*")) return a.startsWith(d.slice(0, -1));
  if (d === a) return true;
  // application/json also accepts +json media types (not currently declared, future-proof).
  if (d === "application/json" && /^application\/.+\+json$/.test(a)) return true;
  return false;
}
