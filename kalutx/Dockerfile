FROM node:24-bookworm-slim
LABEL org.opencontainers.image.source="https://github.com/Kalut-AI/KalutX"
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /opt/kalutx
COPY package.json npm-shrinkwrap.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY bin bin
COPY src src
COPY agents agents
COPY LICENSE NOTICE README.md upstream.json ./
ENTRYPOINT ["node","/opt/kalutx/bin/kalutx.mjs"]
