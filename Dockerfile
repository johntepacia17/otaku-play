# Multi-target image for the OtakuPlay monorepo:
#   docker build --target web    -t otakuplay-web .
#   docker build --target worker -t otakuplay-worker .
#   docker build --target migrate -t otakuplay-migrate .
# The Playwright image ships Chromium and its system libraries; keep the tag in sync with the
# playwright-core version in packages/core/package.json.
FROM mcr.microsoft.com/playwright:v1.63.0-noble AS base
WORKDIR /app
ENV NODE_ENV=production \
    npm_config_update_notifier=false

FROM base AS deps
COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/
COPY apps/worker/package.json apps/worker/
COPY packages/core/package.json packages/core/
COPY packages/db/package.json packages/db/
COPY packages/poster-ui/package.json packages/poster-ui/
COPY packages/tsconfig/package.json packages/tsconfig/
# Dev dependencies are needed for the build (prisma CLI, tailwind, typescript).
RUN npm ci --include=dev --ignore-scripts

FROM deps AS build
COPY . .
RUN npm run generate -w @otakuplay/db && npm run build -w @otakuplay/web

FROM build AS migrate
CMD ["npm", "run", "migrate", "-w", "@otakuplay/db"]

FROM build AS web
EXPOSE 3000
CMD ["npm", "run", "start", "-w", "@otakuplay/web"]

FROM build AS worker
CMD ["npm", "run", "start", "-w", "@otakuplay/worker"]
