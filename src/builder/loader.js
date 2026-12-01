'use strict';
// Loads the case files (src/cases/<area>/*.js), in the design's area order and file-name order,
// and the runtime script (src/runtime/*.js + the JSON Schemas) that runs inside Postman.

const fs = require('node:fs');
const path = require('node:path');
const { AREAS } = require('./tags');
const { EndpointSpec } = require('./dsl');

const ROOT = path.resolve(__dirname, '..', '..');
const SRC = path.join(ROOT, 'src');

/** Every endpoint spec, with tags; areas in design order. */
function loadEndpoints() {
  const dir = path.join(SRC, 'cases');
  const found = fs.readdirSync(dir).filter((d) => fs.statSync(path.join(dir, d)).isDirectory());
  const unknown = found.filter((d) => !AREAS.includes(d));
  if (unknown.length) throw new Error(`Unknown area folder(s) in src/cases: ${unknown.join(', ')} (known: ${AREAS.join(', ')})`);
  const endpoints = [];
  for (const area of AREAS.filter((a) => found.includes(a))) {
    for (const file of fs.readdirSync(path.join(dir, area)).filter((f) => f.endsWith('.js')).sort()) {
      const exported = require(path.join(dir, area, file));
      for (const ep of [].concat(exported)) {
        if (!(ep instanceof EndpointSpec)) throw new Error(`src/cases/${area}/${file} must export endpoint(...) specs`);
        ep.file = `src/cases/${area}/${file}`;
        endpoints.push(ep.finish(area));
      }
    }
  }
  const ids = new Set();
  for (const c of endpoints.flatMap((e) => e.cases)) {
    if (ids.has(c.id)) throw new Error(`Case ${c.id} is defined twice`);
    ids.add(c.id);
  }
  return endpoints;
}

/** The JSON Schemas, keyed by file name, ready for the sandbox's Ajv 6 (no draft 2020-12 `$schema`). */
function loadSchemas() {
  const dir = path.join(SRC, 'schemas');
  const schemas = {};
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
    const schema = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
    const expected = `https://runlist.test/schemas/${file}`;
    if (schema.$id !== expected) throw new Error(`${file}: $id must be ${expected}`);
    delete schema.$schema;
    schemas[file.replace(/\.json$/, '')] = schema;
  }
  return schemas;
}

/**
 * The collection-level script: src/runtime/*.js (with the schemas injected) inside a factory,
 *   RL_FACTORY = function (pm, console, setTimeout, clearTimeout, require) { …; return RL; }
 * Each request script calls it with its own `pm` and timers (RL_PRELUDE): the sandbox only waits
 * for the async work (pm.sendRequest, timers) of the script that is running, so the runtime must
 * never use the `pm` of the collection-level script, whose execution is already over.
 */
function runtimeScript() {
  const dir = path.join(SRC, 'runtime');
  const parts = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.js'))
    .sort()
    .map((f) => fs.readFileSync(path.join(dir, f), 'utf8'));
  const text = parts.join('\n');
  const marker = '/* @@SCHEMAS@@ */ {}';
  if (!text.includes(marker)) throw new Error('runtime: schema marker missing in 20-schemas.js');
  return [
    '// Runlist test runtime (generated from src/runtime/ by `npm run build`; edit the source, not this script).',
    '// eslint-disable-next-line no-global-assign',
    'RL_FACTORY = function (pm, console, setTimeout, clearTimeout, require) {',
    '  var RL;',
    text.replace(marker, () => JSON.stringify(loadSchemas())),
    '  return RL;',
    '};',
  ].join('\n');
}

/** The first line of every request script: its own runtime, bound to its own execution. */
const RL_PRELUDE = 'const RL = RL_FACTORY(pm, console, setTimeout, clearTimeout, require);';

module.exports = { ROOT, loadEndpoints, loadSchemas, runtimeScript, RL_PRELUDE };
