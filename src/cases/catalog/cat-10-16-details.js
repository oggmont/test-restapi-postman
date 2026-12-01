'use strict';
const { endpoint, tc } = require('../../builder/dsl');

const track = endpoint(
  { id: 'T-CAT-10', method: 'GET', path: '/tracks/{id}', title: 'A track', auth: '–', covers: 'CAT-09' },

  tc('H1', 'Track details', {
    path: '/tracks/{{t2}}',
    then: async (t) => t.answers(200).schema('track-detail').is('name', 'Something').has('song').is('album.title', 'Abbey Road').has('artist').textContains('composer', 'George Harrison'),
  }),

  tc('N1', 'An unknown track', { path: '/tracks/{{missing_id}}', then: async (t) => t.answers(404) }),
  tc('I1', 'An ID of the wrong type', { path: '/tracks/abc', then: async (t) => t.answers(400, 'bad_request') })
);

const song = endpoint(
  { id: 'T-CAT-11', method: 'GET', path: '/songs/{id}', title: 'A song', auth: '–', covers: 'CAT-10, CAT-12' },

  tc('H1', 'A song with its credits', {
    path: '/songs/{{song_id}}',
    then: async (t) => t.answers(200).schema('song-detail').is('title', 'Something').itemIs('credits', 'name', 'George Harrison', 'role', 'writer'),
  }),

  tc('N1', 'An unknown song', { path: '/songs/{{missing_id}}', then: async (t) => t.answers(404) }),
  tc('I1', 'An ID of the wrong type', { path: '/songs/abc', then: async (t) => t.answers(400, 'bad_request') })
);

const recordings = endpoint(
  { id: 'T-CAT-12', method: 'GET', path: '/songs/{id}/recordings', title: "A song's recordings", auth: '–', covers: 'CAT-11' },

  tc('H1', 'Every recording of a song', {
    path: '/songs/{{song_id}}/recordings',
    then: async (t) => {
      t.answers(200).schema('recordings').notEmpty('song.credits');
      t.itemIs('items', 'track_id', t.cat.t2, 'album_title', 'Abbey Road').itemIs('items', 'track_id', t.cat.t2, 'release_year', 1969);
    },
  }),

  tc('N1', 'An unknown song', { path: '/songs/{{missing_id}}/recordings', then: async (t) => t.answers(404) }),
  tc('I1', 'An ID of the wrong type', { path: '/songs/abc/recordings', then: async (t) => t.answers(400, 'bad_request') })
);

const person = endpoint(
  { id: 'T-CAT-13', method: 'GET', path: '/people/{id}', title: 'A person', auth: '–', covers: 'CAT-13' },

  tc('H1', "A person's page", {
    path: '/people/{{person_id}}',
    then: async (t) => t.answers(200).schema('person-detail').is('name', 'George Harrison').includes('bands[*].artist.name', 'The Beatles').includes('credits[*].title', 'Something'),
  }),

  tc('N1', 'An unknown person', { path: '/people/{{missing_id}}', then: async (t) => t.answers(404) }),
  tc('I1', 'An ID of the wrong type', { path: '/people/abc', then: async (t) => t.answers(400, 'bad_request') })
);

const genres = endpoint(
  { id: 'T-CAT-14', method: 'GET', path: '/genres', title: 'Genre tree', auth: '–', covers: 'CAT-14' },

  tc('H1', 'The genre tree', {
    then: async (t) => {
      t.answers(200).schema('genre-tree').includes('[*].name', 'Rock');
      const ids = [];
      const walk = (nodes) => (nodes || []).forEach((n) => (ids.push(n.genre_id), walk(n.children)));
      walk(t.body());
      t.ok('the genre tree holds every genre once', new Set(ids).size === ids.length, ids.length + ' nodes, ' + new Set(ids).size + ' distinct');
    },
  })
);

const genreAlbums = endpoint(
  { id: 'T-CAT-15', method: 'GET', path: '/genres/{id}/albums', title: 'Albums of a genre', auth: '–', covers: 'CAT-15' },

  tc('H1', 'Albums in a genre and its subgenres', {
    path: '/genres/{{genre_id}}/albums',
    then: async (t) => {
      t.answers(200).schema('album-page');
      let found = t.list('items[*].album_id').some((id) => RL.eq(id, t.cat.album_id));
      for (let offset = 100; !found && offset < 2000; offset += 100) {
        const res = await RL.send({ method: 'GET', path: '/genres/' + t.cat.genre_id + '/albums', query: { limit: 100, offset: offset } });
        const items = (res.json && res.json.items) || [];
        found = items.some((i) => RL.eq(i.album_id, t.cat.album_id));
        if (!items.length) break;
      }
      t.ok('some page of the list holds Abbey Road', found, 'album ' + t.cat.album_id + ' not found');
    },
  }),

  tc('H2', 'Primary genre only', {
    given: async (g) => g.set('all', (await g.expect('anon', 'GET', '/genres/' + g.cat.genre_id + '/albums', {}, 200)).json.total),
    path: '/genres/{{genre_id}}/albums',
    query: { primary_only: true },
    then: async (t) => t.answers(200).atMost('total', t.v.all),
  }),

  tc('N1', 'An unknown genre', { path: '/genres/{{missing_id}}/albums', then: async (t) => t.answers(404) }),

  tc('I1', 'Values of the wrong type', {
    path: '/genres/abc/albums',
    then: async (t) => {
      t.answers(400, 'bad_request');
      await t.send('anon', 'GET', '/genres/' + t.cat.genre_id + '/albums', { query: { primary_only: 'maybe' } });
      t.answers(400, 'bad_request');
    },
  })
);

const label = endpoint(
  { id: 'T-CAT-16', method: 'GET', path: '/labels/{slug}', title: 'A label', auth: '–', covers: 'CAT-16' },

  tc('H1', 'A label with its albums', {
    path: '/labels/{{label_slug}}',
    then: async (t) => t.answers(200).schema('label-detail').is('name', 'Apple').includes('albums.items[*].title', 'Abbey Road'),
  }),

  tc('N1', 'An unknown label', { path: '/labels/{{missing}}', then: async (t) => t.answers(404) })
);

module.exports = [track, song, recordings, person, genres, genreAlbums, label];
