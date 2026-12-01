// Runlist test runtime: the test scope. What one test creates (fresh users, pl_fresh playlists,
// sign-up accounts, follows of run users) and the stack of undo operations that deletes it again
// right after the test, newest first, passed or failed.
//
// A Postman request runs its pre-request and test scripts separately, so the scope is plain data
// (users' state, cleanup operations as descriptors, variables) stored in a local variable between
// the two.

(function (RL) {
  'use strict';

  class Scope {
    constructor(data, state) {
      const s = state || {};
      this.data = data; // RunData
      this.users = {};
      Object.keys(s.users || {}).forEach((k) => {
        this.users[k] = new RL.User(s.users[k]);
      });
      this.owners = s.owners || {}; // playlist id -> alias of its owner
      this.cleanup = s.cleanup || []; // [{ op, ... }]
      this.vars = s.vars || {};
    }

    toState() {
      const users = {};
      Object.keys(this.users).forEach((k) => {
        users[k] = this.users[k].toState();
      });
      return { users: users, owners: this.owners, cleanup: this.cleanup, vars: this.vars };
    }

    // ---- who ----------------------------------------------------------------------------------
    /** A user by alias: this test's (fresh, fresh2…), then the run's (owner…), then admin. */
    async user(who) {
      if (who && typeof who === 'object' && who.username) return who;
      if (this.users[who]) return this.users[who];
      if (who === 'admin') {
        const admin = await this.data.admin();
        if (!admin) throw new RL.SetupError('admin credentials are not set (admin_username / admin_password)');
        return admin;
      }
      return this.data.user(who);
    }

    /** The username of an alias (sync: only for users already known). */
    name(who) {
      if (who && typeof who === 'object' && who.username) return who.username;
      if (this.users[who]) return this.users[who].username;
      if (this.data.users[who]) return this.data.users[who].username;
      throw new Error('Unknown user ' + who);
    }

    defer(op) {
      this.cleanup.push(op);
    }

    /** Alias of a playlist's owner: this test's playlists, else the run's fixtures (the owner's). */
    ownerOf(id) {
      if (this.owners[id]) return this.owners[id];
      const pls = this.data.playlists || {};
      const fixture = Object.keys(pls).some((k) => String(pls[k].id) === String(id));
      return fixture ? 'owner' : null;
    }

    unique(kind) {
      return 't' + this.data.run + '.' + kind + this.data.next();
    }

    // ---- requests as a user (services: each one expects success) --------------------------
    async as(who, method, path, opts) {
      const o = Object.assign({ method: method, path: path }, opts || {});
      if (who && who !== 'anon') o.token = await (await this.user(who)).token();
      return RL.send(o);
    }

    async expect(who, method, path, opts, statuses, what) {
      const res = await this.as(who, method, path, opts);
      return RL.expectStatus(res, statuses, what || method + ' ' + path + ' as ' + (typeof who === 'string' ? who : who.username));
    }

    // ---- users ----------------------------------------------------------------------------
    /** A new user t{run}.f<n>, signed up and logged in, known as `alias`; deleted after the test. */
    async freshUser(alias, fields) {
      const name = alias || 'fresh';
      const user = await RL.User.signUp(this.unique('f'), this.data.password, fields);
      this.users[name] = user;
      this.defer({ op: 'deleteUser', alias: name });
      return user;
    }

    /** A username nobody has, for a sign-up the test sends itself; deleted after if created. */
    account() {
      const username = this.unique('s');
      const account = { username: username, password: this.data.password, email: username + '@example.com' };
      this.defer({ op: 'deleteAccount', username: username, passwords: [account.password] });
      return account;
    }

    /** Also try `password` when deleting a sign-up account (the test changed it). */
    alsoPassword(username, password) {
      this.cleanup.forEach((op) => {
        if (op.op === 'deleteAccount' && op.username === username) op.passwords.push(password);
      });
      Object.keys(this.users).forEach((k) => {
        if (this.users[k].username === username) this.users[k].password = password;
      });
    }

    // ---- playlists ------------------------------------------------------------------------
    /** A private playlist of `who` (t1, t2, t3 unless `tracks`); deleted after the test. */
    async playlist(who, opts) {
      const o = opts || {};
      const owner = await this.user(who);
      const tracks = o.tracks === undefined ? this.data.catalog.t123 : o.tracks;
      const name = o.name || 'Fresh ' + this.data.run + ' ' + this.data.next();
      const res = await this.expect(owner, 'POST', '/playlists', { json: { name: name, track_ids: tracks } }, 201, 'create playlist ' + name);
      const pl = { id: res.json.playlist_id, name: name, share_token: res.json.share_token, owner: owner.username };
      this.owners[pl.id] = typeof who === 'string' ? who : owner.username;
      this.defer({ op: 'deletePlaylist', id: pl.id, owner: this.owners[pl.id] });
      return pl;
    }

    /** pl_fresh of §9.5: the owner's, editor as editor and viewer as viewer. */
    async sharedPlaylist(opts) {
      const pl = await this.playlist('owner', opts);
      await this.collaborator('owner', pl.id, 'editor', 'editor');
      await this.collaborator('owner', pl.id, 'viewer', 'viewer');
      return pl;
    }

    /** A playlist of `who` that `who` favorited, which makes it public (G-01). */
    async publicPlaylist(who, opts) {
      const pl = await this.playlist(who, opts);
      await this.favorite(who, pl.id);
      return pl;
    }

    /** The playlist's current ETag, read by its owner (versions are opaque: never computed). */
    async etag(id, who) {
      const reader = who || this.ownerOf(id) || 'owner';
      const res = await this.expect(reader, 'GET', '/playlists/' + id, {}, 200, 'read the ETag of playlist ' + id);
      return res.header('ETag');
    }

    async entries(id, who) {
      const reader = who || this.ownerOf(id) || 'owner';
      const res = await this.expect(reader, 'GET', '/playlists/' + id + '/tracks', { query: { limit: 100 } }, 200, 'read the entries of ' + id);
      return res.json.items;
    }

    async addTracks(who, id, tracks, position) {
      const body = { track_ids: tracks };
      if (position !== undefined) body.position = position;
      const etag = await this.etag(id);
      return (await this.expect(who, 'POST', '/playlists/' + id + '/tracks', { json: body, headers: { 'If-Match': etag } }, 201)).json;
    }

    async collaborator(who, id, user, role) {
      return (await this.expect(who, 'PUT', '/playlists/' + id + '/collaborators/' + this.name(user), { json: { role: role } }, [200, 201])).json;
    }

    async fill(who, count) {
      for (let i = 1; i <= count; i++) {
        await this.expect(who, 'POST', '/playlists', { json: { name: 'Filler ' + this.data.run + ' ' + i } }, 201);
      }
    }

    // ---- library and follows ------------------------------------------------------------------
    async like(who, tracks) {
      for (const t of [].concat(tracks)) await this.expect(who, 'PUT', '/me/tracks/' + t, {}, 204);
      if (this.data.users[who]) {
        [].concat(tracks).forEach((t) => this.defer({ op: 'send', who: who, method: 'DELETE', path: '/me/tracks/' + t }));
      }
    }

    async saveAlbum(who, album) {
      await this.expect(who, 'PUT', '/me/albums/' + album, {}, 204);
      if (this.data.users[who]) this.defer({ op: 'send', who: who, method: 'DELETE', path: '/me/albums/' + album });
    }

    async favorite(who, id) {
      const json = (await this.expect(who, 'PUT', '/me/following/playlists/' + id, {}, 200)).json;
      if (this.data.users[who] && who !== this.ownerOf(id)) {
        this.defer({ op: 'send', who: who, method: 'DELETE', path: '/me/following/playlists/' + id });
      }
      return json;
    }

    async unfavorite(who, id) {
      return (await this.expect(who, 'DELETE', '/me/following/playlists/' + id, {}, 200)).json;
    }

    async followUser(who, user) {
      await this.expect(who, 'PUT', '/me/following/users/' + this.name(user), {}, 204);
      if (this.data.users[who]) this.defer({ op: 'send', who: who, method: 'DELETE', path: '/me/following/users/' + this.name(user) });
    }

    /** A run user's follow would outlive the test: it's undone after it (fresh users take theirs with them). */
    async followArtist(who, slug) {
      await this.expect(who, 'PUT', '/me/following/artists/' + slug, {}, 204);
      if (this.data.users[who]) this.defer({ op: 'send', who: who, method: 'DELETE', path: '/me/following/artists/' + slug });
    }

    /** A fresh user with 5 favorites (own playlists, now public) and a 6th, private playlist. */
    async atFavoriteLimit(alias) {
      const name = alias || 'fresh';
      await this.freshUser(name);
      const favorites = [];
      for (let i = 1; i <= RL.FAVORITE_LIMIT; i++) {
        const pl = await this.playlist(name, { tracks: [], name: 'Fav ' + i });
        await this.favorite(name, pl.id);
        favorites.push(pl.id);
      }
      const spare = await this.playlist(name, { tracks: [], name: 'Spare' });
      return { favorites: favorites, spare: spare.id };
    }

    /** A fresh user who owns playlists named `names` and favorited them in that order. */
    async favoritedInOrder(names, alias) {
      const name = alias || 'fresh';
      await this.freshUser(name);
      const ids = [];
      for (const n of names) {
        const pl = await this.playlist(name, { tracks: [], name: n });
        await this.favorite(name, pl.id);
        ids.push(pl.id);
      }
      return ids;
    }

    // ---- catalog administration (admin; rows can't be deleted, they stay until a stack reset) --
    async promote(who, role) {
      return (await this.expect('admin', 'PUT', '/admin/users/' + this.name(who) + '/role', { json: { role: role } }, 200)).json;
    }

    async artist() {
      const body = { name: 'Test Artist ' + this.data.run + ' ' + this.data.next(), artist_type: 'group', country_code: 'MX' };
      const json = (await this.expect('admin', 'POST', '/admin/artists', { json: body }, 201)).json;
      return { id: json.artist_id, name: json.name, slug: json.slug };
    }

    async album() {
      const artist = await this.artist();
      const body = {
        title: 'Test Album ' + this.data.run + ' ' + artist.id,
        artist_id: artist.id,
        album_type: 'studio',
        release_date: '2003-11-17',
        artists: [{ artist_id: artist.id, role: 'main' }],
        genres: [{ genre_id: this.data.catalog.genre_id, is_primary: true }],
      };
      const json = (await this.expect('admin', 'POST', '/admin/albums', { json: body }, 201)).json;
      return { id: json.album_id, title: json.title, artist: artist };
    }

    // ---- what a request under test created (the resource tracker) -----------------------------
    /** Registers the deletion of whatever a POST under test created, even when the API shouldn't have. */
    track(who, method, path, res) {
      if (String(method).toUpperCase() !== 'POST' || res.status !== 201 || !res.json) return;
      const clean = String(path).split('?')[0].replace(/\/+$/, '');
      if (/\/playlists(\/\d+\/copy)?$/.test(clean) && res.json.playlist_id && who && who !== 'anon') {
        const owner = typeof who === 'string' ? who : who.username;
        this.owners[res.json.playlist_id] = owner;
        this.defer({ op: 'deletePlaylist', id: res.json.playlist_id, owner: owner });
      }
    }

    // ---- cleanup ----------------------------------------------------------------------------------
    /** Runs the undo stack, newest first. Best effort: returns what couldn't be undone, never throws. */
    async close() {
      const failed = [];
      while (this.cleanup.length) {
        const op = this.cleanup.pop();
        try {
          const ok = await this.undo(op);
          if (ok === false) failed.push(RL.show(op));
        } catch (e) {
          failed.push(RL.show(op) + ': ' + e.message);
        }
      }
      return failed;
    }

    async undo(op) {
      switch (op.op) {
        case 'deleteUser': {
          const user = this.users[op.alias];
          return !user || (await user.remove());
        }
        case 'deletePlaylist': {
          const owner = this.users[op.owner] || this.data.users[op.owner] || this.findUser(op.owner);
          if (!owner || owner.deleted) return true; // went with the account (cascade)
          const res = await RL.send({ method: 'DELETE', path: '/playlists/' + op.id, token: await owner.token() });
          return [204, 404, 401].indexOf(res.status) >= 0;
        }
        case 'deleteAccount':
          return deleteByCredentials(op.username, op.passwords);
        case 'send': {
          const user = this.users[op.who] || this.data.users[op.who];
          if (!user || user.deleted) return true;
          await RL.send({ method: op.method, path: op.path, token: await user.token(), json: op.json });
          return true;
        }
        default:
          throw new Error('unknown cleanup operation ' + op.op);
      }
    }

    findUser(username) {
      const all = Object.assign({}, this.data.users, this.users);
      return Object.keys(all)
        .map((k) => all[k])
        .find((u) => u.username === username);
    }
  }
  RL.Scope = Scope;

  /** Logs in with the first password that works and deletes the account (if it exists). */
  async function deleteByCredentials(username, passwords) {
    for (const password of passwords) {
      const login = await RL.send({ method: 'POST', path: '/auth/login', json: { username: username, password: password } });
      if (login.status === 200) {
        const res = await RL.send({ method: 'DELETE', path: '/me', token: login.json.access_token });
        return res.status === 204;
      }
    }
    return true; // never created, or already gone
  }
  RL.deleteByCredentials = deleteByCredentials;
})(RL);
