#!/usr/bin/env node
'use strict';
// Runs the collection headless with Newman (as qa_academy's script.js), against the local dev stack.
//
//   node run.js            everything but the Admin folder
//   node run.js --admin    the Admin folder too (needs APP_ADMIN_USERNAME / APP_ADMIN_PASSWORD)
//
// Settings come from the environment, then .env: BASE_URL, APP_ADMIN_USERNAME, APP_ADMIN_PASSWORD,
// RUN_ADMIN=true (same as --admin). Reports: the console, reports/report.html (htmlextra),
// reports/junit.xml. Exit code 1 when an assertion failed, 2 when it couldn't run.

const fs = require('node:fs');
const path = require('node:path');
const util = require('node:util');
const newman = require('newman');

const DEV_HOSTS = ['localhost', '127.0.0.1', '[::1]', 'host.docker.internal'];

const envFile = path.join(__dirname, '.env');
const fromFile = fs.existsSync(envFile) ? util.parseEnv(fs.readFileSync(envFile, 'utf8')) : {};
const setting = (name, fallback = '') => process.env[name] || fromFile[name] || fallback;

const baseUrl = setting('BASE_URL', 'http://localhost:8081/api/v1');
const host = (/^https?:\/\/(\[[^\]]+\]|[^/:?#]+)/i.exec(baseUrl) || [])[1] || '';
if (!DEV_HOSTS.includes(host.toLowerCase())) {
  console.error(`Refusing to run: BASE_URL=${baseUrl} is not the local dev stack. This collection never runs against prod.`);
  process.exit(2);
}
const runAdmin = process.argv.includes('--admin') || setting('RUN_ADMIN') === 'true';

newman.run(
  {
    collection: path.join(__dirname, 'collection', 'runlist-api.postman_collection.json'),
    environment: path.join(__dirname, 'environment', 'runlist-dev.postman_environment.json'),
    envVar: [
      { key: 'base_url', value: baseUrl },
      { key: 'admin_username', value: setting('APP_ADMIN_USERNAME') },
      { key: 'admin_password', value: setting('APP_ADMIN_PASSWORD') },
      { key: 'run_admin', value: String(runAdmin) },
    ],
    reporters: ['cli', 'htmlextra', 'junit'],
    reporter: {
      htmlextra: { export: path.join(__dirname, 'reports', 'report.html'), title: 'Runlist API (dev)', skipSensitiveData: true, showEnvironmentData: false },
      junit: { export: path.join(__dirname, 'reports', 'junit.xml') },
    },
    timeoutRequest: 30000,
  },
  (err, summary) => {
    if (err) {
      console.error(err);
      process.exitCode = 2;
      return;
    }
    const failures = summary.run.failures.length;
    const { requests, assertions } = summary.run.stats;
    if (process.env.GITHUB_STEP_SUMMARY) {
      const rows = summary.run.failures.map((f) => `| ${f.source.name} | ${f.error.test || f.error.name} | ${String(f.error.message).replace(/\|/g, '\\|').slice(0, 200)} |`);
      const md = [
        `## Runlist API (Postman / Newman): ${failures ? '❌ failed' : '✅ passed'}`,
        '',
        `**${requests.total}** requests · **${assertions.total}** assertions · **${failures}** failures${runAdmin ? ' · Admin folder included' : ''}`,
        ...(rows.length ? ['', '| Request | Test | Message |', '|---|---|---|', ...rows] : []),
      ];
      fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md.join('\n') + '\n');
    }
    console.log(`\n${failures ? '❌' : '✅'} ${failures} failure(s) · reports/report.html · reports/junit.xml`);
    process.exitCode = failures ? 1 : 0;
  }
);
