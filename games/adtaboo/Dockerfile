# Multi-stage build for Adversarial Taboo
# Build context must be the monorepo root (~/games/)

# Stage 1: Install dependencies and build
FROM node:22-alpine AS build
RUN corepack enable
WORKDIR /app

# Copy workspace config
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml tsconfig.base.json ./

# Copy all package.jsons for workspace resolution
COPY packages/server-core/package.json packages/server-core/
COPY packages/client-core/package.json packages/client-core/
COPY packages/word-providers/package.json packages/word-providers/
COPY packages/test-utils/package.json packages/test-utils/
COPY games/adtaboo/shared/package.json games/adtaboo/shared/
COPY games/adtaboo/server/package.json games/adtaboo/server/
COPY games/adtaboo/client/package.json games/adtaboo/client/

RUN --mount=type=cache,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile

# Copy source
COPY packages/ packages/
COPY games/adtaboo/ games/adtaboo/

# Build in dependency order
RUN pnpm --filter @games/server-core build
RUN pnpm --filter @games/word-providers build
RUN pnpm --filter @games/adtaboo-shared build
RUN pnpm --filter @games/adtaboo-server build

ARG GA_MEASUREMENT_ID
ENV VITE_GA_ID=$GA_MEASUREMENT_ID
RUN pnpm --filter @games/adtaboo-client build

# Stage 2: Production
FROM node:22-alpine
RUN corepack enable
WORKDIR /app

COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY packages/server-core/package.json packages/server-core/
COPY packages/word-providers/package.json packages/word-providers/
COPY games/adtaboo/shared/package.json games/adtaboo/shared/
COPY games/adtaboo/server/package.json games/adtaboo/server/

RUN --mount=type=cache,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile --prod

# Copy built artifacts
COPY --from=build /app/games/adtaboo/shared/dist games/adtaboo/shared/dist
COPY --from=build /app/packages/server-core/dist packages/server-core/dist
COPY --from=build /app/packages/word-providers/dist packages/word-providers/dist
COPY --from=build /app/games/adtaboo/server/dist games/adtaboo/server/dist
COPY --from=build /app/games/adtaboo/client/dist games/adtaboo/server/public

ENV NODE_ENV=production
ENV PORT=4040
EXPOSE 4040
WORKDIR /app/games/adtaboo/server
# Last so a new commit doesn't invalidate the cached layers above
ARG GIT_COMMIT=unknown
LABEL org.opencontainers.image.revision=$GIT_COMMIT
CMD ["node", "dist/index.js"]
