FROM node:22-alpine
WORKDIR /repo
# Prisma engines require OpenSSL on Alpine (runtime + generate-time detection)
RUN apk add --no-cache openssl
RUN corepack enable
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml* ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared packages/shared
COPY packages/config/package.json packages/config/
RUN pnpm install --no-frozen-lockfile
COPY prisma prisma
COPY apps/api apps/api
RUN pnpm --filter @resolveiq/shared build && pnpm --filter @apps/api db:generate && pnpm --filter @apps/api build
EXPOSE 4000
# Schema changes are a separately controlled deployment step (db:push/migrate against a verified DATABASE_URL) — never auto-run at container startup.
CMD ["node","apps/api/dist/main.js"]
