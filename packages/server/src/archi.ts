// What the report of Archi is made of. Archi draws each diagram as one image, and writes no report
// at all when it cannot draw one of them.

/**
 * The most pixels of a diagram. Archi refuses about 540 million, and needs four bytes of memory for
 * each: with this many it still works on a computer that gives Docker 4 GB.
 */
const MOST_PIXELS = 150e6;

/** An ArchiMate file without the diagrams that are too large, and the names of those. */
export function drawable(content: string, most = MOST_PIXELS): { content: string; left: string[] } {
  const left: string[] = [];
  const kept = content.replaceAll(/\s*<view [\s\S]*?<\/view>/g, (view) => {
    if (pixelsOf(view) <= most) return view;
    left.push(unescaped(/<name[^>]*>([^<]*)/.exec(view)?.[1] ?? ''));
    return '';
  });
  // The list of diagrams must not be empty.
  return { content: kept.replace(/\s*<views>\s*<diagrams>\s*<\/diagrams>\s*<\/views>/, ''), left };
}

function pixelsOf(view: string): number {
  const [xs, ys]: [number[], number[]] = [[], []];
  for (const [, attributes] of view.matchAll(/<(?:node|bendpoint) ([^>]*)>/g)) {
    const {
      x = 0,
      y = 0,
      w = 0,
      h = 0,
    } = Object.fromEntries(
      [...attributes!.matchAll(/\b([xywh])="(-?\d+)"/g)].map(([, name, value]) => [
        name,
        Number(value),
      ]),
    ) as Record<'x' | 'y' | 'w' | 'h', number | undefined>;
    xs.push(x, x + w);
    ys.push(y, y + h);
  }
  const extent = (values: readonly number[]): number =>
    values.reduce((a, b) => Math.max(a, b), 0) - values.reduce((a, b) => Math.min(a, b), Infinity);
  return xs.length === 0 ? 0 : extent(xs) * extent(ys);
}

const ENTITIES: Record<string, string> = { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' };

const unescaped = (text: string): string =>
  text.replaceAll(/&(\w+);/g, (whole, name: string) => ENTITIES[name] ?? whole);
