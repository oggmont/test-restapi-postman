'use strict';
const { endpoint, tc } = require('../../builder/dsl');

// Auth: admin. Opt-in (tag admin). The users are fresh users, deleted after each case.
const fresh = async (g) => {
  await g.freshUser();
};
const curator = { role: 'curator' };

const role = endpoint(
  { id: 'T-ADMU-01', method: 'PUT', path: '/admin/users/{username}/role', title: "Change a user's role", auth: 'admin', covers: 'ADMU-01, ADMU-02, ADMU-05, AUTH-12, ROLE-02' },

  tc('H1', 'Promote to curator', {
    note: "The role is read on every request: the user's existing token can write the catalog at once.",
    as: 'admin',
    given: fresh,
    path: '/admin/users/{{fresh}}/role',
    json: curator,
    then: async (t) => {
      t.answers(200).schema('role-change').is('username', t.name('fresh')).is('role', 'curator');
      await t.send('fresh', 'POST', '/admin/artists', { json: { name: 'Promoted ' + t.run, artist_type: 'group' } });
      t.answers(201);
    },
  }),

  tc('H2', 'Back to listener', {
    as: 'admin',
    given: async (g) => {
      await g.freshUser();
      await g.promote('fresh', 'curator');
    },
    path: '/admin/users/{{fresh}}/role',
    json: { role: 'listener' },
    then: async (t) => {
      t.answers(200).is('role', 'listener');
      await t.send('fresh', 'POST', '/admin/artists', { json: { name: 'Demoted ' + t.run, artist_type: 'group' } });
      t.answers(403, 'forbidden');
    },
  }),

  tc('I1', 'An unknown role', { as: 'admin', given: fresh, path: '/admin/users/{{fresh}}/role', json: { role: 'superuser' }, then: async (t) => t.answers(422) }),
  tc('I2', "The admin's own role", { as: 'admin', path: '/admin/users/{{admin}}/role', json: { role: 'listener' }, then: async (t) => t.answers(422, 'cannot_change_own_role') }),
  tc('N1', 'An unknown user', { as: 'admin', path: '/admin/users/{{missing}}/role', json: curator, then: async (t) => t.answers(404) }),
  tc('E1', 'Empty object', { as: 'admin', given: fresh, path: '/admin/users/{{fresh}}/role', json: {}, then: async (t) => t.answers(422).field('role') }),

  tc('F1', 'A curator or a listener', {
    as: 'fresh',
    given: async (g) => {
      await g.freshUser();
      await g.freshUser('fresh2');
      await g.promote('fresh', 'curator');
    },
    path: '/admin/users/{{fresh2}}/role',
    json: curator,
    then: async (t) => {
      t.answers(403, 'forbidden');
      await t.send('stranger', 'PUT', '/admin/users/' + t.name('fresh2') + '/role', { json: { role: 'curator' } });
      t.answers(403, 'forbidden');
    },
  }),

  tc('U1', 'No token', { given: fresh, path: '/admin/users/{{fresh}}/role', json: curator, then: async (t) => t.answers(401, 'unauthorized') })
);

const password = endpoint(
  { id: 'T-ADMU-02', method: 'PUT', path: '/admin/users/{username}/password', title: "Set a user's password", auth: 'admin', covers: 'ADMU-03 to ADMU-05' },

  tc('H1', 'Set a password', {
    as: 'admin',
    given: async (g) => g.set('refresh', (await g.freshUser()).refresh),
    path: '/admin/users/{{fresh}}/password',
    json: { password: 'Reset-pass-{{run}}' },
    then: async (t) => {
      t.answers(204);
      t.scope.alsoPassword(t.name('fresh'), 'Reset-pass-' + t.run);
      await t.send('anon', 'POST', '/auth/login', { json: { username: t.name('fresh'), password: 'Reset-pass-' + t.run } });
      t.answers(200);
      await t.send('anon', 'POST', '/auth/refresh', { json: { refresh_token: t.v.refresh } });
      t.answers(401, 'invalid_grant');
    },
  }),

  tc('I1', 'Too short', { as: 'admin', given: fresh, path: '/admin/users/{{fresh}}/password', json: { password: 'Short-7' }, then: async (t) => t.answers(422).field('password') }),
  tc('N1', 'An unknown user', { as: 'admin', path: '/admin/users/{{missing}}/password', json: { password: 'Reset-pass-{{run}}' }, then: async (t) => t.answers(404) }),
  tc('E1', 'Empty object', { as: 'admin', given: fresh, path: '/admin/users/{{fresh}}/password', json: {}, then: async (t) => t.answers(422) }),
  tc('F1', 'A listener', { as: 'stranger', given: fresh, path: '/admin/users/{{fresh}}/password', json: { password: 'Reset-pass-{{run}}' }, then: async (t) => t.answers(403, 'forbidden') }),
  tc('U1', 'No token', { given: fresh, path: '/admin/users/{{fresh}}/password', json: { password: 'Reset-pass-{{run}}' }, then: async (t) => t.answers(401, 'unauthorized') })
);

module.exports = [role, password];
