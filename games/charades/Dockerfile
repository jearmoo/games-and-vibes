# Multi-stage build for Charades
# Build context must be the monorepo root

# Stage 1: Install dependencies and build
FROM node:22-alpine AS build
RUN corepack enable
WORKDIR /app

# Copy workspace config
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml tsconfig.base.json ./

# Copy all package.jsons for workspace resolution
COPY packages/word-providers/package.json packages/word-providers/
COPY packages/client-core/package.json packages/client-core/
COPY games/charades/server/package.json games/charades/server/
COPY games/charades/client/package.json games/charades/client/

RUN --mount=type=cache,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile

# Copy source
COPY packages/ packages/
COPY games/charades/ games/charades/

# Build in dependency order
RUN pnpm --filter @games/word-providers build
RUN pnpm --filter @games/charades-server build
ARG GA_MEASUREMENT_ID
ENV VITE_GA_ID=$GA_MEASUREMENT_ID
RUN pnpm --filter @games/charades-client build

# Stage 2: Production
FROM node:22-alpine
RUN corepack enable
WORKDIR /app

COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY packages/word-providers/package.json packages/word-providers/
COPY games/charades/server/package.json games/charades/server/

RUN --mount=type=cache,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile --prod

# Copy built artifacts
COPY --from=build /app/packages/word-providers/dist packages/word-providers/dist
COPY --from=build /app/games/charades/server/dist games/charades/server/dist
COPY --from=build /app/games/charades/client/dist games/charades/server/public

ENV NODE_ENV=production
ENV PORT=4050
EXPOSE 4050
WORKDIR /app/games/charades/server
# Last so a new commit doesn't invalidate the cached layers above
ARG GIT_COMMIT=unknown
LABEL org.opencontainers.image.revision=$GIT_COMMIT
CMD ["node", "dist/index.js"]
