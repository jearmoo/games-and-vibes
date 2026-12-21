# Multi-stage build for Interference
# Build context must be the monorepo root

# Stage 1: Install dependencies and build
FROM node:22-alpine AS build
RUN corepack enable
WORKDIR /app

# Copy workspace config
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml tsconfig.base.json ./

# Copy all package.jsons for workspace resolution
COPY packages/server-core/package.json packages/server-core/
COPY packages/client-core/package.json packages/client-core/
COPY packages/test-utils/package.json packages/test-utils/
COPY games/interference/shared/package.json games/interference/shared/
COPY games/interference/server/package.json games/interference/server/
COPY games/interference/client/package.json games/interference/client/

RUN --mount=type=cache,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile

# Copy source
COPY packages/ packages/
COPY games/interference/ games/interference/

# Build in dependency order
RUN pnpm --filter @games/server-core build
RUN pnpm --filter @games/interference-shared build
RUN pnpm --filter @games/interference-server build

ARG GA_MEASUREMENT_ID
ENV VITE_GA_ID=$GA_MEASUREMENT_ID
RUN pnpm --filter @games/interference-client build

# Stage 2: Production
FROM node:22-alpine
RUN corepack enable
WORKDIR /app

COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY packages/server-core/package.json packages/server-core/
COPY games/interference/shared/package.json games/interference/shared/
COPY games/interference/server/package.json games/interference/server/

RUN --mount=type=cache,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile --prod

# Copy built artifacts
COPY --from=build /app/packages/server-core/dist packages/server-core/dist
COPY --from=build /app/games/interference/shared/dist games/interference/shared/dist
COPY --from=build /app/games/interference/server/dist games/interference/server/dist
COPY --from=build /app/games/interference/client/dist games/interference/server/public

ENV NODE_ENV=production
ENV PORT=4100
EXPOSE 4100
WORKDIR /app/games/interference/server
# Last so a new commit doesn't invalidate the cached layers above
ARG GIT_COMMIT=unknown
LABEL org.opencontainers.image.revision=$GIT_COMMIT
CMD ["node", "dist/index.js"]
