import {
  Background,
  Controls,
  MiniMap,
  Panel,
  ReactFlow,
  ViewportPortal,
  type FitViewOptions,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import ELK from 'elkjs/lib/elk-api.js';
import elkWorker from 'elkjs/lib/elk-worker.min.js?url';
import { createContext, memo, useContext, useMemo, useState, type CSSProperties } from 'react';
import { createRoot } from 'react-dom/client';
import { showTheme } from '../../src/theme.tsx';
import { showFile } from '../page.ts';
import './dbml.css';
import { HEIGHT, layOut, type Layout, type Measure, type Point } from './layout.ts';
import {
  fullName,
  readDiagram,
  type Box,
  type Diagram,
  type End,
  type Group,
  type Line,
  type Row,
} from './schema.ts';

// The colors are those that were chosen in the portal, also when they change there.
showTheme();
addEventListener('storage', () => showTheme());

void showFile(async ({ text }, element) => {
  const diagram = readDiagram(text);
  await document.fonts.ready;
  const elk = new ELK({ workerUrl: elkWorker });
  const layout = await layOut(diagram, measureWith(element), (graph) => elk.layout(graph));
  elk.terminateWorker();
  createRoot(element).render(<Drawing diagram={diagram} layout={layout} />);
});

/** Measures text in the fonts of the style sheet. */
function measureWith(element: HTMLElement): Measure {
  const context = document.createElement('canvas').getContext('2d')!;
  const style = getComputedStyle(element);
  return (text, font) => {
    context.font = style.getPropertyValue(`--font-${font}`);
    return context.measureText(text).width;
  };
}

/** What the pointer or the focus is on: a box, or one of its rows. */
type Active = { box: string; row?: number } | undefined;

interface Shared {
  active: Active;
  /** The rows that a line of the active one leads to, such as "table:orders/0". */
  lit: Set<string>;
  onActive(active: Active, card?: CardProps): void;
}
const SharedContext = createContext<Shared>({ active: undefined, lit: new Set(), onActive() {} });

const placeOf = ({ box, row }: End): string => `${box}/${row ?? 'head'}`;
const touches = (line: Line, active: Active): boolean =>
  active !== undefined &&
  [line.from, line.to].some(
    ({ box, row }) => box === active.box && (active.row === undefined || row === active.row),
  );

function Drawing({ diagram, layout }: { diagram: Diagram; layout: Layout }) {
  const [active, setActive] = useState<Active>();
  const [card, setCard] = useState<CardProps>();
  const { boxes, groups, lines, name, engine, note } = diagram;
  const nodes = useMemo(
    () => [
      ...groups.flatMap((group) => node('area', group, layout, -1)),
      ...boxes.flatMap((box) => node('box', box, layout, 0)),
    ],
    [boxes, groups, layout],
  );
  const shared = useMemo((): Shared => {
    const lines = diagram.lines.filter((line) => touches(line, active));
    return {
      active,
      lit: new Set(lines.flatMap(({ from, to }) => [placeOf(from), placeOf(to)])),
      onActive(next, nextCard) {
        setActive(next);
        setCard(nextCard);
      },
    };
  }, [active, diagram]);

  return (
    <SharedContext value={shared}>
      <ReactFlow
        nodes={nodes}
        nodeTypes={NODE_TYPES}
        nodesDraggable={false}
        nodesConnectable={false}
        nodesFocusable={false}
        elementsSelectable={false}
        onlyRenderVisibleElements={boxes.length > 60}
        fitView
        fitViewOptions={FIT}
        minZoom={0.05}
        maxZoom={2.5}
        onMoveStart={() => setCard(undefined)}
        style={HEIGHTS}
      >
        <Background />
        <ViewportPortal>
          <svg className="lines" aria-hidden="true">
            {lines.map((line) => (
              <Route
                key={line.id}
                line={line}
                points={layout.routes.get(line.id) ?? []}
                state={active === undefined ? undefined : touches(line, active) ? 'lit' : 'dim'}
              />
            ))}
          </svg>
        </ViewportPortal>
        {(name !== undefined || engine !== undefined) && (
          <Panel position="top-left" className="about">
            <h1>{name}</h1>
            {engine !== undefined && <span className="quiet">{engine}</span>}
            {note !== undefined && <p title={note}>{note}</p>}
          </Panel>
        )}
        <Controls showInteractive={false} />
        {boxes.length > 12 && <MiniMap pannable zoomable nodeClassName={miniClass} />}
      </ReactFlow>
      {card !== undefined && (
        <Card {...card} lines={lines.filter((line) => touches(line, active))} active={active} />
      )}
    </SharedContext>
  );
}

/** Leaves room for the name above the drawing, and for the buttons next to it. */
const FIT: FitViewOptions = {
  padding: { top: '68px', right: '24px', bottom: '24px', left: '56px' },
  maxZoom: 1.1,
};

/** The heights that the layout counts with. */
const HEIGHTS = Object.fromEntries(
  Object.entries(HEIGHT).map(([name, value]) => [`--height-${name}`, `${value}px`]),
) as CSSProperties;

type BoxNode = Node<{ item: Box }, 'box'>;
type GroupNode = Node<{ item: Group }, 'area'>;

function node(type: 'box' | 'area', item: Box | Group, { places }: Layout, zIndex: number) {
  const place = places.get(item.id);
  if (place === undefined) return [];
  const { x, y, width, height } = place;
  // Only what can be dragged or selected gets the pointer otherwise.
  const style = type === 'box' ? { pointerEvents: 'all' as const } : {};
  const position = { x, y };
  return [{ id: item.id, type, position, width, height, zIndex, style, data: { item } }] as Array<
    BoxNode | GroupNode
  >;
}

const miniClass = ({ type }: Node): string => `mini-${type}`;

const GroupView = memo(function GroupView({ data: { item } }: NodeProps<GroupNode>) {
  return (
    <section className="group" aria-label={item.name} title={item.note}>
      <h2>{item.name}</h2>
    </section>
  );
});

const BoxView = memo(function BoxView({ data: { item } }: NodeProps<BoxNode>) {
  const { active, lit, onActive } = useContext(SharedContext);
  const { id, kind, schema, name, note, rows, rules } = item;
  if (kind === 'note')
    return (
      <aside className="sticky" aria-label={name}>
        {note}
      </aside>
    );
  const dim =
    active !== undefined &&
    active.box !== id &&
    ![...lit].some((place) => place.startsWith(`${id}/`));
  return (
    <section
      className="box"
      data-kind={kind}
      data-state={dim ? 'dim' : undefined}
      aria-label={`${kind === 'enum' ? 'Enum' : 'Table'} ${fullName(item)}`}
      onPointerLeave={() => onActive(undefined)}
    >
      <header onPointerEnter={() => onActive({ box: id })}>
        <h2>
          {schema !== undefined && <span className="quiet">{schema}.</span>}
          {name}
        </h2>
        {note !== undefined && (
          <p className="quiet" title={note}>
            {note}
          </p>
        )}
      </header>
      <ul>
        {rows.map((row, index) => (
          <RowView
            key={index}
            row={row}
            lit={lit.has(`${id}/${index}`) || (active?.box === id && active.row === index)}
            onShow={(card) => onActive({ box: id, row: index }, card)}
            onHide={() => onActive(undefined)}
          />
        ))}
      </ul>
      {rules.length > 0 && (
        <ul className="rules">
          {rules.map((rule, index) => (
            <li key={index} title={rule}>
              {rule}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
});

interface RowProps {
  row: Row;
  lit: boolean;
  onShow(card?: CardProps): void;
  onHide(): void;
}

function RowView({ row, lit, onShow, onHide }: RowProps) {
  const { name, type, key, nullable, note, facts } = row;
  const says = note !== undefined || facts.length > 0;
  const show = (element: HTMLElement): void =>
    onShow(
      says
        ? {
            row,
            at: element.getBoundingClientRect(),
            table: element.closest('section')!.getBoundingClientRect(),
          }
        : undefined,
    );
  return (
    <li
      className="row"
      data-lit={lit || undefined}
      data-noted={note !== undefined || undefined}
      tabIndex={says ? 0 : undefined}
      aria-description={[...facts, ...(note === undefined ? [] : [note])].join('. ') || undefined}
      onPointerEnter={({ currentTarget }) => show(currentTarget)}
      onFocus={({ currentTarget }) => show(currentTarget)}
      onBlur={onHide}
    >
      <span className="key">{key}</span>
      <span className="name">{name}</span>
      {type !== undefined && (
        <code>
          {type}
          {nullable && <abbr title="May be null">?</abbr>}
        </code>
      )}
    </li>
  );
}

interface CardProps {
  row: Row;
  at: DOMRect;
  table: DOMRect;
}
/** The most that a card takes, with the space around it. */
const CARD = { width: 280, height: 130 };

/** All that is known of a row. It stands where it hides none of the lines of the row. */
function Card({
  row: { name, type, facts, note },
  at,
  table,
  lines,
  active,
}: CardProps & { lines: Line[]; active: Active }) {
  // Lines leave at the right and arrive at the left.
  const leaves = lines.some(({ from }) => from.box === active?.box);
  const arrives = lines.some(({ to }) => to.box === active?.box);
  const beside =
    at.top < innerHeight / 2
      ? { top: Math.max(8, at.top - 8) }
      : { bottom: Math.max(8, innerHeight - at.bottom - 8) };
  let style: CSSProperties;
  if (!leaves && table.right + CARD.width < innerWidth)
    style = { left: table.right + 10, ...beside };
  else if (!arrives && table.left > CARD.width)
    style = { right: innerWidth - table.left + 10, ...beside };
  else {
    const left = Math.max(8, Math.min(table.left, innerWidth - CARD.width));
    const under = table.bottom + CARD.height < innerHeight || table.top < CARD.height;
    style = under
      ? { left, top: Math.min(table.bottom + 8, innerHeight - CARD.height) }
      : { left, bottom: innerHeight - table.top + 8 };
  }
  return (
    <div className="card" style={style} aria-hidden="true">
      <strong>{name}</strong> {type !== undefined && <code>{type}</code>}
      {note !== undefined && <p>{note}</p>}
      {facts.length > 0 && (
        <ul>
          {facts.map((fact) => (
            <li key={fact}>{fact}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

const NODE_TYPES = { box: BoxView, area: GroupView };

interface RouteProps {
  line: Line;
  points: Point[];
  state: 'lit' | 'dim' | undefined;
}

function Route({ line: { kind, from, to, loose }, points, state }: RouteProps) {
  if (points.length < 2) return null;
  return (
    <g className="line" data-kind={kind} data-loose={loose || undefined} data-state={state}>
      <path d={rounded(points)} />
      {kind === 'ref' && (
        <>
          <Foot end={from} at={points[0]!} next={points[1]!} />
          <Foot end={to} at={points.at(-1)!} next={points.at(-2)!} />
        </>
      )}
      {kind === 'dep' && <path className="arrow" d={arrow(points.at(-1)!, points.at(-2)!)} />}
    </g>
  );
}

/** How many rows an end stands for: a fork for many, a bar for one, and a ring when it may be none. */
function Foot({ end, at: { x, y }, next }: { end: End; at: Point; next: Point }) {
  const away = Math.sign(next.x - x) || 1;
  return (
    <>
      {end.many ? (
        <path d={`M${x} ${y - 5}L${x + 10 * away} ${y}L${x} ${y + 5}`} />
      ) : (
        <path d={`M${x + 7 * away} ${y - 5}v10`} />
      )}
      {end.optional && <circle cx={x + 14 * away} cy={y} r="3.5" />}
    </>
  );
}

const arrow = ({ x, y }: Point, from: Point): string => {
  const away = Math.sign(from.x - x) || 1;
  return `M${x} ${y}l${8 * away} -4.5v9z`;
};

/** A path through the points with round corners. */
function rounded(points: Point[]): string {
  const [first, ...rest] = points;
  let path = `M${first!.x} ${first!.y}`;
  rest.forEach((point, index) => {
    const next = rest[index + 1];
    if (next === undefined) {
      path += `L${point.x} ${point.y}`;
      return;
    }
    const before = toward(point, points[index]!);
    const after = toward(point, next);
    path += `L${before.x} ${before.y}Q${point.x} ${point.y} ${after.x} ${after.y}`;
  });
  return path;
}

/** The point before a corner where the curve starts. */
function toward(corner: Point, other: Point): Point {
  const length = Math.hypot(other.x - corner.x, other.y - corner.y) || 1;
  const step = Math.min(6, length / 2) / length;
  return { x: corner.x + (other.x - corner.x) * step, y: corner.y + (other.y - corner.y) * step };
}
