// What the pages of the viewers have in common: each shows the exported file that its address
// names, such as "?file=/exports/openapi/orders.openapi.yaml".

import './page.css';

export interface ExportedFile {
  url: string;
  text: string;
}

/** Reads the file of the page and shows it; what goes wrong is shown in its place. */
export async function showFile(
  show: (file: ExportedFile, element: HTMLElement) => Promise<void> | void,
): Promise<void> {
  const element = document.getElementById('viewer')!;
  try {
    const url = new URL(new URLSearchParams(location.search).get('file') ?? '', location.origin);
    // Only exports of this server: a link must not make the page show a file of another one.
    if (url.origin !== location.origin || !url.pathname.startsWith('/exports/'))
      throw new Error('The address names no exported file.');
    const response = await fetch(url);
    if (!response.ok) throw new Error(await response.text());
    await show({ url: url.pathname, text: await response.text() }, element);
  } catch (error) {
    const box = document.createElement('div');
    box.className = 'viewer-error';
    box.append(document.createElement('h1'), document.createElement('pre'));
    box.children[0]!.textContent = 'This file cannot be shown';
    box.children[1]!.textContent = error instanceof Error ? error.message : String(error);
    element.replaceChildren(box);
  }
}

/** Loads a bundle that puts its library in a global variable. */
export function loadScript(url: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = url;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error(`${url} did not load`));
    document.head.append(script);
  });
}
