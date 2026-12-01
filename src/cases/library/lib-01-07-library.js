'use strict';
const { endpoint, tc } = require('../../builder/dsl');

// Every library case runs as a fresh user, so the lists start empty.
const fresh = async (g) => {
  await g.freshUser();
};
const likedT1 = async (g) => {
  await g.freshUser();
  await g.like('fresh', g.cat.t1);
};
const savedAlbum = async (g) => {
  await g.freshUser();
  await g.saveAlbum('fresh', g.cat.album_id);
};
const common = { covers: 'LIB-01 to LIB-06, GEN-11, GEN-12', auth: '✓' };

const liked = endpoint(
  Object.assign({ id: 'T-LIB-01', method: 'GET', path: '/me/tracks', title: 'Liked tracks' }, common),

  tc('H1', 'Liked tracks, newest first', {
    as: 'fresh',
    given: async (g) => {
      await g.freshUser();
      await g.like('fresh', [g.cat.t1, g.cat.t2]);
    },
    then: async (t) => t.answers(200).schema('saved-track-page').listIs('items[*].track.track_id', [t.cat.t2, t.cat.t1]).everyHas('items', ['saved_at', 'track']),
  }),

  tc('H2', 'Keyset cursor', {
    as: 'fresh',
    given: async (g) => {
      await g.freshUser();
      await g.like('fresh', [g.cat.t1, g.cat.t2]);
      const res = await g.expect('fresh', 'GET', '/me/tracks', {}, 200);
      g.set('saved_at', res.json.items[0].saved_at);
    },
    query: { before: '{{saved_at}}', before_id: '{{t2}}' },
    then: async (t) => t.answers(200).listIs('items[*].track.track_id', [t.cat.t1]),
  }),

  tc('I1', 'A bad cursor', { as: 'fresh', given: fresh, query: { before: 'yesterday' }, then: async (t) => t.answers(400, 'bad_request') }),
  tc('I2', 'Paging out of range', { as: 'fresh', given: fresh, query: { limit: 0 }, then: async (t) => t.answers(422) }),
  tc('E1', 'Nothing liked', { as: 'fresh', given: fresh, then: async (t) => t.answers(200).emptyPage() }),
  tc('U1', 'No token', { then: async (t) => t.answers(401, 'unauthorized') })
);

const like = endpoint(
  Object.assign({ id: 'T-LIB-02', method: 'PUT', path: '/me/tracks/{track_id}', title: 'Like a track' }, common),

  tc('H1', 'Like a track', {
    as: 'fresh',
    given: fresh,
    path: '/me/tracks/{{t1}}',
    then: async (t) => {
      t.answers(204);
      await t.send('fresh', 'GET', '/me/tracks/contains', { query: { ids: t.cat.t1 } });
      t.is(String(t.cat.t1), true);
    },
  }),

  tc('H2', 'Liking is idempotent', {
    as: 'fresh',
    given: likedT1,
    path: '/me/tracks/{{t1}}',
    then: async (t) => {
      t.answers(204);
      await t.send('fresh', 'GET', '/me/tracks');
      t.listIs('items[*].track.track_id', [t.cat.t1]);
    },
  }),

  tc('N1', 'An unknown track', { as: 'fresh', given: fresh, path: '/me/tracks/{{missing_id}}', then: async (t) => t.answers(404, 'not_found') }),
  tc('I1', 'An ID of the wrong type', { as: 'fresh', given: fresh, path: '/me/tracks/abc', then: async (t) => t.answers(400, 'bad_request') }),
  tc('U1', 'No token', { path: '/me/tracks/{{t1}}', then: async (t) => t.answers(401, 'unauthorized') })
);

const unlike = endpoint(
  Object.assign({ id: 'T-LIB-03', method: 'DELETE', path: '/me/tracks/{track_id}', title: 'Unlike a track' }, common),

  tc('H1', 'Unlike a track', {
    as: 'fresh',
    given: likedT1,
    path: '/me/tracks/{{t1}}',
    then: async (t) => {
      t.answers(204);
      await t.send('fresh', 'GET', '/me/tracks/contains', { query: { ids: t.cat.t1 } });
      t.is(String(t.cat.t1), false);
    },
  }),

  tc('H2', 'Unliking is idempotent', { as: 'fresh', given: fresh, path: '/me/tracks/{{t1}}', then: async (t) => t.answers(204) }),
  tc('N1', 'An unknown track', { as: 'fresh', given: fresh, path: '/me/tracks/{{missing_id}}', then: async (t) => t.answers(404, 'not_found') }),
  tc('I1', 'An ID of the wrong type', { as: 'fresh', given: fresh, path: '/me/tracks/abc', then: async (t) => t.answers(400, 'bad_request') }),
  tc('U1', 'No token', { path: '/me/tracks/{{t1}}', then: async (t) => t.answers(401, 'unauthorized') })
);

const contains = endpoint(
  Object.assign({ id: 'T-LIB-04', method: 'GET', path: '/me/tracks/contains?ids=', title: 'Liked or not' }, common),

  tc('H1', 'Liked or not, per ID', {
    as: 'fresh',
    given: likedT1,
    path: '/me/tracks/contains',
    query: { ids: '{{t1}},{{t2}},{{t3}}' },
    then: async (t) => {
      const c = t.cat;
      t.answers(200).schema('contains-map').is(String(c.t1), true).is(String(c.t2), false).is(String(c.t3), false);
    },
  }),

  tc('H2', 'Unknown IDs answer false', {
    as: 'fresh',
    given: fresh,
    path: '/me/tracks/contains',
    query: { ids: '{{missing_id}}' },
    then: async (t) => t.answers(200).is(String(RL.MISSING_ID), false),
  }),

  tc('I1', 'An ID of the wrong type', { as: 'fresh', given: fresh, path: '/me/tracks/contains', query: { ids: 'abc' }, then: async (t) => t.answers(400, 'bad_request') }),
  tc('I2', "An ID that isn't positive", { as: 'fresh', given: fresh, path: '/me/tracks/contains', query: { ids: 0 }, then: async (t) => t.answers(422) }),

  tc('I3', 'Too many IDs', {
    as: 'fresh',
    given: fresh,
    path: '/me/tracks/contains',
    query: { ids: Array.from({ length: 101 }, (_, i) => i + 1).join(',') },
    then: async (t) => t.answers(422),
  }),

  tc('E1', 'Empty or missing ids', {
    as: 'fresh',
    given: fresh,
    path: '/me/tracks/contains?ids=',
    then: async (t) => {
      t.answers(422);
      await t.send('fresh', 'GET', '/me/tracks/contains');
      t.answers(400);
    },
  }),

  tc('U1', 'No token', { path: '/me/tracks/contains', query: { ids: '{{t1}}' }, then: async (t) => t.answers(401, 'unauthorized') })
);

const albums = endpoint(
  Object.assign({ id: 'T-LIB-05', method: 'GET', path: '/me/albums', title: 'Saved albums' }, common),

  tc('H1', 'Saved albums', {
    as: 'fresh',
    given: savedAlbum,
    then: async (t) => {
      t.answers(200).schema('saved-album-page').itemIs('items', 'album.album_id', t.cat.album_id, 'album.title', 'Abbey Road');
      t.ok('the album has saved_at', RL.PATTERNS.timestamp.test(String((t.where('items', 'album.album_id', t.cat.album_id) || {}).saved_at)));
    },
  }),

  tc('I1', 'Paging out of range', { as: 'fresh', given: fresh, query: { limit: 101 }, then: async (t) => t.answers(422) }),
  tc('E1', 'Nothing saved', { as: 'fresh', given: fresh, then: async (t) => t.answers(200).emptyPage() }),
  tc('U1', 'No token', { then: async (t) => t.answers(401, 'unauthorized') })
);

const save = endpoint(
  Object.assign({ id: 'T-LIB-06', method: 'PUT', path: '/me/albums/{album_id}', title: 'Save an album' }, common),

  tc('H1', 'Save an album', {
    as: 'fresh',
    given: fresh,
    path: '/me/albums/{{album_id}}',
    then: async (t) => {
      t.answers(204);
      await t.send('fresh', 'GET', '/albums/' + t.cat.album_id);
      t.is('is_saved_by_me', true);
    },
  }),

  tc('H2', 'Saving is idempotent', { as: 'fresh', given: savedAlbum, path: '/me/albums/{{album_id}}', then: async (t) => t.answers(204) }),
  tc('N1', 'An unknown album', { as: 'fresh', given: fresh, path: '/me/albums/{{missing_id}}', then: async (t) => t.answers(404, 'not_found') }),
  tc('I1', 'An ID of the wrong type', { as: 'fresh', given: fresh, path: '/me/albums/abc', then: async (t) => t.answers(400, 'bad_request') }),
  tc('U1', 'No token', { path: '/me/albums/{{album_id}}', then: async (t) => t.answers(401, 'unauthorized') })
);

const unsave = endpoint(
  Object.assign({ id: 'T-LIB-07', method: 'DELETE', path: '/me/albums/{album_id}', title: 'Remove a saved album' }, common),

  tc('H1', 'Remove a saved album', {
    as: 'fresh',
    given: savedAlbum,
    path: '/me/albums/{{album_id}}',
    then: async (t) => {
      t.answers(204);
      await t.send('fresh', 'GET', '/albums/' + t.cat.album_id);
      t.is('is_saved_by_me', false);
    },
  }),

  tc('H2', 'Removing is idempotent', { as: 'fresh', given: fresh, path: '/me/albums/{{album_id}}', then: async (t) => t.answers(204) }),
  tc('N1', 'An unknown album', { as: 'fresh', given: fresh, path: '/me/albums/{{missing_id}}', then: async (t) => t.answers(404, 'not_found') }),
  tc('I1', 'An ID of the wrong type', { as: 'fresh', given: fresh, path: '/me/albums/abc', then: async (t) => t.answers(400, 'bad_request') }),
  tc('U1', 'No token', { path: '/me/albums/{{album_id}}', then: async (t) => t.answers(401, 'unauthorized') })
);

module.exports = [liked, like, unlike, contains, albums, save, unsave];
