# OECM Prism

One model goes in, and every way to look at it comes out. OECM Prism runs the viewers for a model in
the [Open Enterprise Context Model](https://github.com/oecm-org/open-enterprise-context-model) (OECM)
in one place, in Docker. It watches the directory of the model, and when a file changes, it exports
the model again for each viewer and the open pages follow.

The first page has a tile for each viewer. An open viewer has the whole window, under a thin header
that leads back, or to another viewer by the list behind its name.

The [demo](https://oecm-org.github.io/oecm-prism/) shows four example models in every viewer, without
Docker.

[Nothing of the model leaves your computer](#what-stays-on-your-computer): the containers have no way
to the internet, and the pages may not send anything to other servers.

## Start

You need Docker, the file [compose.yaml](compose.yaml) in a directory of its own, and your model.
Docker takes everything else from GitHub and builds it.

1. Next to compose.yaml, make a file `.env` with the directory of the model.
   [.env.example](.env.example) lists the other settings.

   ```sh
   OECM_MODEL_DIR=/path/to/model
   ```

2. Start it. The first time takes some minutes. When the viewers are ready, the terminal ends with the
   address to open, <http://localhost:8080> by default.

   ```sh
   docker compose up --build
   ```

   What the viewers with a server of their own log is not shown there, as they name addresses that
   work only inside. `docker compose logs` has it, for one that does not start.

The first page can also show the models of
[oecm-examples](https://github.com/oecm-org/oecm-examples) instead of yours, to see what each viewer
makes of the same system. After a restart it shows yours again. Without `OECM_MODEL_DIR` there are
only the examples.

Edit the model while it runs. A saved change is exported within a few seconds; the LikeC4 page takes
about ten.

All images together take about 6 GB of disk, most of it for Marquez and Backstage. To leave out the
viewers that need a server of their own, name what to start: `docker compose up prism`, or
`docker compose up prism structurizr`. The tiles of the others say that they are not running.

## Versions

DomainMap changes often, so Prism does not fix its version. You choose when it changes:

- `docker compose up` runs the image that was built last, whatever changed in the meantime.
- `docker compose up --build` takes the newest version of everything. When that fails to build, the
  image before stays.
- When compose.yaml itself changed, take the new one, and run `docker compose down` before you start
  it.
- To go back, or to stay on one version also when building, name it in `.env`: a tag, a branch or the
  full ID of a commit.

  ```sh
  DOMAIN_MAP_VERSION=main
  ```

`OECM_TOOLS_VERSION`, `OECM_PRISM_VERSION` and `OECM_EXAMPLES_VERSION` do the same for the others. The
first page shows at its end which commits run.

## Viewers

| Viewer                                                            | Shows                                                    | Reads the export            | Runs in                     |
| ----------------------------------------------------------------- | -------------------------------------------------------- | --------------------------- | --------------------------- |
| [DomainMap](https://github.com/oecm-org/domain-map)               | Domains, components, flows, contracts, data, deployments | `oecm`                      | prism                       |
| [LikeC4](https://likec4.dev)                                      | C4 diagrams to zoom through                              | `oecm`, by way of DomainMap | prism                       |
| [Structurizr](https://structurizr.com)                            | The C4 views of the model                                | `structurizr`               | structurizr                 |
| [ArchiPulse](https://github.com/DisruptiveWorks/archipulse)       | Landscapes, matrices and ArchiMate diagrams              | `archimate`                 | archipulse, with a database |
| [Archi](https://www.archimatetool.com)                            | ArchiMate diagrams with the elements in them             | `archimate`                 | prism                       |
| [Swagger UI](https://github.com/swagger-api/swagger-ui)           | HTTP interfaces                                          | `openapi`, `documents`      | the browser                 |
| [AsyncAPI](https://github.com/asyncapi/asyncapi-react)            | Event-driven interfaces                                  | `asyncapi`, `documents`     | the browser                 |
| [GraphQL Voyager](https://github.com/graphql-kit/graphql-voyager) | GraphQL interfaces as a graph of types                   | `graphql`, `documents`      | the browser                 |
| [bpmn.io](https://bpmn.io)                                        | Flows as BPMN diagrams                                   | `bpmn`                      | the browser                 |
| [DBML](https://dbml.dbdiagram.io)                                 | Tables of the databases and the relations between them   | `dbml`                      | the browser                 |
| [Marquez](https://marquezproject.ai)                              | Lineage of data                                          | `openlineage`               | marquez, with a database    |
| [Backstage](https://backstage.io)                                 | A software catalog with owners                           | `backstage`                 | backstage                   |

The page "Files" shows, copies and downloads the files of all formats of oecm-tools, also
those that no viewer here opens, for other programs:

- **ArchiMate** also opens in the desktop program of Archi, whose report is one of the viewers.
- **SQL, MongoDB, DynamoDB and Elasticsearch** are definitions that need a database to be seen in.
- **Avro, Protocol Buffers, JSON Schema, CALM, PROV-O and SKOS** have no viewer that runs by itself
  and shows more than the text.

[What you see in each viewer](docs/viewers.md) says where to look in them, and what stays empty and why.
[Adding a viewer](docs/adding-a-viewer.md) has the steps for more.

## How it works

```
model directory ──► prism ──► /exports/<format>/ ──► viewers in the browser and in prism
 (read-only)       watches     a directory for       structurizr, backstage: read their directory
                   and exports each format           marquez, archipulse: prism sends them the export

your browser ──► gateway ──► prism, structurizr, archipulse, marquez, backstage
```

- **The model** is mounted read-only from `OECM_MODEL_DIR`. It is checked for changes once a second
  instead of with file events, which Docker Desktop does not pass on reliably. An export starts when
  the files have stayed the same for one interval.
- **The exports** run in a process of their own with the libraries of oecm-tools, once for all
  formats. Each format has its own directory in the volume `exports`, and only files whose content
  changed are written, so a viewer notices only what concerns it.
- **A model with errors** changes nothing: the viewers keep the last valid one, and the first
  page lists the errors with their file and line.
- **A viewer that fails** does not hold up the others. When DomainMap, for example,
  cannot read a model, it and LikeC4 say why and the other viewers work.
- **Archi** draws each diagram as one image, and writes no report when it cannot draw one. A diagram
  that is too large for it is left out, and the header of the viewer names it.
- **OECM 1.1** is read by every viewer. DomainMap and LikeC4 show such a model as they show one of
  1.0, without what the version adds, such as AI resources.
- **What Structurizr writes** next to its export is kept in the volume `structurizr`, such as the
  layout that you give a view for which the model turns off the automatic one.
- **ArchiPulse** gets each export as a new workspace, which takes the place of the one before, as an
  import by itself removes nothing. The views that you save in it are taken along, for each model its
  own. They are all that you can change there: the gateway signs in for you, and passes on nothing
  else.
- **ArchiPulse** is built here from the sources of its release with
  [a few changes](packages/archipulse/technology.patch): its technology pages show languages, products
  and servers, and not the hundreds of deployments and contracts between them.
- **Marquez** lists one namespace at a time, so Prism puts the lineage of a model into one,
  `oecm-prism`.
- **Backstage** asks you to enter as a guest once. It reads a new export within a few seconds; since
  loading its page again would lose your place, its header then offers to do so.

`docker compose down` keeps the volumes; `docker compose down --volumes` also removes them. All they
hold can be exported again, except a layout that you made in Structurizr and the views that you saved
in ArchiPulse.

## What stays on your computer

A model tells a lot about a company, and the viewers are programs of many others. So Prism is closed
in both places where they run:

- **The containers** are in a network without a way out: not to the internet, not to the network of
  your computer, and not to its other programs. Only `gateway` can be reached from your computer. It
  leads each port to one viewer, and holds nothing of the model.
- **The browser** gets a policy with every page: load from and send to only the server that the page
  came from. So Swagger UI cannot call the interfaces that it shows, and a picture that a text of the
  model names is missing. The fonts of the viewers are in the images.
- **Other websites** cannot read the model through your browser: Prism and the viewers answer only
  under their own names.

Only the build uses the internet, and it knows nothing of the model. To see for yourself that the
containers are closed, ask one of them for a page; the answer is `EAI_AGAIN`, since not even the name
is found:

```sh
docker compose exec prism node -e "fetch('https://example.com').then(() => console.log('open'), (error) => console.log(error.cause.code))"
```

What you do yourself still counts: a link that you follow, or a file from "Files" that you open in
an online service. The policy stops what a viewer does without asking; it is no protection against
one that was made to attack you and is opened in a tab of its own.

## Settings

[.env.example](.env.example) lists all of them with their defaults.

By default only this computer can open the pages. Nothing here asks for a password: whoever can open
Prism can read the whole model. To open it to a trusted network, set

- `PRISM_BIND=0.0.0.0`, to listen on all interfaces;
- `PRISM_HOSTS` to the names under which Prism and the viewers are opened, such as
  `prism.example.com`. Requests for other names are refused;
- `PRISM_ADDRESS` and `BACKSTAGE_ADDRESS` to the full addresses of the two, since Backstage works
  only under the one that it knows. The terminal names the first one when Prism is ready.

Behind a reverse proxy that gives each service a name, `STRUCTURIZR_ADDRESS`, `ARCHIPULSE_ADDRESS`
and `MARQUEZ_ADDRESS` take a full address as well. Their names then belong in `PRISM_HOSTS`,
separated by commas.

## Development

The code is TypeScript that Node.js 22.18 or newer runs as it is. `packages/server` watches, exports
and serves, and is the gateway; it has no dependencies. `packages/portal` is the first page and the
header in React, and the pages of the viewers that run in the browser.

```sh
npm ci --ignore-scripts
npm run build           # the portal
npm start               # http://localhost:8080, with ./model or OECM_MODEL_DIR, and the examples
npm run dev:portal      # the portal with hot reload, next to a running server
npm run typecheck
npm test                # unit tests
npm run test:e2e        # browser journeys on the example model; needs Chromium for Playwright
npm run format
```

Without Docker, checkouts of oecm-tools and domain-map are needed next to this one, with their
dependencies, and for domain-map also `npm run viewer:build` and `npm run likec4:install`; one of
oecm-examples brings the examples. The viewers with a server of their own are then left out, unless
`STRUCTURIZR_URL` and the like name one ([config.ts](packages/server/src/config.ts)).

`OECM_PRISM`, `OECM_TOOLS`, `DOMAIN_MAP` and `OECM_EXAMPLES` build the image from another source, such
as a directory:

```sh
OECM_PRISM=. OECM_TOOLS=../oecm-tools DOMAIN_MAP=../domain-map OECM_EXAMPLES=../oecm-examples \
  docker compose up --build
```

The journeys also run against the services of Compose, on a copy of a model that they may change:

```sh
mkdir -p .prism/e2e/model
OECM_PRISM=. OECM_MODEL_DIR=.prism/e2e/model docker compose up --build --detach
PRISM_URL=http://localhost:8080 npm run test:e2e
```

## Demo

The demo is Prism with the examples as a directory of files, for a web server that runs nothing, such
as GitHub Pages. It has every viewer: what the services answer is recorded, and their pages get it from
there. Nothing can be changed in it, and what a page asks beyond that is missing.

[A workflow](.github/workflows/publish-demo.yml) publishes it at <https://oecm-org.github.io/oecm-prism/>
after each change of Prism. Run it by hand to take over a newer version of DomainMap, oecm-tools or the
examples.

To make it yourself, start a Prism with Compose that has only the examples. The name keeps its volumes
apart from those of your own Prism, which has to be stopped for the ports:

```sh
export COMPOSE_PROJECT_NAME=oecm-prism-demo OECM_MODEL_DIR=
docker compose up --build --detach
npm run demo -- .prism/demo                 # about two minutes; the directory must be empty
npm run test:demo                           # browser journeys through it
node tools/demo/serve.ts .prism/demo        # http://localhost:8088/oecm-prism/
docker compose down --volumes
```

`docker compose` is asked for the services, so the variable has to be set for all of these commands.
[services.ts](tools/demo/services.ts) says what is recorded, and what is changed in the pages of the
services so that they work without one. The build fails when a new version of a service no longer has
what is changed there.

## License

[Apache License 2.0](LICENSE). The viewers have licenses of their own; see [NOTICE](NOTICE).
