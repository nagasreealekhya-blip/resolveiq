FROM node:22-alpine
WORKDIR /repo
RUN corepack enable
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml* ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
COPY packages/config/package.json packages/config/
RUN pnpm install --no-frozen-lockfile
COPY prisma prisma
COPY apps/api apps/api
RUN pnpm --filter @apps/api db:generate && pnpm --filter @apps/api build
EXPOSE 4000
CMD ["sh","-c","pnpm --filter @apps/api db:push && pnpm --filter @apps/api start"]
