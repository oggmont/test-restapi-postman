'use strict';
const { endpoint, tc } = require('../../builder/dsl');

const shared = async (g) => g.set('pl', (await g.sharedPlaylist()).id);
const viewer = { role: 'viewer' };

const list = endpoint(
  { id: 'T-COL-01', method: 'GET', path: '/playlists/{id}/collaborators', title: 'List collaborators', auth: 'owner, collaborators', covers: 'COL-01' },

  tc('H1', 'The owner lists the collaborators', {
    as: 'owner',
    path: '/playlists/{{pl_shared}}/collaborators',
    then: async (t) => {
      t.answers(200).schema('collaborator-list');
      t.itemIs('items', 'username', t.name('editor'), 'role', 'editor').itemIs('items', 'username', t.name('viewer'), 'role', 'viewer');
      t.everyHas('items', ['display_name', 'added_at']);
    },
  }),

  tc('H2', 'Collaborators can list them', {
    as: 'editor',
    path: '/playlists/{{pl_shared}}/collaborators',
    then: async (t) => {
      const both = [t.name('editor'), t.name('viewer')];
      t.answers(200).includesAll('items[*].username', both);
      await t.send('viewer', 'GET', '/playlists/' + t.pl.shared.id + '/collaborators');
      t.answers(200).includesAll('items[*].username', both);
    },
  }),

  tc('F1', 'A stranger, public playlist', { as: 'stranger', path: '/playlists/{{pl_public}}/collaborators', then: async (t) => t.answers(403, 'forbidden') }),
  tc('N2', 'A stranger, private playlist', { as: 'stranger', path: '/playlists/{{pl_shared}}/collaborators', then: async (t) => t.answers(404) }),
  tc('N1', 'An unknown playlist', { as: 'owner', path: '/playlists/{{missing_id}}/collaborators', then: async (t) => t.answers(404) }),
  tc('I1', 'An ID of the wrong type', { as: 'owner', path: '/playlists/abc/collaborators', then: async (t) => t.answers(400, 'bad_request') }),
  tc('E1', 'No collaborators', { as: 'owner', path: '/playlists/{{pl_private}}/collaborators', then: async (t) => t.answers(200).emptyPage() }),
  tc('U1', 'No token', { known: 'F-06', path: '/playlists/{{pl_public}}/collaborators', then: async (t) => t.answers(401, 'unauthorized') })
);

const put = endpoint(
  { id: 'T-COL-02', method: 'PUT', path: '/playlists/{id}/collaborators/{username}', title: 'Add or change a collaborator', auth: 'owner', covers: 'COL-02 to COL-05' },

  tc('H1', 'Add a viewer', {
    as: 'owner',
    given: shared,
    path: '/playlists/{{pl}}/collaborators/{{stranger}}',
    json: viewer,
    then: async (t) => {
      t.answers(201).schema('collaborator');
      await t.send('owner', 'GET', '/playlists/' + t.v.pl + '/collaborators');
      t.itemIs('items', 'username', t.name('stranger'), 'role', 'viewer');
      await t.send('stranger', 'GET', '/playlists/' + t.v.pl);
      t.answers(200);
    },
  }),

  tc('H2', 'Change the role', {
    as: 'owner',
    given: async (g) => {
      const pl = await g.sharedPlaylist();
      g.set('pl', pl.id);
      await g.collaborator('owner', pl.id, 'stranger', 'viewer');
    },
    path: '/playlists/{{pl}}/collaborators/{{stranger}}',
    json: { role: 'editor' },
    then: async (t) => t.answers(200).is('role', 'editor'),
  }),

  tc('H3', 'The same role again', {
    as: 'owner',
    given: shared,
    path: '/playlists/{{pl}}/collaborators/{{editor}}',
    json: { role: 'editor' },
    then: async (t) => t.answers(200).is('role', 'editor'),
  }),

  tc('I1', 'An invalid role', {
    as: 'owner',
    given: shared,
    path: '/playlists/{{pl}}/collaborators/{{stranger}}',
    json: { role: 'owner' },
    then: async (t) => {
      t.answers(422);
      await t.send('owner', 'PUT', '/playlists/' + t.v.pl + '/collaborators/' + t.name('stranger'), { json: { role: 'admin' } });
      t.answers(422);
    },
  }),

  tc('I2', "The owner can't be a collaborator", {
    as: 'owner',
    given: shared,
    path: '/playlists/{{pl}}/collaborators/{{owner}}',
    json: viewer,
    then: async (t) => t.answers(422, 'owner_as_collaborator'),
  }),

  tc('I3', 'Malformed JSON', { as: 'owner', given: shared, path: '/playlists/{{pl}}/collaborators/{{stranger}}', raw: '{"role": ', then: async (t) => t.answers(400, 'bad_request') }),
  tc('N1', 'An unknown user', { as: 'owner', given: shared, path: '/playlists/{{pl}}/collaborators/{{missing}}', json: viewer, then: async (t) => t.answers(404, 'not_found') }),
  tc('N1b', 'An unknown playlist', { as: 'owner', path: '/playlists/{{missing_id}}/collaborators/{{stranger}}', json: viewer, then: async (t) => t.answers(404) }),
  tc('F1', "An editor can't add", { as: 'editor', given: shared, path: '/playlists/{{pl}}/collaborators/{{stranger}}', json: viewer, then: async (t) => t.answers(403, 'forbidden') }),
  tc('N2', 'A stranger, private playlist', { as: 'stranger', given: shared, path: '/playlists/{{pl}}/collaborators/{{stranger}}', json: viewer, then: async (t) => t.answers(404) }),

  tc('E1', 'Empty object, blank role', {
    as: 'owner',
    given: shared,
    path: '/playlists/{{pl}}/collaborators/{{stranger}}',
    json: {},
    then: async (t) => {
      t.answers(422).field('role');
      await t.send('owner', 'PUT', '/playlists/' + t.v.pl + '/collaborators/' + t.name('stranger'), { json: { role: '' } });
      t.answers(422).field('role');
    },
  }),

  tc('E2', 'No body', { as: 'owner', given: shared, path: '/playlists/{{pl}}/collaborators/{{stranger}}', then: async (t) => t.answers(400, 'bad_request') }),
  tc('U1', 'No token', { path: '/playlists/{{pl_shared}}/collaborators/{{stranger}}', json: viewer, then: async (t) => t.answers(401, 'unauthorized') })
);

const remove = endpoint(
  { id: 'T-COL-03', method: 'DELETE', path: '/playlists/{id}/collaborators/{username}', title: 'Remove a collaborator', auth: 'owner, self', covers: 'COL-06, COL-07' },

  tc('H1', 'The owner removes a collaborator', {
    as: 'owner',
    given: shared,
    path: '/playlists/{{pl}}/collaborators/{{viewer}}',
    then: async (t) => {
      t.answers(204);
      await t.send('owner', 'GET', '/playlists/' + t.v.pl + '/collaborators');
      t.excludes('items[*].username', t.name('viewer'));
      await t.send('viewer', 'GET', '/playlists/' + t.v.pl);
      t.answers(404);
    },
  }),

  tc('H2', 'A collaborator leaves', { as: 'editor', given: shared, path: '/playlists/{{pl}}/collaborators/{{editor}}', then: async (t) => t.answers(204) }),

  tc('H3', "A removed editor's entries stay", {
    note: 'COL-07: the entry stays, still added by the editor.',
    as: 'owner',
    given: async (g) => {
      const pl = await g.sharedPlaylist();
      g.set('pl', pl.id);
      await g.addTracks('editor', pl.id, [g.cat.t4]);
    },
    path: '/playlists/{{pl}}/collaborators/{{editor}}',
    then: async (t) => {
      t.answers(204);
      await t.send('owner', 'GET', '/playlists/' + t.v.pl + '/tracks');
      t.listIs('items[*].track.track_id', [t.cat.t1, t.cat.t2, t.cat.t3, t.cat.t4]);
      t.itemIs('items', 'position', 4, 'added_by.username', t.name('editor'));
    },
  }),

  tc('F1', 'An editor removes someone else', { as: 'editor', given: shared, path: '/playlists/{{pl}}/collaborators/{{viewer}}', then: async (t) => t.answers(403, 'forbidden') }),
  tc('N1', 'An unknown user', { as: 'owner', given: shared, path: '/playlists/{{pl}}/collaborators/{{missing}}', then: async (t) => t.answers(404, 'not_found') }),

  tc('N1b', "The user isn't a collaborator", {
    note: 'Q-T-04: the test expects 404.',
    known: 'F-07',
    as: 'owner',
    given: shared,
    path: '/playlists/{{pl}}/collaborators/{{stranger}}',
    then: async (t) => t.answers(404),
  }),

  tc('N2', 'A stranger, private playlist', { as: 'stranger', given: shared, path: '/playlists/{{pl}}/collaborators/{{viewer}}', then: async (t) => t.answers(404) }),
  tc('I1', 'An ID of the wrong type', { as: 'owner', path: '/playlists/abc/collaborators/{{viewer}}', then: async (t) => t.answers(400, 'bad_request') }),
  tc('U1', 'No token', { path: '/playlists/{{pl_shared}}/collaborators/{{viewer}}', then: async (t) => t.answers(401, 'unauthorized') })
);

module.exports = [list, put, remove];
