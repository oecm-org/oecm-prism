// What the server tells the portal: the model, its exports and the viewers. The portal imports only
// the types of this file.

export type Severity = 'error' | 'warning';

export interface Problem {
  severity: Severity;
  code: string;
  message: string;
  /** Where the problem is, such as "orders/oecm.yaml:12:3", relative to the model directory. */
  location?: string;
}

/** A model that can be shown. */
export interface ModelChoice {
  id: string;
  name: string;
  /** Whether it is one of the examples, and not the model of the user. */
  example: boolean;
}

export interface ModelState {
  /**
   * - `waiting`: nothing was read yet;
   * - `missing`: there is no model file in the model directory;
   * - `invalid`: the model has errors; the viewers keep showing the last valid one;
   * - `valid`: the exports are of this model.
   */
  status: 'waiting' | 'missing' | 'invalid' | 'valid';
  /** The root document, relative to the model directory. */
  file?: string;
  name?: string;
  /** The version of the specification that the model states. */
  version?: string;
  entities: number;
  documents: number;
  problems: Problem[];
  /** How many problems there are; `problems` holds the first ones. */
  problemCount: number;
}

export interface ExportedFile {
  /** Relative to the directory of the format. */
  path: string;
  size: number;
}

export interface FormatState {
  id: string;
  name: string;
  /** The version of the format that the files conform to. */
  target: string;
  files: ExportedFile[];
  problems: Problem[];
  /** Changes whenever the content of a file does. */
  revision: string;
  updatedAt: string;
}

/** One thing that a viewer can open, such as a file or a lineage graph. */
export interface ViewerEntry {
  label: string;
  /**
   * For viewers of files, the file, such as "/exports/openapi/orders.openapi.yaml"; for services, a
   * path of the service.
   */
  path: string;
}

export interface ViewerState {
  id: string;
  title: string;
  summary: string;
  area: string;
  homepage: string;
  /** The export formats that the viewer reads. */
  formats: string[];
  kind: 'site' | 'files' | 'service';
  /**
   * - `waiting`: nothing was exported yet, or the viewer is being prepared for the first time;
   * - `ready`: it shows the last valid model;
   * - `updating`: it is being prepared again, and shows the one before;
   * - `empty`: the model has nothing that this viewer shows;
   * - `failed`: it could not be prepared; `message` says why;
   * - `offline`: the service does not answer, mostly because it was not started.
   */
  status: 'waiting' | 'ready' | 'updating' | 'empty' | 'failed' | 'offline';
  /** Why it failed or is offline; when it is ready, what of the model it does not show. */
  message?: string;
  /**
   * Where the browser opens it: a path of this server, or for a service its URL or only a port of
   * the host that the portal was opened on, such as ":8081".
   */
  address: string;
  entries: ViewerEntry[];
  /**
   * How an open page of it gets to show a new export:
   * - `itself`: it notices by itself;
   * - `reload`: the portal loads it again;
   * - `notice`: the portal offers to load it again, which would lose the place where the reader is.
   */
  follows: 'itself' | 'reload' | 'notice';
  /** Changes whenever what the viewer shows does. */
  revision: string;
}

/** One of the projects that this server is put together from. */
export interface Part {
  name: string;
  homepage: string;
  /** The version in its package.json: that of its last release, also when it has newer changes. */
  version: string | undefined;
  /** The commit, when it comes from a checkout. */
  revision: string | undefined;
}

export interface PrismState {
  parts: Part[];
  /** The models to choose from, and the one that is shown. */
  models: ModelChoice[];
  shown: string;
  model: ModelState;
  formats: FormatState[];
  viewers: ViewerState[];
  /** Whether an export runs now. */
  busy: boolean;
  /** When the last export finished, and how long it took. */
  exportedAt?: string;
  duration?: number;
}
