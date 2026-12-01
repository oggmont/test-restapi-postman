'use strict';
// Writes Allure results (reports/allure-results/*-result.json + attachments) from the collector's
// results, so `npx allure@3 generate` builds the report (allurerc.mjs). Known API differences are
// "skipped" with a "Known API difference" message (their own category); setup errors "broken".

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const STATUS = { passed: 'passed', failed: 'failed', broken: 'broken', known: 'skipped', skipped: 'skipped' };
const SEVERITY = { p1: 'critical', p2: 'normal', p3: 'minor' };

const md5 = (s) => crypto.createHash('md5').update(s).digest('hex');

class AllureWriter {
  constructor(dir) {
    this.dir = dir;
    fs.mkdirSync(dir, { recursive: true });
  }

  attach(name, text, type = 'text/plain') {
    const source = `${crypto.randomUUID()}-attachment.${type === 'application/json' ? 'json' : 'txt'}`;
    fs.writeFileSync(path.join(this.dir, source), text);
    return { name, source, type };
  }

  write(r) {
    const uuid = crypto.randomUUID();
    const tags = r.tags || [];
    const labels = [
      { name: 'framework', value: 'newman' },
      { name: 'language', value: 'javascript' },
      { name: 'parentSuite', value: r.area },
      { name: 'suite', value: r.endpoint },
      { name: 'feature', value: r.area },
      { name: 'story', value: r.endpoint },
      { name: 'thread', value: `shard ${r.shard}` },
      { name: 'severity', value: SEVERITY[tags.find((t) => SEVERITY[t])] || 'normal' },
      ...tags.map((t) => ({ name: 'tag', value: t })),
    ];
    if (r.id) labels.push({ name: 'AS_ID', value: r.id });
    const steps = r.assertions.map((a) => ({
      name: a.name,
      status: a.error ? 'failed' : a.skipped ? 'skipped' : 'passed',
      statusDetails: a.error ? { message: a.error.message } : {},
      stage: 'finished',
      start: r.start,
      stop: r.stop,
      steps: [],
      attachments: [],
      parameters: [],
    }));
    r.scriptErrors.forEach((e) => steps.push({ name: `${e.name}: ${e.message}`, status: 'broken', statusDetails: { message: e.message }, stage: 'finished', steps: [], attachments: [], parameters: [] }));
    const attachments = [];
    if (r.request) {
      const req = r.request;
      const headers = Object.entries(req.headers)
        .map(([k, v]) => `${k}: ${/^authorization$/i.test(k) ? String(v).replace(/(Bearer\s+)(\S{12})\S+/, '$1$2…') : v}`)
        .join('\n');
      attachments.push(this.attach('Request', `${req.method} ${req.url}\n${headers}\n\n${req.body || ''}`));
    }
    if (r.response) {
      const res = r.response;
      const headers = Object.entries(res.headers).map(([k, v]) => `${k}: ${v}`).join('\n');
      attachments.push(this.attach('Response', `${res.code} ${res.status} (${res.time} ms)\n${headers}\n\n${res.body || ''}`));
    }
    if (r.console.length) attachments.push(this.attach('Console', r.console.join('\n')));
    const result = {
      uuid,
      historyId: md5(r.id || r.name),
      testCaseId: md5(r.id || r.name),
      name: r.name,
      fullName: `${r.area}/${r.endpoint}/${r.name}`,
      status: STATUS[r.status] || 'unknown',
      statusDetails: r.message ? { message: r.message } : {},
      stage: 'finished',
      description: r.known ? `Known API difference ${r.known}: see docs/FINDINGS.md` : undefined,
      start: r.start,
      stop: r.stop,
      labels,
      links: [],
      parameters: r.request ? [{ name: 'Request', value: `${r.request.method} ${r.request.url}` }] : [],
      steps,
      attachments,
    };
    fs.writeFileSync(path.join(this.dir, `${uuid}-result.json`), JSON.stringify(result));
  }

  environment(props) {
    const text = Object.entries(props)
      .map(([k, v]) => `${k}=${v}`)
      .join('\n');
    fs.writeFileSync(path.join(this.dir, 'environment.properties'), text + '\n');
  }
}

module.exports = { AllureWriter };
