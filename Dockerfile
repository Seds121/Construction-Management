# SEDS ERP images. One build, two targets:
#   docker build --target api -t seds-api .
#   docker build --target web -t seds-web --build-arg API_URL=http://api:4000 .
# The api image also runs database setup (bootstrap, migrations, first SEDS admin).

FROM node:22-bookworm-slim AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH NEXT_TELEMETRY_DISABLED=1 TURBO_TELEMETRY_DISABLED=1
RUN corepack enable
WORKDIR /app

FROM base AS build
COPY . .
# The mobile app is not part of the server images.
RUN rm -rf apps/mobile && pnpm install --frozen-lockfile --filter '@seds/api...' --filter '@seds/web...' --filter '@seds/db...'
# Next.js bakes the API address into its proxy rules at build time.
ARG API_URL=http://api:4000
ENV API_URL=$API_URL
RUN pnpm exec turbo run build --filter=@seds/api --filter=@seds/web --filter=@seds/db

FROM base AS api
# Chromium renders branded PDFs.
RUN apt-get update \
  && apt-get install -y --no-install-recommends chromium fonts-dejavu-core ca-certificates \
  && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production PDF_CHROMIUM_PATH=/usr/bin/chromium PORT=4000 STORAGE_LOCAL_DIR=/data/storage
COPY --from=build /app /app
RUN mkdir -p /data/storage && chown -R node:node /data
USER node
WORKDIR /app/apps/api
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD node -e "fetch('http://localhost:4000/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/main.js"]

FROM base AS web
ENV NODE_ENV=production PORT=3000
COPY --from=build /app /app
USER node
WORKDIR /app/apps/web
EXPOSE 3000
CMD ["node", "/app/node_modules/next/dist/bin/next", "start", "--port", "3000", "--hostname", "0.0.0.0"]
