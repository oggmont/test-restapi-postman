'use strict';
const { endpoint, tc } = require('../../builder/dsl');

// A fresh user, with its refresh token as {{refresh}}.
const session = async (g) => {
  const user = await g.freshUser();
  g.set('refresh', user.refresh);
};

const refresh = endpoint(
  { id: 'T-AUTH-02', method: 'POST', path: '/auth/refresh', title: 'Refresh the session', auth: '–', covers: 'AUTH-07, AUTH-15, AUTH-16' },

  tc('H1', 'Exchange a refresh token', {
    given: session,
    json: { refresh_token: '{{refresh}}' },
    then: async (t) => t.answers(200).schema('token-pair').isNot('refresh_token', t.v.refresh).headerContains('Cache-Control', 'no-store'),
  }),

  tc('H2', 'The new access token works', {
    given: session,
    json: { refresh_token: '{{refresh}}' },
    then: async (t) => {
      t.answers(200);
      await t.send('anon', 'GET', '/me', { token: t.val('access_token') });
      t.answers(200).is('username', t.name('fresh'));
    },
  }),

  tc('I1', 'Reusing a used refresh token revokes the whole family', {
    given: async (g) => {
      const user = await g.freshUser();
      g.set('refresh', user.refresh);
      const res = await g.expect('anon', 'POST', '/auth/refresh', { json: { refresh_token: user.refresh } }, 200);
      g.set('rotated', res.json.refresh_token);
    },
    json: { refresh_token: '{{refresh}}' },
    then: async (t) => {
      t.answers(401, 'invalid_grant');
      await t.send('anon', 'POST', '/auth/refresh', { json: { refresh_token: t.v.rotated } });
      t.answers(401, 'invalid_grant');
    },
  }),

  tc('I2', 'Unknown token', { json: { refresh_token: 'abc' }, then: async (t) => t.answers(401, 'invalid_grant') }),

  tc('I3', 'An access token instead of a refresh token', {
    known: 'F-02',
    given: async (g) => {
      const user = await g.freshUser();
      g.set('access', await user.token());
    },
    json: { refresh_token: '{{access}}' },
    then: async (t) => t.answers(401, 'invalid_grant'),
  }),

  tc('I4', 'A token after logout', {
    given: async (g) => {
      const user = await g.freshUser();
      g.set('refresh', user.refresh);
      await g.expect('anon', 'POST', '/auth/logout', { json: { refresh_token: user.refresh } }, 204);
    },
    json: { refresh_token: '{{refresh}}' },
    then: async (t) => t.answers(401, 'invalid_grant'),
  }),

  tc('I5', 'Malformed JSON', { raw: '{"refresh_token": ', then: async (t) => t.answers(400, 'bad_request') }),
  tc('E1', 'Empty object', { json: {}, then: async (t) => t.answers(422, 'validation_failed').field('refresh_token') }),
  tc('E2', 'Blank token', { json: { refresh_token: '' }, then: async (t) => t.answers(422, 'validation_failed') }),
  tc('E3', 'No body', { then: async (t) => t.answers(400, 'bad_request') })
);

const logout = endpoint(
  { id: 'T-AUTH-03', method: 'POST', path: '/auth/logout', title: 'Log out', auth: '–', covers: 'AUTH-08' },

  tc('H1', 'End a session', {
    given: session,
    json: { refresh_token: '{{refresh}}' },
    then: async (t) => {
      t.answers(204);
      await t.send('anon', 'POST', '/auth/refresh', { json: { refresh_token: t.v.refresh } });
      t.answers(401, 'invalid_grant');
    },
  }),

  tc('H2', 'An unknown token is ignored', { json: { refresh_token: 'abc' }, then: async (t) => t.answers(204) }),

  tc('H3', 'The access token still works until it expires', {
    note: "Access tokens are stateless and can't be revoked.",
    p3: true,
    given: session,
    json: { refresh_token: '{{refresh}}' },
    then: async (t) => {
      t.answers(204);
      await t.send('fresh', 'GET', '/me');
      t.answers(200);
    },
  }),

  tc('I1', 'Malformed JSON', { raw: '{"refresh_token": ', then: async (t) => t.answers(400, 'bad_request') }),
  tc('E1', 'Empty object', { json: {}, then: async (t) => t.answers(422, 'validation_failed').field('refresh_token') }),
  tc('E2', 'No body', { then: async (t) => t.answers(400, 'bad_request') })
);

module.exports = [refresh, logout];
