# test-restapi-postman

A **Postman collection** for every endpoint of the **Runlist REST API** ([restapi-spring-runlist](https://github.com/oggmont/restapi-spring-runlist)). It's to edit and use in Postman, and it also runs headless with Newman, locally and in GitHub Actions.

- **All 74 endpoints**, one request each (78 requests: a few run twice, as you and as a friend), grouped in folders by resource.
- **Happy paths only**: every request expects success. Each one checks its status code, its response against a **JSON Schema declared in the request's own Tests**, and a few key values. No extra schema files, no generated code.
- **Runs top to bottom on its own**: it signs up two users, saves the IDs the next requests need in collection variables, and deletes everything it created at the end.
- **Dev only**: the collection's pre-request script and the headless runner refuse any `base_url` whose host isn't `localhost`, `127.0.0.1`, `[::1]` or `host.docker.internal` (the last one only so `act` can reach your machine).

The full design-driven test suite (536 cases, negatives included) lives in the sibling repos: [test-restapi-python](https://github.com/oggmont/test-restapi-python), [-java](https://github.com/oggmont/test-restapi-java), [-robot](https://github.com/oggmont/test-restapi-robot).

## Requirements

1. [Postman app](https://www.postman.com/downloads/) (or only Node.js for headless runs)
2. [Node.js](https://nodejs.org/) 22+
3. The dev stack running: `make stack-up` (needs Docker and the clones `../db-postgresql-runlist`, `../restapi-spring-runlist`, the API with its `.env`)

## Use it in the Postman app

1. *File › Import* `collection/runlist-api.postman_collection.json` and `environment/runlist-dev.postman_environment.json`.
2. Select the environment **runlist-dev**.
3. Run the whole collection with the *Runner*, or send requests one by one **starting with the Auth folder**. Its requests sign up your test users and save `{{access_token}}`; later requests save the IDs the next ones use.
4. Run **Wrap up** at the end: it deletes the two test users and everything they own.

**Admin folder** (opt-in): set `run_admin` to `true` and `admin_password` (from `restapi-spring-runlist/.env`) in the environment's *current value*. Otherwise its requests are skipped. They create catalog rows the API can't delete; `make stack-reset` removes them.

## Run it headless

```bash
npm ci          # Newman + the HTML reporter
make env        # optional: .env with the admin credentials (for the Admin folder)
npm test        # = node run.js · make test · ./test.sh
```

| Command | Runs |
|---|---|
| `npm test` / `make test` | everything but the Admin folder |
| `npm run test:admin` / `make admin` | everything, Admin included |
| `npm run newman` | plain `newman run` with the environment file, exactly as the app's Runner |
| `make report` | opens the last HTML report |
| `make sweep` | deletes users left behind by an interrupted run (`t<6 hex>.me` / `.friend`) |

`run.js` reads `BASE_URL`, `APP_ADMIN_USERNAME`, `APP_ADMIN_PASSWORD` and `RUN_ADMIN` from the environment or `.env`, refuses non-local hosts, and runs Newman with three reporters:
- the console;
- **htmlextra** (`reports/report.html`, every request with its tests, request and response);
- **JUnit** (`reports/junit.xml`).

Exit code `1` when an assertion failed.

## Pipeline

**GitHub Actions**, manual: *Actions › API tests › Run workflow* (or `gh workflow run api-tests.yml -f admin=true`). The job:
1. Checks out the database and the API at the refs you choose.
2. Starts them in Docker inside the runner, with throwaway secrets.
3. Runs `node run.js` against `localhost`.
4. Uploads `reports/` as an artifact and writes a summary on the run page.

**Locally**: `make stack-up && make test` runs the same collection. `make act` runs the workflow file itself in a container with [act](https://github.com/nektos/act); it reaches your local stack at `host.docker.internal`.

## How the collection is organized

| Folder | Requests |
|---|---|
| Auth | sign up (you and a friend), log in (both), refresh |
| Reference | allowed values (`{{reference_name}}`) |
| Catalog | artists, discography, members, albums, tracks, search, random, songs, recordings, people, genres, labels |
| Search | search everything |
| Account | my profile, edit it, my playlists, my feed |
| Users | a user's profile, public playlists, favorites, followers, following |
| Playlists | create, get, edit, random, copy, delete (the copy) |
| Playlist tracks | add, list, move, remove one, remove a track everywhere |
| Collaborators | add the friend, list, remove |
| Favorites & sharing | favorite (makes it public), my favorites, followers, open and list by share link, new link, unfavorite |
| Follows | follow / unfollow an artist and the friend, followed artists |
| Library | like, contains, liked tracks, unlike; save, saved albums, remove |
| Admin (opt-in) | log in as admin, create and edit an artist, create an album, add tracks, set genres, add a song credit, change the friend's role and password |
| Wrap up | log out, change my password, delete the friend, delete me |

**Collection level**:
- *Authorization*: Bearer `{{access_token}}`. Requests inherit it; public ones say *No Auth*, the Admin folder uses `{{admin_token}}`.
- *Pre-request script*: the dev-only guard.
- *Tests*: the checks every response shares (response time, JSON, no password field).
- *Variables*: what the requests save and reuse. `artist_slug`, `album_slug` and `reference_name` are yours to change.

**A request's Tests** (*Playlists › Create a playlist*):

```js
pm.test('Status code is 201', () => {
  pm.response.to.have.status(201);
});

const schema = {
  type: 'object',
  required: ['playlist_id', 'name', 'visibility', 'owner', 'track_count', 'follower_count', 'version'],
  properties: {
    playlist_id: { type: 'integer' },
    visibility: { enum: ['public', 'unlisted', 'private'] },
    // …
  },
};

pm.test('Response matches the schema', () => {
  pm.response.to.have.jsonSchema(schema);
});

const playlist = pm.response.json();
pm.test('A new playlist is private, with its tracks', () => {
  pm.expect(playlist.visibility).to.eql('private');
  pm.expect(playlist.track_count).to.eql(2);
});
pm.collectionVariables.set('playlist_id', playlist.playlist_id);
pm.collectionVariables.set('playlist_etag', pm.response.headers.get('ETag'));
```

## Editing the collection

The JSON in `collection/` is the source. Edit in Postman, then export it back over the file:
*collection › … › Export › Collection v2.1* → `collection/runlist-api.postman_collection.json`.

Conventions:

- **One request per endpoint**, named for what it does ("Create a playlist"), in its resource's folder. Folder order is run order: a request may only use variables saved by requests above it.
- **Tests, in this order**: status code → `const schema = {…}` + `pm.response.to.have.jsonSchema(schema)` → a few `pm.test`s on key values → `pm.collectionVariables.set(...)` for what later requests need.
- **Schemas are draft-07** (what Postman's validator understands): `required` for the fields that matter, `type` with `['string', 'null']` for nullable ones. No `$ref` to files.
- **No hard-coded IDs**: look them up (Catalog saves `{{album_id}}`, `{{track_id}}`…) and use variables.
- **Playlist writes** send `If-Match: {{playlist_etag}}`; every answer about the playlist saves the new `ETag`.
- **Clean up** what you create: Wrap up deletes the users (cascading to their playlists, follows and library); a request that creates something else deletes it in a later request (*Copy* → *Delete a playlist*).
- **Secrets**: never export the environment with `admin_password` filled in (keep it in *current value*).

## Layout

```
.
├── collection/runlist-api.postman_collection.json   the collection (edit in Postman, export here)
├── environment/runlist-dev.postman_environment.json base_url, admin credentials (empty), run_admin
├── run.js                       headless run with Newman: guard, .env, reporters, exit code
├── test.sh                      npm ci + run.js (as in qa_academy)
├── package.json                 newman, newman-reporter-htmlextra; npm test
├── Makefile                     test, admin, report, dev stack, act
├── scripts/dev-stack.sh         start / check / stop / reset the dev stack, sweep leftovers
├── .github/workflows/api-tests.yml   the manual pipeline
└── .env.example, .actrc, .yamllint.yaml
```

## Related repositories

| Repo | Role |
|---|---|
| [restapi-spring-runlist](https://github.com/oggmont/restapi-spring-runlist) | The API |
| [db-postgresql-runlist](https://github.com/oggmont/db-postgresql-runlist) | Its PostgreSQL database and seed |
| [design-system-runlist](https://github.com/oggmont/design-system-runlist) | API-Design.md (the contract) |
| [qa_academy](https://github.com/oggmont/qa_academy) | The simple collection / environment / Newman layout this repo follows |
