'use strict';
// The runtime (src/runtime/) inside the real Postman sandbox, with no API: one request whose
// pre-request script runs the checks below as pm.tests and then skips the request (never sent).

const test = require('node:test');
const assert = require('node:assert');
const newman = require('newman');
const { runtimeScript, RL_PRELUDE } = require('../src/builder/loader');

const CHECKS = `
const ok = (name, cond, detail) => pm.test(name, () => { if (!cond) throw new Error(detail || name); });
const res = (status, headers, body) => new RL.Response('GET', 'http://localhost:8081/api/v1/x', status, headers, body === undefined ? '' : JSON.stringify(body));
const json = { 'content-type': 'application/json' };

// dev-only guard
ok('localhost is dev', RL.isDev('http://localhost:8081/api/v1'));
ok('127.0.0.1 and [::1] are dev', RL.isDev('http://127.0.0.1:8081') && RL.isDev('http://[::1]:8081/api'));
ok('host.docker.internal is dev (act)', RL.isDev('http://host.docker.internal:8081'));
ok('a Cloud Run URL is not dev', !RL.isDev('https://runlist-api-abc.a.run.app/api/v1'));
ok('localhost as a subdomain is not dev', !RL.isDev('http://localhost.evil.example/api'));
let refused = false;
try { RL.assertDev('https://example.com'); } catch (e) { refused = e instanceof RL.NotDevError; }
ok('assertDev refuses another host', refused);

// paths and equality
const body = { items: [{ id: 1, track: { name: 'a' } }, { id: 2, track: { name: 'b' } }], error: { code: 'x' } };
ok('get a.b', RL.get(body, 'error.code') === 'x');
ok('get [*]', JSON.stringify(RL.get(body, 'items[*].track.name')) === '["a","b"]');
ok('get [-1]', RL.get(body, 'items[-1].id') === 2);
ok('get missing', RL.get(body, 'nope.deeper') === undefined);
ok('has', RL.has(body, 'error.code') && !RL.has(body, 'error.details'));
ok('eq compares IDs as text', RL.eq(42, '42') && RL.eq([1, 2], ['1', '2']) && !RL.eq(1, 2));
ok('collate ignores accents and case', RL.collate('Ébano') > RL.collate('beta') && RL.collate('Á') === 'a');

// JWT decoding
const b64 = (o) => btoa(JSON.stringify(o)).replace(/=+$/, '').replace(/\\+/g, '-').replace(/\\//g, '_');
const jwt = RL.decodeJwt(b64({ alg: 'HS256' }) + '.' + b64({ sub: '1', preferred_username: 'ana' }) + '.sig');
ok('decodeJwt', jwt.header.alg === 'HS256' && jwt.payload.preferred_username === 'ana');

// the contract (§6)
ok('a good answer follows the contract', RL.contractViolations(res(200, json, { created_at: '2026-01-01T00:00:00Z', duration: '3:45' })).length === 0);
ok('a secret field is flagged', RL.contractViolations(res(200, json, { user: { password_hash: 'x' } })).some((v) => v.indexOf('secret') >= 0));
ok('a bad timestamp is flagged', RL.contractViolations(res(200, json, { added_at: '2026-01-01 00:00' })).length === 1);
ok('a bad duration is flagged', RL.contractViolations(res(200, json, { duration: '3m45s' })).length === 1);
ok('a weak ETag is flagged', RL.contractViolations(res(200, Object.assign({ etag: 'W/"3"' }, json), {})).length === 1);
ok('an error without the envelope is flagged', RL.contractViolations(res(404, json, { message: 'nope' })).length > 0);
ok('the envelope passes', RL.contractViolations(res(404, json, { error: { code: 'not_found', message: 'Nope' } })).length === 0);
ok('a 204 with a body is flagged', RL.contractViolations(res(204, {}, { a: 1 })).length === 1);
ok('a plain-text error is flagged', RL.contractViolations(new RL.Response('GET', 'u', 403, { 'content-type': 'text/plain' }, 'Invalid CORS request')).length === 1);

// JSON Schemas (draft 2020-12 files, validated by the sandbox's Ajv)
ok('every schema compiles', RL.schemaNames().length >= 40 && RL.schemaNames().every((n) => Array.isArray(RL.schemaErrors(n, {}))));
ok('error schema accepts the envelope', RL.schemaErrors('error', { error: { code: 'not_found', message: 'x' } }).length === 0);
ok('error schema refuses a bad code', RL.schemaErrors('error', { error: { code: 'Not Found', message: 'x' } }).length > 0);
ok('cross-file refs resolve (share-token → common.json uuid)', RL.schemaErrors('share-token', { share_token: 'abc' }).length > 0);

// the case's assertion collector
const c = new RL.Case({ id: 'T-SELF-01-H1' }, { users: {}, playlists: {}, run: 'abc123', catalog: {} });
c.res = res(422, json, { error: { code: 'validation_failed', message: 'x', details: [{ field: 'track_ids[0]', message: 'x' }] } });
c.answers(422, 'validation_failed').field('track_ids').answers(400);
ok('collector records passes and failures', c.checks.length === 3 && c.failures().length === 1 && /expected 400/.test(c.failures()[0].error.message));
c.res = res(200, json, { items: [{ n: 'alpha' }, { n: 'Beta' }, { n: 'Ébano' }] });
c.checks = [];
c.ordered('items[*].n', 'ascending', { collate: true }).before('items[*].n', 'alpha', 'Ébano').count('items', 3);
ok('ordering checks', c.failures().length === 0, JSON.stringify(c.failures().map((f) => f.error.message)));

pm.execution.skipRequest();
`;

test('the runtime, in the Postman sandbox', async (t) => {
  const collection = {
    info: { name: 'runtime selftest', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
    event: [{ listen: 'prerequest', script: { exec: runtimeScript().split('\n') } }],
    item: [
      {
        name: 'checks',
        request: { method: 'GET', url: 'http://localhost:1/never-sent' },
        event: [{ listen: 'prerequest', script: { exec: `${RL_PRELUDE}\n${CHECKS}`.split('\n') } }],
      },
    ],
  };
  const assertions = [];
  const errors = [];
  await new Promise((resolve, reject) => {
    const emitter = newman.run({ collection, reporters: [] }, (err) => (err ? reject(err) : resolve()));
    emitter.on('assertion', (err, a) => assertions.push({ name: a.assertion, error: err }));
    emitter.on('exception', (err, a) => errors.push(a.error));
    emitter.on('script', (err) => err && errors.push(err));
  });
  assert.deepStrictEqual(errors.map((e) => e.message), [], 'the scripts ran without errors');
  assert.ok(assertions.length >= 25, `ran ${assertions.length} checks`);
  for (const a of assertions) {
    await t.test(a.name, () => assert.ifError(a.error));
  }
});
