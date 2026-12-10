/* Signing in — what it lets through, and what it does not.
 *
 * The half that needs no database runs anywhere. The half that does builds a
 * scratch one, the same way the schema tests do, and throws it away after.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import {
  hashPassword, checkPassword, newCode, newToken, hashToken, tidyEmail,
  beginSignIn, passwordIsRight, issueCode, redeemCode, startSession,
  whoIs, endSession, CODE_MAX_ATTEMPTS,
} from '../src/auth.js';

/* ------------------------------------------------------- no database needed */

test('a password is never kept as it was typed', async () => {
  const stored = await hashPassword('a-good-long-password');
  assert.ok(!stored.includes('a-good-long-password'), 'the password is in the stored value');
  assert.match(stored, /^pbkdf2-sha256\$\d+\$/);
});

test('the right password is accepted and a wrong one is not', async () => {
  const stored = await hashPassword('a-good-long-password');
  assert.equal(await checkPassword('a-good-long-password', stored), true);
  assert.equal(await checkPassword('a-good-long-passwore', stored), false);
  assert.equal(await checkPassword('', stored), false);
  assert.equal(await checkPassword('a-good-long-password ', stored), false);
});

test('the same password hashed twice gives two different values', async () => {
  // Without this, two people with the same password are visibly the same in
  // the table, and one cracked password is two accounts.
  assert.notEqual(await hashPassword('the-same-password'), await hashPassword('the-same-password'));
});

test('a password too short to be worth having is refused outright', async () => {
  await assert.rejects(() => hashPassword('short'), /ten characters/);
});

test('a garbled stored password is refused, not crashed on', async () => {
  for (const junk of ['', 'nonsense', 'md5$x$y$z', null, undefined, 42]) {
    assert.equal(await checkPassword('anything', junk), false, String(junk) + ' should be refused');
  }
});

test('a code is always six digits', () => {
  for (let i = 0; i < 500; i++) assert.match(newCode(), /^\d{6}$/);
});

test('codes are not all the same, and not in a pattern', () => {
  const seen = new Set();
  for (let i = 0; i < 300; i++) seen.add(newCode());
  assert.ok(seen.size > 250, 'only ' + seen.size + ' different codes in 300 — not random enough');
});

test('two passes are never the same', () => {
  const seen = new Set();
  for (let i = 0; i < 200; i++) seen.add(newToken());
  assert.equal(seen.size, 200);
  assert.match(newToken(), /^[0-9a-f]{64}$/);
});

test('an email is matched however it was typed', () => {
  for (const written of ['Tech@Kharis.org', '  tech@kharis.org  ', 'TECH@KHARIS.ORG']) {
    assert.equal(tidyEmail(written), 'tech@kharis.org');
  }
});

/* ---------------------------------------------------------- against a database */

const root = fileURLToPath(new URL('../../', import.meta.url));
const MIGRATIONS = readdirSync(root + 'supabase/migrations')
  .filter(f => f.endsWith('.sql')).sort().map(f => 'supabase/migrations/' + f);
const DB = 'seats_auth_' + process.pid;
const psql = (...args) => execFileSync('psql', args, { cwd: root, encoding: 'utf8', stdio: ['ignore','pipe','pipe'] });

function havePostgres() {
  try { psql('-lqt', 'postgres'); return true; } catch { return false; }
}

const skip = havePostgres() ? false : 'No Postgres on this machine.';

test('signing in, end to end', { skip }, async t => {
  execFileSync('dropdb', ['--if-exists', DB]);
  execFileSync('createdb', [DB]);
  for (const f of MIGRATIONS) psql('-q', '-v', 'ON_ERROR_STOP=1', '-d', DB, '-f', f);
  psql('-q', '-v', 'ON_ERROR_STOP=1', '-d', DB, '-f', 'supabase/seed.sql');

  const sql = postgres(`postgres:///${DB}`, { max: 1, onnotice: () => {} });

  try {
    // The Owner is the only person the seed puts in, and has no password yet.
    await t.test('somebody with no password is sent to the code step', async () => {
      const { method, person } = await beginSignIn(sql, 'tech@kharis.org');
      assert.equal(method, 'code');
      assert.equal(person.role, 'owner');
    });

    await t.test('an address nobody has is not told it is unknown', async () => {
      const { method, person } = await beginSignIn(sql, 'nobody@example.com');
      assert.equal(person, null, 'there is no such person');
      assert.equal(method, 'code', 'but the portal answers exactly as it does for a real one');
    });

    await t.test('somebody not yet allowed to sign in cannot', async () => {
      await sql`insert into public.people (name, email, role, signs_in)
                values ('Not Yet', 'notyet@kharis.org', 'member', false)`;
      const { person } = await beginSignIn(sql, 'notyet@kharis.org');
      assert.equal(person, null, 'a person an Owner has not switched on must not get in');
    });

    // Give the Owner a password, as the People screen would.
    const [owner] = await sql`select id from public.people where email = 'tech@kharis.org'`;
    const stored = await hashPassword('the-owners-long-password');
    await sql`update public.people set password_hash = ${stored}, password_set_at = now()
               where id = ${owner.id}`;

    await t.test('an admin with a password is sent to the password step', async () => {
      const { method } = await beginSignIn(sql, 'tech@kharis.org');
      assert.equal(method, 'password');
    });

    await t.test('the password is checked against the account', async () => {
      const { person } = await beginSignIn(sql, 'tech@kharis.org');
      assert.equal(await passwordIsRight(person, 'the-owners-long-password'), true);
      assert.equal(await passwordIsRight(person, 'not-the-password'), false);
    });

    await t.test('the right code lets them in', async () => {
      const code = await issueCode(sql, owner.id, 'second-step');
      const out = await redeemCode(sql, owner.id, code);
      assert.equal(out.ok, true, out.why);
      assert.match(out.token, /^[0-9a-f]{64}$/);
    });

    await t.test('a code cannot be used twice', async () => {
      const code = await issueCode(sql, owner.id);
      assert.equal((await redeemCode(sql, owner.id, code)).ok, true);
      const again = await redeemCode(sql, owner.id, code);
      assert.equal(again.ok, false);
      assert.match(again.why, /run out/);
    });

    await t.test('guessing is stopped after three tries', async () => {
      const code = await issueCode(sql, owner.id);
      const wrong = code === '000000' ? '111111' : '000000';
      for (let i = 0; i < CODE_MAX_ATTEMPTS; i++) {
        assert.equal((await redeemCode(sql, owner.id, wrong)).ok, false);
      }
      // Even the real code is no good now — the attempt count is spent.
      const out = await redeemCode(sql, owner.id, code);
      assert.equal(out.ok, false, 'a code must stop working after three wrong guesses');
      assert.match(out.why, /Too many tries/);
    });

    await t.test('asking for a new code kills the old one', async () => {
      const first = await issueCode(sql, owner.id);
      await issueCode(sql, owner.id);
      const out = await redeemCode(sql, owner.id, first);
      assert.equal(out.ok, false, 'the older code must not still work');
    });

    await t.test('three minutes means three minutes', async () => {
      /* Somebody of their own, with no codes behind them: redeeming looks at
         the newest code a person has, so a test that winds one backwards
         past the others would be testing the wrong row. */
      const [clock] = await sql`insert into public.people (name, email, role, signs_in)
                                values ('Clock Watcher', 'clock@kharis.org', 'member', true)
                                returning id`;
      const age = async (mins, secs) => sql`
        update public.auth_codes
           set created_at = created_at - (${mins + ' minutes ' + secs + ' seconds'})::interval,
               expires_at = expires_at - (${mins + ' minutes ' + secs + ' seconds'})::interval
         where person_id = ${clock.id} and used_at is null`;

      let code = await issueCode(sql, clock.id);
      await age(2, 50);
      assert.equal((await redeemCode(sql, clock.id, code)).ok, true,
        'a code two minutes fifty old still works');

      code = await issueCode(sql, clock.id);
      await age(3, 10);
      const out = await redeemCode(sql, clock.id, code);
      assert.equal(out.ok, false, 'AND THREE MINUTES AND TEN SECONDS DOES NOT');
      assert.match(out.why, /run out/);
    });

    await t.test('a code that has run out does not work', async () => {
      const code = await issueCode(sql, owner.id);
      // Wind the whole row back rather than setting an expiry before its own
      // making — the schema refuses that, and rightly: it is not a thing that
      // can happen. This is what twenty minutes passing looks like.
      await sql`update public.auth_codes
                   set created_at = now() - interval '20 minutes',
                       expires_at = now() - interval '10 minutes'
                 where person_id = ${owner.id} and used_at is null`;
      assert.equal((await redeemCode(sql, owner.id, code)).ok, false);
    });

    await t.test('a pass says who is holding it', async () => {
      const { token } = await startSession(sql, owner.id);
      const who = await whoIs(sql, token);
      assert.equal(who.email, 'tech@kharis.org');
      assert.equal(who.role, 'owner');
    });

    await t.test('a made-up pass is nobody', async () => {
      assert.equal(await whoIs(sql, newToken()), null);
      assert.equal(await whoIs(sql, ''), null);
      assert.equal(await whoIs(sql, null), null);
    });

    await t.test('signing out ends the pass at once', async () => {
      const { token } = await startSession(sql, owner.id);
      assert.ok(await whoIs(sql, token));
      await endSession(sql, token);
      assert.equal(await whoIs(sql, token), null);
    });

    await t.test('signing out everywhere ends every pass they hold', async () => {
      const a = (await startSession(sql, owner.id)).token;
      const b = (await startSession(sql, owner.id)).token;
      await endSession(sql, a, true);
      assert.equal(await whoIs(sql, a), null);
      assert.equal(await whoIs(sql, b), null, 'the other device must be signed out too');
    });

    await t.test('a pass that has run out is nobody', async () => {
      const { token } = await startSession(sql, owner.id);
      await sql`update public.sessions
                   set created_at = now() - interval '13 hours',
                       expires_at = now() - interval '1 hour'
                 where ended_at is null`;
      assert.equal(await whoIs(sql, token), null);
    });

    await t.test('taking away access takes away the pass, at once', async () => {
      // An Owner switching somebody off must not have to wait for their pass
      // to run out. This is the whole reason the pass is one the database
      // knows about rather than a signed one.
      const [m] = await sql`insert into public.people (name, email, role, signs_in)
                            values ('Temp Person', 'temp@kharis.org', 'member', true)
                            returning id`;
      const { token } = await startSession(sql, m.id);
      assert.ok(await whoIs(sql, token), 'they should be able to work');
      await sql`update public.people set signs_in = false where id = ${m.id}`;
      assert.equal(await whoIs(sql, token), null, 'and be out the moment access is removed');
    });

    await t.test('the role on the pass is whatever the role is now', async () => {
      const [m] = await sql`insert into public.people (name, email, role, signs_in)
                            values ('Promoted', 'promoted@kharis.org', 'member', true)
                            returning id`;
      const { token } = await startSession(sql, m.id);
      assert.equal((await whoIs(sql, token)).role, 'member');
      await sql`update public.people set role = 'leader' where id = ${m.id}`;
      assert.equal((await whoIs(sql, token)).role, 'leader', 'a role change must apply straight away');
    });

    await t.test('a member cannot be given a password', async () => {
      const [m] = await sql`insert into public.people (name, email, role)
                            values ('Just A Member', 'jam@kharis.org', 'member') returning id`;
      await assert.rejects(
        () => sql`update public.people set password_hash = 'x', password_set_at = now() where id = ${m.id}`,
        /people_password_is_for_admins/,
        'the database itself must refuse this, not just the API');
    });

  } finally {
    await sql.end({ timeout: 5 });
    execFileSync('dropdb', ['--if-exists', DB]);
  }
});
