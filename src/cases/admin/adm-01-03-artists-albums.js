'use strict';
const { endpoint, tc, n } = require('../../builder/dsl');

// Opt-in (tag `admin`): the catalog rows these cases create can't be deleted through the API.
// Their names contain the run ID; `make stack-reset` removes them. Every negative request is
// otherwise valid, with exactly one thing wrong.
const artist = async (g) => {
  const a = await g.artist();
  g.set('artist', a.id);
  g.set('artist_slug', a.slug);
};
const notes = 'Opt-in (tag admin): the rows these cases create stay in the dev database until `make stack-reset`.';
const albumBody = (extra) =>
  Object.assign(
    {
      title: 'Test Album {{run}}',
      artist_id: n('artist'),
      artists: [{ artist_id: n('artist'), role: 'main' }],
      genres: [{ genre_id: n('genre_id'), is_primary: true }],
    },
    extra
  );

const createArtist = endpoint(
  { id: 'T-ADM-01', method: 'POST', path: '/admin/artists', title: 'Create an artist', auth: 'curator', covers: 'ADM-01, ADM-03, ADM-10, ADM-14', notes },

  tc('H1', 'Create an artist, slug generated', {
    as: 'admin',
    json: { name: 'Test Artist {{run}}', artist_type: 'group', country_code: 'MX' },
    then: async (t) => {
      t.answers(201).location('/api/v1/artists/test-artist-' + t.run).is('slug', 'test-artist-' + t.run);
      await t.send('anon', 'GET', '/artists/test-artist-' + t.run);
      t.answers(200).is('name', 'Test Artist ' + t.run);
    },
  }),

  tc('H2', 'A curator can write the catalog', {
    p3: true,
    as: 'fresh',
    given: async (g) => {
      await g.freshUser();
      await g.promote('fresh', 'curator');
    },
    json: { name: 'Curator Artist {{run}}', artist_type: 'solo' },
    then: async (t) => t.answers(201),
  }),

  tc('C1', 'The slug is taken', { as: 'admin', json: { name: 'Copycat {{run}}', artist_type: 'group', slug: '{{band}}' }, then: async (t) => t.answers(409, 'slug_taken') }),

  tc('I1', 'An unknown type or country', {
    as: 'admin',
    json: { name: 'Bogus {{run}}', artist_type: 'bogus' },
    then: async (t) => {
      t.answers(422);
      await t.send('admin', 'POST', '/admin/artists', { json: { name: 'Nowhere ' + t.run, artist_type: 'group', country_code: 'ZZ' } });
      t.answers(422);
    },
  }),

  tc('I2', 'Disbanded before formed', {
    as: 'admin',
    json: { name: 'Backwards {{run}}', artist_type: 'group', formed_year: 2000, disbanded_year: 1990 },
    then: async (t) => t.answers(422),
  }),

  tc('I3', 'A bad slug, a bad URL', {
    as: 'admin',
    json: { name: 'Slug {{run}}', artist_type: 'group', slug: 'Not A Slug' },
    then: async (t) => {
      t.answers(422).field('slug');
      await t.send('admin', 'POST', '/admin/artists', { json: { name: 'Image ' + t.run, artist_type: 'group', image_url: 'ftp://x' } });
      t.answers(422).field('image_url');
    },
  }),

  tc('E1', 'Empty object, blank name', {
    as: 'admin',
    json: {},
    then: async (t) => {
      t.answers(422).field('name');
      await t.send('admin', 'POST', '/admin/artists', { json: { name: '', artist_type: 'group' } });
      t.answers(422).field('name');
    },
  }),

  tc('E2', 'No body', { as: 'admin', then: async (t) => t.answers(400, 'bad_request') }),
  tc('F1', 'A listener', { as: 'stranger', json: { name: 'Listener {{run}}', artist_type: 'group' }, then: async (t) => t.answers(403, 'forbidden') }),
  tc('U1', 'No token', { json: { name: 'Anon {{run}}', artist_type: 'group' }, then: async (t) => t.answers(401, 'unauthorized') })
);

const editArtist = endpoint(
  { id: 'T-ADM-02', method: 'PATCH', path: '/admin/artists/{id}', title: 'Edit an artist', auth: 'curator', covers: 'ADM-04', notes },

  tc('H1', 'Renaming keeps the slug', {
    as: 'admin',
    given: artist,
    path: '/admin/artists/{{artist}}',
    json: { name: 'Renamed {{run}} {{artist}}' },
    then: async (t) => t.answers(200).is('name', 'Renamed ' + t.run + ' ' + t.v.artist).is('slug', t.v.artist_slug),
  }),

  tc('H2', 'slug null regenerates it from the name', {
    as: 'admin',
    given: async (g) => {
      const a = await g.artist();
      g.set('artist', a.id);
      await g.expect('admin', 'PATCH', '/admin/artists/' + a.id, { json: { name: 'Renamed ' + g.run + ' ' + a.id } }, 200);
    },
    path: '/admin/artists/{{artist}}',
    json: { slug: null },
    then: async (t) => t.answers(200).is('slug', 'renamed-' + t.run + '-' + t.v.artist),
  }),

  tc('N1', 'An unknown artist', { as: 'admin', path: '/admin/artists/{{missing_id}}', json: { name: 'x' }, then: async (t) => t.answers(404) }),

  tc('I1', 'A blank name, a bad slug', {
    as: 'admin',
    given: artist,
    path: '/admin/artists/{{artist}}',
    json: { name: '' },
    then: async (t) => {
      t.answers(422);
      await t.send('admin', 'PATCH', '/admin/artists/' + t.v.artist, { json: { slug: 'Bad Slug' } });
      t.answers(422);
    },
  }),

  tc('I2', 'An ID of the wrong type', { as: 'admin', path: '/admin/artists/abc', json: { name: 'x' }, then: async (t) => t.answers(400, 'bad_request') }),
  tc('E1', 'No body', { as: 'admin', given: artist, path: '/admin/artists/{{artist}}', then: async (t) => t.answers(400, 'bad_request') }),
  tc('F1', 'A listener', { as: 'stranger', given: artist, path: '/admin/artists/{{artist}}', json: { name: 'x' }, then: async (t) => t.answers(403, 'forbidden') }),
  tc('U1', 'No token', { path: '/admin/artists/1', json: { name: 'x' }, then: async (t) => t.answers(401, 'unauthorized') })
);

const createAlbum = endpoint(
  { id: 'T-ADM-03', method: 'POST', path: '/admin/albums', title: 'Create an album', auth: 'curator', covers: 'ADM-05, ADM-06, ADM-11', notes },

  tc('H1', 'An album with its artists and genres', {
    as: 'admin',
    given: artist,
    json: albumBody({ album_type: 'studio', release_date: '2003-11-17' }),
    then: async (t) => {
      const album = t.val('album_id');
      t.answers(201).location('/api/v1/albums/' + album);
      await t.send('anon', 'GET', '/albums/' + album);
      t.answers(200).includes('artists[*].artist_id', t.v.artist).notEmpty('genres');
    },
  }),

  tc('I1', 'Two primary genres', {
    known: 'F-10',
    as: 'admin',
    given: artist,
    json: albumBody({
      title: 'Two primaries {{run}}',
      genres: [
        { genre_id: n('genre_id'), is_primary: true },
        { genre_id: n('other_genre_id'), is_primary: true },
      ],
    }),
    then: async (t) => t.answers(422, 'multiple_primary_genres'),
  }),

  tc('I2', 'No primary genre', {
    note: 'Checked at commit.',
    as: 'admin',
    given: artist,
    json: albumBody({ title: 'No primary {{run}}', genres: [{ genre_id: n('genre_id'), is_primary: false }] }),
    then: async (t) => t.answers(422),
  }),

  tc('I3', 'An unknown artist', {
    as: 'admin',
    json: albumBody({ title: 'Orphan {{run}}', artist_id: n('missing_id'), artists: [{ artist_id: n('missing_id'), role: 'main' }] }),
    then: async (t) => t.answers(422),
  }),

  tc('I4', "release_year doesn't match release_date", {
    known: 'F-09',
    as: 'admin',
    given: artist,
    json: albumBody({ title: 'Mismatch {{run}}', release_date: '2003-11-17', release_year: 1999 }),
    then: async (t) => t.answers(422),
  }),

  tc('E1', 'Empty artists', { as: 'admin', given: artist, json: albumBody({ title: 'No artists {{run}}', artists: [] }), then: async (t) => t.answers(422) }),
  tc('E2', 'Empty object', { as: 'admin', json: {}, then: async (t) => t.answers(422).fields(['title', 'artist_id']) }),
  tc('F1', 'A listener', { as: 'stranger', json: { title: 'x', artist_id: 1 }, then: async (t) => t.answers(403, 'forbidden') }),
  tc('U1', 'No token', { json: { title: 'x', artist_id: 1 }, then: async (t) => t.answers(401, 'unauthorized') })
);

module.exports = [createArtist, editArtist, createAlbum];
