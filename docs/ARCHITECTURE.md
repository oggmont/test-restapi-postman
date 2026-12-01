# Architecture

How the suite is built, and why. For writing cases, see [WRITING-TESTS.md](WRITING-TESTS.md).

```
src/cases/**   ──build──▶  collection/runlist-api-tests.postman_collection.json  ──▶ Postman app
  (DSL)           │                                                              └─▶ newman run (make newman)
src/runtime/** ───┤ (injected as the collection-level script)
src/schemas/** ───┘
                  └──run (scripts/run.js)──▶ filtered collection per shard ──▶ Newman × N ──▶ reports + gate
```

## Why the collection is code

A Postman suite is usually edited in the app and exported as JSON. With 540 requests that stops working: the scripts repeat, a change has to be made in hundreds of places, and diffs of exported JSON are unreadable. So the source of truth is JavaScript:

- **Cases** (`src/cases/<area>/*.js`) are short declarations: the request (as, method, path, query, headers, body) plus two functions, `given` (arrange) and `then` (assert).
- **The build** (`scripts/build.js`, `src/builder/`) turns each case into a real Postman request. `given` becomes its pre-request script and `then` its test script (their source is copied; the build compiles every script, so a syntax error fails the build). Everything else lives once, in the collection-level script.
- **The JSON is still the product**: `collection/*.json` is committed, importable, and runs with plain `newman run` (`make newman`). CI fails when it is out of date (`npm run build -- --check`). IDs are derived from case IDs, so rebuilding an unchanged case changes nothing.

The Postman Collection SDK parses the URLs and loads every built collection as a check that it's valid.

## The runtime (runs inside Postman)

`src/runtime/*.js` is concatenated (with the JSON Schemas injected) into the collection-level pre-request and test scripts, as a factory:

```js
RL_FACTORY = function (pm, console, setTimeout, clearTimeout, require) { var RL; …; return RL; };
```

Every request script starts with `const RL = RL_FACTORY(pm, console, setTimeout, clearTimeout, require);`. That's not ceremony. The sandbox waits only for the asynchronous work (`pm.sendRequest`, timers) of the script that is running. A library that used the collection-level script's own `pm` would fire requests nobody waits for. The factory binds the runtime to each script's own execution.

| File | Holds |
|---|---|
| `00-core.js` | constants (§4.1), settings, **the dev-only guard** (`RL.guard`, `RL.assertDev`), path reading (`items[*].track.track_id`), equality, collation, JWT decoding, the text formats of §6 |
| `10-http.js` | `RL.send` (a Promise around `pm.sendRequest`, refusing non-dev URLs), `Response`, `SetupError`, and `RL.contractViolations`: the §6 rules every answer follows |
| `20-schemas.js` | JSON Schema validation with the sandbox's Ajv |
| `30-model.js` | `User` (logs in again after 12 minutes, §3 rule 8), `RL.resolveCatalog` (§4.4, by slug), `RunData` (§4.2–4.5) |
| `40-scope.js` | `Scope`: what one case creates, and the undo stack; the arrange services; the resource tracker |
| `50-case.js` | `Case`: the object `given` (`g`) and `then` (`t`) receive; assertions; known-issue reporting |
| `60-run.js` | `RL.arrange`, `RL.verify`, `RL.setup`, `RL.teardown`: what the generated scripts call |

### State between scripts

A Postman request runs its pre-request and test scripts as separate executions, and Newman runs requests one after another. So state is plain data in Postman variables:

- **Run data** (`RunData`): users with their tokens, the three playlists, the catalog, a counter. It lives as JSON in the collection variable `rl.run`, and is flattened into variables the requests use (`{{owner}}`, `{{pl_public}}`, `{{t1}}`, `{{missing_id}}`…). It's created by **00 Setup**, or lazily by the first case that needs it, so a single request works on its own in the app. A stored run whose users no longer log in is replaced.
- **Case scope** (`Scope`): fresh users, playlists, the undo stack, the values `given` set. It lives as JSON in the local variable `rl.case`, written by the pre-request script and read by the test script. Newman keeps local variables from one request to the next, so each case first unsets the previous one's (`Case.resetLocals`).
- **Undo operations are data**, not closures (`{ op: 'deletePlaylist', id, owner }`), so they survive the hop between the two scripts.

### One case, step by step

1. **Pre-request** (`RL.arrange`): guard → skip if the case is skipped on purpose → ensure the run data → if the case needs admin and there are no credentials, skip → run `given(g)` → set `{{token}}` for the actor and the values `given` set → store the scope. If anything in `given` fails, the case is reported **broken** (`setup failed`), its scope is cleaned up and the request isn't sent.
2. **The request** is sent by Postman, as declared.
3. **Test** (`RL.verify`): restore the scope → check the answer's contract and register anything it created (resource tracker) → run `then(t)`; checks are *recorded*, not thrown → run the undo stack, newest first, best effort → report.

### Assertions and known API differences

`t.answers(201)`, `t.is(path, value)`, `t.schema(name)`… record a check (passed, or failed with a message that shows the answer). At the end every check becomes one `pm.test`. Recording first is what makes **strict expected failures** possible. A case with `known: 'F-nn'` in xfail mode reports one *skipped* test `Known API difference F-nn …` when a check failed. When everything passed, it reports a *failing* test `F-nn doesn't reproduce any more`. `KNOWN_ISSUES=fail` reports normally.

Checks recorded after the first request are numbered `(2) answers 422`, so a case that sends several requests says which one failed. An exception in `then` (a typo, a missing field) is recorded as a failed check, and cleanup still runs.

### The contract on every response

`RL.contractViolations` runs on the request under test and on every request `then` sends:
- JSON content type, and no body on `204`.
- The error envelope (`error.json` schema) on `4xx`/`5xx`.
- No `password`, `password_hash` or `auth_subject` anywhere.
- `*_at` timestamps in ISO 8601 UTC, `duration` as `[h:]m:ss`, strong integer ETags.

That is X-12 and §6, checked once, so no case repeats them. Requests `given` sends must follow the contract too, or the case is broken.

### JSON Schemas

`src/schemas/*.json` are the sibling suites' files (draft 2020-12, `$id` `https://runlist.test/schemas/<file>`). The Postman sandbox bundles Ajv 6 (draft-07). The schemas only use keywords both drafts share, so the build strips `$schema` and Ajv resolves cross-file refs (`common.json#/$defs/id`) by `$id`. The self-tests compile every schema inside the real sandbox.

## Three dev-only locks

1. **The runner** (`src/settings.js`): refuses a non-local `BASE_URL` before Newman starts.
2. **Every case script** (`RL.guard`): skips the request and stops the run (`setNextRequest(null)`) if `base_url` isn't local. The explore collection has its own guard.
3. **The HTTP helper** (`RL.send`): refuses any non-local URL, whatever called it.

`scripts/dev-stack.sh` checks too. In GitHub Actions the API runs inside the runner; under act the tests reach `host.docker.internal`. There's no flag to turn any of this off.

## The runner

`scripts/run.js` drives Newman as a library:

- **Selection**: loads the case specs and keeps those matching the tag patterns. It builds a collection with only those cases (plus Setup and Teardown), so a run never uses a stale JSON file.
- **Parallelism**: Newman runs requests one by one. The runner spreads the areas over N Newman runs in the same Node process (longest-first), each with its own run data, so they never share users. The API's bcrypt is what limits throughput; 4 is a good default.
- **`serial`**: cases that compare a shared counter (an artist's or the owner's follower count) run after the parallel runs, alone.
- **Reporting**: a `Collector` listens to each Newman run's events (`beforeItem`, `request`, `assertion`, `exception`, `item`) and turns every request into a result with a status. The `AllureWriter` writes Allure results from them (`src/reporting/allure.js`). The community Newman reporter can't mark a case *skipped*, which known differences need. htmlextra and JUnit come from Newman's own reporters; `summarize` writes the Markdown summary and decides the gate.

## The explore collection

`src/explore/collection.js` builds a collection with every endpoint once, from the same inventory (`src/builder/inventory.js`) that drives X-01/X-02:
- Collection-level bearer auth (`{{access_token}}`); public endpoints send no token.
- A **00 Start here** folder: sign up, log in, look up IDs by slug.
- Small test scripts that remember tokens, the created playlist and the latest `ETag`.

It has no assertions on purpose: it's for experimenting.

## Self-tests

`node --test selftest/` (no API):
- `builder.test.js`: tags and patterns, the DSL's validation, bodies and URLs, the inventory, loading every case file, building both collections deterministically, the settings lock, result statuses.
- `runtime.test.js`: builds a one-request collection whose pre-request script runs ~30 checks of the runtime (guard, paths, contract, schemas, assertions) inside **the real Postman sandbox**, then skips the request. Each check becomes a `node:test` subtest.

## Decisions

| Decision | Why |
|---|---|
| Collection as code, JSON committed | One place per behavior, reviewable diffs, still importable as is |
| One request per design case | The case ID is the request name: reports and the app map 1:1 to API-Test-Design.md |
| Extra requests of a case go through `t.send` | Some cases check several answers (`I4` too long *or* bad URL); the main request is the first |
| Checks recorded, reported at the end | Strict expected failures for known differences; cleanup always runs |
| Lazy run data | A single request can be sent from the app without running Setup first |
| Own Allure writer | Exact statuses (known/skipped/broken), tags as labels, request/response attachments |
| No test framework for the self-tests | `node:test` is built in; nothing to install |
