'use strict';
const { endpoint, tc, n } = require('../../builder/dsl');

// Each case works on an album of its own ({{album}}). Q-T-07: a new track gets no song, so there
// is no song the tests own; T-ADM-06's happy path and duplicate would change seed data and are
// skipped. Its refusals change nothing and run on a seed song.
const album = async (g) => g.set('album', (await g.album()).id);
const notes = 'Opt-in (tag admin): the rows these cases create stay in the dev database until `make stack-reset`.';
const oneTrack = (name, extra) => ({ tracks: [Object.assign({ name, track_number: 1, milliseconds: 180000 }, extra)] });
const primary = { genres: [{ genre_id: n('genre_id'), is_primary: true }] };
const credit = { credits: [{ person_id: n('person_id'), role: 'writer' }] };
const q07 = 'Q-T-07: a new track gets no song, so there is no song the tests own (the case would change seed data)';

const tracks = endpoint(
  { id: 'T-ADM-04', method: 'POST', path: '/admin/albums/{id}/tracks', title: 'Add tracks to an album', auth: 'curator', covers: 'ADM-07, ADM-12', notes },

  tc('H1', 'Add tracks', {
    as: 'admin',
    given: album,
    path: '/admin/albums/{{album}}/tracks',
    json: oneTrack('Track {{run}}'),
    then: async (t) => {
      t.answers(201).includes('items[*].name', 'Track ' + t.run);
      await t.send('anon', 'GET', '/albums/' + t.v.album + '/tracks');
      t.includes('items[*].name', 'Track ' + t.run);
    },
  }),

  tc('C1', 'The track number is taken', {
    as: 'admin',
    given: async (g) => {
      const a = await g.album();
      g.set('album', a.id);
      const body = { tracks: [{ name: 'First ' + g.run, disc_number: 1, track_number: 1, milliseconds: 180000 }] };
      await g.expect('admin', 'POST', '/admin/albums/' + a.id + '/tracks', { json: body }, 201);
    },
    path: '/admin/albums/{{album}}/tracks',
    json: oneTrack('Again {{run}}', { disc_number: 1 }),
    then: async (t) => t.answersOneOf([409, 422]),
  }),

  tc('I1', 'Bad values', {
    as: 'admin',
    given: album,
    path: '/admin/albums/{{album}}/tracks',
    json: oneTrack('Zero {{run}}', { track_number: 2, milliseconds: 0 }),
    then: async (t) => {
      t.answers(422).field('tracks');
      await t.send('admin', 'POST', '/admin/albums/' + t.v.album + '/tracks', { json: { tracks: [{ name: 'ISRC ' + t.run, track_number: 3, milliseconds: 1000, isrc: 'bad' }] } });
      t.answers(422).field('tracks');
    },
  }),

  tc('N1', 'An unknown album', { as: 'admin', path: '/admin/albums/{{missing_id}}/tracks', json: oneTrack('x', { milliseconds: 1000 }), then: async (t) => t.answers(404) }),
  tc('E1', 'An empty list', { as: 'admin', given: album, path: '/admin/albums/{{album}}/tracks', json: { tracks: [] }, then: async (t) => t.answers(422) }),
  tc('E2', 'No body', { as: 'admin', given: album, path: '/admin/albums/{{album}}/tracks', then: async (t) => t.answers(400, 'bad_request') }),
  tc('F1', 'A listener', { as: 'stranger', path: '/admin/albums/{{album_id}}/tracks', json: oneTrack('x', { track_number: 99, milliseconds: 1000 }), then: async (t) => t.answers(403, 'forbidden') }),
  tc('U1', 'No token', { path: '/admin/albums/1/tracks', json: oneTrack('x', { track_number: 99, milliseconds: 1000 }), then: async (t) => t.answers(401, 'unauthorized') })
);

const genres = endpoint(
  { id: 'T-ADM-05', method: 'PUT', path: '/admin/albums/{id}/genres', title: "Replace an album's genres", auth: 'curator', covers: 'ADM-09', notes },

  tc('H1', 'Replace the genres', {
    as: 'admin',
    given: album,
    path: '/admin/albums/{{album}}/genres',
    json: { genres: [{ genre_id: n('other_genre_id'), is_primary: true }] },
    then: async (t) => {
      t.answers(200);
      await t.send('anon', 'GET', '/albums/' + t.v.album);
      t.answers(200).count('genres', 1);
    },
  }),

  tc('I1', 'Not exactly one primary genre', {
    as: 'admin',
    given: album,
    path: '/admin/albums/{{album}}/genres',
    json: { genres: [{ genre_id: n('genre_id'), is_primary: false }] },
    then: async (t) => {
      t.answers(422);
      const two = [
        { genre_id: t.cat.genre_id, is_primary: true },
        { genre_id: t.cat.other_genre_id, is_primary: true },
      ];
      await t.send('admin', 'PUT', '/admin/albums/' + t.v.album + '/genres', { json: { genres: two } });
      t.answers(422);
    },
  }),

  tc('I2', 'An unknown genre', { as: 'admin', given: album, path: '/admin/albums/{{album}}/genres', json: { genres: [{ genre_id: n('missing_id'), is_primary: true }] }, then: async (t) => t.answers(422) }),
  tc('N1', 'An unknown album', { as: 'admin', path: '/admin/albums/{{missing_id}}/genres', json: primary, then: async (t) => t.answers(404) }),
  tc('E1', 'Empty object', { as: 'admin', given: album, path: '/admin/albums/{{album}}/genres', json: {}, then: async (t) => t.answers(422).field('genres') }),
  tc('F1', 'A listener', { as: 'stranger', path: '/admin/albums/{{album_id}}/genres', json: primary, then: async (t) => t.answers(403, 'forbidden') }),
  tc('U1', 'No token', { path: '/admin/albums/1/genres', json: { genres: [{ genre_id: 1, is_primary: true }] }, then: async (t) => t.answers(401, 'unauthorized') })
);

const credits = endpoint(
  { id: 'T-ADM-06', method: 'POST', path: '/admin/songs/{id}/credits', title: 'Add song credits', auth: 'curator', covers: 'ADM-08, ADM-13', notes },

  tc('H1', 'Add a credit', { skip: q07, as: 'admin', path: '/admin/songs/{{song_id}}/credits', json: credit }),
  tc('C1', 'A duplicate credit', { skip: q07, as: 'admin', path: '/admin/songs/{{song_id}}/credits', json: credit }),

  tc('I1', 'An unknown person or role', {
    as: 'admin',
    path: '/admin/songs/{{song_id}}/credits',
    json: { credits: [{ person_id: n('missing_id'), role: 'writer' }] },
    then: async (t) => {
      t.answers(422);
      await t.send('admin', 'POST', '/admin/songs/' + t.cat.song_id + '/credits', { json: { credits: [{ person_id: t.cat.person_id, role: 'bogus' }] } });
      t.answers(422);
    },
  }),

  tc('N1', 'An unknown song', { as: 'admin', path: '/admin/songs/{{missing_id}}/credits', json: credit, then: async (t) => t.answers(404) }),
  tc('E1', 'An empty list', { as: 'admin', path: '/admin/songs/{{song_id}}/credits', json: { credits: [] }, then: async (t) => t.answers(422) }),
  tc('F1', 'A listener', { as: 'stranger', path: '/admin/songs/{{song_id}}/credits', json: credit, then: async (t) => t.answers(403, 'forbidden') }),
  tc('U1', 'No token', { path: '/admin/songs/1/credits', json: { credits: [{ person_id: 1, role: 'writer' }] }, then: async (t) => t.answers(401, 'unauthorized') })
);

module.exports = [tracks, genres, credits];
