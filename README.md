# OECM Prism

One model goes in, and every way to look at it comes out. OECM Prism runs the viewers for a model in
the [Open Enterprise Context Model](https://github.com/apostx/open-enterprise-context-model) (OECM)
behind one menu, in Docker. It watches the directory of the model, and when a file changes, it
exports the model again for each viewer and the open pages follow.

## Start

You need Docker with Compose 2.23.1 or newer, the file [compose.yaml](compose.yaml) in a directory of
its own, and the directory with your model. Everything else is in the images.

The image of Prism is private. Log in once, with your GitHub name and a
[token](https://github.com/settings/tokens/new?scopes=read:packages&description=OECM%20Prism) that
has only the scope `read:packages`, in place of the password:

```sh
docker login ghcr.io
```

Name the directory of the model in a file `.env` next to compose.yaml. [.env.example](.env.example)
lists the other settings.

```sh
OECM_MODEL_DIR=/path/to/model
```

```sh
docker compose up
```

Then open <http://localhost:8080>. Without `OECM_MODEL_DIR`, it shows an example model.

Edit the model while it runs. A saved change is exported within a few seconds; the LikeC4 page takes
about ten.

All images together take about 5 GB of disk, most of it for Marquez and Backstage. To leave out the
viewers that need a server of their own, name what to start: `docker compose up prism`, or
`docker compose up prism structurizr`. The menu shows the others as not running.

## Update

```sh
docker compose pull
```

```sh
docker compose up
```

The image is built again after every change of Prism, and every night when DomainMap or oecm-tools
has changed. The overview shows at its end which commits of the three are in the one that runs.
[Publishing the image](docs/publishing.md) has the details, also how to go back to an earlier one.

## Viewers

| Viewer                                                            | Shows                                                    | Reads the export            | Runs in                  |
| ----------------------------------------------------------------- | -------------------------------------------------------- | --------------------------- | ------------------------ |
| [DomainMap](https://github.com/apostx/domain-map)                 | Domains, components, flows, contracts, data, deployments | `oecm`                      | prism                    |
| [LikeC4](https://likec4.dev)                                      | C4 diagrams to zoom through                              | `oecm`, by way of DomainMap | prism                    |
| [Structurizr](https://structurizr.com)                            | The C4 views of the model                                | `structurizr`               | structurizr              |
| [Swagger UI](https://github.com/swagger-api/swagger-ui)           | HTTP interfaces                                          | `openapi`, `documents`      | the browser              |
| [AsyncAPI](https://github.com/asyncapi/asyncapi-react)            | Event-driven interfaces                                  | `asyncapi`, `documents`     | the browser              |
| [GraphQL Voyager](https://github.com/graphql-kit/graphql-voyager) | GraphQL interfaces as a graph of types                   | `graphql`, `documents`      | the browser              |
| [bpmn.io](https://bpmn.io)                                        | Flows as BPMN diagrams                                   | `bpmn`                      | the browser              |
| [Marquez](https://marquezproject.ai)                              | Lineage of data                                          | `openlineage`               | marquez, with a database |
| [Backstage](https://backstage.io)                                 | A software catalog with owners                           | `backstage`                 | backstage                |

The page "Exported files" shows, copies and downloads the files of all formats of oecm-tools, also
those that no viewer here opens:

- **ArchiMate** opens in Archi, which is a desktop program, and **DBML** in dbdiagram.io, which is
  an online service.
- **SQL, MongoDB, DynamoDB and Elasticsearch** are definitions that need a database to be seen in.
- **Avro, Protocol Buffers, JSON Schema, CALM, PROV-O and SKOS** have no viewer that runs by itself
  and shows more than the text.

[Adding a viewer](docs/adding-a-viewer.md) has the steps for more.

## How it works

```
model directory ──► prism ──► /exports/<format>/ ──► viewers in the browser and in prism
 (read-only)       watches     a directory for       structurizr, backstage: read their directory
                   and exports each format           marquez: prism sends the lineage to it
```

- **The model** is mounted read-only from `OECM_MODEL_DIR`. It is checked for changes once a second
  instead of with file events, which Docker Desktop does not pass on reliably. An export starts when
  the files have stayed the same for one interval.
- **The exports** run in a process of their own with the libraries of oecm-tools, once for all
  formats. Each format has its own directory in the volume `exports`, and only files whose content
  changed are written, so a viewer notices only what concerns it.
- **A model with errors** changes nothing: the viewers keep the last valid one, and the overview
  lists the errors with their file and line.
- **A viewer that fails** does not hold up the others. When DomainMap, for example,
  cannot read a model, it and LikeC4 say why and the other viewers work.
- **OECM 1.1** is read by every viewer. DomainMap and LikeC4 show such a model as they show one of
  1.0, without what the version adds, such as AI resources.
- **What Structurizr writes** next to its export is kept in the volume `structurizr`, such as the
  layout that you give a view for which the model turns off the automatic one.
- **Backstage** asks you to enter as a guest once. It reads a new export within a few seconds; since
  loading its page again would lose your place, the menu then offers to do so.

`docker compose down` keeps the volumes; `docker compose down --volumes` also removes them. All they
hold can be exported again, except a layout that you made in Structurizr.

## Settings

[.env.example](.env.example) lists all of them with their defaults.

By default only this computer can open the pages. Nothing here asks for a password: whoever can open
the menu can read the whole model. To open it to a trusted network, set

- `PRISM_BIND=0.0.0.0`, to listen on all interfaces;
- `PRISM_HOSTS` to the names under which the menu is opened, such as `prism.example.com`. Requests
  for other names are refused, so that a website cannot read the model through your browser;
- `PRISM_ADDRESS` and `BACKSTAGE_ADDRESS` to the full addresses of the two, since Backstage works
  only under the one that it knows.

Behind a reverse proxy that gives each service a name, `STRUCTURIZR_ADDRESS` and `MARQUEZ_ADDRESS`
take a full address as well.

## Development

The code is TypeScript that Node.js 22.18 or newer runs as it is. `packages/server` watches, exports
and serves; it has no dependencies. `packages/portal` is the menu in React and the pages of the
viewers that run in the browser.

```sh
npm ci --ignore-scripts
npm run build           # the menu
npm start               # http://localhost:8080, with the model in ./model or OECM_MODEL_DIR
npm run dev:portal      # the menu with hot reload, next to a running server
npm run typecheck
npm test                # unit tests
npm run test:e2e        # browser journeys on the example model; needs Chromium for Playwright
npm run format
```

This needs checkouts of [oecm-tools](https://github.com/apostx/oecm-tools) and
[domain-map](https://github.com/apostx/domain-map) next to this one, with their dependencies, and
for domain-map also `npm run viewer:build` and `npm run likec4:install`. The viewers with a server of their own are
then left out, unless `STRUCTURIZR_URL` and the like name one ([config.ts](packages/server/src/config.ts)).

[compose.build.yaml](compose.build.yaml) builds the image from the three checkouts, instead of
loading the published one:

```sh
docker compose -f compose.yaml -f compose.build.yaml up --build
```

The journeys also run against the services of Compose, on a copy of a model that they may change:

```sh
mkdir -p .prism/e2e/model
OECM_MODEL_DIR=.prism/e2e/model docker compose -f compose.yaml -f compose.build.yaml up --build --detach
PRISM_URL=http://localhost:8080 npm run test:e2e
```

## License

[Apache License 2.0](LICENSE). The viewers have licenses of their own; see [NOTICE](NOTICE).
