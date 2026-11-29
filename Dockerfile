# syntax=docker/dockerfile:1
# Zero runtime dependencies, so a single small stage is enough.
FROM node:26-alpine

ENV NODE_ENV=production \
    PORT=8080 \
    TRUST_PROXY=true

WORKDIR /app
COPY --chown=node:node package.json server.js ./
COPY --chown=node:node src ./src
COPY --chown=node:node public ./public

# Run as the unprivileged "node" user that ships with the official image.
USER node
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/api/health" > /dev/null || exit 1

CMD ["node", "server.js"]
