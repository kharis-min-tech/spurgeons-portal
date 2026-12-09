/* Every rule the database enforces has a sentence to say when it fires.
 *
 * The schema is where the church's rules live. When somebody adds one there —
 * a new constraint, a new thing that has to be unique — the portal must be
 * able to say what happened, in words. This test reads the migration and
 * fails if a rule has been added that nobody taught the API to explain.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { REFUSALS } from '../src/db.js';

/* Every migration, not just the first. A rule added in the fifth one still
   has to have something to say when it fires. */
const DIR = fileURLToPath(new URL('../../supabase/migrations/', import.meta.url));
const FILES = readdirSync(DIR).filter(f => f.endsWith('.sql')).sort();
const sql = FILES.map(f => readFileSync(DIR + f, 'utf8')).join('\n');

/* The rules a person can run into: named checks, the no-double-booking rule,
 * and anything the schema insists is one of a kind. Plain indexes are left
 * out — nobody can break an index by booking a room. */
function rulesInSchema(text) {
  const names = new Set();
  for (const m of text.matchAll(/constraint\s+([a-z0-9_]+)\s+(?:check|exclude|unique|primary)/gi)) names.add(m[1]);
  for (const m of text.matchAll(/create\s+unique\s+index\s+([a-z0-9_]+)/gi)) names.add(m[1]);
  return [...names].sort();
}

test('the migrations are where the rules are, and they are readable', () => {
  assert.ok(FILES.length >= 3, 'expected at least three migrations, found ' + FILES.join(', '));
  assert.ok(sql.length > 1000, 'the migrations are missing or empty');
});

test('every rule in the schema has a sentence for the person who hit it', () => {
  const missing = rulesInSchema(sql).filter(name => !(name in REFUSALS));
  assert.deepEqual(
    missing, [],
    'These rules are in the schema with nothing to say when they fire:\n  ' +
    missing.join('\n  ') +
    '\nAdd a line for each to REFUSALS in api/src/db.js.'
  );
});

test('no sentence is left behind for a rule that has gone', () => {
  const rules = new Set(rulesInSchema(sql));
  // booking_guests_pkey is the primary key Postgres names itself; it is not
  // spelled out in the migration, so it is allowed to have no match there.
  const allowed = new Set(['booking_guests_pkey']);
  const stale = Object.keys(REFUSALS).filter(n => !rules.has(n) && !allowed.has(n));
  assert.deepEqual(
    stale, [],
    'These have a sentence but no longer exist in the schema:\n  ' + stale.join('\n  ')
  );
});
