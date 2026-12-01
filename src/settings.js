'use strict';
// Settings for the Node side (runner, scripts): the environment first, then .env, then defaults;
// and the first of the suite's dev-only locks (the collection's scripts have their own).

const fs = require('node:fs');
const path = require('node:path');
const util = require('node:util');

const ROOT = path.resolve(__dirname, '..');
const DEFAULT_BASE_URL = 'http://localhost:8081/api/v1';
// The only hosts the suite talks to (same list as src/runtime/00-core.js). Never add more.
const DEV_HOSTS = ['localhost', '127.0.0.1', '::1', 'host.docker.internal'];

class NotDevError extends Error {}

function hostOf(url) {
  const m = /^https?:\/\/(\[[^\]]+\]|[^/:?#]+)/i.exec(String(url || ''));
  return m ? m[1].replace(/^\[|\]$/g, '').toLowerCase() : null;
}

function assertDev(baseUrl) {
  if (!DEV_HOSTS.includes(hostOf(baseUrl))) {
    throw new NotDevError(
      `Refusing to run: BASE_URL=${baseUrl} is not the local dev stack. Allowed hosts: ${DEV_HOSTS.join(', ')}. The suite never runs against prod.`
    );
  }
}

function load(env = process.env, dotenvPath = path.join(ROOT, '.env')) {
  const file = fs.existsSync(dotenvPath) ? util.parseEnv(fs.readFileSync(dotenvPath, 'utf8')) : {};
  const get = (name, fallback) => {
    const v = env[name] !== undefined && String(env[name]).trim() !== '' ? env[name] : file[name];
    return v === undefined || String(v).trim() === '' ? fallback : String(v).trim();
  };
  const knownIssues = get('KNOWN_ISSUES', 'xfail').toLowerCase();
  if (!['xfail', 'fail'].includes(knownIssues)) throw new Error(`KNOWN_ISSUES must be xfail or fail, not ${knownIssues}`);
  const settings = {
    baseUrl: get('BASE_URL', DEFAULT_BASE_URL).replace(/\/+$/, ''),
    adminUsername: get('APP_ADMIN_USERNAME', ''),
    adminPassword: get('APP_ADMIN_PASSWORD', ''),
    accessTokenTtl: get('APP_JWT_ACCESS_TOKEN_TTL', ''),
    knownIssues,
  };
  assertDev(settings.baseUrl);
  Object.defineProperty(settings, 'adminPassword', { enumerable: false }); // never printed
  settings.hasAdmin = Boolean(settings.adminUsername && settings.adminPassword);
  return settings;
}

/** The Newman environment: the variables the collection's scripts read. */
function newmanEnvironment(settings) {
  return {
    name: 'runlist-dev (runner)',
    values: [
      { key: 'base_url', value: settings.baseUrl, type: 'default', enabled: true },
      { key: 'admin_username', value: settings.adminUsername, type: 'default', enabled: true },
      { key: 'admin_password', value: settings.adminPassword, type: 'secret', enabled: true },
      { key: 'access_token_ttl', value: settings.accessTokenTtl, type: 'default', enabled: true },
      { key: 'known_issues', value: settings.knownIssues, type: 'default', enabled: true },
    ],
  };
}

module.exports = { ROOT, DEV_HOSTS, DEFAULT_BASE_URL, NotDevError, hostOf, assertDev, load, newmanEnvironment };
