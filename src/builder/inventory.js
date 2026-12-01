'use strict';
// The endpoint inventory of API-Test-Design.md §8 (74 endpoints) and the paged lists of §6, as data.
//
//   - X-01 / X-02 send bad tokens to every endpoint: `sample` is a path of the right shape (a bad
//     token never reaches a handler, so the IDs don't need to exist).
//   - The explore collection (src/explore/collection.js) builds one request per endpoint from
//     `explore`: a path with Postman variables, example query parameters and an example body.

const P = '–'; // public
const M = '– / ✓'; // public for public playlists, a token for the rest
const T = '✓'; // any token, or a role on the playlist / the account

// [id, method, design path, auth, area, title, sample path for X-01/X-02, explore {path, query, body}]
const E = (id, method, path, auth, area, title, sample, explore = {}) => ({ id, method, path, auth, area, title, sample, explore });

const ENDPOINTS = [
  E('T-AUTH-01', 'POST', '/auth/login', P, 'auth', 'Log in', '/auth/login', { body: { username: '{{username}}', password: '{{password}}' } }),
  E('T-AUTH-02', 'POST', '/auth/refresh', P, 'auth', 'Refresh the session', '/auth/refresh', { body: { refresh_token: '{{refresh_token}}' } }),
  E('T-AUTH-03', 'POST', '/auth/logout', P, 'auth', 'Log out', '/auth/logout', { body: { refresh_token: '{{refresh_token}}' } }),
  E('T-ACC-01', 'POST', '/users', P, 'account', 'Sign up', '/users', {
    body: { username: 'explorer_{{$randomInt}}', display_name: 'Explorer', email: 'explorer{{$randomInt}}@example.com', password: 'Explore-pass-1', country_code: 'MX' },
  }),
  E('T-ACC-02', 'GET', '/me', T, 'account', 'Own profile', '/me'),
  E('T-ACC-03', 'PATCH', '/me', T, 'account', 'Edit own profile', '/me', { body: { bio: 'Road trips and boleros.', country_code: 'MX' } }),
  E('T-ACC-04', 'DELETE', '/me', T, 'account', 'Delete own account', '/me'),
  E('T-ACC-05', 'PUT', '/me/password', T, 'account', 'Change own password', '/me/password', { body: { current_password: '{{password}}', new_password: 'New-pass-123' } }),
  E('T-ACC-06', 'GET', '/me/playlists', T, 'account', 'My playlists', '/me/playlists', {
    query: { role: ['owner', false], sort: ['name', false], contains_track: ['{{track_id}}', false], limit: 20, offset: 0 },
  }),
  E('T-ACC-07', 'GET', '/me/feed', T, 'account', 'Feed', '/me/feed', { query: { limit: 20, offset: 0 } }),
  E('T-USR-01', 'GET', '/users/{username}', P, 'users', 'Public profile', '/users/oscargm', { path: '/users/{{other_username}}' }),
  E('T-USR-02', 'GET', '/users/{username}/playlists', P, 'users', "A user's public playlists", '/users/oscargm/playlists', { path: '/users/{{other_username}}/playlists', query: { limit: 20, offset: 0 } }),
  E('T-USR-03', 'GET', '/users/{username}/favorites', P, 'users', "A user's favorites", '/users/oscargm/favorites', { path: '/users/{{other_username}}/favorites', query: { sort: ['name', false] } }),
  E('T-USR-04', 'GET', '/users/{username}/followers', P, 'users', "A user's followers", '/users/oscargm/followers', { path: '/users/{{other_username}}/followers', query: { limit: 20, offset: 0 } }),
  E('T-USR-05', 'GET', '/users/{username}/following', P, 'users', 'Whom a user follows', '/users/oscargm/following', { path: '/users/{{other_username}}/following', query: { limit: 20, offset: 0 } }),
  E('T-PL-01', 'POST', '/playlists', T, 'playlists', 'Create a playlist', '/playlists', { body: { name: 'Sunday playlist', description: 'Coffee and vinyl.', track_ids: [] } }),
  E('T-PL-02', 'GET', '/playlists/{id}', M, 'playlists', 'Open a playlist', '/playlists/1', { path: '/playlists/{{playlist_id}}' }),
  E('T-PL-03', 'PATCH', '/playlists/{id}', T, 'playlists', 'Edit the details', '/playlists/1', { path: '/playlists/{{playlist_id}}', ifMatch: true, body: { name: 'Road Trip', description: 'Add yours!' } }),
  E('T-PL-04', 'DELETE', '/playlists/{id}', T, 'playlists', 'Delete a playlist', '/playlists/1', { path: '/playlists/{{playlist_id}}' }),
  E('T-PL-05', 'GET', '/playlists/random', M, 'playlists', 'Random public playlists', '/playlists/random', { query: { limit: 12, exclude: ['{{playlist_id}}', false] } }),
  E('T-PL-06', 'GET', '/playlists/shared/{share_token}', P, 'playlists', 'Open by share link', '/playlists/shared/00000000-0000-0000-0000-000000000000', { path: '/playlists/shared/{{share_token}}' }),
  E('T-PL-07', 'POST', '/playlists/{id}/share-token', T, 'playlists', 'New share link', '/playlists/1/share-token', { path: '/playlists/{{playlist_id}}/share-token' }),
  E('T-PL-08', 'POST', '/playlists/{id}/copy', T, 'playlists', 'Copy a playlist', '/playlists/1/copy', { path: '/playlists/{{playlist_id}}/copy', body: { name: 'My copy' } }),
  E('T-PLT-01', 'GET', '/playlists/{id}/tracks', M, 'tracks', 'Playlist entries', '/playlists/1/tracks', { path: '/playlists/{{playlist_id}}/tracks', query: { limit: 20, offset: 0, after_position: ['0', false] } }),
  E('T-PLT-02', 'GET', '/playlists/shared/{share_token}/tracks', P, 'tracks', 'Entries by share link', '/playlists/shared/00000000-0000-0000-0000-000000000000/tracks', { path: '/playlists/shared/{{share_token}}/tracks' }),
  E('T-PLT-03', 'POST', '/playlists/{id}/tracks', T, 'tracks', 'Add tracks', '/playlists/1/tracks', { path: '/playlists/{{playlist_id}}/tracks', ifMatch: true, body: { track_ids: ['@track_id'] } }),
  E('T-PLT-04', 'POST', '/playlists/{id}/tracks/move', T, 'tracks', 'Reorder', '/playlists/1/tracks/move', { path: '/playlists/{{playlist_id}}/tracks/move', ifMatch: true, body: { from: 1, to: 2 } }),
  E('T-PLT-05', 'DELETE', '/playlists/{id}/tracks/{position}', T, 'tracks', 'Remove one entry', '/playlists/1/tracks/1', { path: '/playlists/{{playlist_id}}/tracks/{{position}}', ifMatch: true }),
  E('T-PLT-06', 'DELETE', '/playlists/{id}/tracks?track_id=', T, 'tracks', 'Remove every occurrence', '/playlists/1/tracks?track_id=1', { path: '/playlists/{{playlist_id}}/tracks', query: { track_id: '{{track_id}}' }, ifMatch: true }),
  E('T-COL-01', 'GET', '/playlists/{id}/collaborators', T, 'collaborators', 'List collaborators', '/playlists/1/collaborators', { path: '/playlists/{{playlist_id}}/collaborators' }),
  E('T-COL-02', 'PUT', '/playlists/{id}/collaborators/{username}', T, 'collaborators', 'Add or change a collaborator', '/playlists/1/collaborators/oscargm', { path: '/playlists/{{playlist_id}}/collaborators/{{other_username}}', body: { role: 'viewer' } }),
  E('T-COL-03', 'DELETE', '/playlists/{id}/collaborators/{username}', T, 'collaborators', 'Remove a collaborator', '/playlists/1/collaborators/oscargm', { path: '/playlists/{{playlist_id}}/collaborators/{{other_username}}' }),
  E('T-LIB-01', 'GET', '/me/tracks', T, 'library', 'Liked tracks', '/me/tracks', { query: { limit: 20, before: ['', false], before_id: ['', false] } }),
  E('T-LIB-02', 'PUT', '/me/tracks/{track_id}', T, 'library', 'Like a track', '/me/tracks/1', { path: '/me/tracks/{{track_id}}' }),
  E('T-LIB-03', 'DELETE', '/me/tracks/{track_id}', T, 'library', 'Unlike a track', '/me/tracks/1', { path: '/me/tracks/{{track_id}}' }),
  E('T-LIB-04', 'GET', '/me/tracks/contains?ids=', T, 'library', 'Liked or not', '/me/tracks/contains?ids=1', { path: '/me/tracks/contains', query: { ids: '{{track_id}}' } }),
  E('T-LIB-05', 'GET', '/me/albums', T, 'library', 'Saved albums', '/me/albums', { query: { limit: 20, offset: 0 } }),
  E('T-LIB-06', 'PUT', '/me/albums/{album_id}', T, 'library', 'Save an album', '/me/albums/1', { path: '/me/albums/{{album_id}}' }),
  E('T-LIB-07', 'DELETE', '/me/albums/{album_id}', T, 'library', 'Remove a saved album', '/me/albums/1', { path: '/me/albums/{{album_id}}' }),
  E('T-FOL-01', 'PUT', '/me/following/playlists/{id}', T, 'follows', 'Favorite a playlist', '/me/following/playlists/1', { path: '/me/following/playlists/{{playlist_id}}' }),
  E('T-FOL-02', 'DELETE', '/me/following/playlists/{id}', T, 'follows', 'Unfavorite a playlist', '/me/following/playlists/1', { path: '/me/following/playlists/{{playlist_id}}' }),
  E('T-FOL-03', 'PUT', '/me/following/artists/{slug}', T, 'follows', 'Follow an artist', '/me/following/artists/the-beatles', { path: '/me/following/artists/{{artist_slug}}' }),
  E('T-FOL-04', 'DELETE', '/me/following/artists/{slug}', T, 'follows', 'Unfollow an artist', '/me/following/artists/the-beatles', { path: '/me/following/artists/{{artist_slug}}' }),
  E('T-FOL-05', 'PUT', '/me/following/users/{username}', T, 'follows', 'Follow a user', '/me/following/users/oscargm', { path: '/me/following/users/{{other_username}}' }),
  E('T-FOL-06', 'DELETE', '/me/following/users/{username}', T, 'follows', 'Unfollow a user', '/me/following/users/oscargm', { path: '/me/following/users/{{other_username}}' }),
  E('T-FOL-07', 'GET', '/me/following/artists', T, 'follows', 'Followed artists', '/me/following/artists', { query: { limit: 20, offset: 0 } }),
  E('T-FOL-08', 'GET', '/me/following/playlists', T, 'follows', 'Own favorites', '/me/following/playlists', { query: { sort: ['name', false] } }),
  E('T-FOL-09', 'GET', '/playlists/{id}/followers', M, 'follows', "A playlist's followers", '/playlists/1/followers', { path: '/playlists/{{playlist_id}}/followers', query: { limit: 20, offset: 0 } }),
  E('T-CAT-01', 'GET', '/artists', P, 'catalog', 'Artists', '/artists', { query: { type: ['group', false], country: ['GB', false], sort: ['followers', false], limit: 20, offset: 0 } }),
  E('T-CAT-02', 'GET', '/artists/{slug}', P, 'catalog', 'An artist', '/artists/the-beatles', { path: '/artists/{{artist_slug}}' }),
  E('T-CAT-03', 'GET', '/artists/{slug}/albums', P, 'catalog', 'Discography', '/artists/the-beatles/albums', { path: '/artists/{{artist_slug}}/albums', query: { type: ['studio', false], limit: 20, offset: 0 } }),
  E('T-CAT-04', 'GET', '/artists/{slug}/members', P, 'catalog', 'Members', '/artists/the-beatles/members', { path: '/artists/{{artist_slug}}/members' }),
  E('T-CAT-05', 'GET', '/artists/{slug}/albums/{album_slug}', P, 'catalog', 'An album by its URL', '/artists/the-beatles/albums/abbey-road', { path: '/artists/{{artist_slug}}/albums/{{album_slug}}' }),
  E('T-CAT-06', 'GET', '/albums/{id}', P, 'catalog', 'An album', '/albums/1', { path: '/albums/{{album_id}}' }),
  E('T-CAT-07', 'GET', '/albums/{id}/tracks', P, 'catalog', 'Track listing', '/albums/1/tracks', { path: '/albums/{{album_id}}/tracks' }),
  E('T-CAT-08', 'GET', '/tracks?q=', P, 'catalog', 'Song search', '/tracks?q=daft', { path: '/tracks', query: { q: 'come together', limit: 20, offset: 0 } }),
  E('T-CAT-09', 'GET', '/tracks/random', P, 'catalog', 'Random tracks', '/tracks/random', { query: { limit: 20, exclude: ['{{track_id}}', false] } }),
  E('T-CAT-10', 'GET', '/tracks/{id}', P, 'catalog', 'A track', '/tracks/1', { path: '/tracks/{{track_id}}' }),
  E('T-CAT-11', 'GET', '/songs/{id}', P, 'catalog', 'A song', '/songs/1', { path: '/songs/{{song_id}}' }),
  E('T-CAT-12', 'GET', '/songs/{id}/recordings', P, 'catalog', "A song's recordings", '/songs/1/recordings', { path: '/songs/{{song_id}}/recordings' }),
  E('T-CAT-13', 'GET', '/people/{id}', P, 'catalog', 'A person', '/people/1', { path: '/people/{{person_id}}' }),
  E('T-CAT-14', 'GET', '/genres', P, 'catalog', 'Genre tree', '/genres'),
  E('T-CAT-15', 'GET', '/genres/{id}/albums', P, 'catalog', 'Albums of a genre', '/genres/1/albums', { path: '/genres/{{genre_id}}/albums', query: { primary_only: ['true', false], limit: 20, offset: 0 } }),
  E('T-CAT-16', 'GET', '/labels/{slug}', P, 'catalog', 'A label', '/labels/apple', { path: '/labels/{{label_slug}}' }),
  E('T-SRC-01', 'GET', '/search?q=', P, 'search', 'Search everything', '/search?q=beatles', { path: '/search', query: { q: 'beatles', types: ['artist,album,song,track,playlist', false], limit: 20 } }),
  E('T-REF-01', 'GET', '/reference/{name}', P, 'reference', 'Reference data', '/reference/countries', { path: '/reference/{{reference_name}}' }),
  E('T-ADM-01', 'POST', '/admin/artists', T, 'admin', 'Create an artist', '/admin/artists', { body: { name: 'Explorer Artist {{$randomInt}}', artist_type: 'group', country_code: 'MX' } }),
  E('T-ADM-02', 'PATCH', '/admin/artists/{id}', T, 'admin', 'Edit an artist', '/admin/artists/1', { path: '/admin/artists/{{artist_id}}', body: { name: 'Renamed Artist' } }),
  E('T-ADM-03', 'POST', '/admin/albums', T, 'admin', 'Create an album', '/admin/albums', {
    body: { title: 'Explorer Album', artist_id: '@artist_id', album_type: 'studio', release_date: '2003-11-17', artists: [{ artist_id: '@artist_id', role: 'main' }], genres: [{ genre_id: '@genre_id', is_primary: true }] },
  }),
  E('T-ADM-04', 'POST', '/admin/albums/{id}/tracks', T, 'admin', 'Add tracks to an album', '/admin/albums/1/tracks', { path: '/admin/albums/{{album_id}}/tracks', body: { tracks: [{ name: 'New track', track_number: 1, milliseconds: 180000 }] } }),
  E('T-ADM-05', 'PUT', '/admin/albums/{id}/genres', T, 'admin', "Replace an album's genres", '/admin/albums/1/genres', { path: '/admin/albums/{{album_id}}/genres', body: { genres: [{ genre_id: '@genre_id', is_primary: true }] } }),
  E('T-ADM-06', 'POST', '/admin/songs/{id}/credits', T, 'admin', 'Add song credits', '/admin/songs/1/credits', { path: '/admin/songs/{{song_id}}/credits', body: { credits: [{ person_id: '@person_id', role: 'writer' }] } }),
  E('T-ADMU-01', 'PUT', '/admin/users/{username}/role', T, 'admin', "Change a user's role", '/admin/users/oscargm/role', { path: '/admin/users/{{other_username}}/role', body: { role: 'curator' } }),
  E('T-ADMU-02', 'PUT', '/admin/users/{username}/password', T, 'admin', "Set a user's password", '/admin/users/oscargm/password', { path: '/admin/users/{{other_username}}/password', body: { password: 'Reset-pass-123' } }),
];

if (ENDPOINTS.length !== 74) throw new Error(`API-Test-Design.md §8 lists 74 endpoints, the inventory ${ENDPOINTS.length}`);

// §6 paged lists: path templates over the run data ({owner}, {pl_public}, {band}, {genre_id}),
// read anonymously or as the run's stranger.
const PAGED_LISTS = [
  ['GET /artists', '/artists'],
  ['GET /artists/{slug}/albums', '/artists/{band}/albums'],
  ['GET /genres/{id}/albums', '/genres/{genre_id}/albums'],
  ['GET /tracks?q=', '/tracks?q=daft'],
  ['GET /users/{u}/playlists', '/users/{owner}/playlists'],
  ['GET /users/{u}/followers', '/users/{owner}/followers'],
  ['GET /users/{u}/following', '/users/{stranger}/following'],
  ['GET /playlists/{id}/tracks', '/playlists/{pl_public}/tracks'],
  ['GET /playlists/{id}/followers', '/playlists/{pl_public}/followers'],
  ['GET /me/playlists', '/me/playlists', 'stranger'],
  ['GET /me/feed', '/me/feed', 'stranger'],
  ['GET /me/tracks', '/me/tracks', 'stranger'],
  ['GET /me/albums', '/me/albums', 'stranger'],
  ['GET /me/following/artists', '/me/following/artists', 'stranger'],
  ['GET /me/following/playlists', '/me/following/playlists', 'stranger'],
].map(([name, path, caller]) => ({ name, path, caller: caller || 'anon' }));

const sampleOf = (e) => ({ id: e.id, method: e.method, path: e.sample });
const PROTECTED = ENDPOINTS.filter((e) => e.auth !== P).map(sampleOf);
const PUBLIC = ENDPOINTS.filter((e) => e.auth === P).map(sampleOf);

module.exports = { ENDPOINTS, PAGED_LISTS, PROTECTED, PUBLIC };
