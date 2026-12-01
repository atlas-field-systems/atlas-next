FROM node:24.22.1-bookworm-slim@sha256:55fb5f5a527ea2c5c4a95f963e48ef90aa38c7b346054fdc8ee9957a2b55d205 AS interface-build
WORKDIR /atlas
COPY package*.json ./
COPY tsconfig.json ./
COPY core/server/package.json core/server/
COPY protocol/package.json protocol/
COPY core/tui/package.json core/tui/
COPY gateway/package.json gateway/
COPY interface/package.json interface/
COPY interface/vendor interface/vendor
RUN npm ci --ignore-scripts
COPY protocol protocol
COPY core/server/map/operating-area-geometry.ts core/server/map/
COPY interface interface
RUN npm run build -w interface

FROM node:24.22.1-bookworm-slim@sha256:55fb5f5a527ea2c5c4a95f963e48ef90aa38c7b346054fdc8ee9957a2b55d205
WORKDIR /atlas
COPY package*.json ./
COPY core/server/package.json core/server/
COPY protocol/package.json protocol/
RUN npm ci --omit=dev --ignore-scripts --workspace @atlas/core --include-workspace-root=false
COPY core/server core/server
COPY protocol protocol
COPY --from=interface-build /atlas/interface/dist interface/dist
# Keep the admin command usable across TUI and Core image updates.
RUN ln -s server/admin/setup-admin.ts core/setup-admin.ts
CMD ["node","core/server/server.ts"]
