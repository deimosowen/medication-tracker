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
RUN npm run build && npm prune --omit=dev --offline --no-audit --no-fund

FROM node:22-alpine
ENV NODE_ENV=production PORT=4318 DATA_DIR=/records BRIDGE_DIR=/bridge
WORKDIR /app
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/build ./build
COPY --from=builder /app/dist ./dist
COPY package.json ./
USER node
EXPOSE 4318
HEALTHCHECK --interval=15s --timeout=4s --start-period=4s --retries=3 CMD node -e "fetch('http://127.0.0.1:4318/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "build/server/main.js"]
