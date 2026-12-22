import script from '@asyncapi/react-component/browser/standalone/index.js?url';
import '@asyncapi/react-component/styles/default.min.css';
import { loadScript, showFile } from '../page.ts';

declare const AsyncApiStandalone: {
  render(options: { schema: string; config: object }, element: HTMLElement): void;
};

void showFile(async ({ text }, element) => {
  await loadScript(script);
  AsyncApiStandalone.render({ schema: text, config: { show: { errors: true } } }, element);
});
