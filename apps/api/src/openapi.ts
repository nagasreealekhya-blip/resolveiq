import { DocumentBuilder, SwaggerModule, OpenAPIObject } from "@nestjs/swagger";
import { applyResponseSchemas } from "./openapi-schemas";
import { applyRequestSchemas } from "./openapi-requests";

/**
 * Single source for the OpenAPI document: used by the live /api/docs UI
 * (main.ts) and by scripts/gen-openapi.mjs, which regenerates the committed
 * docs/openapi.json in CI and fails on drift (contract test).
 */
export function openApiDocument(app: any): OpenAPIObject {
  const doc = SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle("ResolveIQ API")
      .setDescription("AI-powered ITSM platform API")
      .addCookieAuth("access_token")
      .build(),
  );
  // Declares a response schema for every operation and request DTO shapes
  // (throws if a route/DTO is unmapped or a mapping is stale).
  return applyRequestSchemas(applyResponseSchemas(doc));
}
