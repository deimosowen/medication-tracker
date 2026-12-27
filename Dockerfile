FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-fund --no-audit --fetch-retries=1 --fetch-timeout=30000 --loglevel=http
FROM deps AS builder
COPY tsconfig*.json vite.config.ts index.html ./
COPY public/ public/
COPY src/ src/
COPY server/ server/
COPY shared/ shared/
# Vite retains permissions when it copies public files from a private build context.
RUN npm run build && chmod -R a+rX dist && npm prune --omit=dev --offline --no-audit --no-fund

FROM node:22-alpine
ENV NODE_ENV=production PORT=4318 JOURNAL_CONTAINER=1
WORKDIR /app
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/build ./build
COPY --from=builder /app/dist ./dist
COPY package.json ./
RUN mkdir -p /run/delivery && chown node:node /run/delivery && chmod 0700 /run/delivery
USER node
RUN node -e "const fs = require('node:fs'); for (const file of fs.readdirSync('dist', { recursive: true })) fs.accessSync('dist/' + file, fs.constants.R_OK)"
EXPOSE 4318
HEALTHCHECK --interval=15s --timeout=6s --start-period=25s --retries=3 CMD ["node","build/server/health.js"]
CMD ["node", "build/server/main.js"]
