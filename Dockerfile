# syntax=docker/dockerfile:1

# The portal, the exporters of oecm-tools and the viewers that need no server of their own. The
# sources of oecm-tools, domain-map, oecm-examples and ArchiPulse come in as the build contexts that
# compose.yaml names.

ARG NODE_IMAGE=node:24-bookworm-slim
ARG GO_IMAGE=golang:1.25-bookworm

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
COPY --from=prism --exclude=open-sans /opt/oecm-prism/node_modules/@fontsource dist/fonts
RUN sed -i -E \
    -e 's#<link [^>]*https://fonts\.[^>]*>##g' \
    -e 's#</head>#<link href="fonts/fonts.css" rel="stylesheet"></head>#' dist/index.html \
  && ! grep -q https:// dist/index.html

# Another one: ArchiPulse, which offers no image of its own, as its own Dockerfile builds it, but with
# the changes that the patch tells of. It needs no certificates, as it reaches no other server.
FROM build AS archipulse-page
WORKDIR /src
COPY --from=archipulse-source cmd/archipulse/ui .
RUN npm ci && npm run build

FROM ${GO_IMAGE} AS archipulse-server
WORKDIR /src
COPY --from=archipulse-source go.mod go.sum ./
RUN go mod download
COPY --from=archipulse-source . .
COPY --from=archipulse-page /src/dist cmd/archipulse/ui/dist
COPY packages/archipulse/technology.patch /tmp/
RUN git apply /tmp/technology.patch \
  && CGO_ENABLED=0 go build -trimpath -ldflags='-s -w' -o /archipulse ./cmd/archipulse

FROM alpine:3.21 AS archipulse
WORKDIR /app
COPY --from=archipulse-server /archipulse ./
COPY --from=archipulse-source migrations migrations
COPY --from=archipulse-source examples examples
COPY --from=archipulse-source LICENSE ./
COPY --from=archipulse-source --chmod=755 entrypoint.sh ./
EXPOSE 8080
ENTRYPOINT ["./entrypoint.sh"]

# Archi, whose report of the ArchiMate export is one of the viewers. It is offered for Linux on x86-64
# only, but just the library of its windows depends on the processor, and that is there for both. Its
# report has the font that its pages would get from the internet.
FROM ${NODE_IMAGE} AS archi
ARG TARGETARCH
WORKDIR /opt/archi
ADD --checksum=sha256:93642644b8ea5d408fc29b3db8878cc24565b8ee92ddffcb30768dc0c22afb16 \
  https://github.com/archimatetool/archi.io/releases/download/5_12_1/Archi-Linux64-5.12.1.tgz /tmp/archi.tgz
ADD --checksum=sha256:aa98dd3361f48e0530a663a535a810bac93eeb12094539d4821ce1c1ab4a80a2 \
  https://repo1.maven.org/maven2/org/eclipse/platform/org.eclipse.swt.gtk.linux.aarch64/3.135.0/org.eclipse.swt.gtk.linux.aarch64-3.135.0.jar \
  /tmp/org.eclipse.swt.gtk.linux.aarch64_3.135.0.v20260819-1952.jar
COPY --from=prism /opt/oecm-prism/packages/archi/fonts.css /tmp/fonts/
COPY --from=prism /opt/oecm-prism/node_modules/@fontsource/open-sans/[347]00*.css /tmp/fonts/open-sans/
COPY --from=prism /opt/oecm-prism/node_modules/@fontsource/open-sans/files/*-[347]00-*.woff2 /tmp/fonts/open-sans/files/
COPY --from=prism /opt/oecm-prism/node_modules/@fontsource/open-sans/LICENSE /tmp/fonts/open-sans/
RUN tar --extract --file /tmp/archi.tgz --strip-components 1 --exclude Archi/jre --exclude '*.pdf' \
  && if [ "$TARGETARCH" = arm64 ]; then \
    rm plugins/org.eclipse.swt.gtk.linux.x86_64_*.jar \
    && mv /tmp/org.eclipse.swt.*.jar plugins/ \
    && sed -i 's/org\.eclipse\.swt\.gtk\.linux\.x86_64/org.eclipse.swt.gtk.linux.aarch64/g' \
      configuration/org.eclipse.equinox.simpleconfigurator/bundles.info; \
  fi \
  && cd plugins/com.archimatetool.reports_*/templates/html/lib/bootstrap/css \
  && cp -r /tmp/fonts/. . \
  && sed -i 's#https://fonts\.googleapis\.com/[^"]*#fonts.css#' bootstrap.min.yeti.css \
  && ! grep -q https://fonts bootstrap.min.yeti.css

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
# Archi draws the diagrams of its report as if on a screen.
RUN apt-get update \
  && apt-get install --yes --no-install-recommends libgtk-3-0 xauth xvfb \
  && rm -rf /var/lib/apt/lists/*
COPY --from=eclipse-temurin:21.0.12_8-jre /opt/java/openjdk /opt/java
COPY --from=archi /opt/archi /opt/archi
WORKDIR /opt/oecm-prism
ENV NODE_ENV=production \
    JAVA_HOME=/opt/java \
    ARCHI_DIR=/opt/archi \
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
COPY packages/archi/report.sh packages/archi/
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
