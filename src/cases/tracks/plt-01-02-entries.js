'use strict';
const { endpoint, tc } = require('../../builder/dsl');

const entries = endpoint(
  { id: 'T-PLT-01', method: 'GET', path: '/playlists/{id}/tracks', title: 'Playlist entries', auth: '– / ✓', covers: 'PLT-03, PLT-04, GEN-11' },

  tc('H1', 'Entries in order, anon', {
    path: '/playlists/{{pl_public}}/tracks',
    then: async (t) => {
      t.answers(200).schema('playlist-tracks-page').is('playlist_id', t.pl.public.id).has('version');
      t.listIs('items[*].track.track_id', [t.cat.t1, t.cat.t2, t.cat.t3]).listIs('items[*].position', [1, 2, 3]);
      t.every('items', 'added_by.username', t.name('owner'));
      t.everyHas('items', ['position', 'added_at', 'added_by', 'track']);
      t.everyHas('items[*].track', ['track_id', 'name', 'duration_ms', 'duration', 'artists', 'album']);
      t.ok('no is_liked without a token', t.list('items').every((e) => !('is_liked' in e.track)), 'is_liked present');
    },
  }),

  tc('H2', 'is_liked with a token', {
    as: 'fresh',
    given: async (g) => {
      await g.freshUser();
      await g.like('fresh', g.cat.t1);
    },
    path: '/playlists/{{pl_public}}/tracks',
    then: async (t) => t.answers(200).listIs('items[*].track.is_liked', [true, false, false]),
  }),

  tc('H3', 'Paging', { path: '/playlists/{{pl_public}}/tracks', query: { limit: 2 }, then: async (t) => t.answers(200).count('items', 2).is('total', 3) }),
  tc('H4', 'Keyset cursor', { path: '/playlists/{{pl_public}}/tracks', query: { after_position: 1 }, then: async (t) => t.answers(200).is('items[0].position', 2) }),

  tc('H5', 'A viewer opens private entries', {
    as: 'viewer',
    path: '/playlists/{{pl_shared}}/tracks',
    then: async (t) => t.answers(200).listIs('items[*].track.track_id', [t.cat.t1, t.cat.t2, t.cat.t3]),
  }),

  tc('N2', 'A private playlist, anon or stranger', {
    path: '/playlists/{{pl_private}}/tracks',
    then: async (t) => {
      t.answers(404);
      await t.send('stranger', 'GET', '/playlists/' + t.pl.private.id + '/tracks');
      t.answers(404);
    },
  }),

  tc('N1', 'An unknown ID', { path: '/playlists/{{missing_id}}/tracks', then: async (t) => t.answers(404, 'not_found') }),

  tc('I1', 'Values of the wrong type', {
    path: '/playlists/abc/tracks',
    then: async (t) => {
      t.answers(400, 'bad_request');
      await t.send('anon', 'GET', '/playlists/' + t.pl.public.id + '/tracks', { query: { after_position: 'abc' } });
      t.answers(400, 'bad_request');
    },
  }),

  tc('I2', 'Values out of range', {
    path: '/playlists/{{pl_public}}/tracks',
    query: { after_position: -1 },
    then: async (t) => {
      t.answers(422);
      await t.send('anon', 'GET', '/playlists/' + t.pl.public.id + '/tracks', { query: { limit: 0 } });
      t.answers(422);
    },
  }),

  tc('E1', 'An empty playlist', {
    as: 'owner',
    given: async (g) => g.set('pl', (await g.playlist('owner', { tracks: [] })).id),
    path: '/playlists/{{pl}}/tracks',
    then: async (t) => t.answers(200).emptyPage(),
  })
);

const byLink = endpoint(
  { id: 'T-PLT-02', method: 'GET', path: '/playlists/shared/{share_token}/tracks', title: 'Entries by share link', auth: '–', covers: 'PL-18' },

  tc('H1', 'Entries by share link', {
    path: '/playlists/shared/{{pl_public_token}}/tracks',
    then: async (t) => t.answers(200).schema('playlist-tracks-page').listIs('items[*].track.track_id', [t.cat.t1, t.cat.t2, t.cat.t3]),
  }),

  tc('N1', "A private playlist's link", { path: '/playlists/shared/{{pl_private_token}}/tracks', then: async (t) => t.answers(404) }),
  tc('N1b', 'An unknown token', { path: '/playlists/shared/{{$randomUUID}}/tracks', then: async (t) => t.answers(404) }),
  tc('I1', 'A malformed token', { path: '/playlists/shared/abc/tracks', then: async (t) => t.answers(404) })
);

module.exports = [entries, byLink];
