FROM node:22-alpine
WORKDIR /repo
RUN corepack enable
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml* ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared packages/shared
COPY packages/config/package.json packages/config/
RUN pnpm install --no-frozen-lockfile
COPY apps/web apps/web
# Browser-facing API base URL is baked in at build time (must be reachable from the user's browser)
ARG NEXT_PUBLIC_API_URL=http://localhost:4000/api/v1
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL
RUN pnpm --filter @resolveiq/shared build && pnpm --filter @apps/web build
EXPOSE 3000
CMD ["pnpm","--filter","@apps/web","start"]
