'use strict';
const { endpoint, tc } = require('../../builder/dsl');

const fresh = async (g) => {
  await g.freshUser();
};
const change = { current_password: '{{pw}}', new_password: 'New-pass-{{run}}' };

const password = endpoint(
  { id: 'T-ACC-05', method: 'PUT', path: '/me/password', title: 'Change own password', auth: '✓', covers: 'AUTH-20, AUTH-21' },

  tc('H1', 'Change the password', {
    as: 'fresh',
    given: fresh,
    json: change,
    then: async (t) => {
      t.answers(204);
      const fresh = t.name('fresh');
      t.scope.alsoPassword(fresh, 'New-pass-' + t.run); // cleanup logs in with the new one
      await t.send('anon', 'POST', '/auth/login', { json: { username: fresh, password: 'New-pass-' + t.run } });
      t.answers(200);
      await t.send('anon', 'POST', '/auth/login', { json: { username: fresh, password: t.pw } });
      t.answers(401, 'invalid_credentials');
    },
  }),

  tc('H2', 'Other sessions are signed out', {
    as: 'fresh',
    given: async (g) => {
      const user = await g.freshUser();
      g.set('other_refresh', (await user.newSession()).refresh_token);
    },
    json: change,
    then: async (t) => {
      t.answers(204);
      t.scope.alsoPassword(t.name('fresh'), 'New-pass-' + t.run);
      await t.send('anon', 'POST', '/auth/refresh', { json: { refresh_token: t.v.other_refresh } });
      t.answers(401, 'invalid_grant');
    },
  }),

  tc('I1', 'Wrong current password', {
    as: 'fresh',
    given: fresh,
    json: { current_password: 'wrong-{{run}}', new_password: 'New-pass-{{run}}' },
    then: async (t) => t.answers(422, 'wrong_password'),
  }),

  tc('I2', 'The new password is too short', {
    as: 'fresh',
    given: fresh,
    json: { current_password: '{{pw}}', new_password: 'Short-7' },
    then: async (t) => t.answers(422).field('new_password'),
  }),

  tc('I3', 'Malformed JSON', { as: 'fresh', given: fresh, raw: '{"current_password": ', then: async (t) => t.answers(400, 'bad_request') }),

  tc('E1', 'Empty object', {
    as: 'fresh',
    given: fresh,
    json: {},
    then: async (t) => t.answers(422, 'validation_failed').fields(['current_password', 'new_password']),
  }),

  tc('E2', 'No body', { as: 'fresh', given: fresh, then: async (t) => t.answers(400, 'bad_request') }),

  tc('U1', 'No token', { json: change, then: async (t) => t.answers(401, 'unauthorized') })
);

const myPlaylists = endpoint(
  { id: 'T-ACC-06', method: 'GET', path: '/me/playlists', title: 'My playlists', auth: '✓', covers: 'ACC-18, G-07 to G-09' },

  tc('H1', 'Owned and shared playlists', {
    as: 'owner',
    query: { limit: 100 },
    then: async (t) => {
      const pl = t.pl;
      t.answers(200).schema('my-playlist-page').page(100, 0);
      t.includesAll('items[*].playlist_id', [pl.private.id, pl.public.id, pl.shared.id]);
      t.itemIs('items', 'playlist_id', pl.private.id, 'my_role', 'owner');
      t.itemIs('items', 'playlist_id', pl.shared.id, 'my_role', 'owner');
      t.itemIs('items', 'playlist_id', pl.public.id, 'track_count', 3);
      t.itemIs('items', 'playlist_id', pl.shared.id, 'visibility', 'private');
      t.everyHas('items', ['my_role', 'visibility', 'track_count', 'version']);
    },
  }),

  tc('H2', 'A collaborator sees the shared playlist', {
    as: 'editor',
    query: { limit: 100 },
    then: async (t) => t.answers(200).itemIs('items', 'playlist_id', t.pl.shared.id, 'my_role', 'editor'),
  }),

  tc('H3', 'Filter by role', {
    note: 'The fixture editor owns nothing; it first gets a playlist of its own, so the filter is checked on a list that is not empty.',
    as: 'editor',
    given: async (g) => g.set('pl', (await g.playlist('editor')).id),
    query: { role: 'owner', limit: 100 },
    then: async (t) => {
      t.answers(200).excludes('items[*].playlist_id', t.pl.shared.id).includes('items[*].playlist_id', t.v.pl);
      t.every('items', 'my_role', 'owner');
    },
  }),

  tc('H4', 'Sort by name, accent- and case-insensitive', {
    as: 'fresh',
    given: async (g) => {
      await g.freshUser();
      for (const name of ['Ébano', 'alpha', 'Beta']) await g.playlist('fresh', { name: name, tracks: [] });
    },
    query: { sort: 'name' },
    then: async (t) => t.answers(200).listIs('items[*].name', ['alpha', 'Beta', 'Ébano']),
  }),

  tc('H5', 'Sort by last added', {
    as: 'fresh',
    given: async (g) => {
      await g.freshUser();
      const older = await g.playlist('fresh', { name: 'Older', tracks: [] });
      const newer = await g.playlist('fresh', { name: 'Newer', tracks: [] });
      await g.addTracks('fresh', older.id, [g.cat.t1]);
      g.set('older', older.id);
      g.set('newer', newer.id);
    },
    query: { sort: 'last_added' },
    then: async (t) => {
      t.answers(200).listIs('items[*].playlist_id', [t.v.older, t.v.newer]);
      t.ok('the older playlist has last_added_at', RL.PATTERNS.timestamp.test(String((t.where('items', 'playlist_id', t.v.older) || {}).last_added_at)));
      t.itemIs('items', 'playlist_id', t.v.newer, 'last_added_at', null);
    },
  }),

  tc('H6', 'Contains a track', {
    as: 'owner',
    given: async (g) => g.set('pl', (await g.playlist('owner', { tracks: [] })).id),
    query: { contains_track: '{{t1}}', limit: 100 },
    then: async (t) => {
      t.answers(200);
      for (const key of ['private', 'public', 'shared']) t.itemIs('items', 'playlist_id', t.pl[key].id, 'contains_track', true);
      t.itemIs('items', 'playlist_id', t.v.pl, 'contains_track', false);
    },
  }),

  tc('H7', 'Is a favorite', {
    as: 'owner',
    query: { limit: 100 },
    then: async (t) => {
      t.answers(200).itemIs('items', 'playlist_id', t.pl.public.id, 'is_favorite', true);
      t.itemIs('items', 'playlist_id', t.pl.private.id, 'is_favorite', false);
    },
  }),

  tc('I1', 'An unknown role', { as: 'owner', query: { role: 'admin' }, then: async (t) => t.answers(422, 'invalid_role') }),
  tc('I2', 'An unknown sort', { as: 'owner', query: { sort: 'random' }, then: async (t) => t.answers(422, 'invalid_sort') }),
  tc('I3', 'contains_track of the wrong type', { as: 'owner', query: { contains_track: 'abc' }, then: async (t) => t.answers(400, 'bad_request') }),
  tc('I4', 'contains_track not positive', { as: 'owner', query: { contains_track: 0 }, then: async (t) => t.answers(422) }),

  tc('I5', 'Paging out of range', {
    as: 'owner',
    query: { limit: 0 },
    then: async (t) => {
      t.answers(422);
      await t.send('owner', 'GET', '/me/playlists', { query: { limit: 101 } });
      t.answers(422);
      await t.send('owner', 'GET', '/me/playlists', { query: { offset: -1 } });
      t.answers(422);
    },
  }),

  tc('E1', 'No playlists', { as: 'fresh', given: fresh, then: async (t) => t.answers(200).emptyPage() }),

  tc('U1', 'No token', { then: async (t) => t.answers(401, 'unauthorized') })
);

const feed = endpoint(
  { id: 'T-ACC-07', method: 'GET', path: '/me/feed', title: 'Feed', auth: '✓', covers: 'ACC-19' },

  tc('H1', 'Entries of a playlist the caller collaborates on', {
    as: 'viewer',
    given: async (g) => {
      const pl = await g.sharedPlaylist();
      g.set('pl', pl.id);
      await g.addTracks('editor', pl.id, [g.cat.t4]);
    },
    then: async (t) => {
      t.answers(200).schema('feed-page');
      t.is('items[0].track.track_id', t.cat.t4).is('items[0].playlist.playlist_id', t.v.pl);
      t.ordered('items[*].added_at', 'descending');
    },
  }),

  tc('H2', 'Entries of a followed playlist', {
    as: 'fresh',
    given: async (g) => {
      await g.freshUser();
      await g.favorite('fresh', g.pl.public.id);
    },
    then: async (t) => {
      t.answers(200).every('items', 'playlist.playlist_id', t.pl.public.id);
      t.includesAll('items[*].track.track_id', [t.cat.t1, t.cat.t2, t.cat.t3]);
    },
  }),

  tc('I1', 'Paging out of range', { as: 'fresh', given: fresh, query: { limit: 101 }, then: async (t) => t.answers(422) }),

  tc('E1', 'An empty feed', { as: 'fresh', given: fresh, then: async (t) => t.answers(200).emptyPage() }),

  tc('U1', 'No token', { then: async (t) => t.answers(401, 'unauthorized') })
);

module.exports = [password, myPlaylists, feed];
