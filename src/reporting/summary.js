'use strict';
// Markdown summary of a run and the quality gate: totals, results per area, every failure with
// its message, the known API differences (docs/FINDINGS.md) and the cases skipped on purpose.

const { AREAS } = require('../builder/tags');

const one = (text, limit = 300) => {
  const t = String(text || '').replace(/\s+/g, ' ').replace(/\|/g, '\\|');
  return t.length > limit ? t.slice(0, limit) + '…' : t;
};

/** { markdown, failed } for the results of a run (cases only; setup/teardown count as broken). */
function summarize(results, { seconds, title = 'Runlist API tests (Postman / Newman)' } = {}) {
  const cases = results.filter((r) => r.id);
  const run = results.filter((r) => !r.id);
  const count = (s, list = cases) => list.filter((r) => r.status === s).length;
  const bad = results.filter((r) => r.status === 'failed' || r.status === 'broken');
  const out = [];
  out.push(`## ${title}: ${bad.length ? '❌ failed' : '✅ passed'}\n`);
  out.push(
    `**${cases.length}** cases · **${count('passed')}** passed · **${count('failed')}** failed · **${count('broken')}** broken · ` +
      `**${count('known')}** known API differences · **${count('skipped')}** skipped${seconds !== undefined ? ` · ${seconds.toFixed(0)} s` : ''}\n`
  );
  out.push('| Area | Passed | Failed | Broken | Known | Skipped |\n|---|---|---|---|---|---|');
  for (const area of [...AREAS, 'other']) {
    const list = cases.filter((r) => (AREAS.includes(r.area) ? r.area : 'other') === area);
    if (list.length) out.push(`| ${area} | ${count('passed', list)} | ${count('failed', list)} | ${count('broken', list)} | ${count('known', list)} | ${count('skipped', list)} |`);
  }
  const runBad = run.filter((r) => r.status !== 'passed');
  if (runBad.length) {
    out.push('\n### Run setup / teardown\n\n| Step | Message |\n|---|---|');
    runBad.forEach((r) => out.push(`| ${r.name} | ${one(r.message)} |`));
  }
  const failures = cases.filter((r) => r.status === 'failed' || r.status === 'broken');
  if (failures.length) {
    out.push('\n### Failures\n\n| Case | Status | Message |\n|---|---|---|');
    failures.forEach((r) => out.push(`| ${r.name} | ${r.status} | ${one(r.message)} |`));
  }
  const known = cases.filter((r) => r.status === 'known');
  if (known.length) {
    out.push('\n### Known API differences ([docs/FINDINGS.md](docs/FINDINGS.md))\n\n| Finding | Case |\n|---|---|');
    known.sort((a, b) => String(a.known).localeCompare(String(b.known))).forEach((r) => out.push(`| ${r.known} | ${r.name} |`));
  }
  const skipped = cases.filter((r) => r.status === 'skipped');
  if (skipped.length) {
    out.push('\n### Skipped on purpose\n\n| Case | Why |\n|---|---|');
    skipped.forEach((r) => out.push(`| ${r.name} | ${one(r.message)} |`));
  }
  return { markdown: out.join('\n') + '\n', failed: bad.length };
}

module.exports = { summarize };
