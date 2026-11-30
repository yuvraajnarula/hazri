# syntax=docker/dockerfile:1
# Hazri — zero-dependency Node server: static app + Groq proxy (key stays on the server).
FROM node:22-alpine

LABEL org.opencontainers.image.title="Hazri" \
      org.opencontainers.image.description="Voice-first attendance and safety ledger for Indian construction sites" \
      org.opencontainers.image.licenses="MIT"

ENV NODE_ENV=production \
    PORT=8080

WORKDIR /app
COPY --chown=node:node server.js index.html styles.css premium.css boot.js parser.js cleanup.js app.js enhance.js sw.js manifest.webmanifest ./
COPY --chown=node:node assets ./assets

USER node
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:8080/healthz || exit 1
CMD ["node", "server.js"]
