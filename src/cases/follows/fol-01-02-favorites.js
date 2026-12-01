'use strict';
const { endpoint, tc, n } = require('../../builder/dsl');

// A favorite is a playlist follow. The cases run as fresh users with their own playlists, so the
// 5-favorite limit and visibility changes don't touch shared data.
const freshWithPlaylist = async (g) => {
  await g.freshUser();
  g.set('pl', (await g.playlist('fresh')).id);
};
const fresh = async (g) => {
  await g.freshUser();
};
const atLimit = async (g) => {
  const full = await g.atFavoriteLimit();
  g.set('spare', full.spare);
  g.set('first', full.favorites[0]);
};

const favorite = endpoint(
  {
    id: 'T-FOL-01',
    method: 'PUT',
    path: '/me/following/playlists/{id}',
    title: 'Favorite a playlist',
    auth: '✓',
    covers: 'FOL-01, FOL-07, G-01, G-01b, G-10, DB-01 to DB-03',
  },

  tc('H1', 'Favorite your own private playlist', {
    as: 'fresh',
    given: freshWithPlaylist,
    path: '/me/following/playlists/{{pl}}',
    then: async (t) => {
      t.answers(200).schema('favorite-state').is('playlist_id', t.v.pl).is('is_favorite', true).is('visibility', 'public');
      t.is('follower_count', 1).is('my_favorite_count', 1);
      await t.send('anon', 'GET', '/playlists/' + t.v.pl);
      t.answers(200);
    },
  }),

  tc('H2', 'Favoriting is idempotent', {
    as: 'fresh',
    given: async (g) => {
      await g.freshUser();
      const pl = await g.publicPlaylist('fresh');
      g.set('pl', pl.id);
    },
    path: '/me/following/playlists/{{pl}}',
    then: async (t) => t.answers(200).is('follower_count', 1).is('my_favorite_count', 1),
  }),

  tc('H3', "Favorite someone else's public playlist", {
    as: 'fresh',
    given: fresh,
    path: '/me/following/playlists/{{pl_public}}',
    then: async (t) => {
      t.answers(200).is('is_favorite', true);
      await t.send('fresh', 'DELETE', '/me/following/playlists/' + t.pl.public.id);
      t.answers(200);
    },
  }),

  tc('H4', 'Replace a favorite at the limit', {
    p3: true,
    as: 'fresh',
    given: atLimit,
    path: '/me/following/playlists/{{spare}}',
    json: { replaces: n('first') },
    then: async (t) => {
      t.answers(200).is('playlist_id', t.v.spare).is('is_favorite', true).is('my_favorite_count', 5);
      t.is('replaced.playlist_id', t.v.first).is('replaced.visibility', 'private').is('replaced.follower_count', 0);
    },
  }),

  tc('L1', 'A sixth favorite', {
    p3: true,
    as: 'fresh',
    given: atLimit,
    path: '/me/following/playlists/{{spare}}',
    then: async (t) => {
      t.answers(422, 'favorite_limit_reached');
      await t.send('fresh', 'GET', '/playlists/' + t.v.spare);
      t.is('visibility', 'private');
    },
  }),

  tc('N2', "Someone else's private playlist", { as: 'fresh', given: fresh, path: '/me/following/playlists/{{pl_private}}', then: async (t) => t.answers(404) }),
  tc('N1', 'An unknown playlist', { as: 'fresh', given: fresh, path: '/me/following/playlists/{{missing_id}}', then: async (t) => t.answers(404, 'not_found') }),

  tc('N1b', "replaces isn't a favorite", {
    as: 'fresh',
    given: freshWithPlaylist,
    path: '/me/following/playlists/{{pl}}',
    json: { replaces: n('pl_private') },
    then: async (t) => {
      t.answers(404);
      await t.send('fresh', 'GET', '/playlists/' + t.v.pl);
      t.is('visibility', 'private');
    },
  }),

  tc('I1', 'Values of the wrong type', {
    as: 'fresh',
    given: freshWithPlaylist,
    path: '/me/following/playlists/abc',
    then: async (t) => {
      t.answers(400, 'bad_request');
      await t.send('fresh', 'PUT', '/me/following/playlists/' + t.v.pl, { json: { replaces: 'x' } });
      t.answers(400, 'bad_request');
    },
  }),

  tc('I2', "replaces isn't positive", { as: 'fresh', given: freshWithPlaylist, path: '/me/following/playlists/{{pl}}', json: { replaces: 0 }, then: async (t) => t.answers(422) }),

  tc('E1', 'Empty object is the same as no body', {
    as: 'fresh',
    given: freshWithPlaylist,
    path: '/me/following/playlists/{{pl}}',
    json: {},
    then: async (t) => t.answers(200).is('is_favorite', true),
  }),

  tc('U1', 'No token', { path: '/me/following/playlists/{{pl_public}}', then: async (t) => t.answers(401, 'unauthorized') })
);

const unfavorite = endpoint(
  { id: 'T-FOL-02', method: 'DELETE', path: '/me/following/playlists/{id}', title: 'Unfavorite a playlist', auth: '✓', covers: 'FOL-01, G-01, G-11, D-12' },

  tc('H1', 'The last favorite makes it private', {
    as: 'fresh',
    given: async (g) => {
      await g.freshUser();
      g.set('pl', (await g.publicPlaylist('fresh')).id);
    },
    path: '/me/following/playlists/{{pl}}',
    then: async (t) => {
      t.answers(200).schema('favorite-state').is('is_favorite', false).is('visibility', 'private').is('follower_count', 0);
      await t.send('anon', 'GET', '/playlists/' + t.v.pl);
      t.answers(404);
    },
  }),

  tc('H2', 'It stays public while others keep it', {
    as: 'fresh',
    given: async (g) => {
      await g.freshUser();
      await g.freshUser('fresh2');
      const pl = await g.publicPlaylist('fresh');
      g.set('pl', pl.id);
      await g.favorite('fresh2', pl.id);
    },
    path: '/me/following/playlists/{{pl}}',
    then: async (t) => {
      t.answers(200).is('visibility', 'public').is('follower_count', 1);
      await t.send('anon', 'GET', '/users/' + t.name('fresh2') + '/favorites');
      t.includes('items[*].playlist_id', t.v.pl);
    },
  }),

  tc('H3', 'The last non-owner favorite goes', {
    note: "Repeats H2's steps first: cases never depend on each other's order.",
    as: 'fresh2',
    given: async (g) => {
      await g.freshUser();
      await g.freshUser('fresh2');
      const pl = await g.publicPlaylist('fresh');
      g.set('pl', pl.id);
      await g.favorite('fresh2', pl.id);
      await g.unfavorite('fresh', pl.id);
    },
    path: '/me/following/playlists/{{pl}}',
    then: async (t) => {
      t.answers(200).is('visibility', 'private');
      await t.send('fresh2', 'GET', '/playlists/' + t.v.pl);
      t.answers(404);
    },
  }),

  tc('H4', 'Unfavoriting is idempotent', { as: 'fresh', given: freshWithPlaylist, path: '/me/following/playlists/{{pl}}', then: async (t) => t.answers(200).is('is_favorite', false) }),

  tc('N1', 'An unknown playlist', {
    note: "Q-T-02, closed: 404 for a playlist the caller can't view and never had as a favorite.",
    as: 'fresh',
    given: fresh,
    path: '/me/following/playlists/{{missing_id}}',
    then: async (t) => t.answers(404),
  }),

  tc('I1', 'An ID of the wrong type', { as: 'fresh', given: fresh, path: '/me/following/playlists/abc', then: async (t) => t.answers(400, 'bad_request') }),
  tc('U1', 'No token', { path: '/me/following/playlists/{{pl_public}}', then: async (t) => t.answers(401, 'unauthorized') })
);

module.exports = [favorite, unfavorite];
