# Adding a viewer

A viewer reads one or more export formats of
[oecm-tools](https://github.com/oecm-org/oecm-tools). If the format does not exist yet, it is added
there first; Prism picks up new formats by itself.

Every viewer has an entry in [registry.ts](../packages/server/src/registry.ts) with its title, a
summary of two to four words, its area and the formats that it reads. Its tile shows the drawing
`packages/portal/src/drawings/<id>.svg`, of 320 by 150, in the color of the area and with opacities
that suit a light and a dark background. The `kind` says how it runs. Choose the first that fits:

## `files`: a page in the browser

For a library that shows one file, such as Swagger UI.

1. Add the library to `packages/portal/package.json`, with an exact version, and to `BUNDLED` in
   `vite.config.ts`, which copies its license.
2. Add `packages/portal/viewers/<id>/index.html` and `main.ts`, like those of the other viewers.
   `showFile` gives the page the content of the exported file.
3. In the entry, `opens` says which files of the formats the viewer can open, and `shows`, when it is
   there, which of those have anything to show by their content.

The header offers a list when there are several files, and loads the page again when they change.

## `site`: a static site that is built

For a tool that writes a site from an exported file, such as LikeC4 or Archi.

1. Add the command that builds it to `SITES` in [sites.ts](../packages/server/src/sites.ts), with the
   file that it reads. It writes to an empty directory.
2. Install the tool in the [Dockerfile](../Dockerfile). When Prism should also run without it, name the
   setting that says where it is as the `config` of the entry.

The site is built after every change of the model, next to the one that is shown, and
takes its place when it is complete.

## `service`: a server of its own

For a program with a server, such as Structurizr.

1. Add the service to [compose.yaml](../compose.yaml), with a fixed version and in the network
   `closed`, which has no way out. It gets a port at `gateway`: one under `ports`, and one in
   `GATEWAY_SERVICES`, which says where it leads. Mount the volume `exports` read-only with
   `nocopy: true`. A service that writes next to its export gets a volume of its own, like
   Structurizr. Settings that it reads from a file go into `configs`, so that compose.yaml works
   without the rest of the repository.
2. Add its setting to `Config` in [config.ts](../packages/server/src/config.ts): `<NAME>_URL` is
   where Prism reaches it, `<NAME>_ADDRESS` where the browser does.
3. In the entry, `health` is a path that answers when the service is ready, `opens` the page to
   show, `follows` says how its open pages get to show a new export, and `delay` how long the service
   takes to read one. `settle` does what is left after that, such as having it forget what is gone.
4. If the service does not read files, `opens` is a function instead: it sends the export, and gives
   the pages that show it, as [marquez.ts](../packages/server/src/marquez.ts) and
   [archipulse.ts](../packages/server/src/archipulse.ts) do.

If the service asks for a password, have the gateway sign in, so that nobody else has to.
`GATEWAY_ACCOUNTS` does so for ArchiPulse, and of what its pages send, the gateway passes on only the
views that are saved.

The page is shown in a frame. A service that forbids that with `X-Frame-Options` or
`frame-ancestors` has to be configured to allow it.

The gateway gives the pages of the service a policy, by which they load from and send to only the
service itself ([policy.ts](../packages/server/src/policy.ts)). A service that gets scripts from
elsewhere, or that calls a server on another port, does not work until it has them at its own address.
Fonts from elsewhere go into its image, as those of Marquez do in the [Dockerfile](../Dockerfile).

## Checks

Add what the viewer shows of the example model to `VIEWERS` in
[prism.spec.ts](../e2e/prism.spec.ts). The journeys then open it from its tile, and check that
it shows a change of the model by itself. Another one checks that nothing that its page asks of
other servers arrives there.

## The demo

The [demo](../README.md#demo) takes a viewer of the kinds `files` and `site` as it is. For a `service`,
add to `SERVICES` in [services.ts](../tools/demo/services.ts) what to record of its answers and how to
get its pages, and to [pages](../tools/demo/pages) the script that answers them. Add what the viewer
shows to `SHOWN` in [viewers.ts](../tools/demo/test/viewers.ts).

That a page opens does not say that it is right. [content.spec.ts](../tools/demo/test/content.spec.ts)
compares what the viewers show of the four examples with what the models say: add a check of what
matters in the new one, and what to look for in it to [the guide](viewers.md).
