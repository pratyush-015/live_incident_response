FROM node:24-bookworm-slim AS build
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends git ffmpeg ca-certificates && rm -rf /var/lib/apt/lists/*
RUN --mount=type=bind,target=/src \
    cp /src/package*.json . && npm ci --omit=dev --no-audit && \
    cp -R /src/tools . && node tools/setup.mjs && \
    mkdir -p /release/data && \
    cp -R package.json node_modules build /src/public /src/*.mjs /release/

FROM node:24-bookworm-slim
WORKDIR /app
ENV PORT=3000 HOST=0.0.0.0 DATA_DIR=/app/data NODE_ENV=production
COPY --from=build --chown=node:node /release/ ./
USER node
EXPOSE 3000
CMD ["node", "server.mjs"]
