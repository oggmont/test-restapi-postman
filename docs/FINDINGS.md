# Findings: where the API differs from the design

What the suite found against the dev stack (restapi-spring-runlist `main`, db-postgresql-runlist `main`, 2026-12-01). The IDs are shared with the sibling suites ([test-restapi-python](https://github.com/oggmont/test-restapi-python/blob/main/docs/FINDINGS.md), [test-restapi-java](https://github.com/oggmont/test-restapi-java/blob/main/docs/FINDINGS.md), [test-restapi-robot](https://github.com/oggmont/test-restapi-robot/blob/main/docs/FINDINGS.md)): this Postman suite reproduces the same ten differences.

Each finding has a case that keeps asserting the **design** ([API-Test-Design.md](https://github.com/oggmont/design-system-runlist/blob/main/API-Test-Design.md), [API-Design.md](https://github.com/oggmont/design-system-runlist/blob/main/API-Design.md)) and carries `known: 'F-nn'` in its definition (tags `known-issue` and `F-nn`). The runtime (`src/runtime/50-case.js` › `emit`) handles it as a **strict expected failure**:

- a failing known issue is reported as one **skipped** test named `Known API difference F-nn (docs/FINDINGS.md): …` (status **known** in the summary, *Known API differences* in Allure), so it doesn't fail the run;
- once the API (or the design) changes so the case passes, it **fails** with `F-nn doesn't reproduce any more`. Then remove `known` from the case, and the row here;
- `KNOWN_ISSUES=fail` (or `--known-issues fail`, or the workflow's `fail_on_known_issues`) reports them as plain failures.

Every known issue was checked to fail **for the documented reason**: `node scripts/run.js --admin --include known-issue --known-issues fail`, then read the messages. That check matters: a negative case whose request is wrong for another reason also "fails", and would hide a fix behind a skip.

| ID | Area | Severity | Test | Summary |
|---|---|---|---|---|
| [F-01](#f-01) | Authentication | low | T-AUTH-01-H1b | The refresh lifetime field is `refresh_token_expires_in`, not `refresh_expires_in` |
| [F-02](#f-02) | Authentication | low | T-AUTH-02-I3 | An access token sent as refresh token gets `422`, not `401 invalid_grant` |
| [F-03](#f-03) | Cross-cutting | medium | X-08b (15 lists) | `limit=abc` on paged lists gets `422`, not `400` |
| [F-04](#f-04) | Cross-cutting | low | X-03, X-05 | Without a token, unknown routes and wrong methods get `401` |
| [F-05](#f-05) | Cross-cutting | low | X-11b | A refused CORS preflight answers a plain-text `403`, not the error envelope |
| [F-06](#f-06) | Collaborators | low | T-COL-01-U1 | `GET /playlists/{id}/collaborators` without a token gets `403`/`404`, not `401` |
| [F-07](#f-07) | Collaborators | decision | T-COL-03-N1b | Removing a user who isn't a collaborator answers `204` (Q-T-04 expects `404`) |
| [F-08](#f-08) | Follows | medium | T-FOL-08-H1 | `GET /me/following/playlists` lists newest first; the default is oldest first |
| [F-09](#f-09) | Administration | medium | T-ADM-03-I4 | `POST /admin/albums` accepts a `release_year` that contradicts `release_date` |
| [F-10](#f-10) | Administration | low | T-ADM-03-I1 | Two primary genres get `primary_genre_required`, not `multiple_primary_genres` |

Severity: **medium** means a client following the design gets a wrong result or a wrong status class; **low** means the status class is right or the difference is cosmetic; **decision** means the design left it open.

---

## F-01

**Refresh lifetime field name.** `POST /auth/login` and `/auth/refresh` return the refresh token's lifetime as `refresh_token_expires_in`. API-Design.md (*Authentication*) and T-AUTH-01-H1 name it `refresh_expires_in`. The value is right (`1209600`).

```
POST /api/v1/auth/login → 200
{"access_token": "…", "token_type": "Bearer", "expires_in": 900, "refresh_token": "…", "refresh_token_expires_in": 1209600}
```

The suite checks the field in its own case (T-AUTH-01-H1b), so the difference fails one case instead of every login. Fix: rename the field in the API, or in API-Design.md and the test design.

## F-02

**An access token as refresh token.** T-AUTH-02-I3 sends the access token (a JWT, about 480 characters) as `refresh_token` and expects `401 invalid_grant`. The API validates the field's length first:

```
422 {"error":{"code":"validation_failed","message":"'refresh_token' size must be between 0 and 200.", …}}
```

Any refresh token over 200 characters is a validation error rather than an invalid grant, and the limit isn't in the design. Fix: treat an over-long token as unknown (`401 invalid_grant`), or document the limit.

## F-03

**Wrong-type paging parameters.** API-Design.md (*Pagination*): "A value of the wrong type (`?limit=abc`) answers `400`." On every paged list the API answers:

```
GET /api/v1/artists?limit=abc → 422
{"error":{"code":"validation_failed","message":"'limit' has an invalid value.","details":[{"field":"limit", …}]}}
```

Other wrong-type query values (`contains_track=abc`, `after_position=abc`, `exclude=abc`) answer `400`, and so does `limit=abc` on `/playlists/random` and `/tracks/random`; only the paged lists' `limit`/`offset` binding differs. X-08 (the rest of the paging rules) passes on all 15 lists; X-08b holds the `limit=abc` row so the difference doesn't hide the rest.

## F-04

**Unknown routes and wrong methods without a token.** X-03 `GET /api/v1/nothing-here` and X-05 `PUT /api/v1/artists` answer `401 unauthorized` when no token is sent. With a token they answer `404 not_found` and `405 method_not_allowed`, as designed (X-03b, X-05b check that). The security filter runs before routing and treats every unknown route as protected. That hides which routes exist, which may be intended; if so, write it into API-Design.md (*Errors*) and change X-03 and X-05.

## F-05

**Refused CORS preflight body.** X-11b: a preflight from `https://evil.example` correctly gets no `Access-Control-Allow-Origin`, but the answer is:

```
OPTIONS /api/v1/playlists (Origin: https://evil.example) → 403, no Content-Type
Invalid CORS request
```

API-Design.md (*Errors*): "Every error … uses this envelope." The runtime's contract check (on every response) flags it. Low impact: browsers don't show preflight bodies. Fix: a CORS processor that writes the envelope, or note the exception in the design.

## F-06

**Collaborators list without a token.** T-COL-01-U1 expects `401 unauthorized` (the endpoint needs *owner or collaborator*). Without a token the API answers like a public read: `403 forbidden` on a public playlist, `404 not_found` on a private one. A client can't tell "sign in first" from "you're not allowed".

## F-07

**Removing a user who isn't a collaborator** (open question Q-T-04). `DELETE /playlists/{id}/collaborators/{username}` for an existing user who isn't a collaborator answers `204`; the test design expects `404` until the contract says otherwise. `204` is consistent with the other idempotent deletes (likes, follows). Proposal: close Q-T-04 with `204` in API-Test-Design.md and update T-COL-03-N1b.

## F-08

**Default order of the caller's favorites.** API-Design.md (*Favorites*): `GET /me/following/playlists` sorts by `followed_at` by default, and T-FOL-08-H1 expects oldest first (`c`, `A`, `b` when favorited in that order). The API returns newest first (`b`, `A`, `c`), while `GET /users/{username}/favorites` returns the same favorites oldest first: the two lists of one user's favorites come back in opposite orders.

## F-09

**`release_year` that contradicts `release_date`.** T-ADM-03-I4 sends an otherwise valid album with `release_date: 2003-11-17` and `release_year: 1999`, and expects `422`. The API creates the album (`201`) and stores `release_year: 2003`, silently ignoring the value sent. Fix: refuse the mismatch, or document that `release_year` is derived when `release_date` is given.

## F-10

**Error code for two primary genres.** T-ADM-03-I1 expects `422 multiple_primary_genres`. The API answers `422 primary_genre_required` ("An album with genres has exactly one primary genre (is_primary: true); got 2."), the same code as for zero primary genres. Status and field (`genres`) are right; align the code with the design, or the design with the code.

---

## Answers to the design's open questions

The tests also record what the API does where API-Test-Design.md §12 leaves the behavior open.

| Question | What the API does | Test |
|---|---|---|
| Q-T-01 `PATCH /me` with `{}` | `200`, profile unchanged, as the test expects | T-ACC-03-E2 passes |
| Q-T-03 remove a track that isn't in the playlist | `200`, `removed: 0`, as the test expects | T-PLT-06-H2 passes |
| Q-T-04 remove a user who isn't a collaborator | `204` | F-07 |
| Q-T-05 unknown filter values (`?type=bogus`) | `200` with an empty list, on `/artists` and `/artists/{slug}/albums` | T-CAT-01-I3, T-CAT-03-I1 accept either and log the answer (`Q-T-05: … answered 200`) in the case's console output |
| Q-T-06 copy a source over 20 tracks | Still unreachable: no public playlist over 20 tracks | T-PL-08-L2 is a skipped case with that reason |
| Q-T-07 does `POST /admin/albums/{id}/tracks` without `song_id` create a song? | **No**: a new track's `song_id` is `null`, so there is no song the tests own | T-ADM-06-H1 and -C1 are skipped with that reason; the refusals (I1, N1, E1, F1, U1) run on a seed song, since they change nothing |

## Where the tests use different data than the design

| Case | Design | Tests | Why |
|---|---|---|---|
| T-ACC-06-H3 | as editor, `?role=owner` | the editor first gets a playlist of its own | The fixture editor owns nothing, so the filter would be checked on an empty list. |
| T-PL-01-I2 | as owner, owner's `owned_playlist_count` unchanged | as a fresh user | Parallel tests create the owner's playlists; a fresh user's count is stable. |
| T-USR-04-H1 | "stranger first" | stranger *before* editor | Parallel tests add newer followers to owner; the relative order is what the design means. |
| T-FOL-02-H3, T-ADM-02 to -05 | "after H2", "the artist from T-ADM-01" | each test repeats the steps or creates its own rows | Cases never depend on each other's order. |
| T-USR-03-H1 | "not paged" | no `limit` / `offset` in the answer | The list has `total`, but no paging parameters. |
