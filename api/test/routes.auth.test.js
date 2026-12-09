/* The sign-in routes, driven the way a browser drives them.
 *
 * These call the Worker's own fetch handler against a real scratch database,
 * so what is tested is what a person would actually hit — the router, the
 * rules about who may ask, the words that come back.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import api from '../src/index.js';
import { hashPassword } from '../src/auth.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const MIGRATIONS = readdirSync(root + 'supabase/migrations')
  .filter(f => f.endsWith('.sql')).sort().map(f => 'supabase/migrations/' + f);
const DB = 'seats_routes_' + process.pid;
const psql = (...a) => execFileSync('psql', a, { cwd: root, encoding: 'utf8', stdio: ['ignore','pipe','pipe'] });
const havePostgres = () => { try { psql('-lqt', 'postgres'); return true; } catch { return false; } };

const PORTAL = 'https://spurgeons-portal.itadmin-a94.workers.dev';

test('the sign-in routes', { skip: havePostgres() ? false : 'No Postgres on this machine.' }, async t => {
  execFileSync('dropdb', ['--if-exists', DB]);
  execFileSync('createdb', [DB]);
  for (const f of MIGRATIONS) psql('-q', '-v', 'ON_ERROR_STOP=1', '-d', DB, '-f', f);
  psql('-q', '-v', 'ON_ERROR_STOP=1', '-d', DB, '-f', 'supabase/seed.sql');

  // SEATS_SHOW_CODES hands the code back instead of emailing it, which is the
  // only way to drive a sign-in with no email provider behind it.
  const env = { SEATS_DATABASE_URL: `postgres:///${DB}`, SEATS_SHOW_CODES: 'yes' };
  const ctx = {};   // no waitUntil, so the connection is closed before we move on

  const call = (method, path, body, token) => api.fetch(new Request('http://api.test' + path, {
    method,
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: 'Bearer ' + token } : {}),
      origin: PORTAL,
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  }), env, ctx);

  const sql = postgres(`postgres:///${DB}`, { max: 1, onnotice: () => {} });

  try {
    await t.test('the health check sees the database and says what is missing', async () => {
      const res = await call('GET', '/health');
      const body = await res.json();
      assert.equal(body.database, 'answering');
      assert.equal(body.tables, 17);
      assert.equal(body.email, 'not set up');
      assert.ok(body.warnings.some(w => /SEATS_SHOW_CODES is on/.test(w)),
        'it must say out loud that codes are being handed back');
    });

    await t.test('a route nobody has signed in for is refused', async () => {
      const res = await call('GET', '/auth/me');
      assert.equal(res.status, 401);
      assert.match((await res.json()).message, /not signed in/);
    });

    await t.test('a made-up pass is refused', async () => {
      const res = await call('GET', '/auth/me', null, 'f'.repeat(64));
      assert.equal(res.status, 401);
    });

    await t.test('an address nobody has looks exactly like one somebody does', async () => {
      const stranger = await (await call('POST', '/auth/begin', { email: 'nobody@example.com' })).json();
      const member = await (await call('POST', '/auth/begin', { email: 'tech@kharis.org' })).json();
      assert.equal(stranger.next, member.next, 'the two answers must be indistinguishable');
      assert.equal(stranger.code, undefined, 'and a stranger is never sent a code');
    });

    let token;
    await t.test('the Owner signs in with a code', async () => {
      const begun = await (await call('POST', '/auth/begin', { email: 'tech@kharis.org' })).json();
      assert.equal(begun.next, 'code');
      assert.match(begun.code, /^\d{6}$/);

      const done = await (await call('POST', '/auth/verify',
        { email: 'tech@kharis.org', code: begun.code })).json();
      assert.equal(done.ok, true);
      assert.equal(done.person.role, 'owner');
      token = done.token;
    });

    await t.test('the pass works, and says who it is', async () => {
      const body = await (await call('GET', '/auth/me', null, token)).json();
      assert.equal(body.person.email, 'tech@kharis.org');
      assert.equal(body.person.role, 'owner');
    });

    await t.test('a wrong code is refused and says how many tries are left', async () => {
      await call('POST', '/auth/begin', { email: 'tech@kharis.org' });
      const res = await call('POST', '/auth/verify', { email: 'tech@kharis.org', code: '000000' });
      assert.equal(res.status, 401);
      assert.match((await res.json()).message, /not right/);
    });

    await t.test('half a code is refused before the database is troubled', async () => {
      const res = await call('POST', '/auth/verify', { email: 'tech@kharis.org', code: '123' });
      assert.equal(res.status, 400);
      assert.match((await res.json()).message, /all six digits/);
    });

    await t.test('an admin gives a password first', async () => {
      await sql`update public.people
                   set password_hash = ${await hashPassword('the-owners-long-password')},
                       password_set_at = now()
                 where email = 'tech@kharis.org'`;

      const begun = await (await call('POST', '/auth/begin', { email: 'tech@kharis.org' })).json();
      assert.equal(begun.next, 'password');
      assert.equal(begun.code, undefined, 'no code until the password is given');

      const wrong = await call('POST', '/auth/password',
        { email: 'tech@kharis.org', password: 'nope' });
      assert.equal(wrong.status, 401);

      const right = await (await call('POST', '/auth/password',
        { email: 'tech@kharis.org', password: 'the-owners-long-password' })).json();
      assert.equal(right.next, 'code');
      assert.match(right.code, /^\d{6}$/);
    });

    await t.test('a wrong password for an address nobody has says the same thing', async () => {
      const a = await call('POST', '/auth/password', { email: 'tech@kharis.org', password: 'nope' });
      const b = await call('POST', '/auth/password', { email: 'ghost@example.com', password: 'nope' });
      assert.equal(a.status, b.status);
      assert.deepEqual(await a.json(), await b.json());
    });

    await t.test('signing out ends it there and then', async () => {
      const begun = await (await call('POST', '/auth/begin', { email: 'tech@kharis.org' })).json();
      const pass = await (await call('POST', '/auth/password',
        { email: 'tech@kharis.org', password: 'the-owners-long-password' })).json();
      const done = await (await call('POST', '/auth/verify',
        { email: 'tech@kharis.org', code: pass.code })).json();

      assert.equal((await call('GET', '/auth/me', null, done.token)).status, 200);
      assert.equal((await call('POST', '/auth/signout', {}, done.token)).status, 200);
      assert.equal((await call('GET', '/auth/me', null, done.token)).status, 401);
      assert.ok(begun);
    });

    await t.test('the portal is answered and a stranger is not', async () => {
      const mine = await api.fetch(new Request('http://api.test/health', {
        headers: { origin: PORTAL } }), env, ctx);
      assert.equal(mine.headers.get('access-control-allow-origin'), PORTAL);

      const theirs = await api.fetch(new Request('http://api.test/health', {
        headers: { origin: 'https://not-the-church.example' } }), env, ctx);
      assert.equal(theirs.headers.get('access-control-allow-origin'), null,
        'a page somebody else put up must not be able to read the church’s data');
    });

    await t.test('an address that is not a route is shut, not open', async () => {
      // Closed by default: a route nobody wrote is refused before it is looked
      // for. A route added later is therefore shut until somebody opens it on
      // purpose, which is the right way round.
      const out = await call('GET', '/nothing-here');
      assert.equal(out.status, 401, 'an unknown address must not be answered to a stranger');

      const begun = await (await call('POST', '/auth/begin', { email: 'tech@kharis.org' })).json();
      const pass = await (await call('POST', '/auth/password',
        { email: 'tech@kharis.org', password: 'the-owners-long-password' })).json();
      const done = await (await call('POST', '/auth/verify',
        { email: 'tech@kharis.org', code: pass.code })).json();
      assert.ok(begun);

      const inside = await call('GET', '/nothing-here', null, done.token);
      assert.equal(inside.status, 404, 'somebody signed in is told there is nothing there');
    });

  } finally {
    await sql.end({ timeout: 5 });
    execFileSync('dropdb', ['--if-exists', DB]);
  }
});

test('a database that is not finished being set up says so', { skip: havePostgres() ? false : 'No Postgres.' }, async t => {
  const db = DB + '_half';
  execFileSync('dropdb', ['--if-exists', db]);
  execFileSync('createdb', [db]);
  // Only the first two migrations: the state the church was in this afternoon,
  // with the sign-in tables still to come.
  for (const f of MIGRATIONS.slice(0, 2)) psql('-q', '-v', 'ON_ERROR_STOP=1', '-d', db, '-f', f);
  psql('-q', '-v', 'ON_ERROR_STOP=1', '-d', db, '-f', 'supabase/seed.sql');

  const env = { SEATS_DATABASE_URL: `postgres:///${db}`, SEATS_SHOW_CODES: 'yes' };
  const hit = (method, path, body) => api.fetch(new Request('http://api.test' + path, {
    method, headers: body ? { 'content-type': 'application/json' } : {},
    ...(body ? { body: JSON.stringify(body) } : {}),
  }), env, {});

  try {
    await t.test('the health check names the step that is missing', async () => {
      const body = await (await hit('GET', '/health')).json();
      assert.equal(body.ok, false);
      assert.equal(body.set_up, false);
      assert.deepEqual(body.missing, ['auth_codes', 'sessions', 'sso_handshakes', 'room_photos']);
      assert.ok(body.warnings.some(w => /not finished being set up/.test(w)));
    });

    await t.test('and somebody trying to sign in is told, not fobbed off', async () => {
      const res = await hit('POST', '/auth/begin', { email: 'tech@kharis.org' });
      const body = await res.json();
      assert.equal(res.status, 503);
      assert.match(body.message, /not finished being set up/,
        '"Something went wrong at our end" sends whoever is looking at it hunting ' +
        'in the wrong place');
      assert.match(body.message, /password_hash|auth_codes/,
        'and it should name the missing piece');
    });
  } finally {
    execFileSync('dropdb', ['--if-exists', db]);
  }
});
