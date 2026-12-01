'use strict';
const { endpoint, tc } = require('../../builder/dsl');

// Run data: the editor, then the stranger, follow the owner; the owner favorites pl_public. Other
// shards may add followers to their own owner, never to this one; orders are still checked as
// relative orders, never as absolute positions.
const fresh = async (g) => {
  await g.freshUser();
};

const profile = endpoint(
  { id: 'T-USR-01', method: 'GET', path: '/users/{username}', title: 'Public profile', auth: '–', covers: 'USR-01, USR-02, USR-05' },

  tc('H1', 'A public profile', {
    path: '/users/{{owner}}',
    then: async (t) => t.answers(200).schema('user-profile').is('username', t.name('owner')).hasNo('email').hasNo('is_followed_by_me'),
  }),

  tc('H2', 'is_followed_by_me with a token', {
    as: 'stranger',
    path: '/users/{{owner}}',
    then: async (t) => {
      t.answers(200).is('is_followed_by_me', true);
      await t.send('viewer', 'GET', '/users/' + t.name('owner'));
      t.is('is_followed_by_me', false);
    },
  }),

  tc('N1', 'An unknown user', { path: '/users/{{missing}}', then: async (t) => t.answers(404, 'not_found') }),
  tc('I1', "A username that can't exist", { path: '/users/BAD%20NAME', then: async (t) => t.answers(404, 'not_found') })
);

const playlists = endpoint(
  { id: 'T-USR-02', method: 'GET', path: '/users/{username}/playlists', title: "A user's public playlists", auth: '–', covers: 'USR-03' },

  tc('H1', 'Public playlists only', {
    path: '/users/{{owner}}/playlists',
    query: { limit: 100 },
    then: async (t) => {
      t.answers(200).schema('playlist-summary-page').includes('items[*].playlist_id', t.pl.public.id);
      t.excludes('items[*].playlist_id', t.pl.private.id).excludes('items[*].playlist_id', t.pl.shared.id);
      t.every('items', 'visibility', 'public');
    },
  }),

  tc('H2', 'Even for the owner', {
    as: 'owner',
    path: '/users/{{owner}}/playlists',
    query: { limit: 100 },
    then: async (t) => {
      t.answers(200).includes('items[*].playlist_id', t.pl.public.id);
      t.excludes('items[*].playlist_id', t.pl.private.id).excludes('items[*].playlist_id', t.pl.shared.id);
    },
  }),

  tc('N1', 'An unknown user', { path: '/users/{{missing}}/playlists', then: async (t) => t.answers(404, 'not_found') }),
  tc('I1', 'Paging out of range', { path: '/users/{{owner}}/playlists', query: { limit: 0 }, then: async (t) => t.answers(422) }),
  tc('E1', 'No public playlists', { given: fresh, path: '/users/{{fresh}}/playlists', then: async (t) => t.answers(200).emptyPage() })
);

const favorites = endpoint(
  { id: 'T-USR-03', method: 'GET', path: '/users/{username}/favorites', title: "A user's favorites", auth: '–', covers: 'G-02' },

  tc('H1', "A user's favorites", {
    note: '"Not paged": the list has total, but no limit or offset.',
    path: '/users/{{owner}}/favorites',
    then: async (t) => {
      const id = t.pl.public.id;
      t.answers(200).schema('favorite-list');
      t.itemIs('items', 'playlist_id', id, 'visibility', 'public').itemIs('items', 'playlist_id', id, 'owner.username', t.name('owner'));
      t.ok('pl_public has favorited_at', RL.PATTERNS.timestamp.test(String((t.where('items', 'playlist_id', id) || {}).favorited_at)));
      t.countAtMost('items', 5).hasNo('limit').hasNo('offset');
    },
  }),

  tc('H2', 'Sort by name', {
    given: async (g) => {
      await g.favoritedInOrder(['c', 'A', 'b']);
    },
    path: '/users/{{fresh}}/favorites',
    query: { sort: 'name' },
    then: async (t) => t.answers(200).listIs('items[*].name', ['A', 'b', 'c']),
  }),

  tc('N1', 'An unknown user', { path: '/users/{{missing}}/favorites', then: async (t) => t.answers(404, 'not_found') }),
  tc('I1', 'An unknown sort', { path: '/users/{{owner}}/favorites', query: { sort: 'bogus' }, then: async (t) => t.answers(422, 'invalid_sort') }),
  tc('E1', 'No favorites', { given: fresh, path: '/users/{{fresh}}/favorites', then: async (t) => t.answers(200).emptyPage() })
);

const followers = endpoint(
  { id: 'T-USR-04', method: 'GET', path: '/users/{username}/followers', title: "A user's followers", auth: '–', covers: 'USR-04' },

  tc('H1', 'Who follows a user, newest first', {
    note: 'The design says "stranger first"; the test checks the relative order (stranger before editor).',
    path: '/users/{{owner}}/followers',
    query: { limit: 100 },
    then: async (t) => t.answers(200).schema('user-card-page').before('items[*].username', t.name('stranger'), t.name('editor')),
  }),

  tc('N1', 'An unknown user', { path: '/users/{{missing}}/followers', then: async (t) => t.answers(404, 'not_found') }),
  tc('I1', 'Paging out of range', { path: '/users/{{owner}}/followers', query: { limit: 101 }, then: async (t) => t.answers(422) }),
  tc('E1', 'No followers', { given: fresh, path: '/users/{{fresh}}/followers', then: async (t) => t.answers(200).emptyPage() })
);

const following = endpoint(
  { id: 'T-USR-05', method: 'GET', path: '/users/{username}/following', title: 'Whom a user follows', auth: '–', covers: 'USR-04' },

  tc('H1', 'Whom a user follows', {
    path: '/users/{{stranger}}/following',
    then: async (t) => t.answers(200).schema('user-card-page').includes('items[*].username', t.name('owner')),
  }),

  tc('N1', 'An unknown user', { path: '/users/{{missing}}/following', then: async (t) => t.answers(404, 'not_found') }),
  tc('I1', 'Paging out of range', { path: '/users/{{stranger}}/following', query: { offset: -1 }, then: async (t) => t.answers(422) }),
  tc('E1', 'Follows nobody', { given: fresh, path: '/users/{{fresh}}/following', then: async (t) => t.answers(200).emptyPage() })
);

module.exports = [profile, playlists, favorites, followers, following];
