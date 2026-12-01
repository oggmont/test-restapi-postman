'use strict';
const { endpoint, tc } = require('../../builder/dsl');

const fresh = async (g) => {
  await g.freshUser();
};

const getMe = endpoint(
  { id: 'T-ACC-02', method: 'GET', path: '/me', title: 'Own profile', auth: '✓', covers: 'ACC-09, ROLE-08, G-04' },

  tc('H1', 'Own profile', {
    as: 'owner',
    then: async (t) => {
      t.answers(200).schema('my-profile');
      t.is('username', t.name('owner')).is('email', t.name('owner') + '@example.com').is('role', 'listener');
      t.atLeast('owned_playlist_count', 3).atLeast('favorite_count', 1);
    },
  }),

  tc('H2', 'The counts of a new user', {
    as: 'fresh',
    given: fresh,
    then: async (t) => t.answers(200).is('owned_playlist_count', 0).is('favorite_count', 0),
  }),

  tc('H3', 'The counts follow changes', {
    p3: true,
    as: 'fresh',
    given: async (g) => {
      await g.freshUser();
      await g.playlist('fresh');
      await g.publicPlaylist('fresh');
    },
    then: async (t) => t.answers(200).is('owned_playlist_count', 2).is('favorite_count', 1),
  }),

  tc('U1', 'No token', {
    then: async (t) => t.answers(401, 'unauthorized').headerContains('WWW-Authenticate', 'Bearer'),
  }),

  tc('U4', 'The token of a deleted account', {
    as: 'fresh',
    given: async (g) => {
      await g.freshUser();
      await g.expect('fresh', 'DELETE', '/me', {}, 204);
    },
    then: async (t) => t.answers(401),
  })
);

const patchMe = endpoint(
  { id: 'T-ACC-03', method: 'PATCH', path: '/me', title: 'Edit own profile', auth: '✓', covers: 'ACC-10 to ACC-14, GEN-13' },

  tc('H1', 'Change the bio', {
    as: 'fresh',
    given: fresh,
    json: { bio: 'Road trips and boleros.' },
    then: async (t) => {
      t.answers(200).schema('my-profile').is('bio', 'Road trips and boleros.').is('display_name', t.name('fresh'));
      await t.send('fresh', 'GET', '/me');
      t.is('bio', 'Road trips and boleros.');
    },
  }),

  tc('H2', 'Change several fields', {
    as: 'fresh',
    given: fresh,
    json: { display_name: 'New Name', avatar_url: 'https://example.com/a.png', country_code: 'mx' },
    then: async (t) => t.answers(200).is('display_name', 'New Name').is('avatar_url', 'https://example.com/a.png').is('country_code', 'MX'),
  }),

  tc('H3', 'Null clears a nullable field', {
    as: 'fresh',
    given: async (g) => {
      await g.freshUser();
      await g.expect('fresh', 'PATCH', '/me', { json: { bio: 'Something' } }, 200);
    },
    json: { bio: null },
    then: async (t) => t.answers(200).is('bio', null),
  }),

  tc('I1', "The username can't change", {
    as: 'fresh',
    given: fresh,
    json: { username: 't{{run}}.new' },
    then: async (t) => t.answers(422, 'username_immutable'),
  }),

  tc('I2', "An avatar URL that isn't http(s)", {
    as: 'fresh',
    given: fresh,
    json: { avatar_url: 'ftp://example.com/a.png' },
    then: async (t) => t.answers(422).field('avatar_url'),
  }),

  tc('I3', 'Too long', {
    as: 'fresh',
    given: fresh,
    json: { display_name: 'x'.repeat(81) },
    then: async (t) => {
      t.answers(422).field('display_name');
      await t.send('fresh', 'PATCH', '/me', { json: { bio: 'x'.repeat(2001) } });
      t.answers(422).field('bio');
    },
  }),

  tc('I4', 'An unknown country', {
    as: 'fresh',
    given: fresh,
    json: { country_code: 'ZZ' },
    then: async (t) => t.answers(422, 'unknown_country'),
  }),

  tc('I5', 'Malformed JSON', { as: 'fresh', given: fresh, raw: '{"bio": ', then: async (t) => t.answers(400, 'bad_request') }),

  tc('E1', 'A blank or null display name', {
    note: "ACC-13: the display name is required; it can't be blanked or cleared.",
    as: 'fresh',
    given: fresh,
    json: { display_name: '  ' },
    then: async (t) => {
      t.answers(422).field('display_name');
      await t.send('fresh', 'PATCH', '/me', { json: { display_name: null } });
      t.answers(422).field('display_name');
    },
  }),

  tc('E2', 'Empty object leaves the profile unchanged', {
    note: 'Q-T-01: the test expects 200, unchanged.',
    as: 'fresh',
    given: fresh,
    json: {},
    then: async (t) => t.answers(200).is('display_name', t.name('fresh')),
  }),

  tc('E3', 'No body', { as: 'fresh', given: fresh, then: async (t) => t.answers(400, 'bad_request') }),

  tc('U1', 'No token', { json: { bio: 'x' }, then: async (t) => t.answers(401, 'unauthorized') })
);

const deleteMe = endpoint(
  {
    id: 'T-ACC-04',
    method: 'DELETE',
    path: '/me',
    title: 'Delete own account',
    auth: '✓',
    covers: 'ACC-15 to ACC-17, AUTH-13',
    notes: "The cases that follow the owner are `serial`: they change the owner's follower count.",
  },

  tc('H1', 'Delete the account', {
    tags: ['serial'],
    as: 'fresh',
    given: async (g) => {
      await g.freshUser();
      const pl = await g.publicPlaylist('fresh');
      g.set('pl', pl.id);
      await g.like('fresh', g.cat.t1);
      await g.followUser('fresh', 'owner');
      g.set('refresh', (await g.user('fresh')).refresh);
    },
    then: async (t) => {
      t.answers(204);
      const fresh = t.name('fresh');
      await t.send('anon', 'GET', '/users/' + fresh);
      t.answers(404, 'not_found');
      await t.send('fresh', 'GET', '/me');
      t.answers(401);
      await t.send('anon', 'POST', '/auth/refresh', { json: { refresh_token: t.v.refresh } });
      t.answers(401, 'invalid_grant');
      await t.send('anon', 'POST', '/auth/login', { json: { username: fresh, password: t.pw } });
      t.answers(401, 'invalid_credentials');
      await t.send('anon', 'GET', '/playlists/' + t.v.pl);
      t.answers(404);
    },
  }),

  tc('H2', 'Follower counts are corrected', {
    tags: ['serial'],
    as: 'fresh',
    given: async (g) => {
      await g.freshUser();
      await g.followUser('fresh', 'owner');
      const res = await g.expect('anon', 'GET', '/users/' + g.name('owner'), {}, 200);
      g.set('before', res.json.follower_count);
    },
    then: async (t) => {
      t.answers(204);
      await t.send('anon', 'GET', '/users/' + t.name('owner'));
      t.is('follower_count', t.v.before - 1);
    },
  }),

  tc('H3', "Entries added to someone else's playlist stay", {
    note: 'ACC-16: the entry stays; its added_by becomes null.',
    p3: true,
    as: 'fresh',
    given: async (g) => {
      await g.freshUser();
      const pl = await g.playlist('owner');
      g.set('pl', pl.id);
      await g.collaborator('owner', pl.id, 'fresh', 'editor');
      await g.addTracks('fresh', pl.id, [g.cat.t4]);
    },
    then: async (t) => {
      t.answers(204);
      await t.send('owner', 'GET', '/playlists/' + t.v.pl + '/tracks');
      t.listIs('items[*].track.track_id', [t.cat.t1, t.cat.t2, t.cat.t3, t.cat.t4]);
      t.itemIs('items', 'position', 4, 'added_by', null);
    },
  }),

  tc('U1', 'No token', { then: async (t) => t.answers(401, 'unauthorized') })
);

module.exports = [getMe, patchMe, deleteMe];
