// Reads the model and writes the files of every export format to a staging directory. It runs as a
// process of its own for each export: the libraries of oecm-tools are loaded from its checkout, a
// large model gives its memory back, and a crash leaves the server running.

import { mkdir, readdir, stat, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { ModelState, Problem } from './state.ts';

export interface WorkerRequest {
  model: string;
  modelFile: string | undefined;
  tools: string;
  staging: string;
  /** Where remote parts of a model are kept, since the model directory is read-only. */
  cache: string;
}

export interface FormatReport {
  id: string;
  name: string;
  target: string;
  problems: Problem[];
  /** Whether the exporter threw instead of returning. */
  failed: boolean;
}

export interface WorkerReport {
  model: ModelState;
  /** Set when the model is valid. */
  formats?: FormatReport[];
}

/** The most problems that are sent to the portal. */
const MAX_PROBLEMS = 200;
const ROOT_NAMES = ['oecm.yaml', 'oecm.yml', 'oecm.json'];

// The parts of the libraries that are used, since oecm-tools publishes no packages.
interface Diagnostic {
  code: string;
  severity: Problem['severity'];
  message: string;
  location?: { uri: string; line?: number; column?: number };
}
interface Model {
  valid: boolean;
  diagnostics: Diagnostic[];
  documents: string[];
  entities: { size: number };
  models: Array<{ path: string; value: Record<string, unknown> }>;
  normalized?: Record<string, unknown>;
}
interface Core {
  loadModel(entry: string, options: object): Promise<Model>;
}
interface Export {
  EXPORTERS: Record<
    string,
    {
      id: string;
      name: string;
      target: string;
      export(model: Model): {
        files: Array<{ path: string; content: string }>;
        diagnostics: Diagnostic[];
      };
    }
  >;
}

export async function runExport(request: WorkerRequest): Promise<WorkerReport> {
  const root = await findRoot(request.model, request.modelFile);
  if ('problem' in root) return { model: { ...emptyModel('missing'), ...listed([root.problem]) } };

  const library = (name: string): string =>
    pathToFileURL(join(request.tools, 'packages', name, 'src/index.ts')).href;
  const { loadModel } = (await import(library('core'))) as Core;
  const { EXPORTERS } = (await import(library('export'))) as Export;

  const file = join(request.model, root.file);
  const result = await loadModel(pathToFileURL(file).href, {
    roots: [request.model],
    cacheDirectory: request.cache,
  });
  const toProblem = (diagnostic: Diagnostic): Problem => ({
    severity: diagnostic.severity,
    code: diagnostic.code,
    message: diagnostic.message,
    ...located(diagnostic, request.model),
  });
  const value = result.models[0]?.value ?? {};
  const valid = result.valid && result.normalized !== undefined;
  const model: ModelState = {
    ...emptyModel(valid ? 'valid' : 'invalid'),
    file: root.file,
    ...(typeof value.name === 'string' ? { name: value.name } : {}),
    ...(typeof value.oecm === 'string' ? { version: value.oecm } : {}),
    entities: result.entities.size,
    documents: result.documents.length,
    ...listed(result.diagnostics.map(toProblem)),
  };
  if (!valid) return { model };

  const formats: FormatReport[] = [];
  for (const exporter of Object.values(EXPORTERS)) {
    const directory = join(request.staging, exporter.id);
    await mkdir(directory, { recursive: true });
    const report = { id: exporter.id, name: exporter.name, target: exporter.target };
    try {
      const { files, diagnostics } = exporter.export(result);
      for (const { path, content } of files) {
        const target = resolve(directory, path);
        if (isOutside(directory, target)) throw new Error(`${path} is outside the export`);
        await mkdir(dirname(target), { recursive: true });
        await writeFile(target, content);
      }
      formats.push({ ...report, problems: diagnostics.map(toProblem), failed: false });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const problem: Problem = { severity: 'error', code: 'export-failed', message };
      formats.push({ ...report, problems: [problem], failed: true });
    }
  }
  return { model, formats };
}

export function emptyModel(status: ModelState['status']): ModelState {
  return { status, entities: 0, documents: 0, problems: [], problemCount: 0 };
}

function listed(problems: Problem[]): Pick<ModelState, 'problems' | 'problemCount'> {
  return { problems: problems.slice(0, MAX_PROBLEMS), problemCount: problems.length };
}

async function findRoot(
  model: string,
  modelFile: string | undefined,
): Promise<{ file: string } | { problem: Problem }> {
  const missing = (message: string): { problem: Problem } => ({
    problem: { severity: 'error', code: 'no-model', message },
  });
  if (modelFile !== undefined) {
    if (isOutside(model, resolve(model, modelFile)))
      return missing(`OECM_MODEL_FILE must be in the model directory: ${modelFile}`);
    const found = await stat(join(model, modelFile)).catch(() => undefined);
    if (found?.isFile()) return { file: modelFile };
    return missing(`There is no file ${modelFile} in the model directory`);
  }
  let names: string[];
  try {
    names = await readdir(model);
  } catch (error) {
    return missing(`The model directory cannot be read: ${(error as Error).message}`);
  }
  const file = ROOT_NAMES.find((name) => names.includes(name));
  if (file !== undefined) return { file };
  return missing(
    `There is no ${ROOT_NAMES.join(', ').replace(/, ([^,]*)$/, ' or $1')} in the model directory; ` +
      'OECM_MODEL_FILE names a root document of another name',
  );
}

function isOutside(directory: string, path: string): boolean {
  const between = relative(directory, path);
  return between === '..' || between.startsWith('../') || isAbsolute(between);
}

function located({ location }: Diagnostic, model: string): Pick<Problem, 'location'> {
  if (location === undefined) return {};
  let name = location.uri;
  if (name.startsWith('file:')) {
    const path = fileURLToPath(name);
    name = isOutside(model, path) ? path : relative(model, path);
  }
  const position = [location.line, location.column].filter((part) => part !== undefined);
  return { location: [name, ...position].join(':') };
}

if (process.send !== undefined && process.argv[1] === import.meta.filename) {
  process.once('message', (request: WorkerRequest) => {
    runExport(request).then(
      (report) => process.send!(report, () => process.disconnect()),
      (error: unknown) => {
        console.error(error);
        process.exit(1);
      },
    );
  });
}
