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
import { hashPassword, NEWCOMERS_AN_HOUR } from '../src/auth.js';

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
      assert.equal(body.tables, 18,
        'two fewer for departments, one more for the cards by the doors, ' +
        'one more for the devices that have already answered a code');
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
    });

    /* The thing this was reported as: 'email is not working for the rest'.
       It was never email. A code only went to an address the office had
       already added, and the portal — which must not say whether an address
       exists — showed the code box and sent nothing. */
    await t.test('somebody nobody has added types their address and is signed in', async () => {
      const begun = await (await call('POST', '/auth/begin',
        { email: 'Rose.Smith@gmail.com' })).json();
      assert.equal(begun.next, 'code');
      assert.match(begun.code, /^\d{6}$/, 'a code must actually go out');

      const done = await (await call('POST', '/auth/verify',
        { email: 'rose.smith@gmail.com', code: begun.code })).json();
      assert.equal(done.ok, true);
      assert.equal(done.person.role, 'member', 'and nobody appoints themselves');

      const [made] = await sql`
        select name, email, role, signs_in, signed_up_at, verified_at
          from public.people where email = 'rose.smith@gmail.com'`;
      assert.equal(made.name, 'Rose Smith', 'a name out of the address, to be corrected later');
      assert.equal(made.signs_in, true);
      assert.ok(made.signed_up_at, 'and the office can see they came in this way');
      assert.ok(made.verified_at, 'verified only because the code was actually read');
    });

    await t.test('an address an Owner has barred gets nothing, as before', async () => {
      const [owner] = await sql`select id from public.people where email = 'tech@kharis.org'`;
      await sql`insert into public.people (name, email, role, signs_in, barred_at, barred_by)
                values ('Gone Away', 'gone@example.com', 'member', false, now(), ${owner.id})`;

      const begun = await (await call('POST', '/auth/begin', { email: 'gone@example.com' })).json();
      assert.equal(begun.next, 'code', 'the words do not change');
      assert.equal(begun.code, undefined, 'but signing in never argues with an Owner');

      const [still] = await sql`
        select signs_in, barred_at from public.people where email = 'gone@example.com'`;
      assert.equal(still.signs_in, false, 'and nothing resurrects them');
      assert.ok(still.barred_at);
    });

    await t.test('somebody the office has switched off gets nothing either', async () => {
      await sql`insert into public.people (name, email, role, signs_in)
                values ('Not Yet', 'notyet@example.com', 'member', false)`;
      const begun = await (await call('POST', '/auth/begin', { email: 'notyet@example.com' })).json();
      assert.equal(begun.next, 'code');
      assert.equal(begun.code, undefined);
    });

    await t.test('the church can narrow it to its own addresses', async () => {
      const only = (method, path, body) => api.fetch(
        new Request('http://api.test' + path, {
          method, headers: { 'content-type': 'application/json', origin: PORTAL },
          body: JSON.stringify(body),
        }),
        { ...env, SEATS_SIGN_IN_DOMAINS: 'kharis.org' }, ctx);

      const inside = await (await only('POST', '/auth/begin',
        { email: 'anybody@kharis.org' })).json();
      assert.match(inside.code, /^\d{6}$/);

      const outside = await (await only('POST', '/auth/begin',
        { email: 'anybody@hotmail.com' })).json();
      assert.equal(outside.next, 'code', 'same words');
      assert.equal(outside.code, undefined, 'and no account');
    });

    await t.test('somebody hammering the box with made-up addresses is stopped', async () => {
      await sql`update public.people set signed_up_at = now()
                 where signed_up_at is not null`;
      for (let i = 0; i < NEWCOMERS_AN_HOUR; i++) {
        await sql`insert into public.people (name, email, role, signs_in, signed_up_at)
                  values ('Made Up', ${'madeup' + i + '@example.com'}, 'member', true, now())`;
      }
      const begun = await (await call('POST', '/auth/begin',
        { email: 'one-too-many@example.com' })).json();
      assert.equal(begun.next, 'code', 'the words never change');
      assert.equal(begun.code, undefined, 'past the hour\u2019s allowance it goes quiet again');

      // An hour on, the next person is let in as normal.
      await sql`update public.people set signed_up_at = now() - interval '2 hours'
                 where email like 'madeup%@example.com'`;
      const later = await (await call('POST', '/auth/begin',
        { email: 'an-hour-later@example.com' })).json();
      assert.match(later.code, /^\d{6}$/);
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

    /* The rule Ruth asked for: a code the first time, and not again on the
       device that answered it. A pass lasts twelve hours, so before this the
       office typed a code every single morning. */
    let remembered;
    await t.test('answering a code gives this device something to be known by', async () => {
      const begun = await (await call('POST', '/auth/begin', { email: 'joy@kharis.org' })).json();
      const done = await (await call('POST', '/auth/verify',
        { email: 'joy@kharis.org', code: begun.code })).json();
      assert.equal(done.ok, true);
      assert.match(done.remember, /^[0-9a-f]{64}$/, 'a token for the browser to keep');

      const [row] = await sql`
        select looks_like, forgotten_at, expires_at > now() + interval '179 days' as long_enough
          from public.remembered_devices
         where person_id = (select id from public.people where email = 'joy@kharis.org')`;
      assert.equal(row.forgotten_at, null);
      assert.equal(row.long_enough, true, 'six months, so nobody types a code every morning');
      remembered = done.remember;
    });

    await t.test('and that device is not asked for a code again', async () => {
      const again = await (await call('POST', '/auth/begin',
        { email: 'joy@kharis.org', remember: remembered })).json();
      assert.equal(again.next, 'in', 'straight in');
      assert.match(again.token, /^[0-9a-f]{64}$/, 'with a new pass');
      assert.equal(again.code, undefined, 'and no code sent at all');
      assert.equal(again.person.email, 'joy@kharis.org');

      // Twice, three times, every morning — this is the thing that was wrong.
      for (let i = 0; i < 4; i++) {
        const more = await (await call('POST', '/auth/begin',
          { email: 'joy@kharis.org', remember: remembered })).json();
        assert.equal(more.next, 'in', 'however many times they come back');
      }
    });

    await t.test('a device nobody has seen still answers a code', async () => {
      const cold = await (await call('POST', '/auth/begin', { email: 'joy@kharis.org' })).json();
      assert.equal(cold.next, 'code');
      assert.match(cold.code, /^\d{6}$/, 'a new phone proves itself like the first one did');
    });

    await t.test('somebody else’s remembered device is no use at all', async () => {
      /* The token is the proof, and it is proof about one person. Somebody
         holding Joy's token cannot use it to be Mary. */
      const out = await (await call('POST', '/auth/begin',
        { email: 'mary@kharis.org', remember: remembered })).json();
      assert.equal(out.next, 'code');
      assert.match(out.code, /^\d{6}$/);
    });

    await t.test('a made-up token is no use either', async () => {
      const out = await (await call('POST', '/auth/begin',
        { email: 'joy@kharis.org', remember: 'f'.repeat(64) })).json();
      assert.equal(out.next, 'code');
      assert.match(out.code, /^\d{6}$/);
    });

    await t.test('knowing an address is never enough on its own', async () => {
      /* The hinge of the whole design. If a known address were enough, an
         address would be a password — and everybody's is on the church's own
         website. */
      const out = await (await call('POST', '/auth/begin', { email: 'esther@kharis.org' })).json();
      assert.equal(out.next, 'code');
      assert.match(out.code, /^\d{6}$/, 'verified before, and still asked');
    });

    await t.test('signing out everywhere forgets the device, as a lost phone needs', async () => {
      const inAgain = await (await call('POST', '/auth/begin',
        { email: 'joy@kharis.org', remember: remembered })).json();
      assert.equal((await call('POST', '/auth/signout', { everywhere: true }, inAgain.token)).status, 200);

      const after = await (await call('POST', '/auth/begin',
        { email: 'joy@kharis.org', remember: remembered })).json();
      assert.equal(after.next, 'code', 'the phone cannot walk back in');
      const [row] = await sql`
        select forgotten_reason from public.remembered_devices
         where person_id = (select id from public.people where email = 'joy@kharis.org')
         order by made_at limit 1`;
      assert.equal(row.forgotten_reason, 'signed-out-everywhere');
    });

    await t.test('an ordinary sign-out leaves it remembered, which is the point', async () => {
      const first = await (await call('POST', '/auth/begin', { email: 'mary@kharis.org' })).json();
      const done = await (await call('POST', '/auth/verify',
        { email: 'mary@kharis.org', code: first.code })).json();
      assert.equal((await call('POST', '/auth/signout', {}, done.token)).status, 200);

      const back = await (await call('POST', '/auth/begin',
        { email: 'mary@kharis.org', remember: done.remember })).json();
      assert.equal(back.next, 'in', 'tomorrow morning is not a code');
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

    await t.test('an admin on a known device still gives their password, and no code', async () => {
      /* A remembered device takes away the code, not the password. An admin
         can change anybody's booking, so two things is the rule — and after
         this the password is the second thing rather than the first. */
      const first = await (await call('POST', '/auth/begin', { email: 'tech@kharis.org' })).json();
      assert.equal(first.next, 'password');
      const second = await (await call('POST', '/auth/password',
        { email: 'tech@kharis.org', password: 'the-owners-long-password' })).json();
      const done = await (await call('POST', '/auth/verify',
        { email: 'tech@kharis.org', code: second.code })).json();
      assert.match(done.remember, /^[0-9a-f]{64}$/);

      const known = await (await call('POST', '/auth/begin',
        { email: 'tech@kharis.org', remember: done.remember })).json();
      assert.equal(known.next, 'password', 'the password is still asked for');
      assert.equal(known.known, true);

      const inNow = await (await call('POST', '/auth/password',
        { email: 'tech@kharis.org', password: 'the-owners-long-password',
          remember: done.remember })).json();
      assert.equal(inNow.next, 'in', 'and that is the second thing, so they are in');
      assert.match(inNow.token, /^[0-9a-f]{64}$/);
      assert.equal(inNow.code, undefined, 'no code to go and read');

      const wrong = await call('POST', '/auth/password',
        { email: 'tech@kharis.org', password: 'nope', remember: done.remember });
      assert.equal(wrong.status, 401, 'a known device does not excuse a wrong password');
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
      assert.deepEqual(body.missing,
        ['auth_codes', 'sessions', 'sso_handshakes', 'room_photos', 'share_links',
         'door_cards', 'remembered_devices']);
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

test('the demo account', { skip: havePostgres() ? false : 'No Postgres.' }, async t => {
  const db = DB + '_demo';
  execFileSync('dropdb', ['--if-exists', db]);
  execFileSync('createdb', [db]);
  for (const f of MIGRATIONS) psql('-q', '-v', 'ON_ERROR_STOP=1', '-d', db, '-f', f);
  psql('-q', '-v', 'ON_ERROR_STOP=1', '-d', db, '-f', 'supabase/seed.sql');

  const env = { SEATS_DATABASE_URL: `postgres:///${db}` };
  const hit = (method, path, body, token) => api.fetch(new Request('http://api.test' + path, {
    method,
    headers: { ...(body ? { 'content-type': 'application/json' } : {}),
               ...(token ? { authorization: 'Bearer ' + token } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  }), env, {});

  const sql = postgres(`postgres:///${db}`, { max: 1, onnotice: () => {} });

  try {
    await t.test('typing the address is enough, with no code at all', async () => {
      const res = await hit('POST', '/auth/begin', { email: 'demo@kharis.org' });
      const body = await res.json();
      assert.equal(body.next, 'in');
      assert.match(body.token, /^[0-9a-f]{64}$/);
      assert.equal(body.demo, true);
      assert.equal(body.person.role, 'admin',
        'a demonstration that cannot show the Approvals screen is not a demonstration');

      assert.equal((await hit('GET', '/auth/me', null, body.token)).status, 200,
        'and the pass works straight away');
    });

    await t.test('nothing else gets in that way', async () => {
      const body = await (await hit('POST', '/auth/begin', { email: 'tech@kharis.org' })).json();
      assert.equal(body.next, 'code', 'THE HOLE IS ONE ACCOUNT WIDE');
      assert.equal(body.token, undefined);
    });

    await t.test('the database refuses to let it be an Owner', async () => {
      /* An Owner appoints admins, bars people and changes what anybody may
         do. Whoever has the address is signed in, and that is not a thing to
         hand to an address. */
      await assert.rejects(
        () => sql`update public.people set role = 'owner' where is_demo`,
        /people_demo_is_never_an_owner/);
    });

    await t.test('and refuses to give it a password', async () => {
      await assert.rejects(
        () => sql`update public.people set password_hash = 'x', password_set_at = now()
                   where is_demo`,
        /people_demo_has_no_password|people_password_is_for_admins/);
    });

    await t.test('the health check will not let it be forgotten', async () => {
      const body = await (await hit('GET', '/health')).json();
      assert.ok(body.warnings?.some(w => /demo@kharis\.org signs in with no code/.test(w)),
        'a hole left open quietly is the one nobody remembers');
      assert.ok(body.warnings?.some(w => /approve or cancel a real booking/.test(w)),
        'and it says what that now costs, so nobody has to work it out');
      assert.equal(body.ok, false, 'so the portal does not report itself as well');
    });

    await t.test('unticking it on the People screen shuts it', async () => {
      await sql`update public.people set signs_in = false, barred_at = now(),
                       barred_by = (select id from public.people where role = 'owner' limit 1)
                 where is_demo`;
      const body = await (await hit('POST', '/auth/begin', { email: 'demo@kharis.org' })).json();
      assert.equal(body.next, 'code', 'no longer walks in');
      assert.equal(body.token, undefined);
    });
  } finally {
    await sql.end({ timeout: 5 });
    execFileSync('dropdb', ['--if-exists', db]);
  }
});

test('a migration skipped in the middle is noticed', { skip: havePostgres() ? false : 'No Postgres.' }, async t => {
  /* Every table can be present and the portal still broken: a migration that
     adds a column to a table that already exists leaves the table list
     complete. The health check said 'ok' while nobody could sign in. */
  const db = DB + '_gap';
  execFileSync('dropdb', ['--if-exists', db]);
  execFileSync('createdb', [db]);
  for (const f of MIGRATIONS) psql('-q', '-v', 'ON_ERROR_STOP=1', '-d', db, '-f', f);

  const env = { SEATS_DATABASE_URL: `postgres:///${db}` };
  const health = () => api.fetch(new Request('http://api.test/health'), env, {});

  try {
    await t.test('a complete database reports itself complete', async () => {
      const body = await (await health()).json();
      assert.equal(body.set_up, true);
      assert.equal(body.missingColumns, undefined);
    });

    await t.test('and one with a column missing does not', async () => {
      psql('-q', '-d', db, '-c', 'alter table public.bookings drop column ends_next_day cascade');
      const body = await (await health()).json();
      assert.equal(body.set_up, false, 'EVERY TABLE PRESENT IS NOT THE SAME AS SET UP');
      assert.deepEqual(body.missingColumns, ['bookings.ends_next_day']);
      assert.ok(body.warnings.some(w => /A migration has been skipped/.test(w)),
        'and it says what kind of problem it is');
    });
  } finally {
    execFileSync('dropdb', ['--if-exists', db]);
  }
});
