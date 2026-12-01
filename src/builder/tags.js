'use strict';
// Tags from the case ID and the area (API-Test-Design.md §7), and Robot-style tag expressions
// for selecting cases: `p1`, `p1ORp2`, `playlistsANDhappy`, `catalogNOTlimit`.

const AREAS = ['auth', 'account', 'users', 'playlists', 'tracks', 'collaborators', 'library', 'follows', 'catalog', 'search', 'reference', 'admin', 'cross'];

const CATEGORY = { H: 'happy', U: 'unauth', I: 'invalid', E: 'empty', N: 'notfound', F: 'forbidden', P: 'precondition', C: 'conflict', L: 'limit' };

const CASE_ID = /^(?:(T-[A-Z]+-\d+)-([A-Z])(\d+)[a-z]?|(X-\d+)[a-z]?)$/;

/**
 * The tags of a case: its area, endpoint ID, category and priority (H1 → p1, L → p3, (P3) → p3,
 * else p2), plus its own tags (serial…).
 */
function caseTags(id, area, extra = [], p3 = false) {
  const m = CASE_ID.exec(id);
  if (!m) throw new Error(`Not a case ID: ${id}`);
  const tags = [area];
  let priority;
  if (m[4]) {
    tags.push('cross');
    priority = 'p2';
  } else {
    const [, endpoint, letter, num] = m;
    tags.push(endpoint, CATEGORY[letter]);
    priority = letter === 'H' && num === '1' ? 'p1' : letter === 'L' ? 'p3' : 'p2';
  }
  if (p3) priority = 'p3';
  if (!extra.some((t) => /^p[123]$/.test(t))) tags.push(priority);
  return [...new Set([...tags, ...extra])];
}

/**
 * Does a tag set match a Robot-style pattern? `OR` binds loosest, then `AND`, then `NOT`
 * (`aNOTb` = a and not b). Matching ignores case; `*` and `?` are wildcards.
 */
function matches(tags, pattern) {
  const set = tags.map((t) => t.toLowerCase());
  const one = (p) => {
    const re = new RegExp('^' + p.toLowerCase().replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$');
    return set.some((t) => re.test(t));
  };
  return pattern.split('OR').some((orPart) =>
    orPart.split('AND').every((andPart) => {
      const [first, ...nots] = andPart.split('NOT');
      return (first === '' || one(first)) && nots.every((x) => !one(x));
    })
  );
}

/** Selects by include patterns (any matches; empty: all) and exclude patterns (none matches). */
function selected(tags, include = [], exclude = []) {
  const inc = include.filter(Boolean);
  const exc = exclude.filter(Boolean);
  return (inc.length === 0 || inc.some((p) => matches(tags, p))) && !exc.some((p) => matches(tags, p));
}

module.exports = { AREAS, CATEGORY, caseTags, matches, selected };
