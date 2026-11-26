# syntax=docker/dockerfile:1
# landing-page-web — la landing de Agent Crew (Next.js, output standalone). Contexto de build: la
# raíz del repo, como los servicios (ver docker-compose.yml). La configuración es toda de runtime
# (env_file): la imagen no lleva URLs ni secretos.

# ---- deps: dependencias, cacheables aparte del código ----
FROM node:22.23.4-alpine3.23 AS deps
WORKDIR /app
COPY apps/landing-page-web/package.json apps/landing-page-web/package-lock.json ./
RUN npm ci

# ---- build ----
FROM node:22.23.4-alpine3.23 AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY apps/landing-page-web/ ./
RUN npm run build

# ---- runtime: sólo lo que traza output: standalone, usuario no-root ----
FROM node:22.23.4-alpine3.23 AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0
RUN addgroup -S app && adduser -S -G app app
COPY --from=build --chown=app:app /app/.next/standalone ./
COPY --from=build --chown=app:app /app/.next/static ./.next/static
COPY --from=build --chown=app:app /app/public ./public
USER app
EXPOSE 3000
CMD ["node", "server.js"]
