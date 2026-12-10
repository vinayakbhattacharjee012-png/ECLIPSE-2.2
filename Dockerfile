# Multi-stage production Dockerfile (works on ARM64 Oracle Cloud & AMD64 Google Cloud)
FROM node:22-alpine AS builder
WORKDIR /app
COPY package*.json ./
RUN npm install
COPY . .
RUN npm run build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000

COPY package*.json ./
RUN npm install --omit=dev

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/bot ./bot
COPY --from=builder /app/src/lib ./src/lib
COPY --from=builder /app/server.ts ./server.ts
COPY --from=builder /app/dashboard-api.ts ./dashboard-api.ts
COPY --from=builder /app/site-api.ts ./site-api.ts

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/health >/dev/null 2>&1 || exit 1

CMD ["node", "--max-old-space-size=256", "--expose-gc", "server.ts"]
