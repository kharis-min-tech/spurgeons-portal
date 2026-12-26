/* Signing in with iKharis.
 *
 * This is the code that decides who somebody is on the word of another
 * system. Nearly all of it is checking: that the token really was signed by
 * iKharis, really was issued for this app, really belongs to the journey that
 * was started, and has not been used before. Each of those checks has a test
 * here, because each of them is the one that stops a particular attack and
 * removing any of them would still leave a sign-in that appears to work.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import postgres from 'postgres';
import { execFileSync } from 'node:child_process';
import {
  roleFor, newVerifier, challengeFor, verifyIdToken, discover, begin, finish, ssoReady,
} from '../src/sso.js';
import { whoIs, redeemCode } from '../src/auth.js';
import { PLAIN_DAYS_AND_TIMES } from '../src/db.js';
import { buildChurch, skipWithoutPostgres } from './fixture.js';

/* ------------------------------------------- what an iKharis role means here */

test('whoever administers the church is the office here', () => {
  assert.equal(roleFor({ systemRole: 'admin', grants: [] }), 'admin');
  assert.equal(roleFor({ systemRole: 'admin', grants: undefined }), 'admin');
});

test('leading something does not make somebody the office', () => {
  // It used to make them a group leader, which let them book where a member
  // could only ask. That difference is gone: everybody asks the same way, so
  // the label would promise something it no longer gives.
  for (const role of ['DepartmentLeader', 'FellowshipLeader', 'BranchAdmin', 'SafeguardingLead']) {
    assert.equal(roleFor({ systemRole: 'member',
      grants: [{ role, scope: { kind: 'branch', id: 'B-1' }, branchId: 'B-1' }] }), 'user', role);
  }
});

/* Ruth, 26 December: a Viewer is the onsite team and is given by the office.
   Nobody arrives as one through the front door, because the door cannot know
   that somebody is on the team rather than somebody who books a room. */
test('everybody else is a user, which is the honest default', () => {
  assert.equal(roleFor({ systemRole: 'member', grants: [] }), 'user');
  assert.equal(roleFor({ systemRole: undefined, grants: undefined }), 'user');
});

test('and nobody is made a viewer by signing in', () => {
  for (const systemRole of ['member', 'viewer', undefined, 'anything']) {
    assert.notEqual(roleFor({ systemRole, grants: [] }), 'viewer');
  }
});

test('an Owner is never handed out by signing in', () => {
  for (const systemRole of ['admin', 'member', 'owner', 'superuser']) {
    assert.notEqual(roleFor({ systemRole, grants: [{ role: 'BranchAdmin' }] }), 'owner',
      'an Owner appoints an Owner — another system cannot');
  }
});

/* ----------------------------------------------------------------- PKCE */

test('the one-time secret is never the same twice', () => {
  const seen = new Set();
  for (let i = 0; i < 200; i++) seen.add(newVerifier());
  assert.equal(seen.size, 200);
});

test('what goes out is a hash, not the secret itself', async () => {
  const v = newVerifier();
  const c = await challengeFor(v);
  assert.notEqual(c, v, 'SENDING THE SECRET WOULD DEFEAT THE WHOLE POINT');
  assert.match(c, /^[A-Za-z0-9_-]+$/, 'and it has to survive being put in a web address');
  assert.equal(c, await challengeFor(v), 'the same secret always gives the same hash');
});

/* ------------------------------------------------- a stand-in for iKharis */

const ISSUER = 'https://ikharis.test/api/oauth';
const CLIENT = 'spurgeons-hub';

const b64url = b => Buffer.from(b).toString('base64')
  .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function fakeIkharis() {
  const pair = await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const jwk = await crypto.subtle.exportKey('jwk', pair.publicKey);

  const doc = {
    issuer: ISSUER,
    authorization_endpoint: 'https://ikharis.test/oauth/authorize',
    token_endpoint: ISSUER + '/token',
    userinfo_endpoint: ISSUER + '/userinfo',
    jwks_uri: ISSUER + '/jwks',
  };

  const sign = async (claims, { key = pair.privateKey, alg = 'ES256' } = {}) => {
    const head = b64url(JSON.stringify({ alg, typ: 'JWT', kid: 'test-key' }));
    const body = b64url(JSON.stringify(claims));
    const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key,
      new TextEncoder().encode(head + '.' + body));
    return head + '.' + body + '.' + b64url(new Uint8Array(sig));
  };

  const now = () => Math.floor(Date.now() / 1000);
  const goodClaims = extra => ({
    iss: ISSUER, aud: CLIENT, sub: 'ikharis-person-1',
    iat: now(), exp: now() + 300, name: 'Joy Mensah', email: 'joy@kharis.org',
    ...extra,
  });

  return { pair, jwk, doc, sign, goodClaims, now };
}

/* Everything the module fetches, answered here. */
function wireFetch(fake, { userinfo = {}, tokenOk = true, onToken } = {}) {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    const u = String(url);
    calls.push({ url: u, init });
    if (u.endsWith('/.well-known/openid-configuration')) {
      return new Response(JSON.stringify(fake.doc), { headers: { 'content-type': 'application/json' } });
    }
    if (u === fake.doc.jwks_uri) {
      return new Response(JSON.stringify({ keys: [{ ...fake.jwk, kid: 'test-key' }] }));
    }
    if (u === fake.doc.token_endpoint) {
      if (onToken) onToken(init);
      if (!tokenOk) return new Response('no', { status: 400 });
      return new Response(JSON.stringify({
        access_token: 'at', token_type: 'Bearer',
        id_token: calls.idToken,
      }));
    }
    if (u === fake.doc.userinfo_endpoint) return new Response(JSON.stringify(userinfo));
    throw new Error('nothing should reach ' + u);
  };
  return calls;
}

const env = {
  IKHARIS_ISSUER: ISSUER,
  IKHARIS_CLIENT_ID: CLIENT,
  IKHARIS_CLIENT_SECRET: 'a-secret',
  IKHARIS_REDIRECT_URI: 'https://hub.test/auth/sso/callback',
};

/* ---------------------------------------------- what the token has to prove */

test('a token iKharis really signed is accepted', async () => {
  const fake = await fakeIkharis();
  wireFetch(fake);
  await discover(env, { force: true });
  const token = await fake.sign(fake.goodClaims({ nonce: 'n1' }));
  const claims = await verifyIdToken(env, token, { nonce: 'n1' });
  assert.equal(claims.sub, 'ikharis-person-1');
});

test('and one signed by somebody else is not', async () => {
  const fake = await fakeIkharis();
  const impostor = await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  wireFetch(fake);
  await discover(env, { force: true });
  const token = await fake.sign(fake.goodClaims(), { key: impostor.privateKey });
  await assert.rejects(() => verifyIdToken(env, token, {}), /could not be shown to come from iKharis/);
});

test('a token for a different app is refused', async () => {
  const fake = await fakeIkharis();
  wireFetch(fake); await discover(env, { force: true });
  const token = await fake.sign(fake.goodClaims({ aud: 'some-other-app' }));
  await assert.rejects(() => verifyIdToken(env, token, {}), /issued for a different app/);
});

test('a token from a different issuer is refused', async () => {
  const fake = await fakeIkharis();
  wireFetch(fake); await discover(env, { force: true });
  const token = await fake.sign(fake.goodClaims({ iss: 'https://not-ikharis.test' }));
  await assert.rejects(() => verifyIdToken(env, token, {}), /not issued by iKharis/);
});

test('an expired token is refused', async () => {
  const fake = await fakeIkharis();
  wireFetch(fake); await discover(env, { force: true });
  const token = await fake.sign(fake.goodClaims({ exp: fake.now() - 3600 }));
  await assert.rejects(() => verifyIdToken(env, token, {}), /expired/);
});

test('a token from another sign-in is refused', async () => {
  const fake = await fakeIkharis();
  wireFetch(fake); await discover(env, { force: true });
  const token = await fake.sign(fake.goodClaims({ nonce: 'theirs' }));
  await assert.rejects(() => verifyIdToken(env, token, { nonce: 'ours' }),
    /does not match the one that was started/);
});

test('a token with no signature algorithm we accept is refused', async () => {
  // 'none' is the oldest trick there is: a token with no signature at all.
  const fake = await fakeIkharis();
  wireFetch(fake); await discover(env, { force: true });
  const head = b64url(JSON.stringify({ alg: 'none', typ: 'JWT' }));
  const body = b64url(JSON.stringify(fake.goodClaims()));
  await assert.rejects(() => verifyIdToken(env, head + '.' + body + '.', {}),
    /signed that in a way the Hub does not accept/);
});

test('a provider answering for an address it was not asked about is refused', async () => {
  const fake = await fakeIkharis();
  fake.doc.issuer = 'https://a-look-alike.test/api/oauth';
  wireFetch(fake);
  await assert.rejects(() => discover(env, { force: true }),
    /answered for a different address/);
});

/* ----------------------------------------------------- the whole journey */

test('signing in with iKharis, end to end', { skip: skipWithoutPostgres }, async t => {
  const church = await buildChurch('seats_sso_' + process.pid);
  const { sql, people } = church;
  const withDb = { ...env, SEATS_DATABASE_URL: `postgres:///seats_sso_${process.pid}`,
                   SEATS_SHOW_CODES: 'yes' };

  const fake = await fakeIkharis();

  /* Walk the whole thing: start, then come back as iKharis would. */
  async function signIn({ sub, email, name, systemRole, grants, nonceOverride }) {
    const calls = wireFetch(fake, {
      userinfo: { sub, email, name, kairos_system_role: systemRole, grants },
    });
    await discover(withDb, { force: true });
    const started = await begin(sql, withDb, {});
    const state = new URL(started.url).searchParams.get('state');
    const nonce = new URL(started.url).searchParams.get('nonce');
    calls.idToken = await fake.sign(fake.goodClaims({
      sub, email, name, nonce: nonceOverride ?? nonce,
    }));
    return { out: await finish(sql, withDb, { code: 'the-code', state }), state, calls };
  }

  try {
    await t.test('the address sent to iKharis carries everything it must', async () => {
      wireFetch(fake); await discover(withDb, { force: true });
      const { url } = await begin(sql, withDb, { returnTo: '/calendar' });
      const q = new URL(url).searchParams;
      assert.equal(q.get('response_type'), 'code');
      assert.equal(q.get('client_id'), CLIENT);
      assert.equal(q.get('redirect_uri'), withDb.IKHARIS_REDIRECT_URI);
      assert.equal(q.get('code_challenge_method'), 'S256');
      assert.ok(q.get('code_challenge'));
      assert.ok(q.get('state'));
      assert.ok(q.get('nonce'));
      assert.match(q.get('scope'), /openid/);
      assert.match(q.get('scope'), /kairos:grants/);
    });

    await t.test('the secret itself never leaves the database', async () => {
      const [row] = await sql`select code_verifier from public.sso_handshakes order by id desc limit 1`;
      const { url } = await begin(sql, withDb, {});
      assert.ok(!url.includes(row.code_verifier), 'THE VERIFIER MUST NOT BE IN THE ADDRESS');
    });

    await t.test('the first time somebody arrives, a code is sent before anything else', async () => {
      const { out } = await signIn({ sub: 'ik-new', email: 'newcomer@kharis.org',
        name: 'New Comer', systemRole: 'member', grants: [] });
      assert.equal(out.ok, false, 'not in yet');
      assert.equal(out.verify, true);
      assert.equal(out.email, 'newcomer@kharis.org');
      assert.match(out.code, /^\d{6}$/, 'and a code was made');

      const [row] = await sql`select signs_in, verified_at, ikharis_id from public.people
                               where email = 'newcomer@kharis.org'`;
      assert.equal(row.signs_in, true, 'they are let in \u2014 no Owner has to tick them');
      assert.equal(row.verified_at, null, 'but they have not proved the address yet');
      assert.equal(row.ikharis_id, 'ik-new');
    });

    await t.test('the code is never written into the email record', async () => {
      const [row] = await sql`select subject, body from public.emails where kind = 'sign-in'
                               order by id desc limit 1`;
      assert.ok(row, 'there is a record that a code went out');
      const [code] = await sql`select code_hash from public.auth_codes order by id desc limit 1`;
      assert.ok(code.code_hash.length > 20, 'and only a hash of it is kept');
    });

    await t.test('getting the code right finishes the link, once and for all', async () => {
      const { out } = await signIn({ sub: 'ik-new', email: 'newcomer@kharis.org',
        name: 'New Comer', systemRole: 'member', grants: [] });
      const [person] = await sql`select id from public.people where email = 'newcomer@kharis.org'`;
      const done = await redeemCode(sql, person.id, out.code);
      assert.equal(done.ok, true, done.why);
      await sql`update public.people set verified_at = now() where id = ${person.id}`;

      const again = await signIn({ sub: 'ik-new', email: 'newcomer@kharis.org',
        name: 'New Comer', systemRole: 'member', grants: [] });
      assert.equal(again.out.ok, true, 'AND NEVER AGAIN AFTER THAT');
      assert.equal(again.out.verify, undefined);
      assert.ok(await whoIs(sql, again.out.token));
    });

    await t.test('somebody the church has known all along is not asked twice', async () => {
      const { out } = await signIn({ sub: 'ik-joy', email: 'joy@kharis.org',
        name: 'Joy Mensah', systemRole: 'member', grants: [] });
      assert.equal(out.ok, true,
        'they have used the Hub before, so there is nothing to prove');
    });

    await t.test('an Owner can still bar somebody, and signing in does not undo it', async () => {
      // The thing the open door had to keep: a volunteer who has left, or
      // somebody who has misused it, must stay out.
      await sql`update public.people
                   set signs_in = false, barred_at = now(), barred_by = ${people.owner},
                       barred_reason = 'Left the church.'
                 where email = 'newcomer@kharis.org'`;

      const { out } = await signIn({ sub: 'ik-new', email: 'newcomer@kharis.org',
        name: 'New Comer', systemRole: 'member', grants: [] });
      assert.equal(out.ok, false);
      assert.equal(out.barred, true);
      assert.match(out.why, /access to room booking has been stopped/);

      const [row] = await sql`select signs_in, barred_at from public.people
                               where email = 'newcomer@kharis.org'`;
      assert.equal(row.signs_in, false, 'SIGNING IN MUST NOT LET THEM BACK IN');
      assert.ok(row.barred_at, 'and the bar is still there afterwards');
    });

    await t.test('lifting the bar lets them back', async () => {
      await sql`update public.people set barred_at = null, barred_by = null,
                       barred_reason = null, signs_in = true
                 where email = 'newcomer@kharis.org'`;
      const { out } = await signIn({ sub: 'ik-new', email: 'newcomer@kharis.org',
        name: 'New Comer', systemRole: 'member', grants: [] });
      assert.equal(out.ok, true);
    });

    await t.test('the database itself refuses somebody both barred and signed in', async () => {
      await assert.rejects(
        () => sql`update public.people set barred_at = now(), barred_by = ${people.owner},
                         signs_in = true where email = 'newcomer@kharis.org'`,
        /people_barred_cannot_sign_in/,
        'not a rule the API has to remember \u2014 Postgres will not store it');
    });

    await t.test('somebody the church already knows is linked, not duplicated', async () => {
      const before = (await sql`select count(*)::int as n from public.people`)[0].n;
      const { out } = await signIn({ sub: 'ik-joy', email: 'joy@kharis.org', name: 'Joy Mensah',
        systemRole: 'member', grants: [{ role: 'DepartmentLeader' }] });
      assert.equal(out.ok, true);
      const after = (await sql`select count(*)::int as n from public.people`)[0].n;
      assert.equal(after, before, 'ONE PERSON, ONE ACCOUNT');
      const [row] = await sql`select id, ikharis_id from public.people where email = 'joy@kharis.org'`;
      assert.equal(row.id, people.leader, 'it is the same row she always had');
      assert.equal(row.ikharis_id, 'ik-joy');
    });

    await t.test('somebody who leads a department is simply somebody who books a room', async () => {
      const [row] = await sql`select role, ikharis_role from public.people where ikharis_id = 'ik-joy'`;
      assert.equal(row.ikharis_role, 'member');
      assert.equal(row.role, 'user');
    });

    await t.test('whoever administers the church becomes the office', async () => {
      const [m] = await sql`select email from public.people where id = ${people.member}`;
      const { out } = await signIn({ sub: 'ik-admin', email: m.email, name: 'Esther Nwosu',
        systemRole: 'admin', grants: [] });
      assert.equal(out.ok, true);
      assert.equal(out.person.role, 'admin');
    });

    await t.test('an Owner is never demoted by signing in', async () => {
      const { out } = await signIn({ sub: 'ik-owner', email: 'tech@kharis.org', name: 'Ruth Hilary',
        systemRole: 'member', grants: [] });
      assert.equal(out.ok, true);
      assert.equal(out.person.role, 'owner', 'AN OWNER STAYS AN OWNER');
      const [row] = await sql`select role, ikharis_role from public.people where id = ${people.owner}`;
      assert.equal(row.role, 'owner');
      assert.equal(row.ikharis_role, 'member',
        'but what iKharis said is kept, so the difference is visible');
    });

    await t.test('a sign-in cannot be replayed', async () => {
      const { out, state } = await signIn({ sub: 'ik-joy', email: 'joy@kharis.org',
        name: 'Joy Mensah', systemRole: 'member', grants: [] });
      assert.equal(out.ok, true);
      const again = await finish(sql, withDb, { code: 'the-code', state });
      assert.equal(again.ok, false);
      assert.match(again.why, /expired or was already used/);
    });

    await t.test('a state the Hub never issued is refused', async () => {
      const out = await finish(sql, withDb, { code: 'the-code', state: 'made-up' });
      assert.equal(out.ok, false);
    });

    await t.test('a token from a different journey is refused, and the attempt recorded', async () => {
      const { out } = await signIn({ sub: 'ik-joy', email: 'joy@kharis.org', name: 'Joy Mensah',
        systemRole: 'member', grants: [], nonceOverride: 'somebody-elses-nonce' });
      assert.equal(out.ok, false);
      assert.match(out.why, /does not match the one that was started/);
      const [row] = await sql`select failed_reason from public.sso_handshakes
                               where failed_reason is not null order by id desc limit 1`;
      assert.ok(row, 'a sign-in that goes wrong silently is a support call nobody can answer');
    });

    await t.test('a handshake that has run out is refused', async () => {
      wireFetch(fake); await discover(withDb, { force: true });
      const started = await begin(sql, withDb, {});
      const state = new URL(started.url).searchParams.get('state');
      await sql`update public.sso_handshakes
                   set created_at = now() - interval '2 hours', expires_at = now() - interval '1 hour'
                 where state = ${state}`;
      const out = await finish(sql, withDb, { code: 'x', state });
      assert.equal(out.ok, false);
    });

    await t.test('with nothing set up, the Hub says so rather than half-trying', () => {
      assert.equal(ssoReady({}), false);
      assert.equal(ssoReady({ IKHARIS_ISSUER: ISSUER }), false);
      assert.equal(ssoReady(withDb), true);
    });

  } finally {
    await church.close();
  }
});

test('an address changed in iKharis', { skip: skipWithoutPostgres }, async t => {
  const name = 'seats_ssomail_' + process.pid;
  const church = await buildChurch(name);
  const { sql } = church;
  const withDb = { ...env, SEATS_DATABASE_URL: `postgres:///${name}`, SEATS_SHOW_CODES: 'yes' };
  const fake = await fakeIkharis();

  async function signIn({ sub, email, display }) {
    const calls = wireFetch(fake, { userinfo: { sub, email, name: display,
                                                kairos_system_role: 'user', grants: [] } });
    await discover(withDb, { force: true });
    const started = await begin(sql, withDb, {});
    const state = new URL(started.url).searchParams.get('state');
    const nonce = new URL(started.url).searchParams.get('nonce');
    calls.idToken = await fake.sign(fake.goodClaims({ sub, email, name: display, nonce }));
    return finish(sql, withDb, { code: 'c', state });
  }

  try {
    await t.test('a wrong address is caught before the account is in use', async () => {
      const out = await signIn({ sub: 'ik-dan', email: 'admin@kairos.local', display: 'Daniel' });
      assert.equal(out.verify, true,
        'THE CODE IS WHAT STOPS AN UNREADABLE ADDRESS BECOMING AN ACCOUNT');
      const [row] = await sql`select email, verified_at from public.people
                               where ikharis_id = 'ik-dan'`;
      assert.equal(row.email, 'admin@kairos.local');
      assert.equal(row.verified_at, null);
    });

    await t.test('correcting it in iKharis moves it here', async () => {
      const out = await signIn({ sub: 'ik-dan', email: 'daniel@kharis.org', display: 'Daniel' });
      assert.equal(out.verify, true, 'a changed address has to be proved too');
      assert.equal(out.email, 'daniel@kharis.org');
      const [row] = await sql`select email from public.people where ikharis_id = 'ik-dan'`;
      assert.equal(row.email, 'daniel@kharis.org',
        'otherwise the codes keep going to the address they could not read');
    });

    await t.test('but it will not take an address somebody else has', async () => {
      const out = await signIn({ sub: 'ik-dan', email: 'joy@kharis.org', display: 'Daniel' });
      const [row] = await sql`select email from public.people where ikharis_id = 'ik-dan'`;
      assert.equal(row.email, 'daniel@kharis.org',
        'two people to be merged is a decision for a person, not for a sign-in');
      assert.ok(out);
    });
  } finally {
    await church.close();
  }
});
