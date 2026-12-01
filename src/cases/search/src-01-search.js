'use strict';
const { endpoint, tc } = require('../../builder/dsl');

module.exports = endpoint(
  { id: 'T-SRC-01', method: 'GET', path: '/search?q=', title: 'Search everything', auth: '–', covers: 'SRC-01 to SRC-05' },

  tc('H1', 'Search everything', {
    path: '/search',
    query: { q: 'come together' },
    then: async (t) => {
      t.answers(200).schema('search-results').is('query', 'come together').everyHas('items', ['kind', 'id', 'name', 'context', 'score']);
      const named = (kind) => t.list('items').filter((i) => i.kind === kind).map((i) => i.name);
      t.ok('a song named Come Together', named('song').indexOf('Come Together') >= 0, RL.show(named('song')));
      t.ok('a track named Come Together', named('track').indexOf('Come Together') >= 0, RL.show(named('track')));
    },
  }),

  tc('H2', 'Filter by kind', { path: '/search', query: { q: 'come together', types: 'song' }, then: async (t) => t.answers(200).every('items', 'kind', 'song') }),

  tc('H3', 'Accent-insensitive', {
    path: '/search',
    query: { q: 'jose' },
    then: async (t) => {
      const artists = t.list('items').filter((i) => i.kind === 'artist').map((i) => i.name);
      t.answers(200).ok('an artist José José', artists.indexOf('José José') >= 0, RL.show(artists));
    },
  }),

  tc('H4', 'Artists carry their slug', {
    path: '/search',
    query: { q: 'beatles', types: 'artist' },
    then: async (t) => t.answers(200).itemIs('items', 'name', 'The Beatles', 'slug', t.cat.band),
  }),

  tc('H5', 'Public playlists only', {
    path: '/search',
    query: { q: '{{run}}', types: 'playlist' },
    then: async (t) => {
      t.answers(200).includes('items[*].name', t.pl.public.name);
      t.excludes('items[*].name', t.pl.private.name).excludes('items[*].name', t.pl.shared.name);
    },
  }),

  tc('H6', 'Limit', { path: '/search', query: { q: 'the', limit: 3 }, then: async (t) => t.answers(200).countAtMost('items', 3) }),
  tc('I1', 'An unknown kind', { path: '/search', query: { q: 'beatles', types: 'bogus' }, then: async (t) => t.answers(422, 'invalid_type') }),
  tc('I2', 'Too long', { path: '/search', query: { q: 'x'.repeat(101) }, then: async (t) => t.answers(422) }),

  tc('I3', 'A limit out of range', {
    path: '/search',
    query: { q: 'beatles', limit: 0 },
    then: async (t) => {
      t.answers(422);
      await t.send('anon', 'GET', '/search', { query: { q: 'beatles', limit: 101 } });
      t.answers(422);
    },
  }),

  tc('E1', 'Blank', {
    path: '/search?q=',
    then: async (t) => {
      t.answers(422);
      await t.send('anon', 'GET', '/search?q=%20');
      t.answers(422);
    },
  }),

  tc('E2', 'Missing', { path: '/search', then: async (t) => t.answers(400, 'bad_request') })
);
