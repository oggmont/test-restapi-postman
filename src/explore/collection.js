'use strict';
// Builds "Runlist API — explore (dev)": every endpoint of the API once, grouped by area, for
// trying the API by hand in the Postman app. No test cases and no flows: a small "Start here"
// folder signs you up, logs you in and resolves useful IDs into collection variables, and the
// requests reuse them ({{playlist_id}}, {{track_id}}…). Change any value and send.

const { SCHEMA, stableId, url, event, verify } = require('../builder/postman');
const { ENDPOINTS } = require('../builder/inventory');
const { AREAS } = require('../builder/tags');

const NAME = 'Runlist API — explore (dev)';

// Collection-level scripts: the dev-only guard, and remembering what answers carry.
const GUARD = `// Dev only: requests to any host but the local dev stack are not sent.
const base = pm.variables.get('base_url') || '';
const host = (/^https?:\\/\\/(\\[[^\\]]+\\]|[^/:?#]+)/i.exec(base) || [])[1];
if (['localhost', '127.0.0.1', '[::1]', '::1', 'host.docker.internal'].indexOf(String(host).toLowerCase()) < 0) {
  console.error('Not sent: base_url ' + base + ' is not the local dev stack. This collection never talks to prod.');
  pm.execution.skipRequest();
}`;

const REMEMBER = `// Keeps the playlist version for If-Match: every answer with an ETag updates {{etag}}.
const etag = pm.response.headers.get('ETag');
if (etag) pm.collectionVariables.set('etag', etag);`;

const SAVE_TOKENS = `if (pm.response.code === 200) {
  const body = pm.response.json();
  pm.collectionVariables.set('access_token', body.access_token);
  pm.collectionVariables.set('refresh_token', body.refresh_token);
  console.log('Tokens saved: requests now send Authorization: Bearer {{access_token}}');
}`;

// Example bodies: '@name' becomes an unquoted {{name}} (a number from a variable).
function bodyText(body) {
  return JSON.stringify(body, null, 2).replace(/"@([a-z_]+)"/g, '{{$1}}');
}

function query(q) {
  // [value, false] is listed but disabled: tick it in Postman to send it.
  return Object.entries(q || {}).map(([key, v]) => (Array.isArray(v) ? { key, value: String(v[0]), disabled: !v[1] } : { key, value: String(v) }));
}

function request(e) {
  const x = e.explore || {};
  const path = x.path || e.path;
  const parsed = url(path);
  const q = query(x.query);
  if (q.length) {
    parsed.query = q;
    parsed.raw = `{{base_url}}${path}?` + q.filter((p) => !p.disabled).map((p) => `${p.key}=${p.value}`).join('&');
  }
  const header = [];
  if (x.ifMatch) header.push({ key: 'If-Match', value: '{{etag}}', description: 'The playlist version: GET the playlist first, the collection keeps {{etag}} up to date.' });
  if (x.body) header.push({ key: 'Content-Type', value: 'application/json' });
  const req = {
    method: e.method,
    header,
    url: parsed,
    description: `**${e.title}** · \`${e.method} ${e.path}\` · Auth: ${e.auth}\n\nDesign: API-Design.md · tests: ${e.id} in the tests collection.`,
  };
  if (e.auth === '–') req.auth = { type: 'noauth' };
  if (x.body) req.body = { mode: 'raw', raw: bodyText(x.body), options: { raw: { language: 'json' } } };
  return req;
}

function item(e) {
  const events = [];
  if (e.id === 'T-AUTH-01' || e.id === 'T-AUTH-02') events.push(event('test', SAVE_TOKENS, `explore:${e.id}`));
  if (e.id === 'T-PL-01') {
    events.push(
      event(
        'test',
        `if (pm.response.code === 201) {\n  const body = pm.response.json();\n  pm.collectionVariables.set('playlist_id', body.playlist_id);\n  pm.collectionVariables.set('share_token', body.share_token);\n  console.log('playlist_id = ' + body.playlist_id);\n}`,
        `explore:${e.id}`
      )
    );
  }
  if (e.id === 'T-ADM-01') {
    events.push(event('test', `if (pm.response.code === 201) pm.collectionVariables.set('artist_id', pm.response.json().artist_id);`, `explore:${e.id}`));
  }
  return { id: stableId(`explore:${e.id}`), name: `${e.method} ${(e.explore.path || e.path).replace(/\?.*$/, '')}`, event: events, request: request(e), response: [] };
}

function startHere() {
  const step = (name, method, path, body, test, auth, description) => {
    const req = { method, header: body ? [{ key: 'Content-Type', value: 'application/json' }] : [], url: url(path), description };
    if (auth) req.auth = auth;
    if (body) req.body = { mode: 'raw', raw: JSON.stringify(body, null, 2), options: { raw: { language: 'json' } } };
    return { id: stableId(`explore:start:${name}`), name, event: [event('test', test, `explore:start:${name}`)], request: req, response: [] };
  };
  const noauth = { type: 'noauth' };
  return {
    id: stableId('explore:start'),
    name: '00 Start here',
    description:
      'Run these once (Runner, or one by one): 1 signs up a user of your own (skip it and fill username/password to use an account you have), 2 logs in and saves the tokens, 3–6 look up catalog IDs by slug. Every other request then works as is.',
    item: [
      step(
        '1 Sign up an explorer account',
        'POST',
        '/users',
        { username: '{{new_username}}', display_name: 'Explorer', email: '{{new_username}}@example.com', password: 'Explore-pass-1' },
        `if (pm.response.code === 201) {\n  pm.collectionVariables.set('username', pm.collectionVariables.get('new_username'));\n  pm.collectionVariables.set('password', 'Explore-pass-1');\n  console.log('Signed up ' + pm.collectionVariables.get('username') + ' (password Explore-pass-1). DELETE /me removes it.');\n}`,
        noauth,
        'Signs up explorer_<random> with the password Explore-pass-1 and stores both in {{username}} / {{password}}. Delete it when you are done: account › DELETE /me.'
      ),
      step('2 Log in', 'POST', '/auth/login', { username: '{{username}}', password: '{{password}}' }, SAVE_TOKENS, noauth, 'Saves {{access_token}} and {{refresh_token}}. Tokens last 15 minutes: send this again when you get 401.'),
      step(
        '3 Find Abbey Road',
        'GET',
        '/artists/{{artist_slug}}/albums/{{album_slug}}',
        null,
        `const a = pm.response.json();\npm.collectionVariables.set('album_id', a.album_id);\npm.collectionVariables.set('label_slug', a.label.slug);`,
        noauth,
        'Saves {{album_id}} and {{label_slug}}.'
      ),
      step(
        '4 Its tracks',
        'GET',
        '/albums/{{album_id}}/tracks',
        null,
        `const items = pm.response.json().items;\npm.collectionVariables.set('track_id', items[0].track_id);\npm.collectionVariables.set('song_id', items[1].song_id);`,
        noauth,
        'Saves {{track_id}} (Come Together) and {{song_id}} (Something).'
      ),
      step(
        "5 The band's members",
        'GET',
        '/artists/{{artist_slug}}/members',
        null,
        `const george = pm.response.json().items.find((m) => m.name === 'George Harrison');\nif (george) pm.collectionVariables.set('person_id', george.person_id);`,
        noauth,
        'Saves {{person_id}} (George Harrison).'
      ),
      step(
        '6 The genre tree',
        'GET',
        '/genres',
        null,
        `const find = (nodes) => { for (const n of nodes || []) { if (n.name === 'Rock') return n.genre_id; const f = find(n.children); if (f) return f; } };\npm.collectionVariables.set('genre_id', find(pm.response.json()));`,
        noauth,
        'Saves {{genre_id}} (Rock).'
      ),
    ],
  };
}

function buildExploreCollection() {
  const folders = AREAS.filter((a) => a !== 'cross').map((area) => ({
    id: stableId(`explore:area:${area}`),
    name: area,
    description: area === 'admin' ? 'Needs an account with role curator (catalog) or admin (users). The rows you create stay until the dev database is reset.' : undefined,
    item: ENDPOINTS.filter((e) => e.area === area).map(item),
  }));
  const vars = {
    base_url: 'http://localhost:8081/api/v1',
    username: '',
    password: '',
    new_username: '',
    access_token: '',
    refresh_token: '',
    etag: '',
    playlist_id: '',
    share_token: '',
    position: '1',
    track_id: '',
    album_id: '',
    song_id: '',
    person_id: '',
    genre_id: '',
    artist_id: '',
    artist_slug: 'the-beatles',
    album_slug: 'abbey-road',
    label_slug: 'apple',
    other_username: 'oscargm',
    reference_name: 'countries',
  };
  const json = {
    info: {
      _postman_id: stableId('collection:runlist-api-explore'),
      name: NAME,
      description: [
        'Every endpoint of the Runlist REST API (74), to try by hand. No tests: change a value and send.',
        '',
        '1. Import this collection and environment/runlist-dev.postman_environment.json; select the environment.',
        '2. Run the folder **00 Start here** once: it signs up an account of yours, logs in, and looks up IDs.',
        '3. Send anything. Requests use {{access_token}} (collection auth); public ones send no token.',
        '',
        'Track-list writes need If-Match: every answer with an ETag updates {{etag}}, so GET the playlist first.',
        '**Dev only**: requests to a host other than localhost are not sent.',
        '',
        'Generated by `npm run build` from src/explore/ and src/builder/inventory.js.',
      ].join('\n'),
      schema: SCHEMA,
    },
    auth: { type: 'bearer', bearer: [{ key: 'token', value: '{{access_token}}', type: 'string' }] },
    event: [
      event('prerequest', `${GUARD}\nif (!pm.collectionVariables.get('new_username')) pm.collectionVariables.set('new_username', 'explorer_' + Date.now().toString(36));`, 'explore:collection'),
      event('test', REMEMBER, 'explore:collection'),
    ],
    variable: Object.entries(vars).map(([key, value]) => ({ key, value, type: 'string' })),
    item: [startHere(), ...folders],
  };
  return verify(json);
}

module.exports = { buildExploreCollection, NAME };
