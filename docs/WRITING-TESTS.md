# Writing cases

Every case is a row of [API-Test-Design.md](https://github.com/oggmont/design-system-runlist/blob/main/API-Test-Design.md) §9 or §10. Edit `src/cases/`, then:

```bash
npm run build                 # collection/ (commit it with the change)
make one CASE=T-PL-01-H1      # run it
make coverage                 # docs/COVERAGE.md (commit it)
make lint selftest
```

Never edit `collection/*.json` by hand or in the Postman app and export it back: the next build overwrites it.

## A case file

One file per endpoint or small group, in the area's folder (`src/cases/playlists/`). It exports one `endpoint(...)` per §9 table, or a list of them:

```js
'use strict';
const { endpoint, tc, n } = require('../../builder/dsl');

const shared = async (g) => {               // a `given` several cases share
  const pl = await g.sharedPlaylist();
  g.set('pl', pl.id);
  g.set('etag', await g.etag(pl.id));
};

module.exports = endpoint(
  { id: 'T-PLT-03', method: 'POST', path: '/playlists/{id}/tracks', title: 'Add tracks', auth: 'owner, editor', covers: 'PLT-02 …' },

  tc('P1', 'A stale version adds nothing', {
    as: 'owner',
    given: shared,
    path: '/playlists/{{pl}}/tracks',
    headers: { 'If-Match': '{{stale}}' },
    json: { track_ids: [n('t4')] },
    then: async (t) => {
      t.answers(412, 'precondition_failed');
      await t.holds(t.v.pl, [t.cat.t1, t.cat.t2, t.cat.t3]);
    },
  }),
);
```

### Case options

| Option | Meaning |
|---|---|
| `as` | Who sends the request: `anon` (default, no `Authorization`), `owner`, `editor`, `viewer`, `stranger`, `admin`, or a user `given` created (`fresh`, `fresh2`). |
| `method`, `path` | Default: the endpoint's. A path with design placeholders (`{id}`) must be given with `{{variables}}`. A path starting with `{{origin}}` is a whole URL (X-04). |
| `query` | `{ limit: 100, q: 'come together', ids: '{{t1}},{{t2}}' }`; values are encoded, `{{variables}}` kept. |
| `headers` | `{ 'If-Match': '{{etag}}' }`. An `Authorization` here replaces the actor's. |
| `json` | The body. `n('t1')` writes `{{t1}}` **unquoted** (numbers, arrays: `n('t_many')`). |
| `raw` | A body sent as is (`'{"name": '` for malformed JSON). |
| `given` | `async (g) => …`: arrange. Runs in the pre-request script. |
| `then` | `async (t) => …`: assert. Runs in the test script. |
| `known` | `'F-03'`: a known API difference ([FINDINGS.md](FINDINGS.md)). |
| `skip` | `'why'`: skipped on purpose; the request isn't sent. |
| `tags` | Extra tags: `['serial']` for cases that compare a shared counter. |
| `p3` | The design marks the case (P3). |
| `admin` | Needs the admin credentials. Automatic for the admin area and for cases that act as admin. |
| `data` | JSON the case carries, read as `t.input` (data-driven cases: X-01, X-08, T-REF-01-H1). |
| `helpers` | `{ fill }`: functions declared in the case's scripts, callable from `then`. |
| `note` | Why the case differs from the design, or a remark; shown in the request's description. |

### The one rule about `given` and `then`

Their **source is copied** into Postman. They may only use their parameter (`g` / `t`) and the sandbox's globals (`RL`, `pm`, `_`): never a variable or function of the case file (`shared` above is fine as `given: shared`, because then *its* source is copied). To share a function, use `helpers`. Values the request needs go through `g.set(name, value)`: it becomes `{{name}}` in the request and `t.v.name` in `then`.

## Variables in requests

| Variable | Value |
|---|---|
| `{{base_url}}`, `{{origin}}` | `http://localhost:8081/api/v1`, `http://localhost:8081` |
| `{{run}}`, `{{pw}}` | The run ID (6 hex) and the run users' password |
| `{{owner}}`, `{{editor}}`, `{{viewer}}`, `{{stranger}}` | The run users' usernames (`{{owner_id}}`… their IDs) |
| `{{pl_private}}`, `{{pl_public}}`, `{{pl_shared}}` | The fixture playlists' IDs (`{{pl_public_token}}`… their share tokens) |
| `{{t1}}` … `{{t5}}`, `{{t_many}}` (21 IDs), `{{album_id}}`, `{{album_slug}}`, `{{band}}`, `{{band2}}`, `{{solo}}`, `{{label_slug}}`, `{{song_id}}`, `{{person_id}}`, `{{genre_id}}`, `{{other_genre_id}}` | The catalog, resolved by slug (§4.4) |
| `{{missing}}`, `{{missing_id}}`, `{{stale}}`, `{{bad_token}}`, `{{nil_uuid}}` | §4.1 |
| `{{token}}` | The actor's access token |
| `{{fresh}}`, `{{fresh2}}`… | Usernames of the users `given` created |
| `{{admin}}` | The admin's username (admin cases) |
| anything `g.set` set | |

## `g`: arranging (`given`)

Everything `g` creates is deleted after the case, newest first, passed or failed. Each method expects success: a failure makes the case **broken**, not failed.

| Method | Does |
|---|---|
| `await g.freshUser(alias = 'fresh', fields)` | Signs up and logs in `t<run>.f<n>`, known as `alias` |
| `g.account()` | `{ username, password, email }` nobody has yet, for a sign-up the case sends; deleted if created |
| `await g.playlist(who, { tracks, name })` | A private playlist of `who` (default tracks t1, t2, t3; `tracks: []` for none) |
| `await g.sharedPlaylist({ tracks })` | §9.5 `pl_fresh`: owner's, editor as editor, viewer as viewer |
| `await g.publicPlaylist(who, opts)` | A playlist its owner favorited (public, G-01) |
| `await g.etag(id)`, `await g.entries(id)` | The current ETag; the entries |
| `await g.addTracks(who, id, tracks, position)` | With a current `If-Match` |
| `await g.collaborator(who, id, user, role)` | |
| `await g.fill(who, n)` | `who` creates `n` empty playlists |
| `await g.like(who, tracks)`, `g.saveAlbum(who, id)` | |
| `await g.favorite(who, id)`, `g.unfavorite(who, id)` | |
| `await g.followUser(who, user)`, `g.followArtist(who, slug)` | A run user's follow is undone after the case |
| `await g.atFavoriteLimit()` | A fresh user with 5 favorites → `{ favorites: [ids], spare: id }` |
| `await g.favoritedInOrder(['c', 'A', 'b'])` | A fresh user who favorited playlists with those names, in that order |
| `await g.promote(who, role)` | As admin |
| `await g.artist()`, `await g.album()` | Catalog rows, as admin (they stay until `make stack-reset`) |
| `await g.expect(who, method, path, opts, statuses)` | Any setup request that must answer one of `statuses` |
| `await g.user(who)` | The `User` (`.username`, `.refresh`, `await .token()`, `await .newSession()`, `await .tampered()`) |
| `g.set(name, value)` | `{{name}}` in the request, `t.v.name` in `then` |
| `g.skip(reason)` | Skip the case (e.g. X-09 without a TTL) |
| `g.cat`, `g.pl`, `g.run`, `g.pw`, `g.name(who)` | As on `t` |

## `t`: asserting (`then`)

`t.res` is the current answer: the request under test, then the latest one `t.send` sent. Assertions record a check and return `t`, so they chain: `t.answers(200).schema('artist-page').is('name', 'The Beatles')`.

| Assertion | Checks |
|---|---|
| `answers(status, code?)` | Status, and `error.code` when given |
| `answersOneOf([409, 422])` | |
| `field(name)`, `fields([...])` | `error.details[].field` names it (`track_ids` also matches `track_ids[0]`) |
| `schema(name)` | The body matches `src/schemas/<name>.json` |
| `has(path)`, `hasNo(path)` | |
| `is(path, value)`, `isNot(path, value)` | Deep equality; IDs compare as text |
| `atLeast(path, n)`, `atMost(path, n)` | |
| `matches(path, /re/)`, `isUuid(path)`, `textContains(path, part)` | |
| `includes(path, v)`, `excludes(path, v)`, `includesAll(path, [...])`, `listIs(path, [...])` | On lists: `items[*].playlist_id` |
| `count(path, n)`, `countAtMost(path, n)`, `notEmpty(path)`, `distinct(path)` | |
| `before(path, a, b)` | Relative order (shared data: never absolute positions) |
| `every(path, key, value)`, `everyHas(path, [keys])` | |
| `itemIs(path, key, value, field, expected)` | The item with `key` = `value` has `field` = `expected` |
| `ordered(path, 'ascending' \| 'descending', { collate, nullsLast })` | |
| `page(limit, offset)`, `emptyPage()` | §6 paged lists |
| `header(name, value \| /re/)`, `headerContains`, `noHeader`, `location(suffix)`, `etagDiffers(etag)` | |
| `await holds(id, [tracks], who?)` | The playlist's entries are exactly these, at positions 1..n |
| `jwtFor(path, username)` | H4's claims |
| `ok(name, condition, detail)`, `check(name, fn)` | Anything else |

| Helper | |
|---|---|
| `await t.send(who, method, path, { query, json, raw, headers, token })` | Another request; its contract is checked; it becomes `t.res` |
| `t.val(path)`, `t.body()`, `t.list(path)`, `t.where(path, key, value)` | Read the current answer |
| `t.v`, `t.cat`, `t.pl.public.id` / `.share_token` / `.name`, `t.run`, `t.pw`, `t.missing`, `t.input` | Values |
| `t.name(who)`, `await t.user(who)`, `await t.token(who)` | Users |
| `t.scope.alsoPassword(username, pw)` | The case changed a user's password: cleanup logs in with it |
| `RL.PATTERNS`, `RL.MISSING_ID`, `RL.STALE`, `RL.BAD_TOKEN`, `RL.get`, `RL.eq`, `RL.show` | |

## Rules

- **The design is the source of truth.** Assert what API-Test-Design.md says, not what the API happens to do. When the API differs, keep the assertion, add `known: 'F-nn'` and describe it in [FINDINGS.md](FINDINGS.md), using the ID the sibling suites use if they found it too. Check it fails for the documented reason: `node scripts/run.js --case <ID> --known-issues fail`.
- **IDs are stable**: add, never renumber. A case beyond the design gets a `note` saying why; `make coverage` lists it.
- **Each case creates what it changes.** Run data is read-only. A case that writes to a playlist uses its own (`g.sharedPlaylist()`); a case that needs empty lists or exact counts uses a fresh user.
- **No order between cases.** If the design says "after H2", repeat H2's steps in `given`.
- **No absolute counts or positions on shared lists**: `includes`, `before`, `atLeast`. Counters compared before/after get `tags: ['serial']`.
- **Resolve catalog IDs by slug** (`{{t1}}`, `t.cat.album_id`), never hard-code them. **Versions are opaque**: send back an ETag you read; never compute one.
- **A negative request is otherwise valid**, with exactly one thing wrong. Assert status, then `error.code`, then fields; never `error.message`.
- **Don't repeat the contract** (§6): it's checked on every answer.
