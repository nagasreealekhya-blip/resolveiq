# syntax=docker/dockerfile:1
# Multi-stage production image for the web app.
#   deps   -> full workspace install (build tooling)
#   build  -> shared build + Next production build (standalone output)
#   runner -> the standalone server and its minimal node_modules, non-root, healthcheck
# NEXT_PUBLIC_API_URL is baked into the browser bundle at build time and must be
# reachable from the user's browser (not just from inside the container network).

FROM node:25-alpine AS base
WORKDIR /repo
RUN corepack enable

FROM base AS deps
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile

FROM deps AS build
COPY packages/shared packages/shared
COPY apps/web apps/web
ARG NEXT_PUBLIC_API_URL=http://localhost:4000/api/v1
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL NEXT_STANDALONE=1
RUN pnpm --filter @resolveiq/shared build && pnpm --filter @apps/web build

FROM base AS runner
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
# Runtime hygiene: OS security patches, and no package managers in a production image.
RUN apk upgrade --no-cache \
 && (corepack disable || true) \
 && rm -rf /usr/local/lib/node_modules/corepack /usr/local/lib/node_modules/npm \
 && rm -f /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/pnpm /usr/local/bin/pnpx
# Next standalone mirrors the workspace layout and ships only the traced runtime files.
COPY --from=build /repo/apps/web/.next/standalone ./
COPY --from=build /repo/apps/web/.next/static ./apps/web/.next/static
RUN chown -R node:node /repo
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 CMD wget -qO- http://127.0.0.1:3000/login || exit 1
CMD ["node","apps/web/server.js"]
