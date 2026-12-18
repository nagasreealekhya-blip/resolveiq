# syntax=docker/dockerfile:1
# Multi-stage production image for the API.
#   deps    -> full workspace install (build tooling)
#   build   -> shared build, Prisma generate, Nest tsc, self-contained prod deploy
#   runner  -> prod node_modules + dist only, non-root, healthcheck
# Schema migrations are a separate controlled deployment step; the container never runs them.

FROM node:22-alpine AS base
WORKDIR /repo
# Prisma engines require OpenSSL on Alpine (runtime + generate-time detection).
RUN apk add --no-cache openssl && corepack enable

FROM base AS deps
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile

FROM deps AS build
COPY packages/shared packages/shared
COPY prisma prisma
COPY apps/api apps/api
RUN pnpm --filter @resolveiq/shared build \
 && pnpm --filter @apps/api db:generate \
 && pnpm --filter @apps/api build \
 && mkdir -p .prisma-client \
 && cp -r "$(find node_modules -type d -name .prisma | head -n1)/." .prisma-client/
# Self-contained production install for this app only (~136 MB vs the whole workspace).
RUN pnpm --filter @apps/api deploy --prod /out

FROM base AS runner
ENV NODE_ENV=production
# Runtime hygiene: OS security patches, and no package managers in a production image
# (corepack + npm bundles are unnecessary here and a CVE surface).
RUN apk upgrade --no-cache \
 && (corepack disable || true) \
 && rm -rf /usr/local/lib/node_modules/corepack /usr/local/lib/node_modules/npm \
 && rm -f /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/pnpm /usr/local/bin/pnpx
COPY --from=build /out/node_modules ./node_modules
COPY --from=build /out/package.json ./package.json
COPY --from=build /repo/apps/api/dist ./dist
COPY --from=build /repo/prisma ./prisma
# @prisma/client's prod postinstall leaves a stub; replace it with the generated client (engines included).
COPY --from=build /repo/.prisma-client /tmp/prisma-client
RUN find node_modules -type d -name .prisma -exec sh -c 'cp -r /tmp/prisma-client/. "$1"' _ {} \; \
 && rm -rf /tmp/prisma-client \
 && chown -R node:node /repo
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 CMD wget -qO- http://127.0.0.1:4000/api/v1/health/live || exit 1
CMD ["node","dist/main.js"]
