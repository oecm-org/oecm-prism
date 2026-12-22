import 'bpmn-js/dist/assets/bpmn-js.css';
import 'bpmn-js/dist/assets/diagram-js.css';
import 'bpmn-js/dist/assets/bpmn-font/css/bpmn-embedded.css';
import NavigatedViewer from 'bpmn-js/lib/NavigatedViewer';
import { showFile } from '../page.ts';

interface Canvas {
  zoom(level: number | 'fit-viewport', center: 'auto'): number;
}

void showFile(async ({ text }, element) => {
  const viewer = new NavigatedViewer({ container: element });
  await viewer.importXML(text);
  const canvas = viewer.get<Canvas>('canvas');
  // A little smaller than what fits, since the diagram would touch the edges.
  canvas.zoom(canvas.zoom('fit-viewport', 'auto') * 0.94, 'auto');
});
