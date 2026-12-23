// What a DBML file says, as boxes with rows and the lines between them.

import {
  Compiler,
  DEFAULT_ENTRY,
  MemoryProjectLayout,
  type Column,
  type Database,
  type Index,
  type Ref,
  type RefEndpoint,
  type Table,
} from '@dbml/parse';

export interface Diagram {
  name?: string;
  /** The database, such as "PostgreSQL 16". */
  engine?: string;
  note?: string;
  boxes: Box[];
  groups: Group[];
  lines: Line[];
}

export interface Box {
  id: string;
  kind: 'table' | 'enum' | 'note';
  schema?: string;
  name: string;
  note?: string;
  rows: Row[];
  /** What holds for several rows, such as "index status, placed_at". */
  rules: string[];
  group?: string;
}

export interface Row {
  name: string;
  type?: string;
  key?: 'PK' | 'FK';
  /** Whether it may be null. */
  nullable: boolean;
  /** What else there is to say about it, in short lines. */
  facts: string[];
  note?: string;
}

export interface Group {
  id: string;
  name: string;
  note?: string;
}

/** A line runs from the side that refers, or that data comes from. */
export interface Line {
  id: string;
  /** A foreign key, lineage of data, or the use of an enum by a column. */
  kind: 'ref' | 'dep' | 'enum';
  from: End;
  to: End;
  /** A relation that the database does not enforce. */
  loose: boolean;
}

export interface End {
  box: string;
  /** The row, or the head of the box. */
  row?: number;
  many?: boolean;
  optional?: boolean;
}

export class DbmlError extends Error {}

export function readDiagram(text: string): Diagram {
  const database = parse(text);
  const boxes = [
    ...database.tables.map(tableBox),
    ...database.enums.map(({ schemaName, name, values }): Box => ({
      id: boxId('enum', schemaName, name),
      kind: 'enum',
      ...schemaOf(schemaName),
      name,
      rows: values.map((value) => ({
        name: value.name,
        nullable: false,
        facts: [],
        ...noteOf(value),
      })),
      rules: [],
    })),
    ...database.notes.map(({ name, content }): Box => ({
      id: boxId('note', null, name),
      kind: 'note',
      name,
      note: content,
      rows: [],
      rules: [],
    })),
  ];
  const byId = new Map(boxes.map((box) => [box.id, box]));
  const groups = database.tableGroups.map((group): Group => {
    const name = group.name ?? '';
    const id = boxId('group', group.schemaName, name);
    for (const table of group.tables) {
      const box = byId.get(boxId('table', table.schemaName, table.name));
      if (box !== undefined) box.group = id;
    }
    return { id, name, ...noteOf(group) };
  });

  // The types leave out the settings of a project, which are members next to its name.
  const project = database.project as
    { name?: string; database_type?: string; note?: { value: string } } | undefined;
  return {
    ...(project?.name ? { name: project.name } : {}),
    ...(project?.database_type ? { engine: project.database_type } : {}),
    ...(project ? noteOf(project) : {}),
    boxes,
    groups,
    lines: [
      ...database.refs.flatMap((ref) => refLines(ref, byId)),
      ...depLines(database, byId),
      ...enumLines(database, byId),
    ].map((line, index) => ({ ...line, id: `line:${index}` })),
  };
}

function parse(text: string): Database {
  const compiler = new Compiler(new MemoryProjectLayout({ [DEFAULT_ENTRY.absolute]: text }));
  const [error] = compiler.parse.errors(DEFAULT_ENTRY);
  if (error !== undefined) {
    const line = text.slice(0, error.start).split('\n').length;
    throw new DbmlError(`Line ${line}: ${error.diagnostic}`);
  }
  return compiler.parse.rawDb(DEFAULT_ENTRY)!;
}

function tableBox({ schemaName, name, note, fields, indexes, checks }: Table): Box {
  const primary = indexes.filter(({ pk }) => pk).flatMap(({ columns }) => columns);
  return {
    id: boxId('table', schemaName, name),
    kind: 'table',
    ...schemaOf(schemaName),
    name,
    ...noteOf({ note }),
    rows: fields.map((column) =>
      columnRow(column, column.pk || primary.some(({ value }) => value === column.name)),
    ),
    rules: [
      ...indexes.filter(({ pk }) => !pk).map(indexText),
      ...checks.map(({ expression }) => `check ${expression}`),
    ],
  };
}

function columnRow(column: Column, primary: boolean): Row {
  const { name, type, dbdefault, checks } = column;
  const nullable = !primary && !column.not_null;
  return {
    name,
    type: `${prefix(type.schemaName)}${type.type_name}`,
    ...(primary ? { key: 'PK' as const } : {}),
    nullable,
    facts: [
      primary ? 'Primary key' : nullable ? 'May be null' : 'Not null',
      ...(column.unique ? ['Unique'] : []),
      ...(column.increment ? ['Increments by itself'] : []),
      ...(dbdefault === undefined || dbdefault === null
        ? []
        : [`Default ${dbdefault.type === 'string' ? `"${dbdefault.value}"` : dbdefault.value}`]),
      ...checks.map(({ expression }) => `Check ${expression}`),
    ],
    ...noteOf(column),
  };
}

function indexText({ columns, unique, type }: Index): string {
  const parts = columns.map(({ value, sortOrder }) =>
    sortOrder ? `${value} ${sortOrder}` : value,
  );
  // The kind that every database takes by itself is not worth a word.
  const kind = type && type !== 'btree' ? [type] : [];
  return [unique ? 'unique' : 'index', ...kind, parts.join(', ')].join(' ');
}

type NewLine = Omit<Line, 'id'>;

function refLines(ref: Ref, boxes: Map<string, Box>): NewLine[] {
  // The side that refers is the one with many, whichever way the relation was written.
  const [first, second] = ref.endpoints;
  const [from, to] = isMany(second) && !isMany(first) ? [second, first] : [first, second];
  const source = boxes.get(boxId('table', from.schemaName, from.tableName));
  const target = boxes.get(boxId('table', to.schemaName, to.tableName));
  if (source === undefined || target === undefined) return [];
  const actions = [
    ...(ref.onDelete ? [`on delete ${ref.onDelete}`] : []),
    ...(ref.onUpdate ? [`on update ${ref.onUpdate}`] : []),
    ...(ref.inactive ? ['not enforced'] : []),
  ];
  return from.fieldNames.map((field, index) => {
    const [row, targetRow] = [rowOf(source, field), rowOf(target, to.fieldNames[index])];
    const column = row === undefined ? undefined : source.rows[row]!;
    if (column !== undefined && !isMany(to)) {
      column.key ??= 'FK';
      const name = `${fullName(target)}.${to.fieldNames[index]}`;
      column.facts.push([`Refers to ${name}`, ...actions].join(', '));
      if (ref.note) column.facts.push(ref.note.value);
    }
    return {
      kind: 'ref',
      from: end(source, row, from),
      to: end(target, targetRow, to),
      loose: ref.inactive === true,
    };
  });
}

function depLines({ deps }: Database, boxes: Map<string, Box>): NewLine[] {
  return deps.flatMap(({ edges, note }) =>
    edges.flatMap(({ upstream, downstream }) => {
      const source = boxes.get(boxId('table', upstream.schemaName, upstream.tableName));
      const target = boxes.get(boxId('table', downstream.schemaName, downstream.tableName));
      if (source === undefined || target === undefined) return [];
      const row = rowOf(source, upstream.fieldNames[0]);
      const targetRow = rowOf(target, downstream.fieldNames[0]);
      if (targetRow !== undefined) {
        const from = [fullName(source), ...upstream.fieldNames].join('.');
        target.rows[targetRow]!.facts.push(`Comes from ${from}${note ? `: ${note.value}` : ''}`);
      }
      return [
        { kind: 'dep' as const, from: end(source, row), to: end(target, targetRow), loose: false },
      ];
    }),
  );
}

function enumLines({ tables }: Database, boxes: Map<string, Box>): NewLine[] {
  return tables.flatMap((table) => {
    const source = boxes.get(boxId('table', table.schemaName, table.name))!;
    return table.fields.flatMap(({ type }, row) => {
      const target = boxes.get(boxId('enum', type.schemaName, type.type_name));
      if (target === undefined) return [];
      return [{ kind: 'enum' as const, from: end(source, row), to: end(target), loose: false }];
    });
  });
}

const isMany = ({ relation }: RefEndpoint): boolean => relation.includes('*');

function end({ id }: Box, row?: number, endpoint?: RefEndpoint): End {
  return {
    box: id,
    ...(row === undefined ? {} : { row }),
    ...(endpoint === undefined
      ? {}
      : { many: isMany(endpoint), optional: endpoint.relation.startsWith('0') }),
  };
}

function rowOf({ rows }: Box, name: string | undefined): number | undefined {
  const index = rows.findIndex((row) => row.name === name);
  return index === -1 ? undefined : index;
}

/** The schema that DBML reads when none is named. */
const DEFAULT_SCHEMA = 'public';
const prefix = (schema: string | null): string =>
  schema === null || schema === DEFAULT_SCHEMA ? '' : `${schema}.`;
const boxId = (kind: string, schema: string | null, name: string): string =>
  `${kind}:${prefix(schema)}${name}`;
export const fullName = ({ schema, name }: Box): string =>
  schema === undefined ? name : `${schema}.${name}`;
const schemaOf = (schema: string | null): { schema?: string } =>
  schema === null || schema === DEFAULT_SCHEMA ? {} : { schema };
const noteOf = ({ note }: { note?: { value: string } | null | undefined }): { note?: string } =>
  note?.value ? { note: note.value } : {};
