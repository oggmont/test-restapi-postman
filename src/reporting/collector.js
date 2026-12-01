'use strict';
// Listens to a Newman run (its event emitter) and turns every request into one result:
// { id, name, area, endpoint, tags, status, message, assertions, request, response, … }.
//
// status: passed · failed (an assertion failed) · broken (setup or script error: the test, not the
// API) · known (a known API difference reproduced, docs/FINDINGS.md) · skipped (on purpose).

const KNOWN_PREFIX = 'Known API difference';

function statusOf(item) {
  const errors = item.assertions.filter((a) => a.error);
  if (item.scriptErrors.length || errors.some((a) => /setup failed|runtime error|Run setup failed/.test(a.name))) return 'broken';
  if (item.requestError) return 'broken';
  if (errors.length) return 'failed';
  if (item.assertions.length && item.assertions.every((a) => a.skipped)) {
    return item.assertions.some((a) => a.name.startsWith(KNOWN_PREFIX)) ? 'known' : 'skipped';
  }
  if (!item.assertions.length) return 'broken';
  return 'passed';
}

function messageOf(item) {
  const err = item.scriptErrors[0] || item.assertions.find((a) => a.error);
  if (err) return err.error ? `${err.name}: ${err.error.message}` : err.message;
  if (item.requestError) return item.requestError;
  const skipped = item.assertions.find((a) => a.skipped);
  return skipped ? skipped.name : '';
}

function headersOf(list) {
  const out = {};
  if (list && typeof list.each === 'function') list.each((h) => (out[h.key] = h.value));
  return out;
}

/**
 * Collects the results of one Newman run. `cases` maps an item name's case ID to its spec (for
 * tags and area); `onResult(result)` is called as each request finishes.
 */
class Collector {
  constructor({ shard, cases, onResult }) {
    this.shard = shard;
    this.cases = cases;
    this.onResult = onResult || (() => {});
    this.results = [];
    this.current = null;
  }

  attach(emitter) {
    emitter.on('beforeItem', (err, a) => this.begin(a.item));
    emitter.on('request', (err, a) => this.request(err, a));
    emitter.on('assertion', (err, a) => this.assertion(err, a));
    emitter.on('exception', (err, a) => this.exception(a));
    emitter.on('script', (err, a) => this.script(err, a));
    emitter.on('console', (err, a) => this.current && this.current.console.push(`${a.level}: ${a.messages.join(' ')}`));
    emitter.on('item', () => this.end());
    return this;
  }

  begin(item) {
    const caseId = (/^(T-[A-Z]+-\d+-[A-Z]\d+[a-z]?|X-\d+[a-z]?)\b/.exec(item.name) || [])[1] || null;
    const spec = caseId ? this.cases.get(caseId) : null;
    const parents = [];
    for (let p = item.parent(); p && p.parent; p = p.parent()) parents.unshift(p.name);
    this.current = {
      id: caseId,
      name: item.name,
      title: spec ? spec.title : item.name,
      area: spec ? spec.area : parents[0] || 'run',
      endpoint: parents[1] || parents[0] || '',
      tags: spec ? spec.allTags : ['run'],
      known: spec && spec.known ? spec.known : null,
      shard: this.shard,
      start: Date.now(),
      assertions: [],
      scriptErrors: [],
      console: [],
      request: null,
      response: null,
      requestError: null,
    };
  }

  request(err, a) {
    if (!this.current) return;
    // pm.sendRequest calls emit `request` too (with a cursor.httpRequestId of their own): keep the
    // item's own request, which is the one whose URL matches the item.
    const req = a.request;
    const entry = {
      method: req.method,
      url: req.url.toString(),
      headers: headersOf(req.headers),
      body: req.body && req.body.raw ? req.body.raw : '',
    };
    const res = a.response
      ? { code: a.response.code, status: a.response.status, headers: headersOf(a.response.headers), body: a.response.stream ? Buffer.from(a.response.stream).toString() : '', time: a.response.responseTime }
      : null;
    const own = a.item && a.item.request && req === a.item.request ? true : !a.cursor || !a.cursor.scriptId;
    if (own || !this.current.request) {
      this.current.request = entry;
      this.current.response = res;
      if (err) this.current.requestError = err.message;
    }
  }

  assertion(err, a) {
    if (!this.current) return;
    this.current.assertions.push({ name: a.assertion, skipped: !!a.skipped, error: err ? { name: err.name, message: err.message } : null });
  }

  exception(a) {
    if (!this.current || !a || !a.error) return;
    this.current.scriptErrors.push({ name: a.error.name || 'Error', message: a.error.message });
  }

  script(err) {
    if (this.current && err) this.current.scriptErrors.push({ name: err.name || 'ScriptError', message: err.message });
  }

  end() {
    const r = this.current;
    if (!r) return;
    r.stop = Date.now();
    r.status = statusOf(r);
    r.message = messageOf(r);
    this.results.push(r);
    this.current = null;
    this.onResult(r);
  }
}

module.exports = { Collector, statusOf };
