#!/usr/bin/env node
'use strict';
// Builds the Postman collections from src/ into collection/:
//   runlist-api-tests.postman_collection.json    the test suite (one request per design case)
//   runlist-api-explore.postman_collection.json  every endpoint, no tests, for trying the API
//
//   node scripts/build.js           write both files
//   node scripts/build.js --check   fail when a committed file differs from what src/ builds (CI)

const fs = require('node:fs');
const path = require('node:path');
const { ROOT, loadEndpoints } = require('../src/builder/loader');
const { buildTestsCollection } = require('../src/builder/tests-collection');
const { buildExploreCollection } = require('../src/explore/collection');

const OUT = path.join(ROOT, 'collection');
const files = {
  'runlist-api-tests.postman_collection.json': () => buildTestsCollection(loadEndpoints()),
  'runlist-api-explore.postman_collection.json': () => buildExploreCollection(),
};

function main(argv) {
  const check = argv.includes('--check');
  let stale = 0;
  fs.mkdirSync(OUT, { recursive: true });
  for (const [name, build] of Object.entries(files)) {
    const text = JSON.stringify(build(), null, 2) + '\n';
    const file = path.join(OUT, name);
    const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
    if (check) {
      if (current !== text) {
        console.error(`✗ collection/${name} is out of date: run \`npm run build\` and commit it.`);
        stale++;
      } else {
        console.log(`✓ collection/${name} is up to date`);
      }
    } else {
      fs.writeFileSync(file, text);
      const requests = (text.match(/"request": \{/g) || []).length;
      console.log(`Wrote collection/${name} (${requests} requests, ${(text.length / 1024).toFixed(0)} KB)`);
    }
  }
  return stale ? 1 : 0;
}

process.exitCode = main(process.argv.slice(2));
