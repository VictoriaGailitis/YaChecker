FROM node:24.24.0-bookworm-slim
ENV PLAYWRIGHT_BROWSERS_PATH=/opt/chromium HOME=/tmp
WORKDIR /app
COPY package.json pnpm-lock.yaml ./
RUN npm install -g pnpm@11.25.0 && pnpm install --frozen-lockfile --prod \
    && ./node_modules/.bin/playwright-core install --with-deps chromium --only-shell \
    && apt-get update && apt-get install -y --no-install-recommends clamav \
    && rm -rf /var/lib/apt/lists/*
COPY src ./src
COPY infra/runner.mjs ./infra/runner.mjs
USER node
ENTRYPOINT ["node","infra/runner.mjs"]
