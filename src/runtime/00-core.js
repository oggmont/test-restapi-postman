// Runlist test runtime: core. Runs inside the Postman / Newman script sandbox.
//
// The build concatenates src/runtime/*.js, in file-name order, into a factory in the
// collection-level scripts (src/builder/loader.js › runtimeScript):
//   RL_FACTORY = function (pm, console, setTimeout, clearTimeout, require) { var RL; …; return RL; }
// Each request script starts with `const RL = RL_FACTORY(pm, …)`, so `pm` and the timers below are
// always those of the script that is running (the sandbox waits only for their async work).
// Request scripts then call RL.arrange(meta, fn) or RL.verify(meta, fn) (see 60-run.js).

RL = {};

(function (RL) {
  'use strict';

  // ---- constants (API-Test-Design.md §4.1) ------------------------------------------------------
  RL.MISSING_ID = 999999999;
  RL.STALE = '"999999"';
  RL.BAD_TOKEN = 'not-a-jwt';
  RL.NIL_UUID = '00000000-0000-0000-0000-000000000000';
  RL.PLAYLIST_LIMIT = 20;
  RL.FAVORITE_LIMIT = 5;
  // Access tokens live 15 minutes; users log in again after 12 (§3 rule 8).
  RL.TOKEN_MAX_AGE_MS = 12 * 60 * 1000;
  // Bumped when the stored run data changes shape: older data is recreated, never misread.
  RL.STATE_VERSION = 3;

  // ---- settings and the dev-only guard (§2) -----------------------------------------------------
  // The only hosts the suite ever talks to. host.docker.internal exists so that `act` (the GitHub
  // workflow run locally in a container) can reach the developer's own dev stack. Never add more.
  RL.DEV_HOSTS = ['localhost', '127.0.0.1', '::1', 'host.docker.internal'];

  RL.setting = function (name, fallback) {
    const value = pm.variables.get(name);
    return value === undefined || value === null || String(value).trim() === '' ? fallback : String(value).trim();
  };

  RL.baseUrl = function () {
    return RL.setting('base_url', 'http://localhost:8081/api/v1').replace(/\/+$/, '');
  };

  RL.hostOf = function (url) {
    const m = /^https?:\/\/(\[[^\]]+\]|[^/:?#]+)/i.exec(String(url || ''));
    return m ? m[1].replace(/^\[|\]$/g, '').toLowerCase() : null;
  };

  RL.isDev = function (url) {
    return RL.DEV_HOSTS.indexOf(RL.hostOf(url)) >= 0;
  };

  class NotDevError extends Error {}
  RL.NotDevError = NotDevError;

  RL.assertDev = function (url) {
    if (!RL.isDev(url)) {
      throw new NotDevError(
        'Refusing to run: ' + url + ' is not the local dev stack. Allowed hosts: ' + RL.DEV_HOSTS.join(', ') +
          '. The suite never runs against prod.'
      );
    }
  };

  /** Stops the whole run (and skips this request) unless base_url is the local dev stack. */
  RL.guard = function () {
    const base = RL.baseUrl();
    if (RL.isDev(base)) return true;
    pm.test('Refusing to run: base_url ' + base + ' is not the local dev stack (never prod)', function () {
      throw new NotDevError('base_url must point at localhost; see docs/RUNNING.md');
    });
    pm.execution.setNextRequest(null);
    pm.execution.skipRequest();
    return false;
  };

  /** xfail (default): known API differences are reported as skipped; fail: they fail. */
  RL.knownIssuesMode = function () {
    return RL.setting('known_issues', 'xfail').toLowerCase() === 'fail' ? 'fail' : 'xfail';
  };

  // ---- small utilities ----------------------------------------------------------------------------
  RL.sleep = function (ms) {
    return new Promise(function (resolve) {
      setTimeout(resolve, ms);
    });
  };

  RL.hex = function (n) {
    let out = '';
    for (let i = 0; i < n; i++) out += Math.floor(Math.random() * 16).toString(16);
    return out;
  };

  /** Short JSON for messages. */
  RL.show = function (value, limit) {
    let text;
    try {
      text = typeof value === 'string' ? JSON.stringify(value) : JSON.stringify(value);
    } catch (e) {
      text = String(value);
    }
    if (text === undefined) text = 'undefined';
    const max = limit || 300;
    return text.length > max ? text.slice(0, max) + '…' : text;
  };

  /**
   * Reads `path` from `obj`: `a.b`, `items[0].name`, `items[-1]`, `items[*].track_id` (maps the
   * rest of the path over a list). Returns undefined when a step is missing.
   */
  RL.get = function (obj, path) {
    if (path === undefined || path === null || path === '' || path === '$') return obj;
    const tokens = [];
    String(path)
      .replace(/^\$\.?/, '')
      .replace(/\[(\*|-?\d+)\]/g, '.[$1]')
      .split('.')
      .forEach(function (t) {
        if (t !== '') tokens.push(t);
      });
    const walk = function (node, i) {
      if (i >= tokens.length) return node;
      if (node === undefined || node === null) return undefined;
      const token = tokens[i];
      if (token === '[*]') {
        if (!Array.isArray(node)) return undefined;
        return node.map(function (item) {
          return walk(item, i + 1);
        });
      }
      const index = /^\[(-?\d+)\]$/.exec(token);
      if (index) {
        if (!Array.isArray(node)) return undefined;
        let n = parseInt(index[1], 10);
        if (n < 0) n = node.length + n;
        return walk(node[n], i + 1);
      }
      return walk(node[token], i + 1);
    };
    return walk(obj, 0);
  };

  RL.has = function (obj, path) {
    const parts = String(path).split('.');
    const last = parts.pop();
    const parent = parts.length ? RL.get(obj, parts.join('.')) : obj;
    return parent !== null && typeof parent === 'object' && Object.prototype.hasOwnProperty.call(parent, last);
  };

  /** Deep equality; scalars also match by their text (an ID read from a variable is a string). */
  RL.eq = function (a, b) {
    if (_.isEqual(a, b)) return true;
    const scalar = function (v) {
      return v === null || ['string', 'number', 'boolean'].indexOf(typeof v) >= 0;
    };
    if (scalar(a) && scalar(b) && a !== null && b !== null) return String(a) === String(b);
    if (Array.isArray(a) && Array.isArray(b) && a.length === b.length) {
      return a.every(function (x, i) {
        return RL.eq(x, b[i]);
      });
    }
    return false;
  };

  /** Accent- and case-insensitive sort key (the API's collation for names). */
  RL.collate = function (s) {
    return String(s === null || s === undefined ? '' : s)
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase();
  };

  /** Decodes a JWT's header and payload (no signature check). */
  RL.decodeJwt = function (token) {
    const parts = String(token).split('.');
    if (parts.length !== 3) throw new Error('not a JWT (three dot-separated parts): ' + RL.show(token, 40));
    const decode = function (part) {
      let b64 = part.replace(/-/g, '+').replace(/_/g, '/');
      while (b64.length % 4) b64 += '=';
      return JSON.parse(decodeURIComponent(escape(atob(b64))));
    };
    return { header: decode(parts[0]), payload: decode(parts[1]) };
  };

  // Matching the API's text formats (§6).
  RL.PATTERNS = {
    timestamp: /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/,
    duration: /^(\d+:)?\d{1,2}:\d{2}$/,
    etag: /^"\d+"$/,
    uuid: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    jwt: /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/,
  };
})(RL);
