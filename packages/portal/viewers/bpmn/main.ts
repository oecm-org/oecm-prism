import 'bpmn-js/dist/assets/bpmn-js.css';
import 'bpmn-js/dist/assets/diagram-js.css';
import 'bpmn-js/dist/assets/bpmn-font/css/bpmn-embedded.css';
import NavigatedViewer from 'bpmn-js/lib/NavigatedViewer';
import { showFile } from '../page.ts';
import './performers.css';

interface Canvas {
  zoom(level: number | 'fit-viewport', center?: 'auto' | { x: number; y: number }): number;
  viewbox(box?: object): { inner: { x: number; y: number }; outer: { width: number } };
}

interface Property {
  $type: string;
  name?: string;
  value?: string;
}

interface Element {
  id: string;
  businessObject: {
    resources?: Array<{ resourceRef?: { name?: string } }>;
    extensionElements?: { values?: Property[] };
  };
}

interface Overlays {
  add(element: string, overlay: { position: object; html: HTMLElement }): void;
}

/** Below this, the texts are too small to read. */
const READABLE = 0.6;

void showFile(async ({ text }, element) => {
  const viewer = new NavigatedViewer({ container: element });
  await viewer.importXML(text);
  const overlays = viewer.get<Overlays>('overlays');
  for (const shape of viewer.get<{ getAll(): Element[] }>('elementRegistry').getAll()) {
    const lines = performers(shape);
    if (lines.length === 0) continue;
    const html = document.createElement('div');
    html.className = 'performer';
    html.append(
      ...lines.map((line) => {
        const row = document.createElement('div');
        row.textContent = line;
        row.title = line;
        return row;
      }),
    );
    overlays.add(shape.id, { position: { top: 0, left: 0 }, html });
  }
  const canvas = viewer.get<Canvas>('canvas');
  // A little smaller than what fits, since the diagram would touch the edges.
  const fits = canvas.zoom('fit-viewport', 'auto') * 0.94;
  canvas.zoom(Math.max(fits, READABLE), 'auto');
  if (fits >= READABLE) return;
  // A long process starts at its start: the rest is to the right.
  const { inner, outer } = canvas.viewbox();
  const margin = 20 / READABLE;
  canvas.viewbox({
    x: inner.x - margin,
    y: inner.y - margin,
    width: outer.width / READABLE,
    height: element.clientHeight / READABLE,
  });
});

/**
 * Who performs a task, and with whom: the file says it, bpmn.io reads it and does not draw it. An
 * answer comes from the other one.
 */
function performers({ businessObject }: Element): string[] {
  const performer = businessObject.resources?.[0]?.resourceRef?.name;
  if (performer === undefined) return [];
  const properties = new Map(
    (businessObject.extensionElements?.values ?? []).map(({ name, value }) => [name, value]),
  );
  const target = properties.get('target');
  if (target === undefined) return [performer];
  return [performer, `${properties.get('leg') === 'response' ? '←' : '→'} ${target}`];
}
