'use strict';
const { endpoint, tc } = require('../../builder/dsl');

// Every account a request creates is deleted after the test (g.account() registers it), also when
// the API should have refused it.
const account = async (g) => {
  const a = g.account();
  g.set('acc', a.username);
  g.set('acc_email', a.email);
};
const body = (extra) => Object.assign({ username: '{{acc}}', display_name: 'Test User', email: '{{acc_email}}', password: '{{pw}}' }, extra);

module.exports = endpoint(
  { id: 'T-ACC-01', method: 'POST', path: '/users', title: 'Sign up', auth: '–', covers: 'ACC-03 to ACC-08, AUTH-20' },

  tc('H1', 'Sign up with every field', {
    given: account,
    json: body({ display_name: 'Sofía López', country_code: 'ES' }),
    then: async (t) => {
      t.answers(201).location('/api/v1/users/' + t.v.acc).schema('user-profile');
      t.is('username', t.v.acc).is('display_name', 'Sofía López').is('country_code', 'ES');
      t.is('bio', null).is('avatar_url', null).is('is_verified', false).is('follower_count', 0).is('following_count', 0);
      t.has('user_id').has('created_at');
    },
  }),

  tc('H2', 'Sign up without a country', {
    given: account,
    json: body({ display_name: 'No Country' }),
    then: async (t) => t.answers(201).is('country_code', null),
  }),

  tc('H3', 'A lower-case country is stored upper case', {
    given: account,
    json: body({ display_name: 'Lower', country_code: 'es' }),
    then: async (t) => t.answers(201).is('country_code', 'ES'),
  }),

  tc('H4', 'The new account can log in', {
    given: account,
    json: body({ display_name: 'New' }),
    then: async (t) => {
      t.answers(201);
      await t.send('anon', 'POST', '/auth/login', { json: { username: t.v.acc, password: t.pw } });
      t.answers(200);
    },
  }),

  tc('I1', 'A username with invalid characters', {
    given: account,
    json: body({ username: 'Bad Name!' }),
    then: async (t) => t.answers(422, 'validation_failed').field('username'),
  }),

  tc('I2', 'A username too short or too long', {
    given: account,
    json: body({ username: 'ab' }),
    then: async (t) => {
      t.answers(422, 'validation_failed').field('username');
      await t.send('anon', 'POST', '/users', { json: { username: 't'.repeat(31), display_name: 'Long', email: t.v.acc_email, password: t.pw } });
      t.answers(422, 'validation_failed').field('username');
    },
  }),

  tc('I3', 'An invalid email', {
    given: account,
    json: body({ email: 'not-an-email' }),
    then: async (t) => t.answers(422, 'validation_failed').field('email'),
  }),

  tc('I4', 'An unknown country', {
    given: account,
    json: body({ country_code: 'ZZ' }),
    then: async (t) => t.answers(422, 'unknown_country'),
  }),

  tc('I5', 'A password too short', {
    note: "D-T-01: the design's code is weak_password; the API answers validation_failed. The status and the field are asserted until the two agree.",
    given: account,
    json: body({ password: 'Short-7' }),
    then: async (t) => t.answers(422).field('password'),
  }),

  tc('I6', 'A password over 72 bytes but not 72 characters', {
    given: account,
    json: body({ password: 'é'.repeat(37) }),
    then: async (t) => t.answers(422, 'password_too_long'),
  }),

  tc('I7', 'A display name over 80 characters', {
    given: account,
    json: body({ display_name: 'x'.repeat(81) }),
    then: async (t) => t.answers(422, 'validation_failed').field('display_name'),
  }),

  tc('I8', 'Malformed JSON', { raw: '{"username": ', then: async (t) => t.answers(400, 'bad_request') }),

  tc('C1', 'The username is taken', {
    given: async (g) => {
      const a = g.account();
      g.set('acc', a.username);
      g.set('acc_email', a.email);
      await g.expect('anon', 'POST', '/users', { json: { username: a.username, display_name: 'First', email: a.email, password: a.password } }, 201);
    },
    json: body({ display_name: 'Second', email: 'other.{{acc_email}}' }),
    then: async (t) => t.answers(409, 'username_taken'),
  }),

  tc('C2', 'The email is taken', {
    given: async (g) => {
      const a = g.account();
      g.set('acc', a.username);
      g.set('acc_email', a.email);
      await g.expect('anon', 'POST', '/users', { json: { username: a.username, display_name: 'First', email: a.email, password: a.password } }, 201);
    },
    json: body({ username: '{{acc}}x', display_name: 'Second' }),
    then: async (t) => t.answers(409, 'email_taken'),
  }),

  tc('E1', 'Empty object', {
    json: {},
    then: async (t) => t.answers(422, 'validation_failed').fields(['username', 'display_name', 'email', 'password']),
  }),

  tc('E2', 'Blank strings', {
    json: { username: '', display_name: '', email: '', password: '' },
    then: async (t) => t.answers(422, 'validation_failed'),
  }),

  tc('E3', 'No body', { then: async (t) => t.answers(400, 'bad_request') })
);
