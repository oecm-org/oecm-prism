# syntax=docker/dockerfile:1

# The menu, the exporters of oecm-tools and the viewers that need no server of their own. The
# checkouts of oecm-tools and domain-map come in as the build contexts "oecm-tools" and
# "domain-map", which compose.yaml sets.

ARG NODE_IMAGE=node:24-bookworm-slim

FROM ${NODE_IMAGE} AS build
ENV npm_config_audit=false npm_config_fund=false npm_config_update_notifier=false

FROM build AS tools
WORKDIR /opt/oecm-tools
COPY --from=oecm-tools package.json package-lock.json LICENSE NOTICE ./
COPY --from=oecm-tools --exclude=**/node_modules --exclude=**/test packages packages
RUN npm ci --omit=dev --ignore-scripts

FROM build AS domain-map-viewer
WORKDIR /opt/domain-map
COPY --from=domain-map package.json package-lock.json tsconfig.json ./
COPY --from=domain-map --exclude=**/node_modules --exclude=**/dist --exclude=**/test packages packages
# The demos and their licenses are part of the viewer.
COPY --from=domain-map examples examples
RUN npm ci --ignore-scripts && npm run viewer:build

FROM build AS map
WORKDIR /opt/domain-map
COPY --from=domain-map tools/likec4/package.json tools/likec4/package-lock.json tools/likec4/
RUN npm ci --prefix tools/likec4 --ignore-scripts
COPY --from=domain-map package.json package-lock.json LICENSE NOTICE ./
COPY --from=domain-map --exclude=**/node_modules --exclude=**/dist --exclude=**/test packages packages
RUN npm ci --omit=dev --ignore-scripts --workspace @domain-map/cli
COPY --from=domain-map --exclude=**/node_modules tools/likec4 tools/likec4
COPY --from=domain-map-viewer /opt/domain-map/packages/viewer/dist packages/viewer/dist

FROM build AS portal
WORKDIR /opt/oecm-prism
COPY package.json package-lock.json tsconfig.json ./
COPY packages packages
RUN npm ci --ignore-scripts && npm run build

FROM ${NODE_IMAGE}
WORKDIR /opt/oecm-prism
ENV NODE_ENV=production \
    PRISM_LISTEN=0.0.0.0 \
    PRISM_PORT=8080 \
    OECM_MODEL_DIR=/model \
    PRISM_EXPORTS_DIR=/exports \
    OECM_TOOLS_DIR=/opt/oecm-tools \
    DOMAIN_MAP_DIR=/opt/domain-map
COPY --from=tools /opt/oecm-tools /opt/oecm-tools
COPY --from=map /opt/domain-map /opt/domain-map
COPY package.json LICENSE NOTICE ./
COPY packages/server packages/server
COPY --from=portal /opt/oecm-prism/packages/portal/dist packages/portal/dist
# New volumes take over these owners and modes. Structurizr runs as another user, and writes the
# layout of its diagrams next to the workspace that is exported for it.
RUN mkdir -p /model /exports/structurizr \
  && chown -R node:node /exports \
  && chmod 1777 /exports/structurizr
USER node
VOLUME /exports
EXPOSE 8080
HEALTHCHECK --interval=5s --timeout=3s --start-period=5s \
  CMD ["node", "-e", "fetch('http://127.0.0.1:8080/api/state').then((answer) => process.exit(answer.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "packages/server/src/main.ts"]
