'use strict';
// Shared pieces for building Postman collections (format v2.1): deterministic IDs, URLs, scripts,
// bodies. Output is plain JSON; the Postman Collection SDK parses URLs and checks the result loads.

const crypto = require('node:crypto');
const vm = require('node:vm');
const sdk = require('postman-collection');
const { Raw } = require('./dsl');

const SCHEMA = 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json';

/** A stable UUID from a name, so rebuilding an unchanged case gives the same file. */
function stableId(name) {
  const h = crypto.createHash('sha1').update(name).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** JSON text where n('x') markers become unquoted {{x}} (numbers and arrays from variables). */
function bodyText(json) {
  const names = [];
  const text = JSON.stringify(json, (k, v) => (v instanceof Raw ? `@@RAW${names.push(v.name) - 1}@@` : v), 2);
  return text.replace(/"@@RAW(\d+)@@"/g, (m, i) => `{{${names[Number(i)]}}}`);
}

/** Encodes a query value but keeps {{variables}} readable. */
function encodeValue(value) {
  return String(value)
    .split(/(\{\{[^}]+\}\})/)
    .map((part) => (/^\{\{[^}]+\}\}$/.test(part) ? part : encodeURIComponent(part)))
    .join('');
}

function url(pathAndQuery, query) {
  // A path starting with a variable ({{origin}}/api/v2/…) is a whole URL; anything else is under base_url.
  let raw = pathAndQuery.startsWith('{{') ? pathAndQuery : `{{base_url}}${pathAndQuery}`;
  if (query && Object.keys(query).length) {
    const qs = Object.entries(query)
      .filter(([, v]) => v !== undefined)
      .map(([k, v]) => `${encodeURIComponent(k)}=${encodeValue(Array.isArray(v) ? v.join(',') : v === null ? '' : v)}`)
      .join('&');
    raw += (raw.includes('?') ? '&' : '?') + qs;
  }
  const parsed = new sdk.Url(raw).toJSON();
  return { raw, host: parsed.host, path: parsed.path, query: parsed.query };
}

/** A script event; the source is compiled here so a syntax error fails the build, not the run. */
function event(listen, source, idSeed) {
  try {
    new vm.Script(source, { filename: `${idSeed}.${listen}.js` });
  } catch (e) {
    throw new Error(`${idSeed}: the ${listen} script doesn't compile: ${e.message}`);
  }
  return { listen, script: { id: stableId(`${idSeed}:${listen}`), type: 'text/javascript', exec: source.split('\n') } };
}

/** Loads the collection with the Postman SDK and checks every request survived. */
function verify(json) {
  const collection = new sdk.Collection(json);
  let count = 0;
  collection.forEachItem(() => count++);
  const expected = (function countItems(items) {
    return items.reduce((n, it) => n + (it.item ? countItems(it.item) : 1), 0);
  })(json.item);
  if (count !== expected) throw new Error(`SDK loaded ${count} requests, expected ${expected}`);
  return json;
}

module.exports = { SCHEMA, stableId, bodyText, url, event, verify };
