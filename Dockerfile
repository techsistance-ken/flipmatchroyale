# syntax=docker/dockerfile:1

# ---- build: compile SvelteKit (adapter-node) and prune to production deps ----
FROM node:24-trixie-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build && npm prune --omit=dev

# ---- runtime: Google distroless Node 24 nonroot ------------------------------
# No shell, no apt/apk, no npm, non-root uid 65532 — strictly Node 24 + app.
FROM gcr.io/distroless/nodejs24-debian13:nonroot AS runtime
WORKDIR /app
COPY --from=build --chown=nonroot:nonroot /app/build ./build
COPY --from=build --chown=nonroot:nonroot /app/node_modules ./node_modules
COPY --from=build --chown=nonroot:nonroot /app/package.json ./package.json
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8080 \
    PROTOCOL_HEADER=x-forwarded-proto \
    HOST_HEADER=x-forwarded-host
EXPOSE 8080
CMD ["build/index.js"]
