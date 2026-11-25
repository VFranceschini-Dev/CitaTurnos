# AulaPlan · VLF Soluciones IT
FROM node:22-alpine

ENV NODE_ENV=production \
    PORT=3100 \
    HOST=0.0.0.0 \
    TZ=America/Argentina/Buenos_Aires \
    AULA_DATA=/app/data/aulaplan.json

WORKDIR /app
COPY --chown=node:node package.json server.mjs ./
COPY --chown=node:node lib ./lib
COPY --chown=node:node web ./web
RUN mkdir -p /app/data && chown node:node /app/data

USER node
EXPOSE 3100
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3100/healthz || exit 1
CMD ["node", "server.mjs"]
