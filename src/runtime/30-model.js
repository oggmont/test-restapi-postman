// Runlist test runtime: the test data (API-Test-Design.md §4): users, the catalog, the run data.

(function (RL) {
  'use strict';

  // ---- users ------------------------------------------------------------------------------------
  /**
   * A user the suite signed up (or the configured admin), logged in. `token()` logs in again
   * before the 15-minute expiry (§3 rule 8). State is plain data so it can be stored between
   * scripts: run users in collection variables, a test's fresh users in local variables.
   */
  class User {
    constructor(state) {
      this.username = state.username;
      this.password = state.password;
      this.user_id = state.user_id;
      this.tokens = state.tokens || {};
      this.at = state.at || 0;
      this.deleted = !!state.deleted;
    }

    static async signUp(username, password, fields) {
      const f = fields || {};
      const body = Object.assign(
        { username: username, display_name: username, email: username + '@example.com', password: password },
        f
      );
      const res = await RL.send({ method: 'POST', path: '/users', json: body });
      RL.expectStatus(res, 201, 'sign up ' + username);
      return User.login(username, password);
    }

    static async login(username, password) {
      const tokens = await User.tokensFor(username, password);
      const me = await RL.send({ method: 'GET', path: '/me', token: tokens.access_token });
      RL.expectStatus(me, 200, 'GET /me as ' + username);
      return new User({ username: username, password: password, user_id: me.json.user_id, tokens: tokens, at: Date.now() });
    }

    static async tokensFor(username, password) {
      const res = await RL.send({ method: 'POST', path: '/auth/login', json: { username: username, password: password } });
      RL.expectStatus(res, 200, 'log in ' + username);
      return res.json;
    }

    async token() {
      if (Date.now() - this.at > RL.TOKEN_MAX_AGE_MS) await this.relogin();
      return this.tokens.access_token;
    }

    get refresh() {
      return this.tokens.refresh_token;
    }

    get email() {
      return this.username + '@example.com';
    }

    async relogin() {
      this.tokens = await User.tokensFor(this.username, this.password);
      this.at = Date.now();
      return this;
    }

    /** Another, independent session (its token pair); this one is left as it is. */
    async newSession() {
      return User.tokensFor(this.username, this.password);
    }

    /** A valid access token with its last 4 characters changed: a bad signature (U3). */
    async tampered() {
      const token = await this.token();
      const tail = token
        .slice(-4)
        .split('')
        .map(function (c) {
          return c === 'A' ? 'B' : 'A';
        })
        .join('');
      return token.slice(0, -4) + tail;
    }

    /** DELETE /me (cascades to playlists, collaborations, library, follows). True when gone. */
    async remove() {
      if (this.deleted) return true;
      const res = await RL.send({ method: 'DELETE', path: '/me', token: await this.token().catch(() => this.tokens.access_token) });
      this.deleted = res.status === 204 || res.status === 401;
      return this.deleted;
    }

    toState() {
      return { username: this.username, password: this.password, user_id: this.user_id, tokens: this.tokens, at: this.at, deleted: this.deleted };
    }

    toString() {
      return this.username;
    }
  }
  RL.User = User;

  // ---- the catalog (§4.4): resolved by stable keys, since IDs change with the seed ------------
  async function getJson(path, query) {
    const res = await RL.send({ method: 'GET', path: path, query: query });
    RL.expectStatus(res, 200, 'GET ' + path);
    return res.json;
  }

  function findGenre(nodes, name) {
    for (const node of nodes || []) {
      if (node.name === name) return node.genre_id;
      const found = findGenre(node.children, name);
      if (found) return found;
    }
    return 0;
  }

  RL.resolveCatalog = async function () {
    const band = 'the-beatles';
    const albumSlug = 'abbey-road';
    const album = await getJson('/artists/' + band + '/albums/' + albumSlug);
    const tracks = (await getJson('/albums/' + album.album_id + '/tracks')).items;
    const members = (await getJson('/artists/' + band + '/members')).items;
    const george = members.find(function (m) {
      return m.name === 'George Harrison';
    });
    if (!george) throw new RL.SetupError("George Harrison isn't a member of " + band + ': the seed changed');
    const many = [];
    for (let i = 0; i < 5 && many.length < 21; i++) {
      (await getJson('/tracks/random', { limit: 25 })).items.forEach(function (t) {
        if (many.indexOf(t.track_id) < 0) many.push(t.track_id);
      });
    }
    const genres = await getJson('/genres');
    const rock = findGenre(genres, 'Rock');
    return {
      band: band,
      band2: 'pink-floyd',
      solo: 'jose-jose',
      album_slug: albumSlug,
      album_id: album.album_id,
      label_slug: album.label.slug,
      t1: tracks[0].track_id,
      t2: tracks[1].track_id,
      t3: tracks[2].track_id,
      t4: tracks[3].track_id,
      t5: tracks[4].track_id,
      t123: [tracks[0].track_id, tracks[1].track_id, tracks[2].track_id],
      song_id: tracks[1].song_id,
      person_id: george.person_id,
      genre_id: rock,
      other_genre_id: genres.find(function (g) {
        return g.genre_id !== rock;
      }).genre_id,
      t_many: many.slice(0, 21),
    };
  };

  // ---- the run data (§4.2–4.5) ----------------------------------------------------------------
  const STORE_KEY = 'rl.run';
  const RUN_ROLES = ['owner', 'editor', 'viewer', 'stranger'];

  /**
   * The run's shared, read-only fixtures: four users, three playlists, the catalog. Stored as JSON
   * in a collection variable, and flattened into plain variables ({{owner}}, {{pl_public}},
   * {{t1}}…) for request URLs and bodies. Created by the Setup folder, or lazily by the first case
   * that needs it (so a single request runs on its own in the Postman app).
   */
  class RunData {
    constructor(state) {
      this.state = state;
      this.users = {};
      Object.keys(state.users || {}).forEach((k) => {
        this.users[k] = new User(state.users[k]);
      });
    }

    get run() {
      return this.state.run;
    }

    get password() {
      return this.state.password;
    }

    get catalog() {
      return this.state.catalog;
    }

    get playlists() {
      return this.state.playlists;
    }

    static load() {
      const text = pm.collectionVariables.get(STORE_KEY);
      if (!text) return null;
      try {
        const state = JSON.parse(text);
        if (state.version !== RL.STATE_VERSION || state.base_url !== RL.baseUrl() || !state.ready) return null;
        return new RunData(state);
      } catch (e) {
        return null;
      }
    }

    /** The current run data: loaded, checked (its users still exist), or created. */
    static async ensure() {
      const data = RunData.load();
      if (data) {
        try {
          await data.user('owner').token(); // logs in again when old: fails if the users are gone
          return data;
        } catch (e) {
          console.warn('Stored run data is stale (' + e.message + '): creating new run data.');
        }
      }
      return RunData.create();
    }

    /** §4.5: sign up the users, resolve the catalog, create the playlists and their relations. */
    static async create() {
      const run = RL.setting('run_id', null) || RL.hex(6);
      const data = new RunData({
        version: RL.STATE_VERSION,
        base_url: RL.baseUrl(),
        run: run,
        password: 'Test-pass-' + run,
        counter: 0,
        users: {},
        playlists: {},
        ready: false,
      });
      data.save(); // remember the run (and its users) even if a step below fails
      const ping = await RL.send({ method: 'GET', path: '/reference/playlist-roles' });
      RL.expectStatus(ping, 200, 'the API is up');
      for (const role of RUN_ROLES) {
        data.users[role] = await User.signUp('t' + run + '.' + role, data.password);
        data.save();
      }
      data.state.catalog = await RL.resolveCatalog();
      const owner = data.users.owner;
      const names = { pl_private: 'Hidden', pl_public: 'Shown', pl_shared: 'Shared' };
      for (const key of Object.keys(names)) {
        const res = await RL.send({
          method: 'POST',
          path: '/playlists',
          token: await owner.token(),
          json: { name: names[key] + ' ' + run, track_ids: data.catalog.t123 },
        });
        RL.expectStatus(res, 201, 'create ' + key);
        data.state.playlists[key] = { id: res.json.playlist_id, name: res.json.name, share_token: res.json.share_token };
      }
      const pls = data.state.playlists;
      const ownerToken = await owner.token();
      RL.expectStatus(
        await RL.send({ method: 'PUT', path: '/me/following/playlists/' + pls.pl_public.id, token: ownerToken }),
        200,
        'owner favorites pl_public'
      );
      for (const role of ['editor', 'viewer']) {
        RL.expectStatus(
          await RL.send({
            method: 'PUT',
            path: '/playlists/' + pls.pl_shared.id + '/collaborators/' + data.users[role].username,
            token: ownerToken,
            json: { role: role },
          }),
          [200, 201],
          role + ' on pl_shared'
        );
      }
      // the editor follows the owner first, then the stranger (T-USR-04 expects that order)
      for (const role of ['editor', 'stranger']) {
        RL.expectStatus(
          await RL.send({ method: 'PUT', path: '/me/following/users/' + owner.username, token: await data.users[role].token() }),
          204,
          role + ' follows owner'
        );
      }
      data.state.ready = true;
      data.save();
      console.log('Run ' + run + ' created: users t' + run + '.{owner,editor,viewer,stranger}, 3 playlists, catalog resolved.');
      return data;
    }

    user(name) {
      const user = this.users[name];
      if (!user) throw new Error('No run user ' + name + ' (the run users are ' + Object.keys(this.users).join(', ') + ')');
      return user;
    }

    /** The seed's super user, from admin_username / admin_password; null when they aren't set. */
    async admin() {
      const username = RL.setting('admin_username', null);
      const password = RL.setting('admin_password', null);
      if (!username || !password) return null;
      if (!this.users.admin || this.users.admin.username !== username) {
        this.users.admin = await User.login(username, password);
      }
      return this.users.admin;
    }

    /** A unique number in this run (fresh user and playlist names). */
    next() {
      this.state.counter = (this.state.counter || 0) + 1;
      return this.state.counter;
    }

    get missing() {
      return 'missing-' + this.run;
    }

    /** Stores the state and the flat variables the requests use. */
    save() {
      const state = Object.assign({}, this.state, { users: {} });
      Object.keys(this.users).forEach((k) => {
        state.users[k] = this.users[k].toState();
      });
      pm.collectionVariables.set(STORE_KEY, JSON.stringify(state));
      const vars = {
        run: this.run,
        pw: this.password,
        missing: this.missing,
        missing_id: RL.MISSING_ID,
        stale: RL.STALE,
        bad_token: RL.BAD_TOKEN,
        nil_uuid: RL.NIL_UUID,
        origin: RL.baseUrl().replace(/^(https?:\/\/[^/]+).*$/, '$1'),
      };
      RUN_ROLES.forEach((r) => {
        if (this.users[r]) {
          vars[r] = this.users[r].username;
          vars[r + '_id'] = this.users[r].user_id;
        }
      });
      Object.keys(this.state.playlists || {}).forEach((k) => {
        vars[k] = this.state.playlists[k].id;
        vars[k + '_token'] = this.state.playlists[k].share_token;
      });
      const cat = this.state.catalog || {};
      Object.keys(cat).forEach((k) => {
        vars[k] = Array.isArray(cat[k]) ? JSON.stringify(cat[k]) : cat[k];
      });
      Object.keys(vars).forEach((k) => pm.collectionVariables.set(k, vars[k]));
    }

    /** Deletes every user of the run (their playlists, follows and library go with them). */
    async close() {
      const failed = [];
      for (const role of RUN_ROLES) {
        const user = this.users[role];
        if (!user) continue;
        try {
          if (!(await user.remove())) failed.push(user.username);
        } catch (e) {
          failed.push(user.username + ': ' + e.message);
        }
      }
      pm.collectionVariables.unset(STORE_KEY);
      return failed;
    }
  }
  RL.RunData = RunData;
})(RL);
