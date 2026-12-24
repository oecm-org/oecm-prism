replay('marquez', ({ method, path, query }, recorded) => {
  const nothing = { status: 404, body: { code: 404, message: 'Not in the demo' } };
  if (method !== 'GET')
    return { status: 403, body: { code: 403, message: 'The demo keeps no changes' } };
  const key = path.replace(/^\/v1/, '');
  const list = recorded.lists[key];
  if (list !== undefined) {
    const { name, items } = list;
    return { body: { totalCount: items.length, [name]: pageOf(items, query) } };
  }
  if (key.startsWith('/stats/'))
    return { body: untilNow(recorded.stats[key][query.get('period')]) };
  if (key === '/search') return { body: search(recorded, query) };
  if (key === '/lineage') {
    const depths = recorded.lineage[query.get('nodeId')];
    // Beyond the last depth that was recorded, nothing is added.
    return depths === undefined
      ? nothing
      : { body: depths[Math.min(Number(query.get('depth') ?? 20), depths.length) - 1] };
  }
  const body = recorded.answers[key];
  return body === undefined ? nothing : { body };
});

/** Moves the hours or days that were counted to those before now. */
function untilNow(intervals) {
  const last = Date.parse(intervals.at(-1).endInterval);
  const length = last - Date.parse(intervals.at(-1).startInterval);
  const later = Math.max(0, Math.ceil((Date.now() - last) / length)) * length;
  const move = (time) => new Date(Date.parse(time) + later).toISOString();
  return intervals.map((interval) => ({
    ...interval,
    startInterval: move(interval.startInterval),
    endInterval: move(interval.endInterval),
  }));
}

function search({ found }, query) {
  const term = (query.get('q') ?? '').toLowerCase();
  const type = query.get('filter');
  const results = found.filter(
    (item) => item.name.toLowerCase().includes(term) && (type === null || item.type === type),
  );
  if (query.get('sort') === 'UPDATE_AT')
    results.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return { totalCount: results.length, results: pageOf(results, query) };
}
