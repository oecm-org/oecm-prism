import script from 'graphql-voyager/dist/voyager.standalone.js?url';
import 'graphql-voyager/dist/voyager.css';
import { loadScript, showFile } from '../page.ts';

declare const GraphQLVoyager: {
  renderVoyager(element: HTMLElement, options: { introspection: unknown }): void;
  sdlToSchema(sdl: string): unknown;
};

void showFile(async ({ text }, element) => {
  await loadScript(script);
  GraphQLVoyager.renderVoyager(element, { introspection: GraphQLVoyager.sdlToSchema(text) });
});
