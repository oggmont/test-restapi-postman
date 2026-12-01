'use strict';
const { endpoint, tc } = require('../../builder/dsl');

module.exports = endpoint(
  { id: 'T-REF-01', method: 'GET', path: '/reference/{name}', title: 'Reference data', auth: '–', covers: 'REF-01 to REF-03' },

  tc('H1', 'Every list', {
    note: 'Data-driven over the seven lists: the request is the first list, the test script reads the others.',
    path: '/reference/countries',
    data: ['countries', 'artist-types', 'album-types', 'artist-roles', 'credit-roles', 'playlist-visibilities', 'playlist-roles'],
    then: async (t) => {
      for (const [i, name] of t.input.entries()) {
        if (i > 0) await t.send('anon', 'GET', '/reference/' + name);
        t.ok(name + ': answers 200', t.res.status === 200, String(t.res));
        t.schema('reference-list').notEmpty('$').header('Cache-Control', /max-age=\d+/);
      }
    },
  }),

  tc('H2', 'Known values', {
    path: '/reference/playlist-visibilities',
    then: async (t) => {
      t.includesAll('[*].code', ['public', 'unlisted', 'private']);
      await t.send('anon', 'GET', '/reference/playlist-roles');
      t.includesAll('[*].code', ['editor', 'viewer']);
    },
  }),

  tc('N1', 'An unknown list', {
    path: '/reference/{{missing}}',
    then: async (t) => t.answers(404, 'not_found'),
  }),

  tc('I1', 'The wrong case', {
    path: '/reference/COUNTRIES',
    then: async (t) => t.answers(404),
  })
);
