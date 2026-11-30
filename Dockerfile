FROM node:24-bookworm-slim AS webbuild
WORKDIR /src/web
COPY web/package.json web/pnpm-lock.yaml ./
RUN npm install -g pnpm@11.25.0 && pnpm install --frozen-lockfile
COPY web/ ./
ENV NEXT_TELEMETRY_DISABLED=1
RUN node node_modules/next/dist/bin/next build --webpack
FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-venv ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY service/requirements.txt service/requirements.txt
RUN python3 -m venv .venv && .venv/bin/pip install --no-cache-dir -r service/requirements.txt
COPY --from=webbuild --chown=node:node /src/web web
COPY --chown=node:node public public
COPY --chown=node:node server server
COPY --chown=node:node service service
COPY --chown=node:node scripts scripts
COPY --chown=node:node package.json package.json
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
USER node
EXPOSE 3000
CMD ["node","scripts/start.mjs"]
