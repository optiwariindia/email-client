# Stage 1: Build compiled React SPA (dist/) and compiled Node server (dist-server/)
FROM node:22-bookworm-slim AS builder
WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm ci || npm install

COPY . .
RUN npm run build

# Stage 2: Assemble production-only dependencies (no tsx, typescript, or esbuild) and lock permissions
FROM node:22-bookworm-slim AS prod-deps
WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm ci --omit=dev || npm install --omit=dev

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/dist-server ./dist-server

# Remove all write permissions so runtime artifacts are immutable
RUN chmod -R a-w /app/package.json /app/node_modules /app/dist /app/dist-server

# Stage 3: Hardened Distroless runtime (zero shell, zero package manager, non-root, read-only app)
# Running `docker exec <container> sh` or `bash` fails because no shell binary exists in this image.
FROM gcr.io/distroless/nodejs22-debian12:nonroot AS production
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000

COPY --from=prod-deps --chown=0:0 /app/package.json ./package.json
COPY --from=prod-deps --chown=0:0 /app/node_modules ./node_modules
COPY --from=prod-deps --chown=0:0 /app/dist ./dist
COPY --from=prod-deps --chown=0:0 /app/dist-server ./dist-server

USER nonroot
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD ["/nodejs/bin/node", "/app/dist-server/healthcheck.mjs"]

CMD ["/app/dist-server/server.mjs"]
