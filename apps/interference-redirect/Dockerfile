# Redirects interference.jerpi.org to the game's new home. No dependencies, no build step.
FROM node:22-alpine
WORKDIR /app
COPY apps/interference-redirect/server.mjs ./
ENV PORT=4100
EXPOSE 4100
# Last so a new commit doesn't invalidate the cached layers above
ARG GIT_COMMIT=unknown
LABEL org.opencontainers.image.revision=$GIT_COMMIT
CMD ["node", "server.mjs"]
