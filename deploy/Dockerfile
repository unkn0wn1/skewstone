# Builder image: Nuxt/Nitro and the in-process job worker (ADR 0007).
# Native modules (better-sqlite3, sharp) are compiled in the build stage and copied across.
FROM node:24-bookworm-slim AS deps
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
# Vendored tarballs the lockfile points at (file: dependencies, ADR 0026).
COPY vendor ./vendor
RUN npm ci

FROM deps AS build
COPY . .
RUN npm run build

FROM node:24-bookworm-slim
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates \
  && rm -rf /var/lib/apt/lists/* \
  && mkdir -p /var/lib/sitebuilder \
  && chown node:node /var/lib/sitebuilder
COPY --from=deps /app/node_modules ./node_modules
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
RUN npx playwright install --with-deps chromium \
  && chmod -R a+rX /ms-playwright
COPY --from=build /app/.output ./.output
COPY --from=build /app/package.json ./
COPY --from=build /app/scripts ./scripts
# demo:golden, demo:sweep and the product seed import the TypeScript sources, so server/ and shared/ are copied into the image.
COPY --from=build /app/server ./server
COPY --from=build /app/shared ./shared
# Official plugin sources, packed unsigned when a site template runs without SITEBUILDER_PLUGIN_REPO_DIR.
COPY --from=build /app/plugins/official ./plugins/official
USER node
ENV NODE_ENV=production
# Optional. `docker build --build-arg SITEBUILDER_BUILD_COMMIT=$(git rev-parse HEAD)`.
# The upgrade re-render compares package.json plus this commit. Unset, the comparison is the package version only.
ARG SITEBUILDER_BUILD_COMMIT=
ENV SITEBUILDER_BUILD_COMMIT=${SITEBUILDER_BUILD_COMMIT}
# Kit photos, official plugin sources and package.json. The process starts in `/`; this is not the working directory.
ENV SITEBUILDER_APP_ROOT=/app
ENV NITRO_HOST=0.0.0.0
ENV NITRO_PORT=3000
# Data-root hint and the pre-move path, not the live database. See deploy/env.example.
ENV SITEBUILDER_DB_PATH=/var/lib/sitebuilder/data/sitebuilder.db
ENV SITEBUILDER_MEDIA_DIR=/var/lib/sitebuilder/media
ENV SITEBUILDER_SITE_ROOT=/var/lib/sitebuilder/site
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then((r)=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", ".output/server/index.mjs"]
