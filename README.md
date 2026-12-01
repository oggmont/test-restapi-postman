# test-restapi-postman

Automated tests of the **Runlist REST API** ([restapi-spring-runlist](https://github.com/oggmont/restapi-spring-runlist)) in **Postman**, run with **Newman**, built from the test design in [design-system-runlist/API-Test-Design.md](https://github.com/oggmont/design-system-runlist/blob/main/API-Test-Design.md).

- **All 74 endpoints and the cross-cutting rules**: 536 design cases, 533 automated, 3 skipped on purpose (unreachable with today's seed, each one visible in the report). One Postman request per case, named by its design ID (`T-PL-01-H1`).
- **Two collections**: the **test suite** (`collection/runlist-api-tests…`) and a plain **explore** collection (`collection/runlist-api-explore…`) with every endpoint once, no tests, for trying the API by hand.
- **Every response is validated**: JSON Schema for each response shape (the same schema files as the sibling suites), plus the contract rules on every single response (error envelope, JSON content type, no secret fields, timestamp, duration and ETag formats).
- **Dev only.** Three locks refuse anything but `localhost`: the runner, every script in the collection, and the HTTP helper itself. It never touches prod.
- **Leaves nothing behind.** Each case deletes what it created, including what the API created by mistake; each run deletes every user it signed up.
- **Known API differences are tracked, not hidden**: tagged with their finding ([docs/FINDINGS.md](docs/FINDINGS.md)), reported as *known*, and turned red the day the API is fixed.
- **A manual GitHub Actions pipeline** with its own throwaway stack, and the same pipeline **locally** (`make pipeline`, or the workflow file itself with `act`). Allure 3, htmlextra and JUnit reports, and a summary on the run page.

## Stack

Postman collection format v2.1 · [Newman](https://github.com/postmanlabs/newman) 6 · [Postman Collection SDK](https://github.com/postmanlabs/postman-collection) · Node.js 22+ (`node:test`, no framework) · [newman-reporter-htmlextra](https://github.com/DannyDainton/newman-reporter-htmlextra) · Allure 3 · ESLint · GitHub Actions · act

## Use it in the Postman app

1. Import `collection/runlist-api-tests.postman_collection.json` (the tests) and/or `collection/runlist-api-explore.postman_collection.json` (every endpoint, to experiment).
2. Import `environment/runlist-dev.postman_environment.json` and select it. For the admin cases, fill `admin_password` locally (it's a secret variable; never export it with a value).
3. Start the dev stack (`make stack-up`, or `make up` in the API and database repos).
4. **Tests**: run any request, folder or the whole collection with the Runner. The first case creates the run's users and playlists if there are none; run **zz Teardown** when you're done.
   **Explore**: run the folder **00 Start here** once (signs you up, logs you in, looks up IDs), then send anything.

Details: [docs/POSTMAN-APP.md](docs/POSTMAN-APP.md).

## Run it headless

Needs Node.js 22+, Docker, and the two sibling repos (`../db-postgresql-runlist`, `../restapi-spring-runlist`).

```bash
make install      # node_modules from package-lock.json
make env          # .env: BASE_URL + admin credentials copied from the API's .env
make stack-up     # dev stack in Docker (reused if it's already running)
make test         # all but the opt-in admin cases, 4 Newman runs in parallel
make serve        # Allure report; htmlextra: reports/html/*.html
```

No make? `./test.sh` installs and runs everything but admin (as in qa_academy), and `npm test` / `npm run smoke` work too. `make help` lists every command; [docs/RUNNING.md](docs/RUNNING.md) covers selection, settings, CI and troubleshooting.

| Command | Runs |
|---|---|
| `make smoke` | p1: the happy path of every endpoint |
| `make regression` | p1 + p2 |
| `make test` | everything except `admin` |
| `make green` | everything except `admin` and the known API differences |
| `make full` | everything, `admin` included |
| `make area AREA=playlists` | one area |
| `make one CASE=T-PL-01-H1` | one case (or `CASE=T-PL-01` for an endpoint) |
| `make newman` | the committed collection with plain `newman run`, as the Postman app runs it |
| `make pipeline` | the CI pipeline on this machine: checks, self-tests, stack, tests, reports, quality gate |
| `make act` | the GitHub workflow itself, locally, with act |

## A case

```js
tc('H1', 'Append', {
  as: 'owner',
  given: async (g) => {
    const pl = await g.sharedPlaylist();       // owner's, editor + viewer; deleted after the case
    g.set('pl', pl.id);                        // → {{pl}} in the request, t.v.pl in `then`
    g.set('etag', await g.etag(pl.id));        // the current version (opaque, never computed)
  },
  path: '/playlists/{{pl}}/tracks',
  headers: { 'If-Match': '{{etag}}' },
  json: { track_ids: [n('t4')] },              // {{t4}}: a catalog track resolved by slug
  then: async (t) => {
    t.answers(201).schema('tracks-added').etagDiffers(t.v.etag);
    t.is('added[0].position', 4).is('added[0].added_by', t.name('owner'));
    await t.holds(t.v.pl, [t.cat.t1, t.cat.t2, t.cat.t3, t.cat.t4]);
  },
}),
```

The build turns it into a Postman request `POST {{base_url}}/playlists/{{pl}}/tracks` with that body and header. `given` becomes its pre-request script and `then` its test script. The case gets the tags `happy`, `p1`, `tracks` and `T-PLT-03` from its ID and folder. The contract of the answer is checked without asking. [docs/WRITING-TESTS.md](docs/WRITING-TESTS.md) lists everything `g` and `t` offer.

## How it's built

**The collection is code.** Hand-editing 540 requests in JSON doesn't scale or review well. The cases are JavaScript in `src/cases/`, and `npm run build` turns them into the importable collections with the Postman Collection SDK. The JSON in `collection/` is committed (it's what you import) and CI fails if it's out of date.

- A **runtime library** (`src/runtime/`) runs inside Postman: settings and the dev-only guard, an HTTP client around `pm.sendRequest` that checks every answer against the **contract** and the **JSON Schemas**, **domain objects** (users that log in again before their token expires, the catalog resolved by slug, the run's shared data), a **test scope** with an undo stack that deletes everything after each case, and the **case** object that collects assertions and handles known API differences.
- A **builder** (`src/builder/`) with the DSL, the §7 tag rules, the §8 inventory and deterministic IDs.
- A **runner** (`scripts/run.js`) around Newman: selects cases by tags, spreads areas over parallel Newman runs (each with its own run data), runs `serial` cases alone, and writes Allure, htmlextra, JUnit and a Markdown summary with a quality gate.

[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) explains each part and why.

## Pipeline

**GitHub Actions**, manual only: *Actions → API tests → Run workflow*, or `gh workflow run api-tests.yml -f include=p1`. It checks out the database and the API at the refs you choose and starts them in Docker inside the runner with throwaway secrets. It runs ESLint, the collection-up-to-date check, the coverage check and the self-tests, then the cases against `localhost`. It publishes the reports as an artifact and a summary on the run page. Failures fail the run; the known API differences don't (unless `fail_on_known_issues`). Details: [RUNNING.md › The pipeline in GitHub Actions](docs/RUNNING.md#the-pipeline-in-github-actions).

**Locally**: `make pipeline` runs the same steps against your dev stack; `make act` runs the workflow file in a container. See [RUNNING.md › The pipeline on your machine](docs/RUNNING.md#the-pipeline-on-your-machine).

## What the tests found

There are ten places where the API differs from its design, from a misnamed field to wrong-type paging parameters answering `422` instead of `400`. They're the same ten the Python, Java and Robot suites found. Each is described in [docs/FINDINGS.md](docs/FINDINGS.md) with the request, the answer and a proposed fix, along with what the API answered to the design's open questions.

## Layout

```
.
├── collection/                   the Postman collections (generated by npm run build; import these)
│   ├── runlist-api-tests.postman_collection.json      one request per design case
│   └── runlist-api-explore.postman_collection.json    every endpoint once, no tests
├── environment/runlist-dev.postman_environment.json   base_url, admin credentials (empty), known_issues
├── src/
│   ├── cases/<area>/             the cases: one file per endpoint or small group (auth … admin, cross)
│   ├── runtime/                  runs inside Postman: core + guard, http + contract, schemas, model, scope, case, run
│   ├── builder/                  DSL, tags, inventory (§8), collection builder, loader
│   ├── explore/                  the explore collection
│   ├── reporting/                Newman event collector, Allure writer, summary + gate
│   ├── schemas/                  JSON Schemas (draft 2020-12), shared with the sibling suites
│   └── settings.js               .env + the dev-only lock for the Node side
├── scripts/
│   ├── build.js                  src/ → collection/ (--check for CI)
│   ├── run.js                    the runner: tags, parallel Newman runs, reports, gate
│   ├── coverage.js               design case IDs → cases (docs/COVERAGE.md)
│   ├── dev-stack.sh              start / check / stop / reset the dev stack, sweep leftovers
│   └── pipeline.sh               the pipeline's steps, locally
├── selftest/                     the framework's own tests (node --test; the runtime runs in the real sandbox)
├── .github/workflows/api-tests.yml   the manual pipeline
├── Makefile, package.json, test.sh   commands
├── allurerc.mjs, eslint.config.js, .env.example, .actrc
└── docs/
```

## Documentation

| Document | For |
|---|---|
| [docs/POSTMAN-APP.md](docs/POSTMAN-APP.md) | Using both collections in the Postman app |
| [docs/RUNNING.md](docs/RUNNING.md) | Running headless and in CI, selection, settings, reports, cleanup, troubleshooting |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | How it's built and why |
| [docs/WRITING-TESTS.md](docs/WRITING-TESTS.md) | Adding or changing a case; the whole `g` / `t` vocabulary |
| [docs/FINDINGS.md](docs/FINDINGS.md) | Where the API differs from the design; answers to its open questions |
| [docs/COVERAGE.md](docs/COVERAGE.md) | Every design case and the case that covers it (generated) |

## Related repositories

| Repo | Role |
|---|---|
| [design-system-runlist](https://github.com/oggmont/design-system-runlist) | API-Design.md (contract), API-Test-Design.md (the cases this suite implements) |
| [restapi-spring-runlist](https://github.com/oggmont/restapi-spring-runlist) | The API under test |
| [db-postgresql-runlist](https://github.com/oggmont/db-postgresql-runlist) | Its PostgreSQL database and seed |
| [test-restapi-python](https://github.com/oggmont/test-restapi-python) · [test-restapi-java](https://github.com/oggmont/test-restapi-java) · [test-restapi-robot](https://github.com/oggmont/test-restapi-robot) | The same design in pytest/Tavern, JUnit/REST Assured and Robot Framework |
| [qa_academy](https://github.com/oggmont/qa_academy) | The simple collection / environment / Newman layout this repo follows |
