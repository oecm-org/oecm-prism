# syntax=docker/dockerfile:1

# The menu, the exporters of oecm-tools and the viewers that need no server of their own. The
# checkouts of oecm-tools and domain-map come in as the build contexts "oecm-tools" and
# "domain-map", which compose.build.yaml and the workflow that publishes the image set.
#
# Everything is built on the platform of the builder, also for another one: npm is told which
# native packages to install, and the last stage only copies. So no emulation is needed.

ARG NODE_IMAGE=node:24-bookworm-slim

FROM --platform=$BUILDPLATFORM ${NODE_IMAGE} AS build
ENV npm_config_audit=false npm_config_fund=false npm_config_update_notifier=false

FROM build AS target
ARG TARGETARCH
# npm names amd64 as Node.js does. With --prefix, it does not read the global settings, but the user's.
RUN npm config set --location=user os=linux libc=glibc cpu="$(echo "$TARGETARCH" | sed s/amd64/x64/)"

FROM target AS tools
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

FROM target AS map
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

# New volumes take over these modes. Structurizr runs as another user, and writes the layout of its
# diagrams next to the workspace that is exported for it.
FROM build AS directories
RUN mkdir -p /new/model /new/exports/structurizr && chmod 1777 /new/exports/structurizr

FROM ${NODE_IMAGE}
LABEL org.opencontainers.image.source=https://github.com/apostx/oecm-prism \
      org.opencontainers.image.description="Every viewer of an OECM model behind one menu"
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
# Shown when there is no other model: the default of the server is a directory next to it.
COPY --from=tools /opt/oecm-tools/packages/specification/examples/platform model
COPY --from=directories --chown=node:node /new/ /
# The commits that the image is built from, for the overview.
ARG PRISM_REVISION= OECM_TOOLS_REVISION= DOMAIN_MAP_REVISION=
ENV PRISM_REVISION=$PRISM_REVISION \
    OECM_TOOLS_REVISION=$OECM_TOOLS_REVISION \
    DOMAIN_MAP_REVISION=$DOMAIN_MAP_REVISION
USER node
VOLUME /exports
EXPOSE 8080
HEALTHCHECK --interval=5s --timeout=3s --start-period=5s \
  CMD ["node", "-e", "fetch('http://127.0.0.1:8080/api/state').then((answer) => process.exit(answer.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "packages/server/src/main.ts"]
