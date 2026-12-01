'use strict';
const { endpoint, tc } = require('../../builder/dsl');

const shared = endpoint(
  { id: 'T-PL-06', method: 'GET', path: '/playlists/shared/{share_token}', title: 'Open by share link', auth: '–', covers: 'PL-15 to PL-17' },

  tc('H1', 'Open a playlist by its share link', {
    path: '/playlists/shared/{{pl_public_token}}',
    then: async (t) => {
      t.answers(200).schema('playlist-detail').is('playlist_id', t.pl.public.id).is('name', t.pl.public.name);
      t.is('visibility', 'public').hasNo('share_token');
    },
  }),

  tc('N1', "A private playlist's link is refused", { path: '/playlists/shared/{{pl_private_token}}', then: async (t) => t.answers(404) }),
  tc('N1b', 'An unknown token', { path: '/playlists/shared/{{$randomUUID}}', then: async (t) => t.answers(404, 'not_found') }),
  tc('I1', 'A malformed token', { path: '/playlists/shared/abc', then: async (t) => t.answers(404) })
);

const rotate = endpoint(
  { id: 'T-PL-07', method: 'POST', path: '/playlists/{id}/share-token', title: 'New share link', auth: 'owner', covers: 'PL-19' },

  tc('H1', 'Rotate the link', {
    as: 'owner',
    given: async (g) => {
      const pl = await g.sharedPlaylist();
      g.set('pl', pl.id);
      await g.favorite('owner', pl.id);
      g.set('old_token', pl.share_token);
    },
    path: '/playlists/{{pl}}/share-token',
    then: async (t) => {
      t.answers(200).schema('share-token').isNot('share_token', t.v.old_token);
      const fresh = t.val('share_token');
      await t.send('anon', 'GET', '/playlists/shared/' + t.v.old_token);
      t.answers(404);
      await t.send('anon', 'GET', '/playlists/shared/' + fresh);
      t.answers(200);
    },
  }),

  tc('F1', "An editor can't rotate the link", {
    as: 'editor',
    given: async (g) => g.set('pl', (await g.sharedPlaylist()).id),
    path: '/playlists/{{pl}}/share-token',
    then: async (t) => t.answers(403, 'forbidden'),
  }),

  tc('N2', 'A stranger, private playlist', { as: 'stranger', path: '/playlists/{{pl_private}}/share-token', then: async (t) => t.answers(404) }),
  tc('N1', 'An unknown ID', { as: 'owner', path: '/playlists/{{missing_id}}/share-token', then: async (t) => t.answers(404, 'not_found') }),
  tc('I1', 'An ID of the wrong type', { as: 'owner', path: '/playlists/abc/share-token', then: async (t) => t.answers(400, 'bad_request') }),
  tc('U1', 'No token', { path: '/playlists/{{pl_public}}/share-token', then: async (t) => t.answers(401, 'unauthorized') })
);

const copy = endpoint(
  {
    id: 'T-PL-08',
    method: 'POST',
    path: '/playlists/{id}/copy',
    title: 'Copy a playlist',
    auth: '✓',
    covers: 'PL-20, G-04',
    notes: 'Copies the requests create are deleted after each case by the resource tracker.',
  },

  tc('H1', 'Copy a public playlist', {
    as: 'stranger',
    path: '/playlists/{{pl_public}}/copy',
    then: async (t) => {
      const copyId = t.val('playlist_id');
      t.answers(201).schema('playlist-detail').location('/api/v1/playlists/' + copyId);
      t.isNot('playlist_id', t.pl.public.id).is('name', t.pl.public.name).is('owner.username', t.name('stranger')).is('visibility', 'private');
      await t.holds(copyId, [t.cat.t1, t.cat.t2, t.cat.t3], 'stranger');
    },
  }),

  tc('H2', 'Copy with a new name', {
    as: 'stranger',
    path: '/playlists/{{pl_public}}/copy',
    json: { name: 'My copy {{run}}' },
    then: async (t) => t.answers(201).is('name', 'My copy ' + t.run),
  }),

  tc('H3', 'The owner copies an own private playlist', { as: 'owner', path: '/playlists/{{pl_private}}/copy', then: async (t) => t.answers(201) }),
  tc('N2', "Someone else's private playlist", { as: 'stranger', path: '/playlists/{{pl_private}}/copy', then: async (t) => t.answers(404) }),
  tc('N1', 'An unknown ID', { as: 'stranger', path: '/playlists/{{missing_id}}/copy', then: async (t) => t.answers(404, 'not_found') }),

  tc('I1', 'A name too long', {
    as: 'stranger',
    path: '/playlists/{{pl_public}}/copy',
    json: { name: 'x'.repeat(121) },
    then: async (t) => t.answers(422).field('name'),
  }),

  tc('I2', 'Malformed JSON', { as: 'stranger', path: '/playlists/{{pl_public}}/copy', raw: '{"name": ', then: async (t) => t.answers(400, 'bad_request') }),

  tc('L1', 'The caller already owns 20 playlists', {
    p3: true,
    as: 'fresh',
    given: async (g) => {
      await g.freshUser();
      await g.fill('fresh', 20);
    },
    path: '/playlists/{{pl_public}}/copy',
    then: async (t) => t.answers(422, 'playlist_limit_reached'),
  }),

  tc('L2', 'A source over 20 tracks', {
    skip: "Q-T-06: no public playlist over 20 tracks exists to copy, so the case can't be reached",
    as: 'stranger',
    path: '/playlists/{{pl_public}}/copy',
  }),

  tc('E1', 'An empty name', { as: 'stranger', path: '/playlists/{{pl_public}}/copy', json: { name: '' }, then: async (t) => t.answers(422).field('name') }),
  tc('U1', 'No token', { path: '/playlists/{{pl_public}}/copy', then: async (t) => t.answers(401, 'unauthorized') })
);

module.exports = [shared, rotate, copy];
