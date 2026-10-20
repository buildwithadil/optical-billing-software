# Build: docker build -t optical-pos-local .
# Run:   SETUP_TOKEN supplied by your shell, then:
#        docker run --rm --init -p 127.0.0.1:8787:8787 -e SETUP_TOKEN optical-pos-local
# No volume, database, account configuration or setup secret is baked into this
# image. Each start migrates a new disposable local D1 and deletes it on exit.
FROM node:26.0.0-bookworm-slim

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates libatomic1 make \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
ENV CI=true \
    WRANGLER_SEND_METRICS=false \
    npm_config_update_notifier=false

COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY .nvmrc Makefile tsconfig.json tsconfig.base.json vitest.config.ts tailwind.config.cjs ./
COPY src ./src
COPY shared ./shared
COPY web ./web
COPY migrations ./migrations
COPY scripts ./scripts

# Dependencies were installed from the lockfile above. These checks/build use
# only installed tooling; assets are exported without retaining the scratch D1.
RUN --network=none make test typecheck \
    && RELEASE_ASSETS_OUT=/opt/optical-assets make build \
    && chmod -R a+rX /opt/optical-assets

ENV RELEASE_ASSETS_DIR=/opt/optical-assets \
    RELEASE_HOST=0.0.0.0 \
    RELEASE_PORT=8787
USER node
EXPOSE 8787
CMD ["node", "scripts/release-local.mjs", "start"]
