import script from 'swagger-ui-dist/swagger-ui-bundle.js?url';
import 'swagger-ui-dist/swagger-ui.css';
import { loadScript, showFile } from '../page.ts';

declare const SwaggerUIBundle: (options: object) => void;

void showFile(async ({ url }, element) => {
  await loadScript(script);
  SwaggerUIBundle({
    url,
    domNode: element,
    deepLinking: true,
    // The badge of an online validator would send the interface to it.
    validatorUrl: null,
  });
});
