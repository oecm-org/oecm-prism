// The viewers that the menu offers. Adding one starts here; docs/adding-a-viewer.md has the steps.

import type { Config } from './config.ts';
import type { ViewerState } from './state.ts';

interface Common {
  id: string;
  title: string;
  /** What it shows, in one sentence. */
  summary: string;
  area: string;
  homepage: string;
  /**
   * The export formats that it reads. "documents" holds the documents that the model quotes, each
   * in its own format, such as an OpenAPI document of a supplier.
   */
  formats: string[];
}

/** A static site that is built from the model (sites.ts). */
export interface SiteViewer extends Common {
  kind: 'site';
}

/** A page of the portal that shows one exported file: packages/portal/viewers/<id>/index.html. */
export interface FileViewer extends Common {
  kind: 'files';
  /** Whether it opens a file of its formats. */
  opens(path: string): boolean;
}

/** A server of its own, in another container. */
export interface ServiceViewer extends Common {
  kind: 'service';
  /** The setting that holds where the service is. */
  config: 'structurizr' | 'backstage' | 'marquez';
  /** The page that is opened, and the one that answers when the service is ready. */
  path: string;
  health: string;
  /** How its open pages get to show a new export; see ViewerState. */
  follows: ViewerState['follows'];
  /** How long it takes to read a new export at most, in milliseconds, if it cannot tell. */
  delay?: number;
  /** What to do when it does not answer. */
  start: string;
}

export type Viewer = SiteViewer | FileViewer | ServiceViewer;

const starts = (service: string): string =>
  `It does not answer. It may still be starting, or it was left out: "docker compose up -d ${service}" starts it.`;

export const VIEWERS: readonly Viewer[] = [
  {
    id: 'domain-map',
    kind: 'site',
    title: 'DomainMap',
    summary:
      'Explores domains, components, flows, contracts and data structures of the whole model.',
    area: 'Architecture',
    homepage: 'https://github.com/apostx/domain-map',
    formats: ['oecm'],
  },
  {
    id: 'likec4',
    kind: 'site',
    title: 'LikeC4',
    summary: 'Zooms through the architecture as C4 diagrams, from the landscape to components.',
    area: 'Architecture',
    homepage: 'https://likec4.dev',
    formats: ['oecm'],
  },
  {
    id: 'structurizr',
    kind: 'service',
    title: 'Structurizr',
    summary:
      'Draws the C4 views of the model, with the notation and the navigation of Structurizr.',
    area: 'Architecture',
    homepage: 'https://structurizr.com',
    formats: ['structurizr'],
    config: 'structurizr',
    path: '/workspace/1/diagrams',
    health: '/',
    follows: 'itself',
    start: starts('structurizr'),
  },
  {
    id: 'swagger-ui',
    kind: 'files',
    title: 'Swagger UI',
    summary: 'Lists the operations and schemas of the HTTP interfaces.',
    area: 'Interfaces',
    homepage: 'https://github.com/swagger-api/swagger-ui',
    formats: ['openapi', 'documents'],
    opens: (path) => /\.openapi\.(yaml|json)$/.test(path),
  },
  {
    id: 'asyncapi',
    kind: 'files',
    title: 'AsyncAPI',
    summary: 'Documents channels, operations and messages of the event-driven interfaces.',
    area: 'Interfaces',
    homepage: 'https://github.com/asyncapi/asyncapi-react',
    formats: ['asyncapi', 'documents'],
    opens: (path) => /\.asyncapi\.(yaml|json)$/.test(path),
  },
  {
    id: 'graphql-voyager',
    kind: 'files',
    title: 'GraphQL Voyager',
    summary: 'Draws the types of the GraphQL interfaces as a graph.',
    area: 'Interfaces',
    homepage: 'https://github.com/graphql-kit/graphql-voyager',
    formats: ['graphql', 'documents'],
    opens: (path) => path.endsWith('.graphql'),
  },
  {
    id: 'bpmn',
    kind: 'files',
    title: 'bpmn.io',
    summary: 'Shows the flows as BPMN process diagrams.',
    area: 'Processes',
    homepage: 'https://bpmn.io',
    formats: ['bpmn'],
    opens: (path) => path.endsWith('.bpmn'),
  },
  {
    id: 'marquez',
    kind: 'service',
    title: 'Marquez',
    summary: 'Follows data from dataset to dataset through the jobs that read and write it.',
    area: 'Catalog and lineage',
    homepage: 'https://marquezproject.ai',
    formats: ['openlineage'],
    config: 'marquez',
    path: '/',
    health: '/healthcheck',
    follows: 'reload',
    start: starts('marquez'),
  },
  {
    id: 'backstage',
    kind: 'service',
    title: 'Backstage',
    summary: 'Lists systems, components, interfaces and owners as a software catalog.',
    area: 'Catalog and lineage',
    homepage: 'https://backstage.io',
    formats: ['backstage'],
    config: 'backstage',
    path: '/?filters%5Bkind%5D=component&filters%5Buser%5D=all',
    health: '/.backstage/health/v1/readiness',
    follows: 'notice',
    // It reads the catalog every five seconds or so (services/backstage/app-config.yaml).
    delay: 9000,
    start: starts('backstage'),
  },
];

/** The viewers that this server can offer with its settings, before anything was exported. */
export function initialViewers(config: Config): ViewerState[] {
  return VIEWERS.filter((viewer) => viewer.kind !== 'service' || config[viewer.config]).map(
    (viewer) => ({
      id: viewer.id,
      kind: viewer.kind,
      title: viewer.title,
      summary: viewer.summary,
      area: viewer.area,
      homepage: viewer.homepage,
      formats: viewer.formats,
      status: 'waiting',
      address:
        viewer.kind === 'service' ? config[viewer.config]!.address : `/viewers/${viewer.id}/`,
      entries: [],
      follows: viewer.kind === 'service' ? viewer.follows : 'reload',
      revision: '',
    }),
  );
}
