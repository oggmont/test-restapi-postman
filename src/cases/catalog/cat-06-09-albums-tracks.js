'use strict';
const { endpoint, tc } = require('../../builder/dsl');

const album = endpoint(
  { id: 'T-CAT-06', method: 'GET', path: '/albums/{id}', title: 'An album', auth: '–', covers: 'CAT-06, CAT-17' },

  tc('H1', 'An album by ID', {
    given: async (g) => g.set('by_url', (await g.expect('anon', 'GET', '/artists/' + g.cat.band + '/albums/' + g.cat.album_slug, {}, 200)).json),
    path: '/albums/{{album_id}}',
    then: async (t) => t.answers(200).schema('album-detail').is('$', t.v.by_url).hasNo('is_saved_by_me'),
  }),

  tc('H2', 'With a token', {
    as: 'fresh',
    given: async (g) => {
      await g.freshUser();
      await g.saveAlbum('fresh', g.cat.album_id);
    },
    path: '/albums/{{album_id}}',
    then: async (t) => t.answers(200).is('is_saved_by_me', true),
  }),

  tc('N1', 'An unknown ID', { path: '/albums/{{missing_id}}', then: async (t) => t.answers(404, 'not_found') }),
  tc('I1', 'An ID of the wrong type', { path: '/albums/abc', then: async (t) => t.answers(400, 'bad_request') })
);

const albumTracks = endpoint(
  { id: 'T-CAT-07', method: 'GET', path: '/albums/{id}/tracks', title: 'Track listing', auth: '–', covers: 'CAT-08' },

  tc('H1', 'The track listing', {
    given: async (g) => g.set('track_count', (await g.expect('anon', 'GET', '/albums/' + g.cat.album_id, {}, 200)).json.track_count),
    path: '/albums/{{album_id}}/tracks',
    then: async (t) => {
      t.answers(200).schema('album-track-list');
      const keys = t.list('items').map((i) => [i.disc_number || 1, i.track_number]);
      const sorted = keys.every((k, i) => i === 0 || keys[i - 1][0] < k[0] || (keys[i - 1][0] === k[0] && keys[i - 1][1] <= k[1]));
      t.ok('the items are ordered by disc_number, track_number', sorted, RL.show(keys));
      t.is('items[0].name', 'Come Together').is('total', t.v.track_count);
      t.everyHas('items', ['track_id', 'name', 'duration', 'composer', 'song_id']);
    },
  }),

  tc('N1', 'An unknown album', { path: '/albums/{{missing_id}}/tracks', then: async (t) => t.answers(404) }),
  tc('I1', 'An ID of the wrong type', { path: '/albums/abc/tracks', then: async (t) => t.answers(400, 'bad_request') })
);

const search = endpoint(
  { id: 'T-CAT-08', method: 'GET', path: '/tracks?q=', title: 'Song search', auth: '–', covers: 'G-12, DB-08' },

  tc('H1', 'Search by artist name', {
    path: '/tracks',
    query: { q: 'daft punk' },
    then: async (t) => {
      t.answers(200).schema('track-search').is('query', 'daft punk').atLeast('total', 1);
      t.everyHas('items', ['track_id', 'name', 'duration_ms', 'duration', 'artists', 'album', 'score']);
      const off = t.list('items').filter((i) => !(i.artists.indexOf('Daft Punk') >= 0 || (i.album && i.album.artist_slug === 'daft-punk') || i.name.indexOf('Daft Punk') >= 0));
      t.ok('every item matches Daft Punk (artist, album or name)', off.length === 0, 'not: ' + RL.show(off.map((i) => i.name)));
    },
  }),

  tc('H2', 'Search by album title', { path: '/tracks', query: { q: 'abbey road', limit: 100 }, then: async (t) => t.answers(200).includes('items[*].track_id', t.cat.t1) }),

  tc('H3', 'Accent-insensitive', {
    path: '/tracks',
    query: { q: 'jose jose', limit: 100 },
    then: async (t) => t.answers(200).ok('tracks by José José', t.list('items').some((i) => i.artists.indexOf('José José') >= 0), RL.show(t.list('items[*].artists'))),
  }),

  tc('H4', 'Paging', { path: '/tracks', query: { q: 'the', limit: 2, offset: 2 }, then: async (t) => t.answers(200).count('items', 2).atLeast('total', 3) }),

  tc('H5', 'is_liked with a token', {
    as: 'fresh',
    given: async (g) => {
      await g.freshUser();
      await g.like('fresh', g.cat.t1);
    },
    path: '/tracks',
    query: { q: 'come together', limit: 100 },
    then: async (t) => t.answers(200).itemIs('items', 'track_id', t.cat.t1, 'is_liked', true),
  }),

  tc('H6', 'No match', { path: '/tracks', query: { q: 'zzqqxx{{run}}' }, then: async (t) => t.answers(200).emptyPage() }),
  tc('E1', 'One character', { path: '/tracks', query: { q: 'a' }, then: async (t) => t.answers(422, 'query_too_short') }),

  tc('E2', 'Empty or blank', {
    path: '/tracks?q=',
    then: async (t) => {
      t.answers(422);
      await t.send('anon', 'GET', '/tracks?q=%20%20');
      t.answers(422);
    },
  }),

  tc('I1', 'Too long', { path: '/tracks', query: { q: 'x'.repeat(101) }, then: async (t) => t.answers(422) }),
  tc('I2', 'Paging out of range', { path: '/tracks', query: { q: 'daft', limit: 0 }, then: async (t) => t.answers(422) })
);

const random = endpoint(
  { id: 'T-CAT-09', method: 'GET', path: '/tracks/random', title: 'Random tracks', auth: '–', covers: 'G-05, DB-06' },

  tc('H1', 'Random tracks', { then: async (t) => t.answers(200).schema('track-sample').count('items', 20).distinct('items[*].track_id').hasNo('total') }),
  tc('H2', 'Limit', { query: { limit: 5 }, then: async (t) => t.answers(200).count('items', 5) }),

  tc('H3', 'Exclude', {
    query: { limit: 50, exclude: '{{t1}},{{t2}}' },
    then: async (t) => t.answers(200).excludes('items[*].track_id', t.cat.t1).excludes('items[*].track_id', t.cat.t2),
  }),

  tc('H4', 'is_liked with a token', {
    as: 'fresh',
    given: async (g) => {
      await g.freshUser();
    },
    then: async (t) => t.answers(200).everyHas('items', ['is_liked']),
  }),

  tc('I1', 'A limit out of range', {
    query: { limit: 0 },
    then: async (t) => {
      t.answers(422);
      await t.send('anon', 'GET', '/tracks/random', { query: { limit: 101 } });
      t.answers(422);
    },
  }),

  tc('I2', 'Values of the wrong type', {
    query: { limit: 'abc' },
    then: async (t) => {
      t.answers(400, 'bad_request');
      await t.send('anon', 'GET', '/tracks/random', { query: { exclude: 'abc' } });
      t.answers(400, 'bad_request');
    },
  }),

  tc('E1', 'An empty exclude', { path: '/tracks/random?exclude=', then: async (t) => t.answers(200) })
);

module.exports = [album, albumTracks, search, random];
