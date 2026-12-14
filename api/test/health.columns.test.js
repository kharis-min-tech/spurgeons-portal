/* /health must not say the database is finished when it is not.
 *
 * Ruth, 14 December, signing in with Kharis:
 *   column "ikharis_grants" of relation "people" does not exist
 *
 * /health had been answering set_up: True the whole time. The list of
 * columns it checks is kept by hand, and that one had never been added to
 * it — so a migration could be skipped, the Hub could report itself healthy,
 * and the fault only showed up when somebody tried to sign in.
 *
 * This check builds the list the other way round: every column the
 * migrations add after 0001, that still exists in the finished schema. If a
 * migration adds a column and nobody adds it to /health, this fails.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildChurch, skipWithoutPostgres } from './fixture.js';

const DB = 'seats_cols_' + process.pid;
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/* Columns the code never reads. A column the Hub does not touch cannot stop
   it working, so /health is not asked to care about it. Each one named. */
const NOT_READ = new Set([
  'people.signed_up_ip',     // kept for the record, never read back
]);

test('every column a migration adds is one /health knows about',
     { skip: skipWithoutPostgres }, async t => {
  const church = await buildChurch(DB);
  const { sql } = church;
  try {
    const added = new Set();
    for (const f of readdirSync(join(root, 'supabase/migrations')).sort()) {
      if (!f.endsWith('.sql') || f.startsWith('0001_')) continue;
      const text = readFileSync(join(root, 'supabase/migrations', f), 'utf8');
      const re = /alter\s+table\s+(?:only\s+)?public\.(\w+)\s+add\s+column\s+(?:if\s+not\s+exists\s+)?(\w+)/gi;
      let m;
      while ((m = re.exec(text))) added.add(m[1] + '.' + m[2]);
    }
    assert.ok(added.size > 10, 'the migrations were read');

    // Only the ones that survive to the finished schema.
    const live = new Set((await sql`
      select table_name, column_name from information_schema.columns
       where table_schema = 'public'`).map(r => r.table_name + '.' + r.column_name));

    const health = readFileSync(join(root, 'api/src/index.js'), 'utf8');
    const codeWords = readdirSync(join(root, 'api/src'))
      .filter(f => f.endsWith('.js'))
      .map(f => readFileSync(join(root, 'api/src', f), 'utf8')).join('\n');

    const unwatched = [];
    for (const key of [...added].sort()) {
      if (!live.has(key)) continue;                     // dropped again later
      if (NOT_READ.has(key)) continue;
      const [tbl, col] = key.split('.');
      if (!new RegExp('\\b' + col + '\\b').test(codeWords)) continue;  // never read
      if (health.includes(`['${tbl}', '${col}']`)) continue;           // already checked
      unwatched.push(key);
    }

    assert.deepEqual(unwatched, [],
      'these columns can go missing without /health noticing — add them to NEEDED_COLUMNS');

    await t.test('and the one that started it is on the list', () => {
      assert.match(health, /\['people', 'ikharis_grants'\]/);
    });
  } finally {
    await church.close();
  }
});
