# Using the collections in the Postman app

Two collections, one environment. All three are in this repo; the API must be running locally (`make stack-up`).

| File | What it is |
|---|---|
| `collection/runlist-api-tests.postman_collection.json` | **The test suite**: 544 requests: Setup, one per design case (named by its ID), Teardown |
| `collection/runlist-api-explore.postman_collection.json` | **Explore**: every endpoint once (74), no tests, to try the API by hand |
| `environment/runlist-dev.postman_environment.json` | `base_url`, the admin credentials (empty), `known_issues` |

## Import

1. *File › Import*, and drop the collection(s) and the environment.
2. Select the environment **runlist-dev** (top right).
3. Admin cases only: set `admin_username` (`oscargm`) and `admin_password` (from `restapi-spring-runlist/.env`) in the environment's **current value**. It's a *secret* variable; never share or export the environment with it filled in.

`base_url` must stay on `localhost`, `127.0.0.1`, `::1` or `host.docker.internal`. Both collections refuse to send anything elsewhere.

## The test suite

- **Folders**: `00 Setup`, then one per area (`auth` … `admin`, `cross`), one per endpoint inside (`T-PL-01 POST /playlists`), one request per case (`T-PL-01-H1 Create a playlist with tracks`), and `zz Teardown`. Each request's description lists its tags; each endpoint folder's lists what it covers.
- **Run one case**: open it and *Send*. Its pre-request script creates what it needs (and the run's users and playlists the first time). Its *Test Results* list every check; its test script deletes what it created.
- **Run a folder or everything**: *Run* (the Collection Runner). Order doesn't matter: every case arranges its own data.
- **When you're done**: run `zz Teardown › Delete the run data`. It deletes the run's users (`t<run>.owner`…) and, with them, their playlists. `make sweep` removes leftovers.
- **Known API differences** show as *skipped* tests named `Known API difference F-nn …` ([FINDINGS.md](FINDINGS.md)). Set `known_issues` to `fail` to see them fail.
- **Admin cases** are skipped without the admin credentials. With them, they create catalog rows that stay until `make stack-reset`.

What the app shows is generated: the scripts call `RL.arrange` / `RL.verify` from the collection-level script (*collection › Scripts*). To change a case, edit `src/cases/` and rebuild ([WRITING-TESTS.md](WRITING-TESTS.md)). Changes made in the app are lost at the next import.

The collection stores the run in collection variables (`rl.run`, `owner`, `pl_public`, `t1`…). Don't edit them; Setup replaces them.

## The explore collection

No test cases and no flows: one request per endpoint, grouped by area, with example bodies and query parameters (optional ones are listed but unticked).

1. Run the folder **00 Start here** once (*Run*, or each request in order):
   1. **Sign up an explorer account**: `explorer_<random>`, password `Explore-pass-1`, stored in `{{username}}` / `{{password}}`. Skip it and fill those two variables to use an account you already have.
   2. **Log in**: stores `{{access_token}}` and `{{refresh_token}}`. Tokens last 15 minutes; send it again when you get `401`.
   3–6. Look up Abbey Road, its tracks, the band's members and the genre tree: stores `{{album_id}}`, `{{label_slug}}`, `{{track_id}}`, `{{song_id}}`, `{{person_id}}`, `{{genre_id}}`.
2. Send anything. Authenticated requests use the collection's *Bearer `{{access_token}}`*; public ones send no token. Remove *No Auth* from a public request to see the personalized fields (`is_liked`, `is_followed_by_me`…).

Handy variables (*collection › Variables*): `{{playlist_id}}` and `{{share_token}}` are set by *playlists › POST /playlists*, `{{artist_id}}` by *admin › POST /admin/artists*. `{{other_username}}` (default `oscargm`), `{{artist_slug}}` (`the-beatles`), `{{album_slug}}`, `{{position}}` and `{{reference_name}}` are yours to change.

**Track-list writes need `If-Match`.** Every answer with an `ETag` updates `{{etag}}`, so *GET /playlists/{{playlist_id}}* (or any write) right before a track-list write.

**Clean up**: *account › DELETE /me* deletes the explorer account and everything it owns. Admin writes (catalog rows, roles) stay until `make stack-reset`.

## Newman, without the runner

The committed collection also runs with plain Newman, like the app's Runner (no tag selection, no parallel runs, no Allure):

```bash
make newman
# = npx newman run collection/runlist-api-tests.postman_collection.json -e environment/runlist-dev.postman_environment.json
```

For everything else (tags, parallel runs, reports, the quality gate) use `make test` ([RUNNING.md](RUNNING.md)).
