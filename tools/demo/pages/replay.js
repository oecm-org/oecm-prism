// Answers the requests of a page from what its service answered when the demo was built. The model is in
// the address, as "?model=wallet"; each service has a script that says how it answers.

/**
 * What a page asks for.
 * @typedef {{ method: string, path: string, query: URLSearchParams, body: any }} Question
 */

/**
 * @param {string} service
 * @param {(question: Question, recorded: any) => { status?: number, body: unknown }} answer
 */
function replay(service, answer) {
  const model = new URLSearchParams(location.search).get('model') ?? '';
  const send = window.fetch.bind(window);
  const recorded = send(`../../models/${encodeURIComponent(model)}/answers/${service}.json`).then(
    (response) => response.json(),
  );

  window.fetch = async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    const path = /\/api(\/.*)/.exec(url.pathname)?.[1];
    // The files of the page itself.
    if (path === undefined) return send(request);
    const { method } = request;
    const text = method === 'GET' ? '' : await request.text();
    const question = {
      method,
      path: decodeURIComponent(path),
      query: url.searchParams,
      body: text === '' ? undefined : JSON.parse(text),
    };
    const { status = 200, body } = answer(question, await recorded);
    if (status === 404) console.warn(`Not in the demo: ${method} ${url.pathname}${url.search}`);
    return Response.json(body, { status });
  };
}

/**
 * The part of a list that the page asks for.
 * @template Item
 * @param {Item[]} list
 * @param {URLSearchParams} query
 */
function pageOf(list, query) {
  const offset = Number(query.get('offset') ?? 0);
  return list.slice(offset, offset + Number(query.get('limit') ?? list.length));
}
