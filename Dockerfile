# syntax=docker/dockerfile:1

# The portal, the exporters of oecm-tools and the viewers that need no server of their own. The
# sources of oecm-tools, domain-map and oecm-examples come in as build contexts of these names, which
# compose.yaml sets.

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

FROM build AS prism
WORKDIR /opt/oecm-prism
COPY package.json package-lock.json tsconfig.json ./
COPY packages packages
RUN npm ci --ignore-scripts

FROM prism AS portal
RUN npm run build

# An image of its own: Marquez with the fonts that its page would get from the internet, which the
# browser does not let it.
FROM marquezproject/marquez-web:0.50.0 AS marquez
COPY --from=prism /opt/oecm-prism/packages/marquez/fonts.css dist/fonts/
COPY --from=prism /opt/oecm-prism/node_modules/@fontsource dist/fonts
RUN sed -i -E \
    -e 's#<link [^>]*https://fonts\.[^>]*>##g' \
    -e 's#</head>#<link href="fonts/fonts.css" rel="stylesheet"></head>#' dist/index.html \
  && ! grep -q https:// dist/index.html

# What names the commit of each source, for the overview. The patterns match nothing in a source that
# has none of it, such as a git repository without "keep-git-dir".
FROM scratch AS commits
COPY .gi[t]/HEAD .gi[t]/packed-refs /oecm-prism/.git/
COPY .gi[t]/refs/heads /oecm-prism/.git/refs/heads/
COPY --from=oecm-tools .gi[t]/HEAD .gi[t]/packed-refs /oecm-tools/.git/
COPY --from=oecm-tools .gi[t]/refs/heads /oecm-tools/.git/refs/heads/
COPY --from=domain-map .gi[t]/HEAD .gi[t]/packed-refs /domain-map/.git/
COPY --from=domain-map .gi[t]/refs/heads /domain-map/.git/refs/heads/
COPY --from=oecm-examples .gi[t]/HEAD .gi[t]/packed-refs /oecm-examples/.git/
COPY --from=oecm-examples .gi[t]/refs/heads /oecm-examples/.git/refs/heads/

FROM ${NODE_IMAGE}
WORKDIR /opt/oecm-prism
ENV NODE_ENV=production \
    PRISM_LISTEN=0.0.0.0 \
    PRISM_PORT=8080 \
    OECM_MODEL_DIR=/model \
    PRISM_EXPORTS_DIR=/exports \
    OECM_TOOLS_DIR=/opt/oecm-tools \
    DOMAIN_MAP_DIR=/opt/domain-map \
    OECM_EXAMPLES_DIR=/opt/oecm-examples
COPY --from=tools /opt/oecm-tools /opt/oecm-tools
COPY --from=map /opt/domain-map /opt/domain-map
COPY package.json LICENSE NOTICE ./
COPY packages/server packages/server
COPY --from=portal /opt/oecm-prism/packages/portal/dist packages/portal/dist
COPY --from=oecm-examples package.json LICENSE NOTICE /opt/oecm-examples/
COPY --from=oecm-examples models /opt/oecm-examples/models
COPY --from=commits / /opt/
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
