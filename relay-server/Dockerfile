FROM node:20-alpine

WORKDIR /app
RUN mkdir -p /app/data && chown -R node:node /app

COPY --chown=node:node server.mjs /app/server.mjs

USER node
ENV NODE_ENV=production
ENV PORT=8787
ENV RELAY_DATA_DIR=/app/data

EXPOSE 8787

HEALTHCHECK --interval=30s --timeout=4s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8787/api/v1/relay/health | grep -q '"ok":true' || exit 1

CMD ["node", "/app/server.mjs"]
