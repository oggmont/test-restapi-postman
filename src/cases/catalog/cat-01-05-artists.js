'use strict';
const { endpoint, tc } = require('../../builder/dsl');

// The Beatles, Pink Floyd and José José are written by hand in the seed: their facts are stable.
// Everything else is looked up by slug at the start of the run (§4.4).
const common = { auth: '–' };

// Q-T-05: an unknown filter value answers 422, or 200 with no items; the case records which.
const unknownFilter = async (t) => {
  t.answersOneOf([422, 200]);
  if (t.res.status === 200) t.emptyPage();
  console.log('Q-T-05: ' + t.res.method + ' ' + t.res.url + ' answered ' + t.res.status);
};

const artists = endpoint(
  Object.assign({ id: 'T-CAT-01', method: 'GET', path: '/artists', title: 'Artists', covers: 'CAT-01' }, common),

  tc('H1', 'List artists, sorted by name', {
    query: { limit: 100 },
    then: async (t) => t.answers(200).schema('artist-page').page(100, 0).ordered('items[*].name', 'ascending', { collate: true }),
  }),

  tc('H2', 'Filter by type and country', {
    query: { type: 'group', country: 'GB', limit: 100 },
    then: async (t) => t.answers(200).includes('items[*].slug', t.cat.band).every('items', 'artist_type', 'group').every('items', 'country_code', 'GB'),
  }),

  tc('H3', 'Sort by followers', {
    query: { sort: 'followers', limit: 100 },
    then: async (t) => t.answers(200).ordered('items[*].follower_count', 'descending'),
  }),

  tc('I1', "A country that isn't two letters", { query: { country: 'GBR' }, then: async (t) => t.answers(422) }),
  tc('I2', 'An unknown sort', { query: { sort: 'bogus' }, then: async (t) => t.answers(422) }),
  tc('I3', 'An unknown type', { note: 'Q-T-05: 422, or 200 with no items; the answer is logged.', query: { type: 'bogus' }, then: unknownFilter }),
  tc('I4', 'Paging out of range', { query: { limit: 101 }, then: async (t) => t.answers(422) }),
  tc('E1', 'An empty filter', { path: '/artists?country=', then: async (t) => t.answers(422) })
);

const artist = endpoint(
  Object.assign({ id: 'T-CAT-02', method: 'GET', path: '/artists/{slug}', title: 'An artist', covers: 'CAT-02, CAT-17' }, common),

  tc('H1', 'An artist page', {
    path: '/artists/{{band}}',
    then: async (t) => {
      t.answers(200).schema('artist-detail').is('name', 'The Beatles').is('artist_type', 'group').is('country_code', 'GB');
      t.is('formed_year', 1960).is('disbanded_year', 1970).has('album_count').has('track_count').has('follower_count').hasNo('is_followed_by_me');
    },
  }),

  tc('H2', 'With a token', {
    as: 'fresh',
    given: async (g) => {
      await g.freshUser();
    },
    path: '/artists/{{band}}',
    then: async (t) => t.answers(200).is('is_followed_by_me', false),
  }),

  tc('N1', 'An unknown slug', { path: '/artists/{{missing}}', then: async (t) => t.answers(404, 'not_found') })
);

const discography = endpoint(
  Object.assign({ id: 'T-CAT-03', method: 'GET', path: '/artists/{slug}/albums', title: 'Discography', covers: 'CAT-03' }, common),

  tc('H1', 'Discography, by release date', {
    path: '/artists/{{band}}/albums',
    query: { limit: 100 },
    then: async (t) => {
      t.answers(200).schema('artist-album-page').itemIs('items', 'slug', t.cat.album_slug, 'role', 'main');
      t.ordered('items[*].release_date', 'ascending', { nullsLast: true });
    },
  }),

  tc('H2', 'Filter by type', { path: '/artists/{{band}}/albums', query: { type: 'studio', limit: 100 }, then: async (t) => t.answers(200).every('items', 'album_type', 'studio') }),
  tc('N1', 'An unknown artist', { path: '/artists/{{missing}}/albums', then: async (t) => t.answers(404, 'not_found') }),
  tc('I1', 'An unknown type', { note: 'Q-T-05: 422, or 200 with no items; the answer is logged.', path: '/artists/{{band}}/albums', query: { type: 'bogus' }, then: unknownFilter })
);

const members = endpoint(
  Object.assign({ id: 'T-CAT-04', method: 'GET', path: '/artists/{slug}/members', title: 'Members', covers: 'CAT-04, CAT-05' }, common),

  tc('H1', "A band's line-up, one row per stint", {
    path: '/artists/{{band2}}/members',
    then: async (t) => {
      t.answers(200).schema('member-list');
      const wright = t.list('items').filter((m) => m.name === 'Richard Wright');
      const stints = wright.map((m) => m.joined_year + '-' + m.left_year).sort();
      t.ok('Richard Wright has two stints: 1965–1979 and 1987–2008', RL.eq(stints, ['1965-1979', '1987-2008']), 'stints ' + RL.show(stints));
      t.everyHas('items', ['person_id', 'name', 'roles', 'joined_year', 'left_year']);
    },
  }),

  tc('H2', 'A solo artist', { path: '/artists/{{solo}}/members', then: async (t) => t.answers(200).listIs('items[*].name', ['José José']) }),
  tc('N1', 'An unknown artist', { path: '/artists/{{missing}}/members', then: async (t) => t.answers(404, 'not_found') })
);

const albumByUrl = endpoint(
  Object.assign({ id: 'T-CAT-05', method: 'GET', path: '/artists/{slug}/albums/{album_slug}', title: 'An album by its URL', covers: 'CAT-06, CAT-07' }, common),

  tc('H1', 'An album by its URL', {
    path: '/artists/{{band}}/albums/{{album_slug}}',
    then: async (t) => {
      t.answers(200).schema('album-detail').is('album_id', t.cat.album_id).is('title', 'Abbey Road').is('release_date', '1969-09-26');
      t.is('album_type', 'studio').is('label.name', 'Apple').is('artist.slug', t.cat.band).notEmpty('artists').notEmpty('genres').has('track_count');
    },
  }),

  tc('N1', 'An unknown album slug', { path: '/artists/{{band}}/albums/{{missing}}', then: async (t) => t.answers(404) }),
  tc('N1b', 'An album of another artist', { path: '/artists/{{band2}}/albums/{{album_slug}}', then: async (t) => t.answers(404) }),
  tc('N1c', 'An unknown artist', { path: '/artists/{{missing}}/albums/{{album_slug}}', then: async (t) => t.answers(404) })
);

module.exports = [artists, artist, discography, members, albumByUrl];
