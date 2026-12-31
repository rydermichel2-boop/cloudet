# Imágenes del despliegue: "migrate" (migraciones), "api" y "web" (Caddy con las pantallas).
FROM node:22-bookworm-slim AS build
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run prisma:generate && npm run web:build

FROM build AS migrate
CMD ["npm", "run", "db:migrate"]

FROM node:22-bookworm-slim AS api
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
# El cliente de Prisma se genera en la etapa de compilación.
COPY --from=build /app/node_modules/.prisma ./node_modules/.prisma
COPY backend ./backend
COPY shared ./shared
USER node
EXPOSE 3000
CMD ["node", "--experimental-strip-types", "backend/server.ts"]

FROM caddy:2-alpine AS web
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/web/dist /srv
