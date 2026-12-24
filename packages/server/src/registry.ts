// The viewers that the portal offers. Adding one starts here; docs/adding-a-viewer.md has the steps.

import { sendArchitecture } from './archipulse.ts';
import { forgetOrphans } from './backstage.ts';
import type { Config } from './config.ts';
import { sendLineage } from './marquez.ts';
import type { ViewerEntry, ViewerState } from './state.ts';

interface Common {
  id: string;
  title: string;
  /** What it shows, in two to four words. */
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
  /** The setting that holds the program that builds it, when Prism may be without it. */
  config?: 'archi';
}

/** A page of the portal that shows one exported file: packages/portal/viewers/<id>/index.html. */
export interface FileViewer extends Common {
  kind: 'files';
  /** Whether it opens a file of its formats. */
  opens(path: string): boolean;
  /** Whether it has anything to show of a file that it opens. Without this, it does of every one. */
  shows?(content: string): boolean;
}

/** What a service is sent that reads no files. */
export interface Delivery {
  config: Config;
  /** The id of the model among those to choose from. */
  model: string;
  /** The name of the model. */
  name: string;
  /** The files of its formats. */
  contents: string[];
  /** A directory to remember in what was sent. */
  records: string;
  signal: AbortSignal;
}

/** A server of its own, in another container. */
export interface ServiceViewer extends Common {
  kind: 'service';
  /** The setting that holds where the service is. */
  config: 'structurizr' | 'archipulse' | 'backstage' | 'marquez';
  /** The page that answers when the service is ready. */
  health: string;
  /** The page that is opened, or for a service that reads no files, what sends it the export. */
  opens: string | ((delivery: Delivery) => Promise<ViewerEntry[]>);
  /** How its open pages get to show a new export; see ViewerState. */
  follows: ViewerState['follows'];
  /** How long it takes to read a new export at most, in milliseconds, if it cannot tell. */
  delay?: number;
  /** What is left to do after that, given where the service is. */
  settle?(url: string): Promise<void>;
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
    summary: 'Domains, flows, contracts, data',
    area: 'Architecture',
    homepage: 'https://github.com/oecm-org/domain-map',
    formats: ['oecm'],
  },
  {
    id: 'likec4',
    kind: 'site',
    title: 'LikeC4',
    summary: 'Zoomable C4',
    area: 'Architecture',
    homepage: 'https://likec4.dev',
    formats: ['oecm'],
  },
  {
    id: 'structurizr',
    kind: 'service',
    title: 'Structurizr',
    summary: 'Classic C4 views',
    area: 'Architecture',
    homepage: 'https://structurizr.com',
    formats: ['structurizr'],
    config: 'structurizr',
    health: '/',
    opens: '/workspace/1/diagrams',
    follows: 'itself',
    start: starts('structurizr'),
  },
  {
    id: 'archipulse',
    kind: 'service',
    title: 'ArchiPulse',
    summary: 'Landscapes and matrices',
    area: 'Architecture',
    homepage: 'https://github.com/DisruptiveWorks/archipulse',
    formats: ['archimate'],
    config: 'archipulse',
    health: '/health',
    opens: sendArchitecture,
    follows: 'reload',
    start: starts('archipulse'),
  },
  {
    id: 'archi',
    kind: 'site',
    title: 'Archi',
    summary: 'ArchiMate report',
    area: 'Architecture',
    homepage: 'https://www.archimatetool.com',
    formats: ['archimate'],
    config: 'archi',
  },
  {
    id: 'swagger-ui',
    kind: 'files',
    title: 'Swagger UI',
    summary: 'HTTP operations',
    area: 'Interfaces',
    homepage: 'https://github.com/swagger-api/swagger-ui',
    formats: ['openapi', 'documents'],
    opens: (path) => /\.openapi\.(yaml|json)$/.test(path),
  },
  {
    id: 'asyncapi',
    kind: 'files',
    title: 'AsyncAPI',
    summary: 'Channels and messages',
    area: 'Interfaces',
    homepage: 'https://github.com/asyncapi/asyncapi-react',
    formats: ['asyncapi', 'documents'],
    opens: (path) => /\.asyncapi\.(yaml|json)$/.test(path),
  },
  {
    id: 'graphql-voyager',
    kind: 'files',
    title: 'GraphQL Voyager',
    summary: 'Type graph',
    area: 'Interfaces',
    homepage: 'https://github.com/graphql-kit/graphql-voyager',
    formats: ['graphql', 'documents'],
    opens: (path) => path.endsWith('.graphql'),
  },
  {
    id: 'bpmn',
    kind: 'files',
    title: 'bpmn.io',
    summary: 'Process diagrams',
    area: 'Processes',
    homepage: 'https://bpmn.io',
    formats: ['bpmn'],
    opens: (path) => path.endsWith('.bpmn'),
  },
  {
    id: 'dbml',
    kind: 'files',
    title: 'DBML',
    summary: 'Tables and relations',
    area: 'Data',
    homepage: 'https://dbml.dbdiagram.io',
    formats: ['dbml'],
    opens: (path) => path.endsWith('.dbml'),
    // A store whose tables have no columns gives a file without tables, and one file has the
    // architecture instead, which other viewers show.
    shows: (content) => /^Table /m.test(content),
  },
  {
    id: 'marquez',
    kind: 'service',
    title: 'Marquez',
    summary: 'Data lineage',
    area: 'Data',
    homepage: 'https://marquezproject.ai',
    formats: ['openlineage'],
    config: 'marquez',
    health: '/healthcheck',
    opens: sendLineage,
    follows: 'reload',
    start: starts('marquez'),
  },
  {
    id: 'backstage',
    kind: 'service',
    title: 'Backstage',
    summary: 'Software catalog',
    area: 'Catalog',
    homepage: 'https://backstage.io',
    formats: ['backstage'],
    config: 'backstage',
    health: '/.backstage/health/v1/readiness',
    opens: '/?filters%5Bkind%5D=component&filters%5Buser%5D=all',
    follows: 'notice',
    // It reads the catalog every five seconds or so (compose.yaml).
    delay: 9000,
    settle: forgetOrphans,
    start: starts('backstage'),
  },
];

/** The viewers that this server can offer with its settings, before anything was exported. */
export function initialViewers(config: Config): ViewerState[] {
  return VIEWERS.filter((viewer) => !('config' in viewer) || config[viewer.config!]).map(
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
