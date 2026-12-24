replay('archipulse', ({ method, path, query }, recorded) => {
  if (method !== 'GET') return { status: 403, body: { error: 'The demo keeps no changes' } };
  const key = path.replace(/^\/v1/, '');
  const body = recorded[`${key}?${query}`] ?? recorded[key];
  return body === undefined ? { status: 404, body: { error: 'Not in the demo' } } : { body };
});
