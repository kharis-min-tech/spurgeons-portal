/* The schema says what it refuses, and this proves it still does.
 *
 * supabase/tests/schema_test.sql is a long list of things that must not be
 * allowed to happen in the building — a room given to two groups at once, a
 * booking that finishes before it starts, a room marked in use that nobody
 * scanned into. This builds a brand new database on this machine, puts the
 * migration on it, runs that list against it, and throws the database away.
 *
 * Nothing here ever touches the church's real database.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildChurch } from './fixture.js';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));

/* Every migration, in the order they are numbered. */
const MIGRATIONS = readdirSync(root + 'supabase/migrations')
  .filter(f => f.endsWith('.sql')).sort()
  .map(f => 'supabase/migrations/' + f);
const DB = 'seats_test_' + process.pid;

function run(cmd, args) {
  return execFileSync(cmd, args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

function havePostgres() {
  try { run('psql', ['-lqt', 'postgres']); return true; } catch { return false; }
}

test('the database refuses everything it promises to refuse', { skip: havePostgres() ? false
  : 'No Postgres on this machine, so the schema could not be tried. Install it with '
    + '`brew install postgresql@15 && brew services start postgresql@15` — until then '
    + 'nothing here has actually been checked.' }, () => {

  run('dropdb', ['--if-exists', DB]);
  run('createdb', [DB]);
  try {
    for (const f of MIGRATIONS) run('psql', ['-q', '-v', 'ON_ERROR_STOP=1', '-d', DB, '-f', f]);

    const out = run('psql', ['-q', '-v', 'ON_ERROR_STOP=1', '-d', DB,
                             '-f', 'supabase/tests/schema_test.sql']);

    assert.ok(!/FAIL/.test(out), 'A rule the church relies on was not enforced:\n' + out);
  } finally {
    run('dropdb', ['--if-exists', DB]);
  }
});

test('the seed puts the church, and only the church, into a new database',
  { skip: havePostgres() ? false : 'No Postgres on this machine.' }, () => {

  run('dropdb', ['--if-exists', DB + '_seed']);
  run('createdb', [DB + '_seed']);
  try {
    for (const f of MIGRATIONS) run('psql', ['-q', '-v', 'ON_ERROR_STOP=1', '-d', DB + '_seed', '-f', f]);
    run('psql', ['-q', '-v', 'ON_ERROR_STOP=1', '-d', DB + '_seed', '-f', 'supabase/seed.sql']);

    const depts = run('psql', ['-At', '-d', DB + '_seed',
      '-c', 'select count(*) from public.departments']).trim();
    assert.equal(depts, '24', 'the 24 departments the church keeps should be there');

    const owner = run('psql', ['-At', '-d', DB + '_seed',
      '-c', "select role from public.people where email = 'tech@kharis.org'"]).trim();
    assert.equal(owner, 'owner', 'there must be somebody who can appoint the admins');

    // No invented people, no sample bookings. An empty building on day one.
    for (const t of ['bookings', 'requests', 'recurring_bookings', 'rooms', 'branches']) {
      const n = run('psql', ['-At', '-d', DB + '_seed', '-c', `select count(*) from public.${t}`]).trim();
      assert.equal(n, '0', `the seed should not invent any ${t}`);
    }

    // Running it twice must be refused, not silently double everything.
    let refused = false;
    try { run('psql', ['-q', '-v', 'ON_ERROR_STOP=1', '-d', DB + '_seed', '-f', 'supabase/seed.sql']); }
    catch { refused = true; }
    assert.ok(refused, 'seeding an already-set-up database should be refused');
  } finally {
    run('dropdb', ['--if-exists', DB + '_seed']);
  }
});

/* The API's own login can do its job, and nothing beyond it.
 *
 * This is the one that matters if the Worker is ever broken into. It builds
 * the database, makes the login the way the instructions say to, and then
 * tries, as that login, every dangerous thing somebody might try. Each one has
 * to be refused by Postgres itself — not by the API remembering not to.
 */
test('the API login can work, and cannot cover its tracks',
  { skip: havePostgres() ? false : 'No Postgres on this machine.' }, () => {

  const db = DB + '_role';
  const user = 'seats_role_test_' + process.pid;
  const as = stmt => run('psql', ['-At', '-v', 'ON_ERROR_STOP=1', '-d', db,
                                  '-c', 'set role ' + user, '-c', stmt]);
  const refused = stmt => {
    try { as(stmt); return null; }
    catch (e) { return String(e.stderr || e.message); }
  };

  run('dropdb', ['--if-exists', db]);
  run('createdb', [db]);
  try {
    for (const f of [...MIGRATIONS, 'supabase/seed.sql']) {
      run('psql', ['-q', '-v', 'ON_ERROR_STOP=1', '-d', db, '-f', f]);
    }
    run('psql', ['-q', '-v', 'ON_ERROR_STOP=1', '-d', db, '-c',
      `create role ${user} login password 'test-only'; grant seats_api to ${user};`]);

    // It can do the work the portal needs.
    assert.equal(as('select count(*) from public.departments').trim().split('\n').pop(), '24',
      'the API must be able to read the departments');
    as(`insert into public.rooms (slug, name, seats) values ('t1', 'Test Room', 20)`);
    as(`insert into public.bookings (room_id, on_date, starts_at, ends_at, booked_by, status)
          select r.id, '2026-12-16', '19:00', '21:00', p.id, 'booked'
            from public.rooms r, public.people p where r.slug = 't1' and p.role = 'owner'`);
    as(`insert into public.booking_events (booking_id, action, actor_role)
          select id, 'created', 'owner' from public.bookings limit 1`);

    // And it cannot do any of this.
    const mustRefuse = {
      'rewrite the record of who did what':
        `update public.booking_events set note = 'tidied up'`,
      'delete the record of who did what':
        `delete from public.booking_events`,
      'delete a booking rather than cancelling it':
        `delete from public.bookings`,
      'delete a person':
        `delete from public.people`,
      'remove a department':
        `delete from public.departments`,
      'drop a table':
        `drop table public.bookings`,
      'turn the security off':
        `alter table public.bookings disable row level security`,
      'make a table of its own':
        `create table public.sneaky (x int)`,
      'read the other databases on the server':
        `select * from pg_authid`,
    };
    for (const [what, stmt] of Object.entries(mustRefuse)) {
      assert.ok(refused(stmt), `the API login was allowed to ${what} — it must not be`);
    }

    // The building's own rule still applies to it, same as to anyone.
    assert.ok(refused(
      `insert into public.bookings (room_id, on_date, starts_at, ends_at, booked_by, status)
         select r.id, '2026-12-16', '20:00', '22:00', p.id, 'booked'
           from public.rooms r, public.people p where r.slug = 't1' and p.role = 'owner'`),
      'the API must not be able to double-book a room either');
  } finally {
    run('dropdb', ['--if-exists', db]);
    try { run('psql', ['-q', '-d', 'postgres', '-c', `drop role if exists ${user}`]); } catch {}
  }
});

test('the API is granted everything it actually does',
     { skip: havePostgres() ? false : 'No Postgres.' }, async t => {
  /* Ruth, 15 December, pressing Remove: "The portal is not allowed to do
     that in the database yet. A permissions step is still to be run."
     
     She was right and the Hub said so politely, but it should never have
     reached her. The API role had select, insert and update on people from
     0002 and never delete, because until that day nothing removed a person.
     The checks could not see it: they build their databases as the owner,
     who may do anything.
     
     So this reads what the API's code actually writes, and asks the database
     whether the API's own role is allowed to. A route that starts deleting
     from a new table without a grant fails here instead of in front of her. */
  const church = await buildChurch('seats_grants_' + process.pid);
  const { sql } = church;
  try {
    const src = readdirSync(join(root, 'api/src'))
      .filter(f => f.endsWith('.js'))
      .map(f => readFileSync(join(root, 'api/src', f), 'utf8')).join('\n');

    const wanted = new Map();        // table -> set of privileges
    const note = (table, priv) => {
      if (!wanted.has(table)) wanted.set(table, new Set());
      wanted.get(table).add(priv);
    };
    for (const [, t] of src.matchAll(/\bdelete\s+from\s+public\.(\w+)/gi))  note(t, 'DELETE');
    for (const [, t] of src.matchAll(/\binsert\s+into\s+public\.(\w+)/gi))  note(t, 'INSERT');
    for (const [, t] of src.matchAll(/\bupdate\s+public\.(\w+)/gi))          note(t, 'UPDATE');
    assert.ok(wanted.size > 5, 'the API source was read');

    const granted = new Set((await sql`
      select table_name, privilege_type from information_schema.role_table_grants
       where grantee = 'seats_api' and table_schema = 'public'`)
      .map(r => r.table_name + ':' + r.privilege_type));

    const missing = [];
    for (const [table, privs] of wanted) {
      for (const priv of privs) {
        if (!granted.has(table + ':' + priv)) missing.push(priv.toLowerCase() + ' on ' + table);
      }
    }
    assert.deepEqual(missing.sort(), [],
      'the API writes these and its own role is not allowed to \u2014 add a grant');

    await t.test('and removing a person is one of them', () => {
      assert.ok(granted.has('people:DELETE'),
        'the grant Ruth hit on 15 December');
    });
  } finally {
    await church.close();
  }
});

test('nothing meant for the SQL Editor uses a psql command', () => {
  /* The Supabase SQL Editor is not psql. A line starting with a backslash
     fails on the spot with 'syntax error at or near "\"', and whoever pasted
     it sees nothing happen. This has caught us twice. */
  const { readdirSync, readFileSync } = require('node:fs');
  const dirs = ['supabase/', 'supabase/migrations/'];
  const bad = [];
  for (const d of dirs) {
    for (const f of readdirSync(root + d).filter(x => x.endsWith('.sql'))) {
      const lines = readFileSync(root + d + f, 'utf8').split('\n');
      lines.forEach((line, i) => {
        if (/^\s*\\/.test(line)) bad.push(`${d}${f} line ${i + 1}: ${line.trim()}`);
      });
    }
  }
  assert.deepEqual(bad, [],
    'these are pasted into the SQL Editor, which does not understand psql:\n  ' +
    bad.join('\n  '));
});
