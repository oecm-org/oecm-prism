// The catalog of Backstage is asked in so many ways that what it answers is worked out from its entities
// here: https://backstage.io/docs/features/software-catalog/software-catalog-api

// The page asks who is there, and remembers it. Everyone is the same guest in the demo.
localStorage.setItem('@backstage/core:SignInPage:provider', 'guest');

// It listens for notifications, of which there are none, and would try again and again.
window.WebSocket = class extends EventTarget {
  readyState = 0;
  send() {}
  close() {}
};

replay('backstage', ({ method, path, query, body }, { entities, session }) => {
  const nothing = {
    status: 404,
    body: { error: { name: 'NotFoundError', message: 'Not in the demo' } },
  };
  if (path === '/auth/guest/refresh') return { body: session };
  if (path === '/notifications/status') return { body: { unread: 0, read: 0 } };
  if (path === '/notifications/notifications')
    return { body: { totalCount: 0, notifications: [] } };
  if (path === '/user-settings/multiget') return { body: { items: body.items.map(() => null) } };
  if (path === '/permission/authorize')
    return {
      body: {
        items: body.items.map(({ id, permission }) => ({
          id,
          // Whatever changes something is not offered then.
          result: permission.attributes?.action === 'read' ? 'ALLOW' : 'DENY',
        })),
      },
    };
  if (path === '/search/query') return { body: searchEntities(entities, query) };

  const catalog = /^\/catalog\/(.*)$/.exec(path)?.[1];
  if (catalog === 'entities/by-refs')
    return {
      body: {
        items: body.entityRefs.map(
          (ref) => entities.find((entity) => refOf(entity) === ref.toLowerCase()) ?? null,
        ),
      },
    };
  if (method !== 'GET')
    return {
      status: 403,
      body: { error: { name: 'NotAllowedError', message: 'The demo keeps no changes' } },
    };
  if (catalog === 'entities')
    return { body: pageOf(chosen(entities, query.getAll('filter')), query) };
  if (catalog === 'entities/by-query') return { body: queryEntities(entities, query) };
  if (catalog === 'entity-facets') {
    const found = chosen(entities, query.getAll('filter'));
    const facets = query.getAll('facet').map((facet) => [facet, countOf(found, facet)]);
    return { body: { facets: Object.fromEntries(facets) } };
  }
  const [, kind, namespace, name, rest] =
    /^entities\/by-name\/([^/]+)\/([^/]+)\/([^/]+)(\/ancestry)?$/.exec(catalog ?? '') ?? [];
  const entity = entities.find(
    (entity) => refOf(entity) === `${kind}:${namespace}/${name}`.toLowerCase(),
  );
  if (entity === undefined) return nothing;
  return {
    body:
      rest === undefined
        ? entity
        : { rootEntityRef: refOf(entity), items: [{ entity, parentEntityRefs: [] }] },
  };
});

function refOf({ kind, metadata: { namespace = 'default', name } }) {
  return `${kind}:${namespace}/${name}`.toLowerCase();
}

/** The values that an entity has below a key such as "metadata.tags", in lower case. */
function valuesOf(entity, key) {
  const [first, ...rest] = key.split('.');
  if (first?.toLowerCase() === 'relations')
    return (entity.relations ?? [])
      .filter(({ type }) => type.toLowerCase() === rest.join('.').toLowerCase())
      .map(({ targetRef }) => targetRef);
  // A name can have dots in it, such as that of an annotation.
  const below = (value, path) => {
    if (path === '') return Array.isArray(value) ? value : [value];
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return [];
    return Object.entries(value).flatMap(([name, content]) => {
      const start = name.toLowerCase();
      if (path === start) return below(content, '');
      return path.startsWith(`${start}.`) ? below(content, path.slice(start.length + 1)) : [];
    });
  };
  return below(entity, key.toLowerCase()).filter((value) => typeof value !== 'object');
}

/** The entities that fit one of the filters, which are such as "kind=component,spec.type=service". */
function chosen(entities, filters) {
  if (filters.length === 0) return entities;
  return entities.filter((entity) =>
    filters.some((filter) => {
      const wanted = Object.groupBy(filter.split(','), (part) => part.split('=')[0].trim());
      return Object.entries(wanted).every(([key, parts]) => {
        const values = valuesOf(entity, key).map((value) => String(value).toLowerCase());
        return parts.some((part) => {
          const at = part.indexOf('=');
          return at < 0
            ? values.length > 0
            : values.includes(
                part
                  .slice(at + 1)
                  .trim()
                  .toLowerCase(),
              );
        });
      });
    }),
  );
}

function countOf(entities, facet) {
  const counts = new Map();
  for (const entity of entities)
    for (const value of new Set(valuesOf(entity, facet)))
      counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].map(([value, count]) => ({ value: String(value), count }));
}

function queryEntities(entities, query) {
  // A page after the first one is asked for with only what the one before gave for it.
  const cursor = query.get('cursor');
  const asked = cursor === null ? query : new URLSearchParams(atob(cursor));
  const limit = Number(query.get('limit') ?? 20);
  const offset = Number(asked.get('offset') ?? 0);

  const term = (asked.get('fullTextFilterTerm') ?? '').trim().toLowerCase();
  const fields = (asked.get('fullTextFilterFields') ?? 'metadata.name,metadata.title').split(',');
  const found = chosen(entities, asked.getAll('filter')).filter(
    (entity) =>
      term === '' ||
      fields.some((field) =>
        valuesOf(entity, field).some((value) => String(value).toLowerCase().includes(term)),
      ),
  );
  for (const order of asked.getAll('orderField').reverse()) {
    const [field, direction] = order.split(',');
    const value = (entity) => String(valuesOf(entity, field)[0] ?? '\uffff');
    found.sort((a, b) => value(a).localeCompare(value(b)) * (direction === 'desc' ? -1 : 1));
  }

  const at = (start) => {
    const next = new URLSearchParams(asked);
    next.set('offset', String(start));
    return btoa(String(next));
  };
  return {
    items: found.slice(offset, offset + limit),
    totalItems: found.length,
    pageInfo: {
      ...(limit > 0 && offset + limit < found.length ? { nextCursor: at(offset + limit) } : {}),
      ...(offset > 0 ? { prevCursor: at(Math.max(0, offset - limit)) } : {}),
    },
  };
}

/** What the search of Backstage finds: only the catalog is in it. */
function searchEntities(entities, query) {
  const term = (query.get('term') ?? '').toLowerCase();
  const kinds = [...query]
    .filter(([key]) => key.startsWith('filters[kind]'))
    .map(([, kind]) => kind);
  const documents = entities
    .filter(({ kind }) => kinds.length === 0 || kinds.includes(kind))
    .map((entity) => {
      const { kind, metadata, spec = {} } = entity;
      const { namespace = 'default', name, title = name, description = '' } = metadata;
      return {
        title,
        text: description,
        kind,
        namespace,
        type: spec.type ?? 'other',
        lifecycle: spec.lifecycle ?? '',
        owner: spec.owner ?? '',
        location: `/${namespace}/${kind}/${name}`.toLowerCase(),
      };
    })
    .filter(({ title, text }) => `${title} ${text}`.toLowerCase().includes(term));
  const size = Number(query.get('pageLimit') ?? 25);
  const start = Number(query.get('pageCursor') ?? 0);
  return {
    numberOfResults: documents.length,
    results: documents.slice(start, start + size).map((document, index) => ({
      type: 'software-catalog',
      rank: start + index + 1,
      document,
    })),
    ...(start + size < documents.length ? { nextPageCursor: String(start + size) } : {}),
    ...(start > 0 ? { previousPageCursor: String(Math.max(0, start - size)) } : {}),
  };
}
