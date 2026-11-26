FROM node:24.22.1-bookworm-slim@sha256:55fb5f5a527ea2c5c4a95f963e48ef90aa38c7b346054fdc8ee9957a2b55d205
WORKDIR /atlas
COPY package*.json ./
COPY core/package.json core/
COPY protocol/package.json protocol/
COPY tui/package.json tui/
RUN npm ci --omit=dev --ignore-scripts
COPY core core
COPY protocol protocol
COPY tui/server.ts tui/
CMD ["node","tui/server.ts"]
