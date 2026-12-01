'use strict';
const { endpoint, tc, n } = require('../../builder/dsl');

const create = endpoint(
  {
    id: 'T-PL-01',
    method: 'POST',
    path: '/playlists',
    title: 'Create a playlist',
    auth: '✓',
    covers: 'PL-02 to PL-05, PL-21, G-03, G-04, G-10',
    notes: 'Playlists the requests create are deleted after each case (the resource tracker reads the answer).',
  },

  tc('H1', 'Create a playlist with tracks', {
    as: 'owner',
    json: { name: 'Sunday {{run}}', description: 'Coffee and vinyl.', track_ids: [n('t1'), n('t2'), n('t3')] },
    then: async (t) => {
      const id = t.val('playlist_id');
      t.answers(201).schema('playlist-detail').location('/api/v1/playlists/' + id).header('ETag', /^"\d+"$/);
      t.is('visibility', 'private').isUuid('share_token').is('owner.username', t.name('owner'));
      t.is('track_count', 3).is('follower_count', 0).is('is_collaborative', false);
      await t.holds(id, [t.cat.t1, t.cat.t2, t.cat.t3], 'owner');
    },
  }),

  tc('H2', 'Name only', { as: 'owner', json: { name: 'Empty {{run}}' }, then: async (t) => t.answers(201).is('track_count', 0) }),

  tc('H3', 'An empty track list is allowed', {
    as: 'owner',
    json: { name: 'Empty {{run}}', track_ids: [] },
    then: async (t) => t.answers(201).is('track_count', 0),
  }),

  tc('I1', "Visibility can't be chosen", {
    as: 'owner',
    json: { name: 'Shown {{run}}', visibility: 'public' },
    then: async (t) => t.answers(422, 'visibility_follows_favorites'),
  }),

  tc('I2', 'An unknown track creates nothing', {
    note: "The design checks the owner's count; parallel cases create the owner's playlists, so a fresh user's count is checked.",
    as: 'fresh',
    given: async (g) => {
      await g.freshUser();
    },
    json: { name: 'Ghost {{run}}', track_ids: [n('missing_id')] },
    then: async (t) => {
      t.answers(422, 'unknown_track');
      await t.send('fresh', 'GET', '/me');
      t.is('owned_playlist_count', 0);
    },
  }),

  tc('I3', "A track ID that isn't positive", {
    as: 'owner',
    json: { name: 'Zero {{run}}', track_ids: [0] },
    then: async (t) => {
      t.answers(422).field('track_ids');
      await t.send('owner', 'POST', '/playlists', { json: { name: 'Negative ' + t.run, track_ids: [-1] } });
      t.answers(422).field('track_ids');
    },
  }),

  tc('I4', 'Too long, or a bad URL', {
    as: 'owner',
    json: { name: 'x'.repeat(121) },
    then: async (t) => {
      t.answers(422).field('name');
      await t.send('owner', 'POST', '/playlists', { json: { name: 'Long ' + t.run, description: 'x'.repeat(2001) } });
      t.answers(422).field('description');
      await t.send('owner', 'POST', '/playlists', { json: { name: 'Cover ' + t.run, cover_url: 'ftp://x' } });
      t.answers(422).field('cover_url');
    },
  }),

  tc('I5', 'track_ids of the wrong type', { as: 'owner', json: { name: 'Typed {{run}}', track_ids: 'abc' }, then: async (t) => t.answers(400, 'bad_request') }),
  tc('I6', 'Malformed JSON', { as: 'owner', raw: '{"name": ', then: async (t) => t.answers(400, 'bad_request') }),

  tc('L1', 'More than 20 tracks', {
    as: 'owner',
    json: { name: 'Full {{run}}', track_ids: n('t_many') },
    then: async (t) => t.answers(422, 'playlist_full'),
  }),

  tc('L2', 'The 21st owned playlist', {
    as: 'fresh',
    given: async (g) => {
      await g.freshUser();
      await g.fill('fresh', 20);
    },
    json: { name: 'One too many {{run}}' },
    then: async (t) => {
      t.answers(422, 'playlist_limit_reached');
      await t.send('fresh', 'GET', '/me');
      t.is('owned_playlist_count', 20);
    },
  }),

  tc('E1', 'Empty object', { as: 'owner', json: {}, then: async (t) => t.answers(422, 'validation_failed').field('name') }),

  tc('E2', 'A blank name', {
    as: 'owner',
    json: { name: '' },
    then: async (t) => {
      t.answers(422).field('name');
      await t.send('owner', 'POST', '/playlists', { json: { name: '   ' } });
      t.answers(422).field('name');
    },
  }),

  tc('E3', 'No body', { as: 'owner', then: async (t) => t.answers(400, 'bad_request') }),
  tc('U1', 'No token', { json: { name: 'x' }, then: async (t) => t.answers(401, 'unauthorized') })
);

const get = endpoint(
  { id: 'T-PL-02', method: 'GET', path: '/playlists/{id}', title: 'Open a playlist', auth: '– / ✓', covers: 'PL-06 to PL-09, ROLE-09 to ROLE-17' },

  tc('H1', 'A public playlist, anon', {
    path: '/playlists/{{pl_public}}',
    then: async (t) => t.answers(200).schema('playlist-detail').header('ETag', /^"\d+"$/).is('visibility', 'public').hasNo('my_access').hasNo('share_token'),
  }),

  tc('H2', 'The owner sees the share token', {
    as: 'owner',
    path: '/playlists/{{pl_private}}',
    then: async (t) => t.answers(200).isUuid('share_token').is('my_access.can_view', true).is('my_access.can_edit', true).is('my_access.is_following', false),
  }),

  tc('H3', 'A viewer opens a private playlist', {
    as: 'viewer',
    path: '/playlists/{{pl_shared}}',
    then: async (t) => t.answers(200).is('my_access.can_edit', false).hasNo('share_token'),
  }),

  tc('H4', 'An editor opens it', {
    as: 'editor',
    path: '/playlists/{{pl_shared}}',
    then: async (t) => t.answers(200).is('my_access.can_edit', true).hasNo('share_token'),
  }),

  tc('H5', 'is_following', { as: 'owner', path: '/playlists/{{pl_public}}', then: async (t) => t.answers(200).is('my_access.is_following', true) }),
  tc('N2', 'A private playlist, anon', { path: '/playlists/{{pl_private}}', then: async (t) => t.answers(404) }),
  tc('N2b', 'A private playlist, stranger', { as: 'stranger', path: '/playlists/{{pl_private}}', then: async (t) => t.answers(404) }),
  tc('N1', 'An unknown ID', { path: '/playlists/{{missing_id}}', then: async (t) => t.answers(404, 'not_found') }),
  tc('I1', 'An ID of the wrong type', { path: '/playlists/abc', then: async (t) => t.answers(400, 'bad_request') })
);

module.exports = [create, get];
