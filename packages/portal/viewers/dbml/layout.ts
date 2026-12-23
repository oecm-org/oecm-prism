// Where the boxes stand and how the lines run between them. ELK lays them out so that the side that
// refers is on the left, and that no line crosses a box.

import type { ElkExtendedEdge, ElkNode, ElkPort } from 'elkjs/lib/elk-api.js';
import { fullName, type Box, type Diagram, type End, type Line } from './schema.ts';

/** Heights of the parts of a box, which the style sheet takes from here. */
export const HEIGHT = { head: 32, note: 20, row: 24, rule: 20, sticky: 18, pad: 6 };
const WIDTH = { least: 150, most: 340 };
/** The width in which the text of a sticky note breaks. */
const STICKY_WIDTH = 200;

/** Room between the parts, which each group has to be told as well. */
const SPACING = {
  'elk.spacing.nodeNode': '32',
  'elk.spacing.edgeNode': '22',
  'elk.spacing.edgeEdge': '12',
  'elk.spacing.componentComponent': '48',
  'elk.layered.spacing.nodeNodeBetweenLayers': '64',
  'elk.layered.spacing.edgeNodeBetweenLayers': '30',
  'elk.layered.spacing.edgeEdgeBetweenLayers': '12',
};

export interface Place {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface Point {
  x: number;
  y: number;
}
export interface Layout {
  /** The boxes and groups by their ID. */
  places: Map<string, Place>;
  /** The points of each line by its ID. */
  routes: Map<string, Point[]>;
}

export type Measure = (text: string, font: 'name' | 'text' | 'code') => number;

export function sizeOf(box: Box, measure: Measure): { width: number; height: number } {
  const { note, rows, rules, kind } = box;
  if (kind === 'note') {
    const lines = (note ?? '')
      .split('\n')
      .reduce((sum, line) => sum + Math.max(1, Math.ceil(measure(line, 'text') / 160)), 0);
    return { width: STICKY_WIDTH, height: 2 * HEIGHT.pad + 10 + lines * HEIGHT.sticky };
  }
  const widths = [
    measure(fullName(box), 'name') + 28,
    ...rows.map(
      (row) =>
        measure(row.name, 'text') +
        measure(row.type ?? '', 'code') +
        (row.type === undefined ? 24 : 78),
    ),
    ...rules.map((rule) => measure(rule, 'code') + 24),
  ];
  return {
    width: Math.round(Math.min(WIDTH.most, Math.max(WIDTH.least, ...widths))),
    height:
      HEIGHT.head +
      (note === undefined ? 0 : HEIGHT.note) +
      rows.length * HEIGHT.row +
      (rules.length === 0 ? 0 : rules.length * HEIGHT.rule + HEIGHT.pad),
  };
}

export async function layOut(
  { boxes, groups, lines }: Diagram,
  measure: Measure,
  layout: (graph: ElkNode) => Promise<ElkNode>,
): Promise<Layout> {
  const nodes = new Map<string, ElkNode>(
    boxes.map((box) => [
      box.id,
      {
        id: box.id,
        ...sizeOf(box, measure),
        ports: [],
        layoutOptions: { 'elk.portConstraints': 'FIXED_POS' },
      },
    ]),
  );
  const byId = new Map(boxes.map((box) => [box.id, box]));
  const edges = lines.map((line): ElkExtendedEdge => {
    const own = line.from.box === line.to.box;
    return {
      id: line.id,
      sources: [port(nodes.get(line.from.box)!, byId.get(line.from.box)!, line.from, 'EAST')],
      targets: [
        port(nodes.get(line.to.box)!, byId.get(line.to.box)!, line.to, own ? 'EAST' : 'WEST'),
      ],
    };
  });

  const inside = (group: string | undefined): ElkNode[] =>
    boxes.filter((box) => box.group === group).map(({ id }) => nodes.get(id)!);
  const filled = groups.filter(({ id }) => boxes.some(({ group }) => group === id));
  const parents = [undefined, ...filled.map(({ id }) => id)];
  const result = await layout({
    id: 'root',
    layoutOptions: {
      ...SPACING,
      'elk.algorithm': 'layered',
      'elk.direction': 'RIGHT',
      'elk.edgeRouting': 'ORTHOGONAL',
      'elk.aspectRatio': '1.6',
      // Many tables that refer to the same one would all stand below each other otherwise.
      'elk.layered.layering.strategy': 'MIN_WIDTH',
      // All places and routes are told from the same corner.
      'elk.json.shapeCoords': 'ROOT',
      'elk.json.edgeCoords': 'ROOT',
      // Separate parts of a diagram without groups are put next to each other to fill the page.
      ...(filled.length > 0 ? { 'elk.hierarchyHandling': 'INCLUDE_CHILDREN' } : {}),
    },
    children: [
      ...filled.map(({ id }) => ({
        id,
        children: inside(id),
        layoutOptions: { ...SPACING, 'elk.padding': '[top=44,left=24,bottom=24,right=24]' },
      })),
      ...inside(undefined),
    ],
    edges: [...edges, ...parents.flatMap((group) => fillers(boxes, lines, group))],
  });

  const places = new Map<string, Place>();
  const collect = ({ id, x = 0, y = 0, width = 0, height = 0, children = [] }: ElkNode): void => {
    places.set(id, { x, y, width, height });
    children.forEach(collect);
  };
  result.children!.forEach(collect);
  const routes = new Map(
    (result.edges ?? [])
      .filter(({ sections }) => sections !== undefined)
      .map(({ id, sections }) => [
        id,
        sections!.flatMap(({ startPoint, bendPoints = [], endPoint }) => [
          startPoint,
          ...bendPoints,
          endPoint,
        ]),
      ]),
  );
  return { places, routes };
}

/** The port of an end at a side of its box; lines that end at the same place share it. */
function port(node: ElkNode, box: Box, { row }: End, side: 'EAST' | 'WEST'): string {
  const id = `${node.id}/${row ?? 'head'}/${side}`;
  if (!node.ports!.some((one) => one.id === id)) {
    const above = HEIGHT.head + (box.note === undefined ? 0 : HEIGHT.note);
    const made: ElkPort = {
      id,
      width: 0,
      height: 0,
      x: side === 'EAST' ? node.width! : 0,
      y: row === undefined ? HEIGHT.head / 2 : above + (row + 0.5) * HEIGHT.row,
      layoutOptions: { 'elk.port.side': side },
    };
    node.ports!.push(made);
  }
  return id;
}

/**
 * Boxes without a line would all stand below each other. Lines that are not drawn put those of a
 * group into columns.
 */
function fillers(boxes: Box[], lines: Line[], group: string | undefined): ElkExtendedEdge[] {
  const linked = new Set(lines.flatMap(({ from, to }) => [from.box, to.box]));
  const alone = boxes.filter((box) => box.group === group && !linked.has(box.id));
  const perColumn = Math.ceil(Math.sqrt(alone.length));
  if (alone.length < 3) return [];
  return alone.slice(perColumn).map(({ id }, index) => ({
    id: `filler:${id}`,
    sources: [alone[index]!.id],
    targets: [id],
  }));
}
