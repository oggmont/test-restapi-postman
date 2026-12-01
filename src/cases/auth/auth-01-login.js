'use strict';
const { endpoint, tc } = require('../../builder/dsl');

const login = { username: '{{fresh}}', password: '{{pw}}' };
const fresh = async (g) => {
  await g.freshUser();
};

module.exports = endpoint(
  { id: 'T-AUTH-01', method: 'POST', path: '/auth/login', title: 'Log in', auth: '–', covers: 'AUTH-06, AUTH-09, AUTH-10, AUTH-11, AUTH-17' },

  tc('H1', 'Log in with the username', {
    given: fresh,
    json: login,
    then: async (t) => {
      t.answers(200).schema('token-pair');
      t.matches('access_token', RL.PATTERNS.jwt).is('token_type', 'Bearer').is('expires_in', 900).has('refresh_token');
      t.headerContains('Cache-Control', 'no-store').header('Pragma', 'no-cache');
    },
  }),

  tc('H1b', "The refresh token's lifetime is refresh_expires_in, 14 days", {
    note: 'Split from H1 so that F-01 (the field name) fails one case, not every login.',
    known: 'F-01',
    given: fresh,
    json: login,
    then: async (t) => t.answers(200).is('refresh_expires_in', 1209600),
  }),

  tc('H2', 'Log in with the email', {
    given: fresh,
    json: { username: '{{fresh}}@example.com', password: '{{pw}}' },
    then: async (t) => t.answers(200).schema('token-pair'),
  }),

  tc('H3', 'The access token works', {
    given: fresh,
    json: login,
    then: async (t) => {
      await t.send('anon', 'GET', '/me', { token: t.val('access_token') });
      t.answers(200).is('username', t.name('fresh'));
    },
  }),

  tc('H4', 'The JWT carries the documented claims', {
    p3: true,
    given: fresh,
    json: login,
    then: async (t) => t.answers(200).jwtFor('access_token', t.name('fresh')),
  }),

  tc('I1', 'Wrong password', {
    given: fresh,
    json: { username: '{{fresh}}', password: 'wrong-{{run}}' },
    then: async (t) => t.answers(401, 'invalid_credentials'),
  }),

  tc('I2', 'An unknown user gets the same answer as a wrong password', {
    given: async (g) => {
      await g.freshUser();
    },
    json: { username: '{{missing}}', password: '{{pw}}' },
    then: async (t) => {
      t.answers(401, 'invalid_credentials');
      const unknown = t.val('error');
      await t.send('anon', 'POST', '/auth/login', { json: { username: t.name('fresh'), password: 'wrong-' + t.run } });
      t.answers(401, 'invalid_credentials').is('error', unknown);
    },
  }),

  tc('I3', 'Malformed JSON', { raw: '{"username": ', then: async (t) => t.answers(400, 'bad_request') }),

  tc('E1', 'Empty object', { json: {}, then: async (t) => t.answers(422, 'validation_failed').fields(['username', 'password']) }),

  tc('E2', 'Blank strings', {
    json: { username: '', password: '  ' },
    then: async (t) => t.answers(422, 'validation_failed'),
  }),

  tc('E3', 'No body', { then: async (t) => t.answers(400, 'bad_request') })
);
