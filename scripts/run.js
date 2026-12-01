#!/usr/bin/env node
'use strict';
// Runs the suite with Newman against the local dev stack, and writes the reports.
//
//   node scripts/run.js [options]
//     --include <pattern>    select by tags (repeatable; Robot style: p1, p1ORp2, playlistsANDhappy)
//     --exclude <pattern>    leave out by tags (repeatable)
//     --case <ID>            only cases whose ID starts with this (repeatable): T-PL-01-H1, T-PL-01
//     --admin                include the opt-in admin cases (excluded by default)
//     --parallel <n>         Newman runs in parallel, areas spread over them (default 4)
//     --known-issues fail    known API differences fail like any other case (default: xfail)
//     --list                 list the selected cases and exit
//     --verbose              Newman's own CLI output too
//
// Builds the collection from src/ (no stale JSON), splits the selected areas over --parallel
// Newman runs (each with its own run data: users, playlists), then runs the `serial` cases alone.
// Reports: reports/allure-results, reports/html/*.html (htmlextra), reports/junit/*.xml,
// reports/results.json, reports/summary.md. Exit code 1 when a case failed or broke.

const fs = require('node:fs');
const path = require('node:path');
const util = require('node:util');
const newman = require('newman');
const settingsModule = require('../src/settings');
const { loadEndpoints } = require('../src/builder/loader');
const { buildTestsCollection, NAME } = require('../src/builder/tests-collection');
const { selected } = require('../src/builder/tags');
const { Collector } = require('../src/reporting/collector');
const { AllureWriter } = require('../src/reporting/allure');
const { summarize } = require('../src/reporting/summary');

const ROOT = settingsModule.ROOT;
const REPORTS = path.join(ROOT, 'reports');
const color = (code, s) => (process.stdout.isTTY ? `\x1b[${code}m${s}\x1b[0m` : s);
const MARK = { passed: color(32, '✓'), failed: color(31, '✗'), broken: color(31, '!'), known: color(33, '≈'), skipped: color(90, '○') };

function parseArgs(argv) {
  const { values } = util.parseArgs({
    args: argv,
    options: {
      include: { type: 'string', multiple: true, default: [] },
      exclude: { type: 'string', multiple: true, default: [] },
      case: { type: 'string', multiple: true, default: [] },
      admin: { type: 'boolean', default: false },
      parallel: { type: 'string', default: process.env.PARALLEL || '4' },
      'known-issues': { type: 'string' },
      list: { type: 'boolean', default: false },
      verbose: { type: 'boolean', default: false },
    },
  });
  // Empty values (e.g. INCLUDE="" from make or the workflow) mean "no filter".
  values.include = values.include.flatMap((p) => p.split(/\s+/)).filter(Boolean);
  values.exclude = values.exclude.flatMap((p) => p.split(/\s+/)).filter(Boolean);
  values.case = values.case.filter(Boolean);
  return values;
}

/** Spreads areas over n shards, biggest first (longest-processing-time scheduling). */
function shard(cases, n) {
  const byArea = new Map();
  cases.forEach((c) => byArea.set(c.area, (byArea.get(c.area) || []).concat(c)));
  const shards = Array.from({ length: Math.max(1, n) }, () => []);
  [...byArea.values()]
    .sort((a, b) => b.length - a.length)
    .forEach((group) => shards.reduce((min, s) => (s.length < min.length ? s : min), shards[0]).push(...group));
  return shards.filter((s) => s.length);
}

function runNewman({ collection, environment, label, collector, verbose }) {
  const safe = label.replace(/[^a-z0-9-]+/gi, '-');
  return new Promise((resolve, reject) => {
    const emitter = newman.run(
      {
        collection,
        environment,
        reporters: verbose ? ['cli', 'htmlextra', 'junit'] : ['htmlextra', 'junit'],
        reporter: {
          htmlextra: { export: path.join(REPORTS, 'html', `${safe}.html`), title: `${NAME} · ${label}`, browserTitle: 'Runlist API tests', skipSensitiveData: true, showEnvironmentData: false },
          junit: { export: path.join(REPORTS, 'junit', `${safe}.xml`) },
        },
        timeoutRequest: 30000,
        timeoutScript: 600000,
      },
      (err, summary) => (err ? reject(err) : resolve(summary))
    );
    collector.attach(emitter);
  });
}

async function apiIsUp(baseUrl) {
  try {
    const res = await fetch(`${baseUrl}/reference/playlist-roles`, { signal: AbortSignal.timeout(5000) });
    return res.ok;
  } catch {
    return false;
  }
}

async function main(argv) {
  const opts = parseArgs(argv);
  let settings;
  try {
    settings = settingsModule.load();
  } catch (e) {
    console.error(color(31, e.message));
    return 2;
  }
  if (opts['known-issues']) settings.knownIssues = opts['known-issues'];

  const endpoints = loadEndpoints();
  const all = endpoints.flatMap((e) => e.cases);
  const includeAdmin = opts.admin || opts.include.some((p) => /admin/i.test(p)) || opts.case.some((id) => /^T-ADM/.test(id));
  const exclude = includeAdmin ? opts.exclude : [...opts.exclude, 'admin'];
  const chosen = all.filter((c) => selected(c.allTags, opts.include, exclude) && (!opts.case.length || opts.case.some((p) => c.id.startsWith(p))));

  if (opts.list) {
    chosen.forEach((c) => console.log(`${c.id.padEnd(16)} ${c.title}  [${c.allTags.join(' ')}]`));
    console.log(`\n${chosen.length} of ${all.length} cases selected`);
    return 0;
  }
  if (!chosen.length) {
    console.error('No case matches the selection (try --list).');
    return 2;
  }
  if (!(await apiIsUp(settings.baseUrl))) {
    console.error(color(31, `The API doesn't answer at ${settings.baseUrl}. Start the dev stack: make stack-up`));
    return 2;
  }

  fs.rmSync(REPORTS, { recursive: true, force: true });
  const allure = new AllureWriter(path.join(REPORTS, 'allure-results'));
  allure.environment({ base_url: settings.baseUrl, known_issues: settings.knownIssues, runner: 'newman', node: process.version });

  const parallel = chosen.filter((c) => !c.allTags.includes('serial'));
  const serial = chosen.filter((c) => c.allTags.includes('serial'));
  const shards = shard(parallel, parseInt(opts.parallel, 10) || 1);
  const environment = settingsModule.newmanEnvironment(settings);
  const byId = new Map(all.map((c) => [c.id, c]));
  const results = [];
  const started = Date.now();
  const onResult = (r) => {
    results.push(r);
    allure.write(r);
    if (r.id || r.status !== 'passed') {
      const note = r.status === 'passed' ? '' : color(90, ` — ${String(r.message).slice(0, 160)}`);
      console.log(`${MARK[r.status] || '?'} ${color(90, `[${r.shard}]`)} ${r.name}${note}`);
    }
  };

  console.log(
    `Running ${chosen.length} cases against ${settings.baseUrl} (${shards.length} parallel Newman run${shards.length > 1 ? 's' : ''}` +
      `${serial.length ? ` + ${serial.length} serial` : ''}; known issues: ${settings.knownIssues}${includeAdmin ? '; admin included' : ''})`
  );
  const runShard = (cases, label) => {
    const ids = new Set(cases.map((c) => c.id));
    const collection = buildTestsCollection(endpoints, { select: (c) => ids.has(c.id), name: `${NAME} · ${label}` });
    return runNewman({ collection, environment, label, collector: new Collector({ shard: label, cases: byId, onResult }), verbose: opts.verbose });
  };
  try {
    await Promise.all(shards.map((cases, i) => runShard(cases, areasOf(cases, i))));
    if (serial.length) await runShard(serial, 'serial');
  } catch (e) {
    console.error(color(31, `Newman failed to run: ${e.stack || e}`));
    return 2;
  }

  const seconds = (Date.now() - started) / 1000;
  fs.writeFileSync(path.join(REPORTS, 'results.json'), JSON.stringify({ seconds, settings: { baseUrl: settings.baseUrl, knownIssues: settings.knownIssues }, results: results.map(strip) }, null, 1));
  const { markdown, failed } = summarize(results, { seconds });
  fs.writeFileSync(path.join(REPORTS, 'summary.md'), markdown);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, markdown);
  console.log('\n' + markdown);
  console.log('Reports: reports/html/*.html (htmlextra) · reports/junit/*.xml · `make report` for Allure');
  return failed ? 1 : 0;
}

function areasOf(cases, i) {
  const areas = [...new Set(cases.map((c) => c.area))];
  return `${i + 1}-${areas.join('+')}`;
}

/** results.json keeps what the summary and coverage need, not whole bodies. */
function strip(r) {
  return { id: r.id, name: r.name, area: r.area, endpoint: r.endpoint, tags: r.tags, known: r.known, status: r.status, message: r.message, shard: r.shard, ms: r.stop - r.start };
}

main(process.argv.slice(2)).then(
  (code) => (process.exitCode = code),
  (e) => {
    console.error(e);
    process.exitCode = 2;
  }
);
