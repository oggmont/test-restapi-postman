'use strict';
// Builds "Runlist API tests (dev)": Setup, one folder per area, one per endpoint, one request per
// design case, Teardown. Each case request is the request under test; its pre-request script
// arranges (RL.arrange) and its test script asserts and cleans up (RL.verify).

const { SCHEMA, stableId, bodyText, url, event, verify } = require('./postman');
const { runtimeScript, RL_PRELUDE } = require('./loader');

const DESIGN_URL = 'https://github.com/oggmont/design-system-runlist/blob/main/API-Test-Design.md';
const NAME = 'Runlist API tests (dev)';

function caseRequest(c) {
  const ep = c.endpoint;
  const method = (c.method || ep.method).toUpperCase();
  const pathTemplate = c.path || ep.path;
  if (/\{[a-z_]+\}/.test(pathTemplate.replace(/\{\{[^}]+\}\}/g, ''))) {
    throw new Error(`${c.id}: path ${pathTemplate} has a design placeholder; give the case a path with {{variables}}`);
  }
  const headers = [];
  const given = c.headers || {};
  const has = (name) => Object.keys(given).some((k) => k.toLowerCase() === name.toLowerCase());
  if (c.as && c.as !== 'anon' && !has('Authorization')) headers.push({ key: 'Authorization', value: 'Bearer {{token}}' });
  const hasBody = c.json !== undefined || c.raw !== undefined;
  if (hasBody && !has('Content-Type')) headers.push({ key: 'Content-Type', value: 'application/json' });
  for (const [key, value] of Object.entries(given)) {
    if (value !== undefined && value !== null) headers.push({ key, value: String(value) });
  }
  const request = { method, header: headers, url: url(pathTemplate, c.query) };
  if (hasBody) {
    request.body = {
      mode: 'raw',
      raw: c.raw !== undefined ? c.raw : bodyText(c.json),
      options: { raw: { language: c.raw !== undefined ? 'text' : 'json' } },
    };
  }
  return { request, method, pathTemplate };
}

function caseItem(c) {
  const { request, method, pathTemplate } = caseRequest(c);
  const meta = { id: c.id, title: c.title, method, path: pathTemplate, as: c.as };
  if (c.known) meta.known = c.known;
  if (c.skip) meta.skip = c.skip;
  if (c.needsAdmin) meta.admin = true;
  if (c.data !== undefined) meta.data = c.data;
  const metaText = JSON.stringify(meta);
  const helpers = Object.entries(c.helpers || {})
    .map(([name, fn]) => `const ${name} = ${fn.toString()};\n`)
    .join('');
  const pre = `${RL_PRELUDE}\n${helpers}RL.arrange(${metaText}, ${c.given ? c.given.toString() : 'null'});`;
  const test = `${RL_PRELUDE}\n${helpers}RL.verify(${metaText}, ${c.then ? c.then.toString() : 'null'});`;
  const description = [
    `**${c.id}** ${c.title}`,
    '',
    `\`${c.endpoint.method} ${c.endpoint.path}\` · as **${c.as}**${c.known ? ` · known API difference **${c.known}** (docs/FINDINGS.md)` : ''}${c.skip ? ` · skipped: ${c.skip}` : ''}`,
    c.note ? `\n${c.note}` : '',
    '',
    `Tags: ${c.allTags.join(', ')}`,
  ].join('\n');
  request.description = description;
  return {
    id: stableId(`case:${c.id}`),
    name: `${c.id} ${c.title}`,
    event: [event('prerequest', pre, c.id), event('test', test, c.id)],
    request,
    response: [],
  };
}

function endpointFolder(ep, cases) {
  const description = [
    `**${ep.id}** \`${ep.method} ${ep.path}\`${ep.auth ? ` · Auth: ${ep.auth}` : ''}${ep.covers ? ` · Covers: ${ep.covers}` : ''}`,
    ep.notes ? `\n${ep.notes}` : '',
    '',
    `Design: ${DESIGN_URL}`,
    `Source: ${ep.file}`,
  ].join('\n');
  return {
    id: stableId(`endpoint:${ep.id}`),
    name: ep.id === 'X' ? `X ${ep.title}` : `${ep.id} ${ep.method} ${ep.path.replace(/\?.*$/, '')}`,
    description,
    item: cases.map(caseItem),
  };
}

const HEALTH = { method: 'GET', header: [], url: url('/reference/playlist-roles') };

function setupFolder() {
  return {
    id: stableId('folder:setup'),
    name: '00 Setup',
    description:
      'Creates the run data (API-Test-Design.md §4.5): four users t{run}.owner|editor|viewer|stranger, three playlists, the catalog lookups. Refuses anything but the local dev stack. In the Postman app you may skip it: the first case creates the run data when there is none.',
    item: [
      {
        id: stableId('item:setup'),
        name: 'Create the run data',
        event: [event('prerequest', `${RL_PRELUDE}\nRL.setup();`, 'setup'), event('test', `${RL_PRELUDE}\nRL.setupDone();`, 'setup')],
        request: Object.assign({ description: 'Pre-request: deletes the previous run users (if any) and creates the run data.' }, HEALTH),
        response: [],
      },
    ],
  };
}

function teardownFolder() {
  return {
    id: stableId('folder:teardown'),
    name: 'zz Teardown',
    description: 'Deletes every user the run created (DELETE /me cascades to their playlists, library and follows). In the Postman app, run it when you are done.',
    item: [
      {
        id: stableId('item:teardown'),
        name: 'Delete the run data',
        event: [event('prerequest', `${RL_PRELUDE}\nRL.Case.resetLocals();\nRL.guard();`, 'teardown'), event('test', `${RL_PRELUDE}\nRL.teardown();`, 'teardown')],
        request: Object.assign({ description: 'Test script: DELETE /me for every run user.' }, HEALTH),
        response: [],
      },
    ],
  };
}

/**
 * The tests collection. `select(case) → boolean` keeps a subset (tag selection); `name` overrides
 * the collection name (shards). Areas without a selected case are dropped.
 */
function buildTestsCollection(endpoints, { select = () => true, name = NAME } = {}) {
  const areas = [];
  for (const ep of endpoints) {
    const cases = ep.cases.filter(select);
    if (!cases.length) continue;
    let area = areas.find((a) => a.key === ep.area);
    if (!area) {
      area = { key: ep.area, folder: { id: stableId(`area:${ep.area}`), name: ep.area, item: [] } };
      areas.push(area);
    }
    area.folder.item.push(endpointFolder(ep, cases));
  }
  const runtime = runtimeScript();
  const json = {
    info: {
      _postman_id: stableId('collection:runlist-api-tests'),
      name,
      description: [
        'The Runlist REST API test suite, built from design-system-runlist/API-Test-Design.md: one request per design case, named by its ID.',
        '',
        '**Dev only.** Every script refuses a base_url that is not localhost, 127.0.0.1, ::1 or host.docker.internal.',
        '',
        'Generated from src/ by `npm run build`: edit the source, not this file (see docs/WRITING-TESTS.md).',
        'Run it with `make test` (Newman, tags, parallel, reports) or the Postman app (import with environment/runlist-dev.postman_environment.json).',
      ].join('\n'),
      schema: SCHEMA,
    },
    event: [event('prerequest', runtime, 'collection'), event('test', runtime, 'collection')],
    variable: [
      { key: 'base_url', value: 'http://localhost:8081/api/v1', type: 'string' },
      { key: 'known_issues', value: 'xfail', type: 'string' },
    ],
    item: [setupFolder(), ...areas.map((a) => a.folder), teardownFolder()],
  };
  return verify(json);
}

module.exports = { buildTestsCollection, NAME };
