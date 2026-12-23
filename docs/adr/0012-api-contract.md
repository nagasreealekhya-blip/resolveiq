# ADR 0012: The OpenAPI document is the executable API contract

- Status: Accepted
- Date: 2026-12-22

## Context
The API is consumed by the web app, scripts and external clients. Response shapes were
documented per controller through Swagger decorators, which drifts silently: a controller could
return a new field or drop one and nothing failed. The web client also had no check that the
paths it calls exist in the published contract.

## Decision
- `docs/openapi.json` is generated from the compiled app (`scripts/gen-openapi.mjs`) and
  drift-checked in CI (`git diff --exit-code`), so it cannot diverge from code.
- Every operation declares its success response through one explicit `operationId` mapping
  (`apps/api/src/openapi-schemas.ts`, applied in `openapi.ts`). Generation fails on an unmapped
  route, a stale mapping or a component collision. Non-JSON responses are typed by media type
  (`text/plain` metrics, `text/event-stream` SSE, binary download) and every operation declares
  the shared `ErrorResponse` default.
- Request DTOs are documented too (56 request bodies across the operation set).
- Backward compatibility is gated: `scripts/api-compat.mjs` diffs against a base git ref and
  fails on breaking changes unless `info.version` moves to a new major; deprecation is a warning.
- `scripts/web-contract.mjs` fails if the web client calls a path that is not documented.
- `scripts/api-contract.mjs` executes the contract against a live seeded API: every operation
  must require auth (401 unauthenticated), every GET must answer a schema-valid response, and
  every documented non-GET success path runs with chained temporary fixtures whose request and
  response bodies are validated against the declared schemas.
- Every list endpoint returns the `{ data, meta }` envelope, and the global
  `ValidationPipe` (`whitelist`, `forbidNonWhitelisted`) rejects unknown fields with 400.
- Responses never carry credential fields: explicit safe selects (`publicUserSelect`) plus a
  global `SanitizeResponseInterceptor` as defense in depth.

## Consequences
- A shape change is a deliberate contract change: the diff gate and compat classifier both
  see it, and the runtime sweep proves the documented schema matches real responses.
- Every new endpoint costs a schema mapping entry and a contract fixture.
- The runtime sweep mutates a throwaway database (it is documented to run against a scratch DB,
  never the development database).
- The repository dependency-free schema validator is a subset of OpenAPI, tested separately; it
  is not a full JSON-Schema implementation.
