'use strict';
// The Node side: tags and selection, the DSL's checks, the case files, the collections, settings.

const test = require('node:test');
const assert = require('node:assert');
const { caseTags, matches, selected } = require('../src/builder/tags');
const { endpoint, tc, n } = require('../src/builder/dsl');
const { bodyText, url, stableId } = require('../src/builder/postman');
const { loadEndpoints } = require('../src/builder/loader');
const { buildTestsCollection } = require('../src/builder/tests-collection');
const { buildExploreCollection } = require('../src/explore/collection');
const { ENDPOINTS, PROTECTED, PUBLIC, PAGED_LISTS } = require('../src/builder/inventory');
const { statusOf } = require('../src/reporting/collector');
const settings = require('../src/settings');

test('tags from the case ID (§7)', () => {
  assert.deepStrictEqual(caseTags('T-PL-01-H1', 'playlists'), ['playlists', 'T-PL-01', 'happy', 'p1']);
  assert.ok(caseTags('T-PL-01-H2', 'playlists').includes('p2'));
  assert.ok(caseTags('T-PL-01-L1', 'playlists').includes('p3'));
  assert.ok(caseTags('T-PL-02-N2b', 'playlists').includes('notfound'));
  assert.ok(caseTags('T-AUTH-01-H4', 'auth', [], true).includes('p3'));
  assert.deepStrictEqual(caseTags('X-08b', 'cross'), ['cross', 'p2']);
  assert.throws(() => caseTags('PL-01', 'playlists'));
});

test('Robot-style tag patterns', () => {
  const tags = ['playlists', 'T-PL-01', 'happy', 'p1'];
  assert.ok(matches(tags, 'p1'));
  assert.ok(matches(tags, 'p1ORp2'));
  assert.ok(matches(tags, 'playlistsANDhappy'));
  assert.ok(!matches(tags, 'playlistsANDinvalid'));
  assert.ok(!matches(tags, 'playlistsNOThappy'));
  assert.ok(matches(tags, 'T-PL-*'));
  assert.ok(selected(tags, [], ['admin']));
  assert.ok(!selected([...tags, 'admin'], [], ['admin']));
  assert.ok(!selected(tags, ['catalog'], []));
});

test('the DSL refuses mistakes', () => {
  assert.throws(() => tc('Z1', 'bad id'), /category/);
  assert.throws(() => tc('H1', 'typo', { thn: async () => {} }), /unknown case option/);
  assert.throws(() => tc('H1', 'both', { json: {}, raw: '' }), /json or raw/);
  assert.throws(() => endpoint({ id: 'T-X-01', method: 'GET', path: '/x', title: 'x' }, tc('H1', 'a'), tc('H1', 'b')), /duplicate/);
});

test('bodies and URLs', () => {
  assert.strictEqual(bodyText({ ids: [n('t1'), 2], name: 'x {{run}}' }), '{\n  "ids": [\n    {{t1}},\n    2\n  ],\n  "name": "x {{run}}"\n}');
  const u = url('/tracks', { q: 'come together', ids: '{{t1}},{{t2}}' });
  assert.strictEqual(u.raw, '{{base_url}}/tracks?q=come%20together&ids={{t1}}%2C{{t2}}');
  assert.strictEqual(url('{{origin}}/api/v2/artists').raw, '{{origin}}/api/v2/artists');
  assert.strictEqual(stableId('a'), stableId('a'));
  assert.notStrictEqual(stableId('a'), stableId('b'));
});

test('the inventory matches §8', () => {
  assert.strictEqual(ENDPOINTS.length, 74);
  assert.strictEqual(PROTECTED.length + PUBLIC.length, 74);
  assert.strictEqual(PAGED_LISTS.length, 15);
  assert.strictEqual(new Set(ENDPOINTS.map((e) => e.id)).size, 74);
});

test('every case file loads; every case asserts something or says why it is skipped', () => {
  const endpoints = loadEndpoints();
  const cases = endpoints.flatMap((e) => e.cases);
  assert.ok(cases.length >= 536, `${cases.length} cases`);
  for (const c of cases) assert.ok(c.then || c.skip, `${c.id} has neither then nor skip`);
  const designed = new Set(endpoints.map((e) => e.id).filter((id) => id !== 'X'));
  assert.strictEqual(designed.size, 74, 'one endpoint spec per §8 endpoint');
});

test('the collections build, load in the Postman SDK, and are deterministic', () => {
  const endpoints = loadEndpoints();
  const a = JSON.stringify(buildTestsCollection(endpoints));
  const b = JSON.stringify(buildTestsCollection(endpoints));
  assert.strictEqual(a, b);
  const explore = buildExploreCollection();
  const requests = (function count(items) {
    return items.reduce((s, it) => s + (it.item ? count(it.item) : 1), 0);
  })(explore.item);
  assert.strictEqual(requests, 74 + 6, '74 endpoints + 6 start-here requests');
  const subset = buildTestsCollection(endpoints, { select: (c) => c.id === 'T-PL-01-H1' });
  assert.deepStrictEqual(
    subset.item.map((i) => i.name),
    ['00 Setup', 'playlists', 'zz Teardown']
  );
});

test('settings refuse anything but the dev stack', () => {
  assert.doesNotThrow(() => settings.load({ BASE_URL: 'http://localhost:8081/api/v1' }, '/nonexistent'));
  assert.throws(() => settings.load({ BASE_URL: 'https://runlist.example.com/api/v1' }, '/nonexistent'), settings.NotDevError);
  assert.throws(() => settings.load({ BASE_URL: 'http://localhost.example.com' }, '/nonexistent'), settings.NotDevError);
  const s = settings.load({ BASE_URL: 'http://127.0.0.1:8081/api/v1/', APP_ADMIN_PASSWORD: 'secret' }, '/nonexistent');
  assert.strictEqual(s.baseUrl, 'http://127.0.0.1:8081/api/v1');
  assert.ok(!JSON.stringify(s).includes('secret'), 'the admin password is never serialized');
});

test('result statuses', () => {
  const r = (assertions, extra = {}) => statusOf({ assertions, scriptErrors: [], ...extra });
  assert.strictEqual(r([{ name: 'a' }]), 'passed');
  assert.strictEqual(r([{ name: 'a', error: { message: 'x' } }]), 'failed');
  assert.strictEqual(r([{ name: 'T-X setup failed (broken test…)', error: { message: 'x' } }]), 'broken');
  assert.strictEqual(r([{ name: 'Known API difference F-01 …', skipped: true }]), 'known');
  assert.strictEqual(r([{ name: 'skipped on purpose', skipped: true }]), 'skipped');
  assert.strictEqual(r([]), 'broken');
});
