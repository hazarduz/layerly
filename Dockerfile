FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production

COPY package*.json ./
RUN npm ci --omit=dev --omit=optional && npm cache clean --force
COPY . .

# Starts as root only to fix data-folder ownership, then switches to PUID:PGID (see server.js)
ENV PORT=3000 DATA_DIR=/data PUID=1000 PGID=1000
VOLUME ["/data"]
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/healthz" >/dev/null || exit 1

CMD ["node", "server.js"]
