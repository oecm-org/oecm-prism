import Elk from 'elkjs/lib/elk.bundled.js';
import { describe, expect, it } from 'vitest';
import { layOut, type Place, type Point } from '../viewers/dbml/layout.ts';
import { readDiagram } from '../viewers/dbml/schema.ts';

const ORDERS = `---
owner: orders/team
---

Project "Orders data" {
  database_type: 'PostgreSQL 16'
  Note: 'Orders and the items in them.'
}

enum order_status {
  pending [note: 'Placed, not paid yet.']
  paid
}

Table shop.orders [note: 'One row for each order.', kind: 'table'] {
  id bigint [pk, increment]
  parent_id bigint
  status order_status [not null, default: 'pending']
  total numeric(12,2) [not null, check: \`total >= 0\`, note: 'With taxes.']
  placed_at timestamptz [not null, unique, default: \`now()\`]

  indexes {
    (status, placed_at [desc]) [name: 'orders_idx']
    \`lower(status)\` [unique]
  }
  checks {
    \`total < 1000000\` [name: 'not_too_much']
  }
}

Table order_items {
  order_id bigint
  line integer

  indexes {
    (order_id, line) [pk]
  }
}

Table report {
  total numeric
}

Ref items_fk: shop.orders.id < order_items.order_id [delete: cascade]
Ref: shop.orders.parent_id >? shop.orders.id [inactive]

Dep [note: 'Adds up'] {
  shop.orders.total -> report.total
}
Dep {
  order_items -> report
}

TableGroup Ordering [note: 'Taking orders.'] {
  shop.orders
  order_items
}

Note hint {
  'Ask the team.'
}
`;

describe('readDiagram', () => {
  const diagram = readDiagram(ORDERS);
  const box = (id: string) => diagram.boxes.find((candidate) => candidate.id === id)!;

  it('reads the tables with their keys, types and rules', () => {
    expect(diagram).toMatchObject({
      name: 'Orders data',
      engine: 'PostgreSQL 16',
      note: 'Orders and the items in them.',
      groups: [{ id: 'group:Ordering', name: 'Ordering', note: 'Taking orders.' }],
    });
    const orders = box('table:shop.orders');
    expect(orders).toMatchObject({ schema: 'shop', name: 'orders', group: 'group:Ordering' });
    expect(orders.rows.map(({ name, type, key, nullable }) => [name, type, key, nullable])).toEqual(
      [
        ['id', 'bigint', 'PK', false],
        ['parent_id', 'bigint', 'FK', true],
        ['status', 'order_status', undefined, false],
        ['total', 'numeric(12,2)', undefined, false],
        ['placed_at', 'timestamptz', undefined, false],
      ],
    );
    expect(orders.rows[3]).toMatchObject({
      facts: ['Not null', 'Check total >= 0'],
      note: 'With taxes.',
    });
    expect(orders.rows[4]!.facts).toEqual(['Not null', 'Unique', 'Default now()']);
    expect(orders.rules).toEqual([
      'index status, placed_at desc',
      'unique lower(status)',
      'check total < 1000000',
    ]);
    expect(box('table:order_items').rows.map(({ key }) => key)).toEqual(['PK', 'PK']);
    expect(box('enum:order_status').rows.map(({ name }) => name)).toEqual(['pending', 'paid']);
    expect(box('note:hint').note).toBe('Ask the team.');
  });

  it('draws each relation from the side that refers, however it is written', () => {
    const [items, parent] = diagram.lines.filter(({ kind }) => kind === 'ref');
    expect(items).toMatchObject({
      from: { box: 'table:order_items', row: 0, many: true },
      to: { box: 'table:shop.orders', row: 0, many: false, optional: false },
      loose: false,
    });
    expect(parent).toMatchObject({ to: { optional: true }, loose: true });
    expect(box('table:order_items').rows[0]!.facts).toContain(
      'Refers to shop.orders.id, on delete cascade',
    );
  });

  it('draws the lineage of tables and columns, and the use of enums', () => {
    expect(diagram.lines.filter(({ kind }) => kind === 'dep')).toMatchObject([
      { from: { box: 'table:shop.orders', row: 3 }, to: { box: 'table:report', row: 0 } },
      { from: { box: 'table:order_items' }, to: { box: 'table:report' } },
    ]);
    expect(box('table:report').rows[0]!.facts).toContain('Comes from shop.orders.total: Adds up');
    expect(diagram.lines.filter(({ kind }) => kind === 'enum')).toMatchObject([
      { from: { box: 'table:shop.orders', row: 2 }, to: { box: 'enum:order_status' } },
    ]);
  });

  it('says where a file is wrong', () => {
    expect(() => readDiagram('Table a {\n  id int\n}\n\nRef: a.id > b.id\n')).toThrow(/^Line 5: /);
  });
});

describe('layOut', () => {
  const elk = new Elk();
  const lay = (text: string) => {
    const diagram = readDiagram(text);
    const measure = (words: string): number => words.length * 7;
    return layOut(diagram, measure, (graph) => elk.layout(graph)).then((layout) => ({
      ...diagram,
      ...layout,
    }));
  };
  const overlap = (a: Place, b: Place): boolean =>
    a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
  /** Whether a straight part of a line runs through the inside of a place. */
  const crosses = (from: Point, to: Point, { x, y, width, height }: Place): boolean =>
    Math.max(from.x, to.x) > x + 1 &&
    Math.min(from.x, to.x) < x + width - 1 &&
    Math.max(from.y, to.y) > y + 1 &&
    Math.min(from.y, to.y) < y + height - 1;

  it.each([
    ['groups and lineage', ORDERS],
    [
      'many tables',
      Array.from({ length: 24 }, (_, index) => `Table t${index} {\n  id int [pk]\n  a int\n}\n`)
        .concat(
          Array.from({ length: 15 }, (_, index) => `Ref: t${index + 1}.a > t${index >> 1}.id`),
        )
        .join('\n'),
    ],
  ])('keeps boxes apart, and lines off the boxes: %s', async (_name, text) => {
    const { boxes, lines, groups, places, routes } = await lay(text);
    for (const [index, { id }] of boxes.entries())
      for (const other of boxes.slice(index + 1))
        expect(overlap(places.get(id)!, places.get(other.id)!), `${id} ${other.id}`).toBe(false);
    expect(routes.size).toBeGreaterThanOrEqual(lines.length);
    for (const { id } of lines) {
      const points = routes.get(id)!;
      for (const [index, point] of points.slice(1).entries())
        for (const { id: box } of boxes)
          expect(crosses(points[index]!, point, places.get(box)!), `${id} ${box}`).toBe(false);
    }
    // A group holds its own tables, and no other box.
    for (const { id: group } of groups)
      for (const box of boxes)
        expect(overlap(places.get(group)!, places.get(box.id)!), box.id).toBe(box.group === group);
  });

  it('puts tables without a relation into columns', async () => {
    const { places } = await lay(
      `${Array.from({ length: 9 }, (_, index) => `Table t${index} {\n  id int\n}`).join('\n')}
TableGroup all {\n${Array.from({ length: 9 }, (_, index) => `  t${index}`).join('\n')}\n}`,
    );
    const columns = new Set([...places].filter(([id]) => id !== 'group:all').map(([, { x }]) => x));
    expect(columns.size).toBe(3);
  });
});
