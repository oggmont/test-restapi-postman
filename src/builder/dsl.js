'use strict';
// The DSL the case files use: one `endpoint(...)` per §9 table, one `tc(...)` per row.
//
//   module.exports = endpoint(
//     { id: 'T-PL-01', method: 'POST', path: '/playlists', title: 'Create a playlist', auth: '✓', covers: 'PL-02…' },
//     tc('H1', 'Create a playlist with tracks', {
//       as: 'owner',
//       json: { name: 'Sunday {{run}}', track_ids: [n('t1'), n('t2'), n('t3')] },
//       then: async (t) => { t.answers(201).schema('playlist-detail'); … },
//     }),
//   );
//
// `given` and `then` run inside Postman: the build copies their source into the request's
// pre-request and test scripts. They may only use their parameter (`g` / `t`, an RL.Case) and the
// sandbox globals (`RL`, `pm`, `_`): never a variable of the case file (it doesn't exist there).
// A function several scripts share goes in `helpers: { name: fn }`: the build declares
// `const name = <its source>;` in the case's scripts, so `then` can call `name(…)`.

const { caseTags } = require('./tags');

const CASE_ID = /^(?:[HUIENFPCL]\d+[a-z]?|X-\d+[a-z]?)$/;

/** A number (or JSON) variable written unquoted into a JSON body: n('t1') → {{t1}}. */
class Raw {
  constructor(name) {
    this.name = name;
  }
}
const n = (name) => new Raw(name);

class CaseSpec {
  constructor(id, title, spec) {
    if (!CASE_ID.test(id)) throw new Error(`Case ID ${id} must be a design category + number (H1, N1b) or X-nn`);
    const known = new Set(['as', 'method', 'path', 'query', 'headers', 'json', 'raw', 'given', 'then', 'tags', 'p3', 'known', 'skip', 'data', 'admin', 'note', 'helpers']);
    Object.keys(spec || {}).forEach((k) => {
      if (!known.has(k)) throw new Error(`${id}: unknown case option ${k}`);
    });
    this.short = id;
    this.title = title;
    Object.assign(this, { as: 'anon', tags: [] }, spec);
    for (const fn of ['given', 'then']) {
      if (this[fn] !== undefined && typeof this[fn] !== 'function') throw new Error(`${id}: ${fn} must be a function`);
    }
    Object.entries(this.helpers || {}).forEach(([name, fn]) => {
      if (typeof fn !== 'function' || !/^[a-zA-Z_]\w*$/.test(name)) throw new Error(`${id}: helper ${name} must be a named function`);
    });
    if (this.json !== undefined && this.raw !== undefined) throw new Error(`${id}: json or raw, not both`);
  }
}

class EndpointSpec {
  constructor(def, cases) {
    for (const k of ['id', 'method', 'path', 'title']) if (!def[k]) throw new Error(`endpoint ${def.id}: ${k} is required`);
    Object.assign(this, def);
    this.cases = cases;
    const seen = new Set();
    for (const c of cases) {
      c.id = def.id === 'X' ? c.short : `${def.id}-${c.short}`;
      if (seen.has(c.id)) throw new Error(`duplicate case ${c.id}`);
      seen.add(c.id);
      c.endpoint = this;
    }
  }

  /** Called by the loader with the area (folder name): tags, admin flag. */
  finish(area) {
    this.area = area;
    for (const c of this.cases) {
      c.area = area;
      c.allTags = caseTags(c.id, area, c.tags, c.p3);
      if (c.known) c.allTags.push('known-issue', c.known);
      if (area === 'admin') c.allTags.push('admin');
      const sources = [c.given, c.then].filter(Boolean).map(String).join('\n');
      // admin credentials: acting as admin, or arranging catalog rows / roles (which acts as admin)
      c.needsAdmin = area === 'admin' || c.admin === true || c.as === 'admin' || /\.(artist|album|promote)\(|\.(send|expect|user|token)\(\s*['"]admin['"]/.test(sources);
      c.allTags = [...new Set(c.allTags)];
    }
    return this;
  }
}

const endpoint = (def, ...cases) => new EndpointSpec(def, cases.flat());
const tc = (id, title, spec) => new CaseSpec(id, title, spec || {});

module.exports = { endpoint, tc, n, Raw, CaseSpec, EndpointSpec };
