# Running the suite

Everything runs against the **local dev stack** only. prod (GCP project `runlist-514701`) is never a target: the runner, every script in the collections and the HTTP helper refuse any host but `localhost`, `127.0.0.1`, `::1` and `host.docker.internal` (the last one exists only so `act` can reach your machine).

## Requirements

| Tool | For | Notes |
|---|---|---|
| Node.js 22+ | everything | `node -v`. CI uses Node 24. |
| Docker | the dev stack | Docker Desktop or the engine with `docker compose`. |
| `../db-postgresql-runlist`, `../restapi-spring-runlist` | the dev stack | Clones next to this repo (`DB_REPO` / `API_REPO` to point elsewhere). The API repo needs its `.env`. |
| `../design-system-runlist` | `make coverage` only | Or pass the path: `node scripts/coverage.js path/to/API-Test-Design.md`. |
| act, actionlint, yamllint | `make act`, `make lint` | Optional; `make lint` skips the ones that aren't installed. |

## First time

```bash
make install     # npm ci
make env         # .env from .env.example + the admin credentials of ../restapi-spring-runlist/.env
make stack-up    # starts the database and the API (or reuses them), waits until the API answers
make smoke       # 67 happy paths (every H1 but admin): the stack and the suite work
```

## Settings

Real environment variables win over `.env`, which wins over the defaults. `.env` is git-ignored; `.env.example` is the template.

| Variable | Default | Meaning |
|---|---|---|
| `BASE_URL` | `http://localhost:8081/api/v1` | The API. Anything but a local host is refused. |
| `APP_ADMIN_USERNAME` / `APP_ADMIN_PASSWORD` | – | The seed's super user (same as the API's `.env`). Only the opt-in admin cases need them; without them they are skipped. Never printed, never committed. |
| `KNOWN_ISSUES` | `xfail` | `xfail`: known API differences are reported as *known*. `fail`: they fail like any case. |
| `APP_JWT_ACCESS_TOKEN_TTL` | – | Set it (e.g. `1m`) only when the API runs with the same short TTL: enables X-09, which waits for a token to expire. |
| `PARALLEL` | `4` | Parallel Newman runs (`make test PARALLEL=2`). |

The runner passes them to Newman as the environment variables `base_url`, `admin_username`, `admin_password`, `known_issues` and `access_token_ttl`: the same names as `environment/runlist-dev.postman_environment.json` for the Postman app.

## Choosing what runs

Every case has tags from its ID and folder (API-Test-Design.md §7): its **area** (`auth`, `account`, `users`, `playlists`, `tracks`, `collaborators`, `library`, `follows`, `catalog`, `search`, `reference`, `admin`, `cross`), its **endpoint** (`T-PL-01`), its **category** (`happy`, `unauth`, `invalid`, `empty`, `notfound`, `forbidden`, `precondition`, `conflict`, `limit`) and its **priority** (`p1` every H1, `p3` limits and the design's (P3) cases, `p2` the rest). Some carry `serial`, `known-issue` + `F-nn`, or `admin`.

Patterns work like Robot Framework's: `OR`, `AND`, `NOT` and `*` (`p1ORp2`, `playlistsANDhappy`, `catalogNOTlimit`, `T-PL-*`).

```bash
node scripts/run.js --include p1                       # = make smoke
node scripts/run.js --include playlistsANDhappy
node scripts/run.js --include tracks --exclude limit
node scripts/run.js --case T-PLT-03                    # one endpoint; --case T-PLT-03-H1 one case
node scripts/run.js --admin                            # everything, admin included (= make full)
node scripts/run.js --list --include follows           # what a selection picks, without running it
node scripts/run.js --known-issues fail --include known-issue --admin
node scripts/run.js --parallel 1 --verbose             # one Newman run, with Newman's own CLI output
```

`admin` is excluded unless you pass `--admin`, include an `admin` pattern, or ask for a `T-ADM…` case: those cases create catalog rows the API can't delete (they stay until `make stack-reset`).

## What a run does

1. Checks `BASE_URL` (dev only) and that the API answers.
2. Builds the collection from `src/` with only the selected cases (never a stale JSON file).
3. Spreads the areas over `PARALLEL` Newman runs, biggest first. Each run starts with **00 Setup**: it signs up its own four users `t<run>.owner|editor|viewer|stranger`, creates three playlists and resolves the catalog by slug (§4.5). Each run ends with **zz Teardown**, which deletes those users and, with them, their playlists, follows and library.
4. Each case creates what it changes (fresh users `t<run>.f<n>`, playlists, sign-up accounts) and deletes it right after, passed or failed.
5. Runs the `serial` cases alone, in one more Newman run: they compare a shared counter (an artist's or the owner's follower count) before and after.
6. Writes the reports and prints the summary. Exit code `0` when nothing failed or broke, `1` otherwise, `2` when it couldn't run.

## Results and reports

Each case ends as one of:

| Status | Means |
|---|---|
| passed | every check passed |
| failed | the API answered something the design doesn't allow |
| broken | the case couldn't run: its setup failed or its script threw (the test, not the API) |
| known | a known API difference reproduced ([FINDINGS.md](FINDINGS.md)); doesn't fail the run |
| skipped | skipped on purpose, with the reason (unreachable with the seed, no admin credentials, X-09 without a TTL) |

| Report | Where | Open with |
|---|---|---|
| Console | one line per case, then the summary | – |
| Summary | `reports/summary.md` (and the GitHub run page) | any Markdown viewer |
| Allure 3 | `reports/allure-results` → `reports/allure-report` | `make report`, `make serve` |
| htmlextra | `reports/html/<run>.html`, one per Newman run | a browser |
| JUnit | `reports/junit/<run>.xml` | CI tools |
| Raw results | `reports/results.json` | scripts |

In Allure, cases are grouped by area and endpoint. Each one shows every check as a step, the request and the response as attachments, and the case's console output. Known differences have their own category.

## Cleanup

Runs delete what they create. Users are left behind only if a run is killed (Ctrl-C, a crashed container). Then:

```bash
make sweep        # deletes every t<6 hex>.* user from the dev database (its container, never anything else)
make stack-reset  # reloads the seed: also removes the admin cases' catalog rows
```

The explore collection's **1 Sign up** creates `explorer_<random>` accounts; delete yours with *account › DELETE /me* when you're done.

## The pipeline on your machine

```bash
make pipeline                         # = scripts/pipeline.sh
INCLUDE=p1 make pipeline
ADMIN=true KNOWN_ISSUES=fail make pipeline
```

Same steps as the workflow:
1. `npm ci`.
2. ESLint (and actionlint and yamllint if installed), the collection-up-to-date check, the design coverage check.
3. The self-tests.
4. The dev stack.
5. The cases.
6. Allure.
7. The gate.

### The workflow itself, with act

`make act` runs `.github/workflows/api-tests.yml` in a container with [act](https://github.com/nektos/act) (`.actrc` pins the runner image). Under act the workflow doesn't start its own stack: it reaches yours at `host.docker.internal:8081`, so run `make stack-up` first. `--bind` mounts this folder, so the reports land in `reports/`. `make act INCLUDE=p1` passes a selection; `make act-list` shows the jobs.

## The pipeline in GitHub Actions

Manual only: *Actions → API tests → Run workflow*, or

```bash
gh workflow run api-tests.yml -f include=p1
gh workflow run api-tests.yml -f admin=true -f fail_on_known_issues=true
gh workflow run api-tests.yml -f api_ref=my-branch
```

| Input | Default | |
|---|---|---|
| `include` | – | Tag pattern; empty runs everything but admin |
| `admin` | false | Also the admin cases (the stack is thrown away anyway) |
| `fail_on_known_issues` | false | Known API differences fail the run |
| `parallel` | 4 | Parallel Newman runs |
| `api_ref`, `db_ref` | main | Branch, tag or SHA of the API and the database |

The job checks out the database, the API and the design. It writes throwaway `.env` files (a random admin password, masked) and builds the API image with a layer cache. It starts both containers inside the runner and runs the checks and the cases against `localhost`. The summary goes on the run page; Allure, htmlextra, JUnit, `results.json` and `summary.md` are uploaded as the `reports` artifact (14 days). The last step applies the gate. Actions are pinned by SHA.

## Troubleshooting

| Symptom | Fix |
|---|---|
| `Refusing to run: BASE_URL=… is not the local dev stack` | Point `BASE_URL` at localhost. There is no override, on purpose. |
| `The API doesn't answer at …` | `make stack-up`; `make stack-status`; `docker logs music-api`. |
| Admin cases are *skipped* | `make env` (or set `APP_ADMIN_USERNAME` / `APP_ADMIN_PASSWORD`). |
| Many cases *broken* with `sign up … expected 201` | The database may be full of leftovers or a constraint changed: `make sweep`, or `make stack-reset`. |
| `collection/… is out of date` in CI | `npm run build` and commit `collection/`. |
| A known difference *fails* with "doesn't reproduce any more" | The API was fixed: remove `known` from the case and its row in FINDINGS.md. |
| `T-SRC-01-H5` or `T-PL-05-H3` fail on a busy database | They search for the run's public playlist among all public ones; `make stack-reset` clears other suites' leftovers. |
