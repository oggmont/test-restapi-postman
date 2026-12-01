'use strict';
const { endpoint, tc } = require('../../builder/dsl');

// pl_fresh of §9.5 (owner's; editor as editor, viewer as viewer; t1, t2, t3) as {{pl}}, its name
// as {{pl_name}} and its current ETag as {{etag}}.
const shared = async (g) => {
  const pl = await g.sharedPlaylist();
  g.set('pl', pl.id);
  g.set('pl_name', pl.name);
  g.set('etag', await g.etag(pl.id));
};

const edit = endpoint(
  {
    id: 'T-PL-03',
    method: 'PATCH',
    path: '/playlists/{id}',
    title: 'Edit the details',
    auth: 'owner',
    covers: 'PL-10 to PL-12, PL-23, PL-25, G-11',
    notes: 'Data: pl_fresh owned by owner, editor as editor, viewer as viewer.',
  },

  tc('H1', 'Rename and describe', {
    as: 'owner',
    given: shared,
    path: '/playlists/{{pl}}',
    headers: { 'If-Match': '{{etag}}' },
    json: { name: 'Road Trip {{run}}', description: 'Add yours!' },
    then: async (t) => {
      t.answers(200).schema('playlist-detail').is('name', 'Road Trip ' + t.run).is('description', 'Add yours!').header('ETag', /^"\d+"$/);
      await t.send('owner', 'GET', '/playlists/' + t.v.pl);
      t.is('name', 'Road Trip ' + t.run);
    },
  }),

  tc('H2', 'Without If-Match', {
    note: "D-T-02: If-Match is checked only when it's sent.",
    as: 'owner',
    given: shared,
    path: '/playlists/{{pl}}',
    json: { name: 'No version {{run}}' },
    then: async (t) => t.answers(200),
  }),

  tc('H3', 'Null clears the description', {
    as: 'owner',
    given: async (g) => {
      const pl = await g.sharedPlaylist();
      g.set('pl', pl.id);
      await g.expect('owner', 'PATCH', '/playlists/' + pl.id, { json: { description: 'Something' } }, 200);
    },
    path: '/playlists/{{pl}}',
    json: { description: null },
    then: async (t) => t.answers(200).is('description', null),
  }),

  tc('I1', "Visibility can't be changed", {
    as: 'owner',
    given: shared,
    path: '/playlists/{{pl}}',
    json: { visibility: 'private' },
    then: async (t) => t.answers(422, 'visibility_follows_favorites'),
  }),

  tc('I2', 'Too long, or a bad URL', {
    as: 'owner',
    given: shared,
    path: '/playlists/{{pl}}',
    json: { name: 'x'.repeat(121) },
    then: async (t) => {
      t.answers(422).field('name');
      await t.send('owner', 'PATCH', '/playlists/' + t.v.pl, { json: { cover_url: 'ftp://x' } });
      t.answers(422).field('cover_url');
    },
  }),

  tc('I3', 'Malformed JSON', { as: 'owner', given: shared, path: '/playlists/{{pl}}', raw: '{"name": ', then: async (t) => t.answers(400, 'bad_request') }),
  tc('I4', 'An ID of the wrong type', { as: 'owner', path: '/playlists/abc', json: { name: 'x' }, then: async (t) => t.answers(400, 'bad_request') }),

  tc('P1', 'A stale version changes nothing', {
    as: 'owner',
    given: shared,
    path: '/playlists/{{pl}}',
    headers: { 'If-Match': '{{stale}}' },
    json: { name: 'Stale {{run}}' },
    then: async (t) => {
      t.answers(412, 'precondition_failed');
      await t.send('owner', 'GET', '/playlists/' + t.v.pl);
      t.is('name', t.v.pl_name);
    },
  }),

  tc('P3', 'A weak tag', {
    as: 'owner',
    given: shared,
    path: '/playlists/{{pl}}',
    headers: { 'If-Match': 'W/{{etag}}' },
    json: { name: 'Weak {{run}}' },
    then: async (t) => t.answers(412),
  }),

  tc('F1', "An editor can't edit the details", {
    as: 'editor',
    given: shared,
    path: '/playlists/{{pl}}',
    json: { name: 'Editor {{run}}' },
    then: async (t) => t.answers(403, 'forbidden'),
  }),

  tc('N2', 'A stranger, private playlist', {
    as: 'stranger',
    given: shared,
    path: '/playlists/{{pl}}',
    json: { name: 'Stranger {{run}}' },
    then: async (t) => t.answers(404),
  }),

  tc('N1', 'An unknown ID', { as: 'owner', path: '/playlists/{{missing_id}}', json: { name: 'x' }, then: async (t) => t.answers(404, 'not_found') }),
  tc('E1', 'A blank name', { as: 'owner', given: shared, path: '/playlists/{{pl}}', json: { name: '' }, then: async (t) => t.answers(422).field('name') }),
  tc('E2', 'No body', { as: 'owner', given: shared, path: '/playlists/{{pl}}', then: async (t) => t.answers(400, 'bad_request') }),
  tc('U1', 'No token', { path: '/playlists/{{pl_public}}', json: { name: 'x' }, then: async (t) => t.answers(401, 'unauthorized') })
);

const remove = endpoint(
  { id: 'T-PL-04', method: 'DELETE', path: '/playlists/{id}', title: 'Delete a playlist', auth: 'owner', covers: 'PL-14' },

  tc('H1', 'Delete', {
    note: "D-13: deleting a playlist removes it from everyone's favorites.",
    as: 'owner',
    given: async (g) => {
      const pl = await g.sharedPlaylist();
      g.set('pl', pl.id);
      await g.favorite('owner', pl.id);
      await g.freshUser();
      await g.favorite('fresh', pl.id);
    },
    path: '/playlists/{{pl}}',
    then: async (t) => {
      t.answers(204);
      await t.send('owner', 'GET', '/playlists/' + t.v.pl);
      t.answers(404);
      await t.send('owner', 'GET', '/me/playlists', { query: { limit: 100 } });
      t.excludes('items[*].playlist_id', t.v.pl);
      await t.send('anon', 'GET', '/users/' + t.name('fresh') + '/favorites');
      t.excludes('items[*].playlist_id', t.v.pl);
      await t.send('fresh', 'GET', '/me');
      t.is('favorite_count', 0);
    },
  }),

  tc('H2', 'With a current If-Match', {
    as: 'owner',
    given: shared,
    path: '/playlists/{{pl}}',
    headers: { 'If-Match': '{{etag}}' },
    then: async (t) => t.answers(204),
  }),

  tc('P1', 'A stale version keeps the playlist', {
    as: 'owner',
    given: shared,
    path: '/playlists/{{pl}}',
    headers: { 'If-Match': '{{stale}}' },
    then: async (t) => {
      t.answers(412);
      await t.send('owner', 'GET', '/playlists/' + t.v.pl);
      t.answers(200);
    },
  }),

  tc('F1', "An editor can't delete", { as: 'editor', given: shared, path: '/playlists/{{pl}}', then: async (t) => t.answers(403, 'forbidden') }),

  tc('F1b', "A stranger can't delete a public playlist", {
    as: 'stranger',
    given: async (g) => {
      const pl = await g.sharedPlaylist();
      g.set('pl', pl.id);
      await g.favorite('owner', pl.id);
    },
    path: '/playlists/{{pl}}',
    then: async (t) => t.answers(403, 'forbidden'),
  }),

  tc('N2', 'A stranger, private playlist', { as: 'stranger', path: '/playlists/{{pl_private}}', then: async (t) => t.answers(404) }),
  tc('N1', 'An unknown ID', { as: 'owner', path: '/playlists/{{missing_id}}', then: async (t) => t.answers(404, 'not_found') }),
  tc('I1', 'An ID of the wrong type', { as: 'owner', path: '/playlists/abc', then: async (t) => t.answers(400, 'bad_request') }),
  tc('U1', 'No token', { path: '/playlists/{{pl_public}}', then: async (t) => t.answers(401, 'unauthorized') })
);

const random = endpoint(
  { id: 'T-PL-05', method: 'GET', path: '/playlists/random', title: 'Random public playlists', auth: '– / ✓', covers: 'G-06' },

  tc('H1', 'Random public playlists, anon', {
    query: { limit: 5 },
    then: async (t) => t.answers(200).schema('playlist-sample').countAtMost('items', 5).hasNo('total'),
  }),

  tc('H2', "Excludes the caller's own playlists and favorites", {
    as: 'owner',
    query: { limit: 100 },
    then: async (t) => t.answers(200).excludes('items[*].playlist_id', t.pl.public.id),
  }),

  tc('H3', "Other users' public playlists", {
    note: 'dev has few public playlists, so a limit of 100 returns them all.',
    as: 'stranger',
    query: { limit: 100 },
    then: async (t) => t.answers(200).includes('items[*].playlist_id', t.pl.public.id).every('items', 'visibility', 'public'),
  }),

  tc('H4', 'exclude', {
    as: 'stranger',
    query: { limit: 100, exclude: '{{pl_public}}' },
    then: async (t) => t.answers(200).excludes('items[*].playlist_id', t.pl.public.id),
  }),

  tc('H5', 'The default limit', { then: async (t) => t.answers(200).countAtMost('items', 12) }),

  tc('I1', 'A limit out of range', {
    query: { limit: 0 },
    then: async (t) => {
      t.answers(422);
      await t.send('anon', 'GET', '/playlists/random', { query: { limit: 101 } });
      t.answers(422);
    },
  }),

  tc('I2', 'Values of the wrong type', {
    query: { limit: 'abc' },
    then: async (t) => {
      t.answers(400, 'bad_request');
      await t.send('anon', 'GET', '/playlists/random', { query: { exclude: 'abc' } });
      t.answers(400, 'bad_request');
    },
  }),

  tc('E1', 'An empty exclude is ignored', {
    note: "The design's unnumbered row E: ?exclude= answers 200.",
    path: '/playlists/random?exclude=',
    then: async (t) => t.answers(200),
  })
);

module.exports = [edit, remove, random];
