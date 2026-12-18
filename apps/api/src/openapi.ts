import { DocumentBuilder, SwaggerModule, OpenAPIObject } from "@nestjs/swagger";

/**
 * Single source for the OpenAPI document: used by the live /api/docs UI
 * (main.ts) and by scripts/gen-openapi.mjs, which regenerates the committed
 * docs/openapi.json in CI and fails on drift (contract test).
 */
export function openApiDocument(app: any): OpenAPIObject {
  return SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle("ResolveIQ API")
      .setDescription("AI-powered ITSM platform API")
      .addCookieAuth("access_token")
      .build(),
  );
}
