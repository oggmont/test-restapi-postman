// Runlist test runtime: HTTP client, responses, and the contract every response follows.

(function (RL) {
  'use strict';

  /** One HTTP answer, from pm.sendRequest or from the request under test (pm.response). */
  class Response {
    constructor(method, url, code, headers, text) {
      this.method = method;
      this.url = url;
      this.status = code;
      this._headers = headers; // lower-cased name -> value
      this.text = text || '';
      this._json = undefined;
    }

    static fromPm(method, url, pmResponse) {
      const headers = {};
      pmResponse.headers.each(function (h) {
        if (!h.disabled) headers[String(h.key).toLowerCase()] = h.value;
      });
      let text = '';
      try {
        text = pmResponse.text();
      } catch (e) {
        text = '';
      }
      return new Response(method, url, pmResponse.code, headers, text);
    }

    header(name) {
      const value = this._headers[String(name).toLowerCase()];
      return value === undefined ? null : value;
    }

    get headers() {
      return Object.assign({}, this._headers);
    }

    /** The parsed body; null when there is none or it isn't JSON. */
    get json() {
      if (this._json === undefined) {
        try {
          this._json = this.text ? JSON.parse(this.text) : null;
        } catch (e) {
          this._json = null;
        }
      }
      return this._json;
    }

    get errorCode() {
      return RL.get(this.json, 'error.code');
    }

    /** Value at a path of the body (see RL.get). */
    val(path) {
      return RL.get(this.json, path);
    }

    toString() {
      const body = this.text.length > 400 ? this.text.slice(0, 400) + '…' : this.text;
      return this.method + ' ' + this.url.replace(RL.baseUrl(), '') + ' → ' + this.status + ' ' + body;
    }
  }
  RL.Response = Response;

  /** A precondition (setup) request failed: the test is broken, not the endpoint under test. */
  class SetupError extends Error {}
  RL.SetupError = SetupError;

  /** Throws SetupError unless the response has one of the statuses. */
  RL.expectStatus = function (res, statuses, what) {
    const list = Array.isArray(statuses) ? statuses : [statuses];
    if (list.indexOf(res.status) < 0) {
      throw new SetupError((what || 'setup request') + ' expected ' + list.join('/') + ' but got: ' + res);
    }
    return res;
  };

  function queryString(query) {
    if (!query) return '';
    const parts = [];
    Object.keys(query).forEach(function (k) {
      const v = query[k];
      if (v === undefined) return;
      (Array.isArray(v) ? [v.join(',')] : [v]).forEach(function (x) {
        parts.push(encodeURIComponent(k) + '=' + encodeURIComponent(x === null ? '' : String(x)));
      });
    });
    return parts.length ? parts.join('&') : '';
  }

  /**
   * Sends a request to the dev API and resolves with a Response (never rejects on HTTP status).
   *   { method, path, query, token, json, raw, headers }
   * `path` is relative to base_url; `json` is serialized, `raw` is sent as is (malformed bodies).
   * Refuses (throws NotDevError) any URL that isn't the local dev stack.
   */
  RL.send = function (opts) {
    const base = RL.baseUrl();
    let url = /^https?:/.test(opts.path) ? opts.path : base + opts.path;
    const qs = queryString(opts.query);
    if (qs) url += (url.indexOf('?') >= 0 ? '&' : '?') + qs;
    RL.assertDev(url);
    const method = (opts.method || 'GET').toUpperCase();
    const header = [];
    const given = opts.headers || {};
    const hasHeader = function (name) {
      return Object.keys(given).some(function (k) {
        return k.toLowerCase() === name.toLowerCase();
      });
    };
    if (opts.token && !hasHeader('Authorization')) header.push({ key: 'Authorization', value: 'Bearer ' + opts.token });
    const hasBody = opts.json !== undefined || opts.raw !== undefined;
    if (hasBody && !hasHeader('Content-Type')) header.push({ key: 'Content-Type', value: 'application/json' });
    Object.keys(given).forEach(function (k) {
      if (given[k] !== undefined && given[k] !== null) header.push({ key: k, value: String(given[k]) });
    });
    const request = { url: url, method: method, header: header };
    if (hasBody) {
      request.body = { mode: 'raw', raw: opts.raw !== undefined ? String(opts.raw) : JSON.stringify(opts.json) };
    }
    return new Promise(function (resolve, reject) {
      pm.sendRequest(request, function (err, res) {
        if (err) {
          reject(new SetupError(method + ' ' + url + ' failed: ' + (err.message || err)));
          return;
        }
        resolve(Response.fromPm(method, url, res));
      });
    });
  };

  // ---- the contract (API-Test-Design.md §6 and X-12) ------------------------------------------
  const SECRET_FIELDS = ['password', 'password_hash', 'auth_subject'];
  // 406: the client refused JSON, so the server can't send the envelope.
  const NO_ENVELOPE = [406];

  function walk(node, path, found) {
    if (Array.isArray(node)) {
      node.forEach(function (item, i) {
        walk(item, path + '[' + i + ']', found);
      });
    } else if (node !== null && typeof node === 'object') {
      Object.keys(node).forEach(function (name) {
        const value = node[name];
        const child = path + '.' + name;
        if (SECRET_FIELDS.indexOf(name) >= 0) found.push('secret field must never be sent: ' + child);
        if (/_at$/.test(name) && typeof value === 'string' && !RL.PATTERNS.timestamp.test(value)) {
          found.push('timestamp must be ISO 8601 UTC (GEN-05): ' + child + ' = ' + RL.show(value));
        }
        if (name === 'duration' && typeof value === 'string' && !RL.PATTERNS.duration.test(value)) {
          found.push('duration must be [h:]m:ss (GEN-07): ' + child + ' = ' + RL.show(value));
        }
        walk(value, child, found);
      });
    }
  }

  /**
   * Every rule of §6 the response breaks; empty when it follows them all:
   * JSON content type, no body on 204, the error envelope on 4xx/5xx, no secret fields,
   * timestamp and duration formats, a strong quoted integer ETag.
   */
  RL.contractViolations = function (res) {
    const found = [];
    const etag = res.header('ETag');
    if (etag !== null && !RL.PATTERNS.etag.test(etag)) found.push('ETag must match "<integer>" but was ' + etag);
    if (res.status === 204) {
      if (res.text) found.push('204 must have no body');
      return found;
    }
    if (NO_ENVELOPE.indexOf(res.status) >= 0) return found;
    if (!res.text) {
      if (res.status >= 400) found.push('an error must have the error envelope as its body, but it had no body');
      return found;
    }
    const contentType = res.header('Content-Type') || '';
    if (contentType.indexOf('application/json') !== 0) {
      found.push('Content-Type must be application/json but was ' + (contentType || '(none)'));
      return found;
    }
    if (res.json === null) {
      found.push('body is not valid JSON');
      return found;
    }
    if (res.status >= 400) {
      RL.schemaErrors('error', res.json).forEach(function (e) {
        found.push('error envelope: ' + e);
      });
    }
    walk(res.json, '$', found);
    return found;
  };
})(RL);
