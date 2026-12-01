'use strict';
const { endpoint, tc, n } = require('../../builder/dsl');

// §9.5: every write needs If-Match and the owner or editor role. Each case writes to its own
// pl_fresh ({{pl}}: owner's; editor as editor, viewer as viewer) with its current ETag ({{etag}}).
const shared = async (g) => {
  const pl = await g.sharedPlaylist();
  g.set('pl', pl.id);
  g.set('etag', await g.etag(pl.id));
};
const shared5 = async (g) => {
  const c = g.cat;
  const pl = await g.sharedPlaylist({ tracks: [c.t1, c.t2, c.t3, c.t4, c.t5] });
  g.set('pl', pl.id);
  g.set('etag', await g.etag(pl.id));
};
const sharedTwice = async (g) => {
  const c = g.cat;
  const pl = await g.sharedPlaylist({ tracks: [c.t1, c.t2, c.t1, c.t3] });
  g.set('pl', pl.id);
  g.set('etag', await g.etag(pl.id));
};
const ifMatch = { 'If-Match': '{{etag}}' };
const stale = { 'If-Match': '{{stale}}' };
const add = { track_ids: [n('t4')] };
const move = { from: 5, to: 2 };

const addTracks = endpoint(
  { id: 'T-PLT-03', method: 'POST', path: '/playlists/{id}/tracks', title: 'Add tracks', auth: 'owner, editor', covers: 'PLT-02, PLT-05 to PLT-08, G-03' },

  tc('H1', 'Append', {
    as: 'owner',
    given: shared,
    path: '/playlists/{{pl}}/tracks',
    headers: ifMatch,
    json: add,
    then: async (t) => {
      t.answers(201).schema('tracks-added').etagDiffers(t.v.etag);
      t.is('added[0].position', 4).is('added[0].track_id', t.cat.t4).is('added[0].added_by', t.name('owner')).has('version');
      await t.holds(t.v.pl, [t.cat.t1, t.cat.t2, t.cat.t3, t.cat.t4]);
    },
  }),

  tc('H2', 'Insert at a position', {
    as: 'owner',
    given: shared,
    path: '/playlists/{{pl}}/tracks',
    headers: ifMatch,
    json: { track_ids: [n('t4'), n('t5')], position: 2 },
    then: async (t) => {
      t.answers(201);
      await t.holds(t.v.pl, [t.cat.t1, t.cat.t4, t.cat.t5, t.cat.t2, t.cat.t3]);
    },
  }),

  tc('H3', 'An editor adds', {
    as: 'editor',
    given: shared,
    path: '/playlists/{{pl}}/tracks',
    headers: ifMatch,
    json: add,
    then: async (t) => t.answers(201).is('added[0].added_by', t.name('editor')),
  }),

  tc('H4', 'The same track twice', {
    note: 'PLT-01: a playlist can hold a track more than once.',
    as: 'owner',
    given: shared,
    path: '/playlists/{{pl}}/tracks',
    headers: ifMatch,
    json: { track_ids: [n('t1')] },
    then: async (t) => {
      t.answers(201);
      await t.holds(t.v.pl, [t.cat.t1, t.cat.t2, t.cat.t3, t.cat.t1]);
    },
  }),

  tc('P2', 'No If-Match', { as: 'owner', given: shared, path: '/playlists/{{pl}}/tracks', json: add, then: async (t) => t.answers(428, 'precondition_required') }),

  tc('P1', 'A stale version adds nothing', {
    as: 'owner',
    given: shared,
    path: '/playlists/{{pl}}/tracks',
    headers: stale,
    json: add,
    then: async (t) => {
      t.answers(412, 'precondition_failed');
      await t.holds(t.v.pl, [t.cat.t1, t.cat.t2, t.cat.t3]);
    },
  }),

  tc('P3', 'A weak tag', { as: 'owner', given: shared, path: '/playlists/{{pl}}/tracks', headers: { 'If-Match': 'W/{{etag}}' }, json: add, then: async (t) => t.answers(412) }),
  tc('F1', "A viewer can't add", { as: 'viewer', given: shared, path: '/playlists/{{pl}}/tracks', headers: ifMatch, json: add, then: async (t) => t.answers(403, 'forbidden') }),

  tc('F1b', "A stranger can't add to a public playlist", {
    as: 'stranger',
    given: async (g) => {
      const pl = await g.sharedPlaylist();
      g.set('pl', pl.id);
      await g.favorite('owner', pl.id);
      g.set('etag', await g.etag(pl.id));
    },
    path: '/playlists/{{pl}}/tracks',
    headers: ifMatch,
    json: add,
    then: async (t) => t.answers(403, 'forbidden'),
  }),

  tc('N2', 'A stranger, private playlist', { as: 'stranger', given: shared, path: '/playlists/{{pl}}/tracks', headers: ifMatch, json: add, then: async (t) => t.answers(404) }),
  tc('N1', 'An unknown playlist', { as: 'owner', path: '/playlists/{{missing_id}}/tracks', headers: stale, json: add, then: async (t) => t.answers(404, 'not_found') }),

  tc('I1', 'An unknown track', {
    as: 'owner',
    given: shared,
    path: '/playlists/{{pl}}/tracks',
    headers: ifMatch,
    json: { track_ids: [n('missing_id')] },
    then: async (t) => t.answers(422, 'unknown_track'),
  }),

  tc('I2', 'A position past the end', {
    as: 'owner',
    given: shared,
    path: '/playlists/{{pl}}/tracks',
    headers: ifMatch,
    json: { track_ids: [n('t4')], position: 5 },
    then: async (t) => t.answers(422, 'invalid_position'),
  }),

  tc('I3', "Values that aren't positive", {
    as: 'owner',
    given: shared,
    path: '/playlists/{{pl}}/tracks',
    headers: ifMatch,
    json: { track_ids: [0] },
    then: async (t) => {
      t.answers(422);
      await t.send('owner', 'POST', '/playlists/' + t.v.pl + '/tracks', { json: { track_ids: [t.cat.t4], position: 0 }, headers: { 'If-Match': t.v.etag } });
      t.answers(422);
    },
  }),

  tc('I4', 'track_ids of the wrong type', { as: 'owner', given: shared, path: '/playlists/{{pl}}/tracks', headers: ifMatch, json: { track_ids: 'abc' }, then: async (t) => t.answers(400, 'bad_request') }),
  tc('I5', 'Malformed JSON', { as: 'owner', given: shared, path: '/playlists/{{pl}}/tracks', headers: ifMatch, raw: '{"track_ids": ', then: async (t) => t.answers(400, 'bad_request') }),

  tc('L1', 'The playlist would pass 20 tracks', {
    as: 'owner',
    given: async (g) => {
      const pl = await g.sharedPlaylist({ tracks: g.cat.t_many.slice(0, 20) });
      g.set('pl', pl.id);
      const res = await g.expect('owner', 'GET', '/playlists/' + pl.id + '/tracks', {}, 200);
      g.set('version', res.json.version);
      g.set('etag', res.header('ETag') || (await g.etag(pl.id)));
    },
    path: '/playlists/{{pl}}/tracks',
    headers: ifMatch,
    json: { track_ids: [n('t1')] },
    then: async (t) => {
      t.answers(422, 'playlist_full').is('error.details[0].field', 'track_ids');
      await t.send('owner', 'GET', '/playlists/' + t.v.pl + '/tracks');
      t.is('version', t.v.version);
    },
  }),

  tc('L2', 'Partly fits: nothing is added', {
    as: 'owner',
    given: async (g) => {
      const pl = await g.sharedPlaylist({ tracks: g.cat.t_many.slice(0, 18) });
      g.set('pl', pl.id);
      g.set('etag', await g.etag(pl.id));
    },
    path: '/playlists/{{pl}}/tracks',
    headers: ifMatch,
    json: { track_ids: [n('t1'), n('t2'), n('t3')] },
    then: async (t) => {
      t.answers(422, 'playlist_full');
      await t.send('owner', 'GET', '/playlists/' + t.v.pl + '/tracks');
      t.is('total', 18);
    },
  }),

  tc('L3', 'More than 20 in one request', {
    as: 'owner',
    given: async (g) => {
      const pl = await g.sharedPlaylist({ tracks: [] });
      g.set('pl', pl.id);
      g.set('etag', await g.etag(pl.id));
    },
    path: '/playlists/{{pl}}/tracks',
    headers: ifMatch,
    json: { track_ids: n('t_many') },
    then: async (t) => t.answers(422),
  }),

  tc('E1', 'Empty object', { as: 'owner', given: shared, path: '/playlists/{{pl}}/tracks', headers: ifMatch, json: {}, then: async (t) => t.answers(422).field('track_ids') }),
  tc('E2', 'An empty list', { as: 'owner', given: shared, path: '/playlists/{{pl}}/tracks', headers: ifMatch, json: { track_ids: [] }, then: async (t) => t.answers(422).field('track_ids') }),
  tc('E3', 'No body', { as: 'owner', given: shared, path: '/playlists/{{pl}}/tracks', headers: ifMatch, then: async (t) => t.answers(400, 'bad_request') }),
  tc('U1', 'No token', { path: '/playlists/{{pl_public}}/tracks', headers: stale, json: add, then: async (t) => t.answers(401, 'unauthorized') })
);

const moveTrack = endpoint(
  {
    id: 'T-PLT-04',
    method: 'POST',
    path: '/playlists/{id}/tracks/move',
    title: 'Reorder',
    auth: 'owner, editor',
    covers: 'PLT-09, PLT-12, PLT-14',
    notes: 'Each case moves entries of its own pl_fresh holding t1 … t5.',
  },

  tc('H1', 'Move up', {
    as: 'owner',
    given: shared5,
    path: '/playlists/{{pl}}/tracks/move',
    headers: ifMatch,
    json: move,
    then: async (t) => {
      const c = t.cat;
      t.answers(200).schema('track-moved').etagDiffers(t.v.etag);
      await t.holds(t.v.pl, [c.t1, c.t5, c.t2, c.t3, c.t4]);
    },
  }),

  tc('H2', 'Move down', {
    as: 'owner',
    given: shared5,
    path: '/playlists/{{pl}}/tracks/move',
    headers: ifMatch,
    json: { from: 1, to: 3 },
    then: async (t) => {
      const c = t.cat;
      t.answers(200);
      await t.holds(t.v.pl, [c.t2, c.t3, c.t1, c.t4, c.t5]);
    },
  }),

  tc('H3', 'An editor moves', { as: 'editor', given: shared5, path: '/playlists/{{pl}}/tracks/move', headers: ifMatch, json: { from: 1, to: 2 }, then: async (t) => t.answers(200) }),

  tc('H4', 'The same position', {
    as: 'owner',
    given: shared5,
    path: '/playlists/{{pl}}/tracks/move',
    headers: ifMatch,
    json: { from: 2, to: 2 },
    then: async (t) => {
      const c = t.cat;
      t.answers(200);
      await t.holds(t.v.pl, [c.t1, c.t2, c.t3, c.t4, c.t5]);
    },
  }),

  tc('P2', 'No If-Match', { as: 'owner', given: shared5, path: '/playlists/{{pl}}/tracks/move', json: move, then: async (t) => t.answers(428, 'precondition_required') }),
  tc('P1', 'A stale version', { as: 'owner', given: shared5, path: '/playlists/{{pl}}/tracks/move', headers: stale, json: move, then: async (t) => t.answers(412, 'precondition_failed') }),
  tc('F1', "A viewer can't move", { as: 'viewer', given: shared5, path: '/playlists/{{pl}}/tracks/move', headers: ifMatch, json: move, then: async (t) => t.answers(403, 'forbidden') }),
  tc('N2', 'A stranger, private playlist', { as: 'stranger', given: shared5, path: '/playlists/{{pl}}/tracks/move', headers: ifMatch, json: move, then: async (t) => t.answers(404) }),
  tc('N1', 'An unknown playlist', { as: 'owner', path: '/playlists/{{missing_id}}/tracks/move', headers: stale, json: move, then: async (t) => t.answers(404) }),

  tc('I1', 'No entry at from', {
    as: 'owner',
    given: shared5,
    path: '/playlists/{{pl}}/tracks/move',
    headers: ifMatch,
    json: { from: 9, to: 1 },
    then: async (t) => t.answers(422, 'invalid_position').field('from'),
  }),

  tc('I2', 'to out of range', {
    as: 'owner',
    given: shared5,
    path: '/playlists/{{pl}}/tracks/move',
    headers: ifMatch,
    json: { from: 1, to: 9 },
    then: async (t) => t.answers(422, 'invalid_position').field('to'),
  }),

  tc('I3', "A position that isn't positive", { as: 'owner', given: shared5, path: '/playlists/{{pl}}/tracks/move', headers: ifMatch, json: { from: 0, to: 1 }, then: async (t) => t.answers(422) }),

  tc('I4', 'The wrong type, malformed JSON', {
    as: 'owner',
    given: shared5,
    path: '/playlists/{{pl}}/tracks/move',
    headers: ifMatch,
    json: { from: 'x', to: 1 },
    then: async (t) => {
      t.answers(400, 'bad_request');
      await t.send('owner', 'POST', '/playlists/' + t.v.pl + '/tracks/move', { raw: '{"from": ', headers: { 'If-Match': t.v.etag } });
      t.answers(400, 'bad_request');
    },
  }),

  tc('E1', 'Empty object', { as: 'owner', given: shared5, path: '/playlists/{{pl}}/tracks/move', headers: ifMatch, json: {}, then: async (t) => t.answers(422).fields(['from', 'to']) }),
  tc('E2', 'No body', { as: 'owner', given: shared5, path: '/playlists/{{pl}}/tracks/move', headers: ifMatch, then: async (t) => t.answers(400, 'bad_request') }),
  tc('U1', 'No token', { path: '/playlists/{{pl_public}}/tracks/move', headers: stale, json: { from: 1, to: 2 }, then: async (t) => t.answers(401, 'unauthorized') })
);

const removeAt = endpoint(
  { id: 'T-PLT-05', method: 'DELETE', path: '/playlists/{id}/tracks/{position}', title: 'Remove one entry', auth: 'owner, editor', covers: 'PLT-10, PLT-12, PLT-13' },

  tc('H1', 'Remove the first entry', {
    as: 'owner',
    given: shared,
    path: '/playlists/{{pl}}/tracks/1',
    headers: ifMatch,
    then: async (t) => {
      t.answers(200).schema('entry-removed').is('removed.position', 1).is('removed.track_id', t.cat.t1).etagDiffers(t.v.etag);
      await t.holds(t.v.pl, [t.cat.t2, t.cat.t3]);
    },
  }),

  tc('H2', 'An editor removes', {
    as: 'editor',
    given: shared,
    path: '/playlists/{{pl}}/tracks/3',
    headers: ifMatch,
    then: async (t) => {
      t.answers(200);
      await t.holds(t.v.pl, [t.cat.t1, t.cat.t2]);
    },
  }),

  tc('P2', 'No If-Match', { as: 'owner', given: shared, path: '/playlists/{{pl}}/tracks/1', then: async (t) => t.answers(428, 'precondition_required') }),
  tc('P1', 'A stale version', { as: 'owner', given: shared, path: '/playlists/{{pl}}/tracks/1', headers: stale, then: async (t) => t.answers(412, 'precondition_failed') }),
  tc('F1', "A viewer can't remove", { as: 'viewer', given: shared, path: '/playlists/{{pl}}/tracks/1', headers: ifMatch, then: async (t) => t.answers(403, 'forbidden') }),
  tc('N2', 'A stranger, private playlist', { as: 'stranger', given: shared, path: '/playlists/{{pl}}/tracks/1', headers: ifMatch, then: async (t) => t.answers(404) }),
  tc('N1', 'No entry at that position', { as: 'owner', given: shared, path: '/playlists/{{pl}}/tracks/9', headers: ifMatch, then: async (t) => t.answers(404, 'not_found') }),
  tc('N1b', 'An unknown playlist', { as: 'owner', path: '/playlists/{{missing_id}}/tracks/1', headers: stale, then: async (t) => t.answers(404) }),
  tc('I1', 'A position of the wrong type', { as: 'owner', given: shared, path: '/playlists/{{pl}}/tracks/abc', headers: ifMatch, then: async (t) => t.answers(400, 'bad_request') }),
  tc('U1', 'No token', { path: '/playlists/{{pl_public}}/tracks/1', headers: stale, then: async (t) => t.answers(401, 'unauthorized') })
);

const removeAll = endpoint(
  { id: 'T-PLT-06', method: 'DELETE', path: '/playlists/{id}/tracks?track_id=', title: 'Remove every occurrence', auth: 'owner, editor', covers: 'PLT-11, PLT-12' },

  tc('H1', 'Remove both occurrences', {
    as: 'owner',
    given: sharedTwice,
    path: '/playlists/{{pl}}/tracks',
    query: { track_id: '{{t1}}' },
    headers: ifMatch,
    then: async (t) => {
      t.answers(200).schema('track-removed').is('removed', 2).etagDiffers(t.v.etag);
      await t.holds(t.v.pl, [t.cat.t2, t.cat.t3]);
    },
  }),

  tc('H2', "A track that isn't in the playlist", {
    note: 'Q-T-03: the test expects 200 with removed 0.',
    as: 'owner',
    given: sharedTwice,
    path: '/playlists/{{pl}}/tracks',
    query: { track_id: '{{t5}}' },
    headers: ifMatch,
    then: async (t) => t.answers(200).is('removed', 0),
  }),

  tc('P2', 'No If-Match', { as: 'owner', given: sharedTwice, path: '/playlists/{{pl}}/tracks', query: { track_id: '{{t1}}' }, then: async (t) => t.answers(428, 'precondition_required') }),
  tc('P1', 'A stale version', { as: 'owner', given: sharedTwice, path: '/playlists/{{pl}}/tracks', query: { track_id: '{{t1}}' }, headers: stale, then: async (t) => t.answers(412, 'precondition_failed') }),
  tc('F1', "A viewer can't remove", { as: 'viewer', given: sharedTwice, path: '/playlists/{{pl}}/tracks', query: { track_id: '{{t1}}' }, headers: ifMatch, then: async (t) => t.answers(403, 'forbidden') }),
  tc('N2', 'A stranger, private playlist', { as: 'stranger', given: sharedTwice, path: '/playlists/{{pl}}/tracks', query: { track_id: '{{t1}}' }, headers: ifMatch, then: async (t) => t.answers(404) }),
  tc('I1', 'A track ID of the wrong type', { as: 'owner', given: shared, path: '/playlists/{{pl}}/tracks', query: { track_id: 'abc' }, headers: ifMatch, then: async (t) => t.answers(400, 'bad_request') }),
  tc('I2', "A track ID that isn't positive", { as: 'owner', given: shared, path: '/playlists/{{pl}}/tracks', query: { track_id: 0 }, headers: ifMatch, then: async (t) => t.answers(422) }),
  tc('E1', 'An empty parameter', { as: 'owner', given: shared, path: '/playlists/{{pl}}/tracks?track_id=', headers: ifMatch, then: async (t) => t.answers(400, 'bad_request') }),
  tc('U1', 'No token', { path: '/playlists/{{pl_public}}/tracks', query: { track_id: '{{t1}}' }, headers: stale, then: async (t) => t.answers(401, 'unauthorized') })
);

module.exports = [addTracks, moveTrack, removeAt, removeAll];
