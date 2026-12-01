'use strict';
const { endpoint, tc } = require('../../builder/dsl');

// Cases that change an artist's or the owner's follower count are `serial`: the runner runs them
// alone after the parallel shards, so a before/after comparison holds.
const fresh = async (g) => {
  await g.freshUser();
};
const followsBand2 = async (g) => {
  await g.freshUser();
  await g.followArtist('fresh', g.cat.band2);
};
const followsOwner = async (g) => {
  await g.freshUser();
  await g.followUser('fresh', 'owner');
};

const followArtist = endpoint(
  { id: 'T-FOL-03', method: 'PUT', path: '/me/following/artists/{slug}', title: 'Follow an artist', auth: '✓', covers: 'FOL-02, FOL-04, FOL-05' },

  tc('H1', 'Follow an artist', {
    tags: ['serial'],
    as: 'fresh',
    given: fresh,
    path: '/me/following/artists/{{band2}}',
    then: async (t) => {
      t.answers(204);
      await t.send('fresh', 'GET', '/artists/' + t.cat.band2);
      t.is('is_followed_by_me', true);
    },
  }),

  tc('H2', 'The counter goes up once', {
    tags: ['serial'],
    p3: true,
    as: 'fresh',
    given: async (g) => {
      await g.freshUser();
      g.set('before', (await g.expect('anon', 'GET', '/artists/' + g.cat.band2, {}, 200)).json.follower_count);
    },
    path: '/me/following/artists/{{band2}}',
    then: async (t) => {
      t.answers(204);
      await t.send('fresh', 'PUT', '/me/following/artists/' + t.cat.band2);
      await t.send('anon', 'GET', '/artists/' + t.cat.band2);
      t.is('follower_count', t.v.before + 1);
    },
  }),

  tc('H3', 'Following is idempotent', { tags: ['serial'], as: 'fresh', given: followsBand2, path: '/me/following/artists/{{band2}}', then: async (t) => t.answers(204) }),
  tc('N1', 'An unknown artist', { as: 'fresh', given: fresh, path: '/me/following/artists/{{missing}}', then: async (t) => t.answers(404, 'not_found') }),
  tc('U1', 'No token', { path: '/me/following/artists/{{band2}}', then: async (t) => t.answers(401, 'unauthorized') })
);

const unfollowArtist = endpoint(
  { id: 'T-FOL-04', method: 'DELETE', path: '/me/following/artists/{slug}', title: 'Unfollow an artist', auth: '✓', covers: 'FOL-02, FOL-04' },

  tc('H1', 'Unfollow an artist', {
    tags: ['serial'],
    as: 'fresh',
    given: followsBand2,
    path: '/me/following/artists/{{band2}}',
    then: async (t) => {
      t.answers(204);
      await t.send('fresh', 'GET', '/artists/' + t.cat.band2);
      t.is('is_followed_by_me', false);
    },
  }),

  tc('H2', 'Unfollowing is idempotent', { as: 'fresh', given: fresh, path: '/me/following/artists/{{band2}}', then: async (t) => t.answers(204) }),
  tc('N1', 'An unknown artist', { as: 'fresh', given: fresh, path: '/me/following/artists/{{missing}}', then: async (t) => t.answers(404, 'not_found') }),
  tc('U1', 'No token', { path: '/me/following/artists/{{band2}}', then: async (t) => t.answers(401, 'unauthorized') })
);

const followUser = endpoint(
  { id: 'T-FOL-05', method: 'PUT', path: '/me/following/users/{username}', title: 'Follow a user', auth: '✓', covers: 'FOL-03 to FOL-06' },

  tc('H1', 'Follow a user', {
    tags: ['serial'],
    as: 'fresh',
    given: fresh,
    path: '/me/following/users/{{owner}}',
    then: async (t) => {
      t.answers(204);
      await t.send('anon', 'GET', '/users/' + t.name('owner') + '/followers', { query: { limit: 100 } });
      t.includes('items[*].username', t.name('fresh'));
      await t.send('anon', 'GET', '/users/' + t.name('fresh'));
      t.is('following_count', 1);
    },
  }),

  tc('H2', 'Following is idempotent', {
    tags: ['serial'],
    as: 'fresh',
    given: followsOwner,
    path: '/me/following/users/{{owner}}',
    then: async (t) => {
      t.answers(204);
      await t.send('anon', 'GET', '/users/' + t.name('fresh'));
      t.is('following_count', 1);
    },
  }),

  tc('I1', 'Follow yourself', { as: 'fresh', given: fresh, path: '/me/following/users/{{fresh}}', then: async (t) => t.answers(422, 'cannot_follow_self') }),
  tc('N1', 'An unknown user', { as: 'fresh', given: fresh, path: '/me/following/users/{{missing}}', then: async (t) => t.answers(404, 'not_found') }),
  tc('U1', 'No token', { path: '/me/following/users/{{owner}}', then: async (t) => t.answers(401, 'unauthorized') })
);

const unfollowUser = endpoint(
  { id: 'T-FOL-06', method: 'DELETE', path: '/me/following/users/{username}', title: 'Unfollow a user', auth: '✓', covers: 'FOL-03, FOL-04' },

  tc('H1', 'Unfollow a user', {
    tags: ['serial'],
    as: 'fresh',
    given: followsOwner,
    path: '/me/following/users/{{owner}}',
    then: async (t) => {
      t.answers(204);
      await t.send('anon', 'GET', '/users/' + t.name('fresh'));
      t.is('following_count', 0);
    },
  }),

  tc('H2', 'Unfollowing is idempotent', { as: 'fresh', given: fresh, path: '/me/following/users/{{owner}}', then: async (t) => t.answers(204) }),
  tc('N1', 'An unknown user', { as: 'fresh', given: fresh, path: '/me/following/users/{{missing}}', then: async (t) => t.answers(404, 'not_found') }),
  tc('U1', 'No token', { path: '/me/following/users/{{owner}}', then: async (t) => t.answers(401, 'unauthorized') })
);

const followedArtists = endpoint(
  { id: 'T-FOL-07', method: 'GET', path: '/me/following/artists', title: 'Followed artists', auth: '✓', covers: 'FOL-08' },

  tc('H1', 'Followed artists', {
    tags: ['serial'],
    as: 'fresh',
    given: async (g) => {
      await g.freshUser();
      await g.followArtist('fresh', g.cat.band);
      await g.followArtist('fresh', g.cat.band2);
    },
    then: async (t) => t.answers(200).schema('followed-artist-page').includesAll('items[*].artist.slug', [t.cat.band, t.cat.band2]),
  }),

  tc('I1', 'Paging out of range', { as: 'fresh', given: fresh, query: { limit: 0 }, then: async (t) => t.answers(422) }),
  tc('E1', 'None followed', { as: 'fresh', given: fresh, then: async (t) => t.answers(200).emptyPage() }),
  tc('U1', 'No token', { then: async (t) => t.answers(401, 'unauthorized') })
);

const cAb = async (g) => {
  await g.favoritedInOrder(['c', 'A', 'b']);
};

const followedPlaylists = endpoint(
  { id: 'T-FOL-08', method: 'GET', path: '/me/following/playlists', title: 'Own favorites', auth: '✓', covers: 'FOL-08, G-02' },

  tc('H1', 'Favorites, oldest first by default', {
    known: 'F-08',
    as: 'fresh',
    given: cAb,
    then: async (t) => t.answers(200).schema('followed-playlist-page').listIs('items[*].playlist.name', ['c', 'A', 'b']),
  }),

  tc('H2', 'Sort by name', { as: 'fresh', given: cAb, query: { sort: 'name' }, then: async (t) => t.answers(200).listIs('items[*].playlist.name', ['A', 'b', 'c']) }),
  tc('I1', 'An unknown sort', { as: 'fresh', given: fresh, query: { sort: 'bogus' }, then: async (t) => t.answers(422, 'invalid_sort') }),
  tc('E1', 'No favorites', { as: 'fresh', given: fresh, then: async (t) => t.answers(200).emptyPage() }),
  tc('U1', 'No token', { then: async (t) => t.answers(401, 'unauthorized') })
);

const playlistFollowers = endpoint(
  { id: 'T-FOL-09', method: 'GET', path: '/playlists/{id}/followers', title: "A playlist's followers", auth: '– / ✓', covers: 'FOL-09' },

  tc('H1', 'Followers of a public playlist', {
    path: '/playlists/{{pl_public}}/followers',
    then: async (t) => t.answers(200).schema('user-card-page').includes('items[*].username', t.name('owner')),
  }),

  tc('N2', 'A private playlist', {
    path: '/playlists/{{pl_private}}/followers',
    then: async (t) => {
      t.answers(404);
      await t.send('stranger', 'GET', '/playlists/' + t.pl.private.id + '/followers');
      t.answers(404);
    },
  }),

  tc('N1', 'An unknown playlist', { path: '/playlists/{{missing_id}}/followers', then: async (t) => t.answers(404) }),
  tc('I1', 'An ID of the wrong type', { path: '/playlists/abc/followers', then: async (t) => t.answers(400, 'bad_request') }),
  tc('I2', 'Paging out of range', { path: '/playlists/{{pl_public}}/followers', query: { limit: 101 }, then: async (t) => t.answers(422) }),
  tc('E1', 'No followers', { as: 'owner', path: '/playlists/{{pl_private}}/followers', then: async (t) => t.answers(200).emptyPage() })
);

module.exports = [followArtist, unfollowArtist, followUser, unfollowUser, followedArtists, followedPlaylists, playlistFollowers];
