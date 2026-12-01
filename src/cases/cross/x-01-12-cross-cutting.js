'use strict';
const { endpoint, tc } = require('../../builder/dsl');
const { PROTECTED, PUBLIC, PAGED_LISTS } = require('../../builder/inventory');

// API-Test-Design.md §10. X-01, X-02 and X-08 are data-driven over the §8 inventory
// (src/builder/inventory.js): the request is the first row, the test script sends the others,
// and every row is its own check, so a report names each failing endpoint.

// Fills {owner}, {stranger}, {pl_public}, {band}, {genre_id} in a paged-list path (a helper: the
// build declares it in the scripts of the cases that list it in `helpers`).
const fill = (t, path) =>
  path
    .replace('{owner}', t.name('owner'))
    .replace('{stranger}', t.name('stranger'))
    .replace('{pl_public}', t.pl.public.id)
    .replace('{band}', t.cat.band)
    .replace('{genre_id}', t.cat.genre_id);

const badTokens = async (t) => {
  const tampered = await (await t.user('stranger')).tampered();
  for (const e of t.input.endpoints) {
    for (const [kind, token] of t.input.tampered ? [['bad token', RL.BAD_TOKEN], ['tampered token', tampered]] : [['bad token', RL.BAD_TOKEN]]) {
      const res = await t.send('anon', e.method, e.path, { token: token });
      const www = res.header('WWW-Authenticate') || '';
      t.ok(
        e.id + ' ' + e.method + ' ' + e.path + ' refuses a ' + kind + ' (401 invalid_token, WWW-Authenticate)',
        res.status === 401 && res.errorCode === 'invalid_token' && www.indexOf('invalid_token') >= 0,
        'got ' + res + ' · WWW-Authenticate: ' + www
      );
    }
  }
};

module.exports = endpoint(
  { id: 'X', method: 'GET', path: '/', title: 'Cross-cutting (§10)', notes: 'Bad tokens, unknown routes, versions, methods, media types, paging, expiry, compression, CORS, the error envelope.' },

  tc('X-01', 'Bad tokens on every protected endpoint', {
    note: "U2 (not a JWT) and U3 (a bad signature) on each endpoint whose auth isn't –.",
    method: PROTECTED[0].method,
    path: PROTECTED[0].path,
    headers: { Authorization: 'Bearer {{bad_token}}' },
    data: { endpoints: PROTECTED, tampered: true },
    then: badTokens,
  }),

  tc('X-02', 'A bad token on every public endpoint', {
    note: 'Q-T-08, closed: a token that is sent is always checked.',
    method: PUBLIC[0].method,
    path: PUBLIC[0].path,
    headers: { Authorization: 'Bearer {{bad_token}}' },
    data: { endpoints: PUBLIC, tampered: false },
    then: badTokens,
  }),

  tc('X-03', 'An unknown endpoint', { known: 'F-04', path: '/nothing-here', then: async (t) => t.answers(404, 'not_found') }),
  tc('X-03b', 'An unknown endpoint, with a token', { as: 'stranger', path: '/nothing-here', then: async (t) => t.answers(404, 'not_found') }),

  tc('X-04', 'API versions', {
    note: 'GEN-02: an unknown version is refused; 1 and 1.0 mean v1.',
    path: '{{origin}}/api/v2/artists',
    then: async (t) => {
      const origin = RL.baseUrl().replace(/^(https?:\/\/[^/]+).*$/, '$1');
      t.answers(400, 'bad_request');
      await t.send('anon', 'GET', origin + '/api/1/artists');
      t.answers(200);
      await t.send('anon', 'GET', origin + '/api/1.0/artists');
      t.answers(200);
    },
  }),

  tc('X-05', 'A wrong method', { known: 'F-04', method: 'PUT', path: '/artists', then: async (t) => t.answers(405, 'method_not_allowed') }),
  tc('X-05b', 'A wrong method, with a token', { as: 'stranger', method: 'PUT', path: '/artists', then: async (t) => t.answers(405, 'method_not_allowed') }),

  tc('X-06', 'A wrong media type', {
    as: 'stranger',
    method: 'POST',
    path: '/playlists',
    headers: { 'Content-Type': 'text/plain' },
    raw: 'name=x',
    then: async (t) => t.answers(415, 'unsupported_media_type'),
  }),

  tc('X-07', 'An unacceptable response type', { path: '/artists', headers: { Accept: 'application/xml' }, then: async (t) => t.answers(406) }),

  tc('X-08', 'Paging rules on every paged list', {
    note: 'Defaults 20 and 0; limit=100 accepted; 0, 101 and offset=-1 refused.',
    path: '/artists',
    data: PAGED_LISTS,
    helpers: { fill },
    then: async (t) => {
      for (const list of t.input) {
        const path = fill(t, list.path);
        const sep = path.indexOf('?') >= 0 ? '&' : '?';
        let res = await t.send(list.caller, 'GET', path);
        let b = res.json || {};
        t.ok(list.name + ': defaults limit 20, offset 0', res.status === 200 && b.limit === 20 && b.offset === 0, String(res));
        res = await t.send(list.caller, 'GET', path + sep + 'limit=100');
        b = res.json || {};
        t.ok(list.name + ': limit=100 accepted', res.status === 200 && b.limit === 100 && b.offset === 0, String(res));
        for (const q of ['limit=0', 'limit=101', 'offset=-1']) {
          res = await t.send(list.caller, 'GET', path + sep + q);
          t.ok(list.name + ': ' + q + ' → 422 validation_failed', res.status === 422 && res.errorCode === 'validation_failed', String(res));
        }
      }
    },
  }),

  tc('X-08b', 'A limit of the wrong type on every paged list', {
    note: 'API-Design.md (Pagination): ?limit=abc answers 400.',
    known: 'F-03',
    path: '/artists?limit=abc',
    data: PAGED_LISTS,
    helpers: { fill },
    then: async (t) => {
      for (const list of t.input) {
        const path = fill(t, list.path);
        const res = await t.send(list.caller, 'GET', path + (path.indexOf('?') >= 0 ? '&' : '?') + 'limit=abc');
        t.ok(list.name + ': limit=abc → 400 bad_request', res.status === 400 && res.errorCode === 'bad_request', String(res));
      }
    },
  }),

  tc('X-09', 'An expired access token', {
    note: 'Needs the API and the suite to run with the same short APP_JWT_ACCESS_TOKEN_TTL (e.g. 1m).',
    p3: true,
    as: 'fresh',
    given: async (g) => {
      const ttl = RL.setting('access_token_ttl', null);
      if (!ttl) return g.skip('X-09 needs APP_JWT_ACCESS_TOKEN_TTL (e.g. 1m) set for the API and the suite');
      await g.freshUser();
      const m = /^(\d+)\s*([smh]?)$/.exec(ttl);
      const seconds = m ? Number(m[1]) * ({ s: 1, m: 60, h: 3600 }[m[2] || 's']) : 60;
      if (seconds > 300) return g.skip('X-09: APP_JWT_ACCESS_TOKEN_TTL=' + ttl + ' is too long to wait for');
      await RL.sleep((seconds + 5) * 1000);
    },
    path: '/me',
    then: async (t) => t.answers(401, 'invalid_token'),
  }),

  tc('X-10', 'Compression', {
    note: 'GEN-15.',
    p3: true,
    path: '/artists',
    query: { limit: 100 },
    headers: { 'Accept-Encoding': 'gzip' },
    then: async (t) => t.answers(200).header('Content-Encoding', 'gzip'),
  }),

  tc('X-11', "CORS: the UI's origin is allowed", {
    note: 'SEC-02.',
    p3: true,
    method: 'OPTIONS',
    path: '/playlists',
    headers: { Origin: 'http://localhost:5173', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization,content-type,if-match' },
    then: async (t) => t.answers(200).header('Access-Control-Allow-Origin', 'http://localhost:5173').headerContains('Access-Control-Allow-Headers', 'if-match'),
  }),

  tc('X-11b', 'CORS: another origin gets no Access-Control-Allow-Origin, and an error envelope', {
    p3: true,
    known: 'F-05',
    method: 'OPTIONS',
    path: '/playlists',
    headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'POST' },
    then: async (t) => t.noHeader('Access-Control-Allow-Origin'),
  }),

  tc('X-12', 'The error envelope on every kind of error', {
    note: 'Also checked on every response by the runtime (src/runtime/10-http.js › contractViolations).',
    path: '/me',
    then: async (t) => {
      t.answers(401).schema('error');
      await t.send('anon', 'POST', '/auth/login', { json: {} });
      t.answers(422).schema('error');
      await t.send('anon', 'GET', '/artists/' + t.missing);
      t.answers(404).schema('error');
      await t.send('anon', 'GET', '/playlists/abc');
      t.answers(400).schema('error');
      await t.send('stranger', 'PUT', '/artists');
      t.answers(405).schema('error');
    },
  })
);
