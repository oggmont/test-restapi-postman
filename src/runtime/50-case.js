// Runlist test runtime: the Case. One per design case; the object a case's scripts receive (`g` in
// `given`, `t` in `then`). It holds the case's scope and run data, sends requests (`send`), and
// collects assertions: every check is recorded and reported as one pm.test when the case ends, so a
// known API difference can be reported as a whole (see emit).

(function (RL) {
  'use strict';

  const SCOPE_KEY = 'rl.case';
  const LOCALS_KEY = 'rl.locals';

  class Case {
    constructor(meta, data, state) {
      const s = state || {};
      this.meta = meta;
      this.data = data;
      this.scope = new RL.Scope(data, s.scope);
      this.checks = [];
      this.step = 0;
      this.res = null;
      this.skipped = null;
      this.locals = s.locals || [];
    }

    // ---- context ------------------------------------------------------------------------------
    get run() {
      return this.data.run;
    }
    get pw() {
      return this.data.password;
    }
    /** The catalog resolved for this run (§4.4): t1…t5, t_many, album_id, band, song_id… */
    get cat() {
      return this.data.catalog;
    }
    /** The fixture playlists: pl.private, pl.public, pl.shared → { id, name, share_token }. */
    get pl() {
      const p = this.data.playlists;
      return { private: p.pl_private, public: p.pl_public, shared: p.pl_shared };
    }
    /** Values set in `given` with g.set(name, value). */
    get v() {
      return this.scope.vars;
    }
    get missing() {
      return this.data.missing;
    }
    /** Data the case definition carries (e.g. the endpoint inventory for X-01). */
    get input() {
      return this.meta.data;
    }
    name(who) {
      return this.scope.name(who);
    }
    user(who) {
      return this.scope.user(who);
    }
    async token(who) {
      return (await this.scope.user(who)).token();
    }

    /** A value for the request under test ({{name}}) and for `then` (t.v.name). */
    set(name, value) {
      this.scope.vars[name] = value;
      this.local(name, value);
      return value;
    }

    local(name, value) {
      pm.variables.set(name, typeof value === 'object' && value !== null ? JSON.stringify(value) : value);
      if (this.locals.indexOf(name) < 0) this.locals.push(name);
    }

    /** Skips the case (in `given`): the request isn't sent, the report says why. */
    skip(reason) {
      this.skipped = reason;
    }

    // ---- arranging (delegates to the scope; each one expects success) ---------------------------
    freshUser(alias, fields) {
      return this.scope.freshUser(alias, fields);
    }
    account() {
      return this.scope.account();
    }
    playlist(who, opts) {
      return this.scope.playlist(who, opts);
    }
    sharedPlaylist(opts) {
      return this.scope.sharedPlaylist(opts);
    }
    publicPlaylist(who, opts) {
      return this.scope.publicPlaylist(who, opts);
    }
    etag(id, who) {
      return this.scope.etag(id, who);
    }
    entries(id, who) {
      return this.scope.entries(id, who);
    }
    addTracks(who, id, tracks, position) {
      return this.scope.addTracks(who, id, tracks, position);
    }
    collaborator(who, id, user, role) {
      return this.scope.collaborator(who, id, user, role);
    }
    fill(who, count) {
      return this.scope.fill(who, count);
    }
    like(who, tracks) {
      return this.scope.like(who, tracks);
    }
    saveAlbum(who, album) {
      return this.scope.saveAlbum(who, album);
    }
    favorite(who, id) {
      return this.scope.favorite(who, id);
    }
    unfavorite(who, id) {
      return this.scope.unfavorite(who, id);
    }
    followUser(who, user) {
      return this.scope.followUser(who, user);
    }
    followArtist(who, slug) {
      return this.scope.followArtist(who, slug);
    }
    atFavoriteLimit(alias) {
      return this.scope.atFavoriteLimit(alias);
    }
    favoritedInOrder(names, alias) {
      return this.scope.favoritedInOrder(names, alias);
    }
    promote(who, role) {
      return this.scope.promote(who, role);
    }
    artist() {
      return this.scope.artist();
    }
    album() {
      return this.scope.album();
    }
    /** A setup request that must succeed (throws a setup error otherwise). */
    expect(who, method, path, opts, statuses) {
      return this.scope.expect(who, method, path, opts, statuses);
    }

    // ---- acting -----------------------------------------------------------------------------------
    /**
     * Sends a request as `who` ('anon', 'owner', 'fresh'…) and makes it the current response:
     *   await t.send('owner', 'GET', '/me/playlists', { query: { role: 'owner' } })
     * opts: { query, json, raw, headers, token }. Its contract is checked like the main request's.
     */
    async send(who, method, path, opts) {
      const o = Object.assign({}, opts || {});
      const token = o.token;
      delete o.token;
      const res = token ? await RL.send(Object.assign({ method: method, path: path, token: token }, o)) : await this.scope.as(who, method, path, o);
      this.useResponse(res, who, method, path);
      return res;
    }

    useResponse(res, who, method, path) {
      this.step += 1;
      this.res = res;
      const violations = RL.contractViolations(res);
      this.ok('response follows the contract (§6)', violations.length === 0, violations.join('; ') + ' — ' + res);
      this.scope.track(who, method, path, res);
    }

    // ---- assertions ----------------------------------------------------------------------------
    /** Records `fn` as a check named `name`: it passes unless it throws. */
    check(name, fn) {
      const label = this.step > 1 ? '(' + this.step + ') ' + name : name;
      try {
        fn();
        this.checks.push({ name: label });
      } catch (e) {
        this.checks.push({ name: label, error: e instanceof Error ? e : new Error(String(e)) });
      }
      return this;
    }

    ok(name, condition, detail) {
      return this.check(name, function () {
        if (!condition) throw new Error(detail || name);
      });
    }

    body() {
      return this.res ? this.res.json : undefined;
    }

    val(path) {
      return RL.get(this.body(), path);
    }

    /** The API answers `status` (and, when given, the error code `code`). */
    answers(status, code) {
      const res = this.res;
      this.check('answers ' + status + (code ? ' ' + code : ''), function () {
        if (res.status !== status || (code && res.errorCode !== code)) {
          throw new Error('expected ' + status + (code ? ' ' + code : '') + ' but got ' + res.status + (res.errorCode ? ' ' + res.errorCode : '') + ': ' + res);
        }
      });
      return this;
    }

    answersOneOf(statuses) {
      const res = this.res;
      return this.ok('answers one of ' + statuses.join(', '), statuses.indexOf(res.status) >= 0, 'got ' + res);
    }

    /** The error's details name the field (I3 / E2); `track_ids` also matches `track_ids[0]`. */
    field(name) {
      const fields = (this.val('error.details') || []).map((d) => d.field);
      const named = fields.some((f) => f === name || String(f).indexOf(name + '[') === 0 || String(f).indexOf(name + '.') === 0);
      return this.ok('the error names the field ' + name, named, 'details fields: ' + RL.show(fields) + ' — ' + this.res);
    }

    fields(names) {
      names.forEach((n) => this.field(n));
      return this;
    }

    schema(name) {
      const errors = RL.schemaErrors(name, this.body());
      return this.ok('the body matches the ' + name + ' schema', errors.length === 0, errors.slice(0, 15).join('\n'));
    }

    has(path) {
      return this.ok('the body has ' + path, RL.has(this.body(), path), 'no ' + path + ' in ' + RL.show(this.body()));
    }

    hasNo(path) {
      return this.ok('the body has no ' + path, !RL.has(this.body(), path), path + ' = ' + RL.show(this.val(path)));
    }

    is(path, expected) {
      const actual = this.val(path);
      return this.ok(path + ' is ' + RL.show(expected, 80), RL.eq(actual, expected), path + ' is ' + RL.show(actual));
    }

    isNot(path, other) {
      const actual = this.val(path);
      return this.ok(path + ' is not ' + RL.show(other, 80), !RL.eq(actual, other), path + ' is ' + RL.show(actual));
    }

    atMost(path, limit) {
      const actual = this.val(path);
      return this.ok(path + ' ≤ ' + limit, typeof actual === 'number' && actual <= limit, path + ' is ' + RL.show(actual));
    }

    atLeast(path, limit) {
      const actual = this.val(path);
      return this.ok(path + ' ≥ ' + limit, typeof actual === 'number' && actual >= limit, path + ' is ' + RL.show(actual));
    }

    matches(path, pattern) {
      const actual = this.val(path);
      const re = pattern instanceof RegExp ? pattern : new RegExp(pattern);
      return this.ok(path + ' matches ' + re, typeof actual === 'string' && re.test(actual), path + ' is ' + RL.show(actual));
    }

    isUuid(path) {
      return this.matches(path, RL.PATTERNS.uuid);
    }

    textContains(path, part) {
      const actual = this.val(path);
      return this.ok(path + ' contains ' + RL.show(part), typeof actual === 'string' && actual.indexOf(part) >= 0, path + ' is ' + RL.show(actual));
    }

    list(path) {
      const v = this.val(path);
      return Array.isArray(v) ? v : [];
    }

    /** The list at `path` (e.g. items[*].playlist_id) contains `value`. */
    includes(path, value) {
      const list = this.list(path);
      return this.ok(path + ' contains ' + RL.show(value, 80), list.some((x) => RL.eq(x, value)), path + ' is ' + RL.show(list));
    }

    excludes(path, value) {
      const list = this.list(path);
      return this.ok(path + ' does not contain ' + RL.show(value, 80), !list.some((x) => RL.eq(x, value)), path + ' is ' + RL.show(list));
    }

    includesAll(path, values) {
      values.forEach((v) => this.includes(path, v));
      return this;
    }

    listIs(path, values) {
      const list = this.list(path);
      return this.ok(path + ' is ' + RL.show(values, 120), RL.eq(list, values), path + ' is ' + RL.show(list));
    }

    count(path, n) {
      const v = this.val(path);
      return this.ok(path + ' has ' + n + ' items', Array.isArray(v) && v.length === n, path + ' has ' + (Array.isArray(v) ? v.length : 'no') + ' items: ' + RL.show(v));
    }

    countAtMost(path, n) {
      const v = this.val(path);
      return this.ok(path + ' has at most ' + n + ' items', Array.isArray(v) && v.length <= n, path + ' has ' + (Array.isArray(v) ? v.length : 'no') + ' items');
    }

    notEmpty(path) {
      const v = this.val(path);
      return this.ok(path + ' is not empty', Array.isArray(v) && v.length > 0, path + ' is ' + RL.show(v));
    }

    distinct(path) {
      const list = this.list(path).map((x) => JSON.stringify(x));
      return this.ok(path + ' holds distinct values', new Set(list).size === list.length, path + ' has duplicates: ' + RL.show(list));
    }

    /** `first` comes before `second` in the list at `path` (relative order on shared data). */
    before(path, first, second) {
      const list = this.list(path);
      const i = list.findIndex((x) => RL.eq(x, first));
      const j = list.findIndex((x) => RL.eq(x, second));
      return this.ok(path + ': ' + RL.show(first) + ' before ' + RL.show(second), i >= 0 && j >= 0 && i < j, path + ' is ' + RL.show(list));
    }

    /** Every item of the list at `path` (default `items`) has `key` equal to `value`. */
    every(path, key, value) {
      const list = this.list(path);
      const bad = list.filter((item) => !RL.eq(RL.get(item, key), value));
      return this.ok('every item of ' + path + ' has ' + key + ' = ' + RL.show(value), bad.length === 0, 'not: ' + RL.show(bad.map((b) => RL.get(b, key))));
    }

    everyHas(path, keys) {
      const list = this.list(path);
      const bad = [];
      list.forEach((item, i) => keys.forEach((k) => (RL.has(item, k) ? null : bad.push('[' + i + '].' + k))));
      return this.ok('every item of ' + path + ' has ' + keys.join(', '), bad.length === 0, 'missing ' + bad.slice(0, 10).join(', '));
    }

    /** The first item of the list at `path` whose `key` equals `value` (undefined if none). */
    where(path, key, value) {
      return this.list(path).find((item) => RL.eq(RL.get(item, key), value));
    }

    /** The item of `path` with `key` = `value` has `field` = `expected`. */
    itemIs(path, key, value, field, expected) {
      const item = this.where(path, key, value);
      const actual = item === undefined ? undefined : RL.get(item, field);
      return this.ok(
        path + ' item with ' + key + ' ' + RL.show(value) + ' has ' + field + ' = ' + RL.show(expected),
        item !== undefined && RL.eq(actual, expected),
        item === undefined ? 'no such item in ' + RL.show(this.list(path).map((x) => RL.get(x, key))) : field + ' is ' + RL.show(actual)
      );
    }

    /** The values at `path` are in `order` (ascending/descending). opts: { collate, nullsLast }. */
    ordered(path, order, opts) {
      const o = opts || {};
      const values = this.list(path);
      const key = (v) => (o.collate ? RL.collate(v) : v);
      let fine = true;
      for (let i = 1; i < values.length; i++) {
        const a = values[i - 1];
        const b = values[i];
        if (o.nullsLast && (a === null || b === null)) {
          if (a === null && b !== null) fine = false;
          continue;
        }
        const cmp = key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0;
        if ((order === 'ascending' && cmp > 0) || (order === 'descending' && cmp < 0)) fine = false;
      }
      return this.ok(path + ' in ' + order + ' order', fine, path + ' is ' + RL.show(values, 500));
    }

    /** A paged list (§6): echoes limit and offset, total ≥ items, items ≤ limit. */
    page(limit, offset) {
      const b = this.body() || {};
      return this.ok(
        'the page echoes limit ' + limit + ' and offset ' + offset,
        Array.isArray(b.items) && b.limit === limit && b.offset === offset && b.total >= b.items.length && b.items.length <= b.limit,
        'limit ' + b.limit + ', offset ' + b.offset + ', total ' + b.total + ', items ' + (b.items || []).length
      );
    }

    emptyPage() {
      const b = this.body() || {};
      return this.ok('the page is empty', Array.isArray(b.items) && b.items.length === 0 && (b.total === undefined || b.total === 0), 'items ' + RL.show(b.items) + ', total ' + b.total);
    }

    header(name, expected) {
      const actual = this.res.header(name);
      if (expected instanceof RegExp) {
        return this.ok('header ' + name + ' matches ' + expected, actual !== null && expected.test(actual), name + ': ' + actual);
      }
      return this.ok('header ' + name + ': ' + expected, actual === expected, name + ': ' + actual);
    }

    headerContains(name, part) {
      const actual = this.res.header(name);
      return this.ok('header ' + name + ' contains ' + part, actual !== null && actual.indexOf(part) >= 0, name + ': ' + actual);
    }

    noHeader(name) {
      const actual = this.res.header(name);
      return this.ok('no header ' + name, actual === null, name + ': ' + actual);
    }

    location(suffix) {
      const actual = this.res.header('Location');
      return this.ok('Location ends with ' + suffix, actual !== null && actual.slice(-suffix.length) === suffix, 'Location: ' + actual);
    }

    etagDiffers(etag) {
      const actual = this.res.header('ETag');
      return this.ok('the ETag differs from ' + etag, actual !== null && RL.PATTERNS.etag.test(actual) && actual !== etag, 'ETag: ' + actual);
    }

    /** The playlist holds exactly `tracks`, in order, at positions 1..n (PLT-12). */
    async holds(id, tracks, who) {
      const entries = await this.scope.entries(id, who);
      const ids = entries.map((e) => e.track_id === undefined ? RL.get(e, 'track.track_id') : e.track_id);
      const positions = entries.map((e) => e.position);
      const contiguous = positions.every((p, i) => p === i + 1);
      return this.ok(
        'playlist ' + id + ' holds ' + RL.show(tracks),
        RL.eq(ids, tracks) && contiguous,
        'entries ' + RL.show(ids) + ' at positions ' + RL.show(positions)
      );
    }

    /** The value at `path` is a JWT for `username` (H4: claims, 15-minute lifetime). */
    jwtFor(path, username) {
      const token = this.val(path);
      return this.check('the access token is an HS256 JWT for ' + username, function () {
        const jwt = RL.decodeJwt(token);
        const p = jwt.payload;
        const missing = ['sub', 'iss', 'aud', 'iat', 'nbf', 'exp', 'jti'].filter((k) => p[k] === undefined);
        if (jwt.header.alg !== 'HS256') throw new Error('alg is ' + jwt.header.alg);
        if (missing.length) throw new Error('claims missing: ' + missing.join(', '));
        if (p.exp - p.iat !== 900) throw new Error('exp − iat is ' + (p.exp - p.iat));
        if (p.preferred_username !== username) throw new Error('preferred_username is ' + p.preferred_username);
      });
    }

    // ---- reporting ----------------------------------------------------------------------------
    failures() {
      return this.checks.filter((c) => c.error);
    }

    /**
     * Reports the checks as pm.tests. A known API difference (meta.known = 'F-nn') is a strict
     * expected failure: in xfail mode a failing case is reported as one skipped test, and a case
     * that passes again fails (remove the tag); in fail mode it reports like any other case.
     */
    emit() {
      const known = this.meta.known;
      if (!this.checks.length) this.ok('the case made at least one check', false, 'no assertions ran');
      if (known && RL.knownIssuesMode() === 'xfail') {
        const failed = this.failures();
        if (failed.length) {
          const why = failed[0].name + ': ' + failed[0].error.message;
          pm.test.skip('Known API difference ' + known + ' (docs/FINDINGS.md): ' + why.slice(0, 400), function () {});
        } else {
          pm.test(known + " doesn't reproduce any more: remove the known-issue tag and its row in docs/FINDINGS.md", function () {
            throw new Error(known + ' passes now');
          });
        }
        return;
      }
      this.checks.forEach(function (c) {
        pm.test(c.name, function () {
          if (c.error) throw c.error;
        });
      });
    }

    // ---- state between the pre-request and test scripts ------------------------------------------
    save() {
      pm.variables.set(SCOPE_KEY, JSON.stringify({ scope: this.scope.toState(), locals: this.locals }));
      pm.variables.set(LOCALS_KEY, JSON.stringify(this.locals.concat([SCOPE_KEY, 'token'])));
    }

    static restore(meta, data) {
      const text = pm.variables.get(SCOPE_KEY);
      return new Case(meta, data, text ? JSON.parse(text) : {});
    }

    /** Unsets the previous case's local variables (Newman keeps them from one request to the next). */
    static resetLocals() {
      const text = pm.variables.get(LOCALS_KEY);
      if (!text) return;
      try {
        JSON.parse(text).forEach((k) => pm.variables.unset(k));
      } catch (e) {
        /* nothing to reset */
      }
      pm.variables.unset(LOCALS_KEY);
    }
  }
  RL.Case = Case;
})(RL);
