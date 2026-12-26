/* Spurgeons Hub — signing in with iKharis.
 *
 * iKharis is the church's identity system and already speaks OpenID Connect:
 * it has an authorization endpoint, a token endpoint, signing keys and its own
 * consent screen. So the Hub does not ask anybody who they are. It sends them
 * to iKharis, and iKharis says.
 *
 * The flow, in full, because the security is in the detail:
 *
 *   1. The Hub makes three secrets — a state, a nonce and a PKCE verifier —
 *      and keeps them in its own database. Only the hash of the verifier goes
 *      out, so an authorization code stolen in transit cannot be spent.
 *   2. The person goes to iKharis, signs in there, and agrees to let the Hub
 *      see their name, address and roles.
 *   3. They come back with a code. The Hub checks the state is one it issued
 *      and has not already used, swaps the code for tokens using the verifier,
 *      and checks the ID token's signature against iKharis's published keys.
 *   4. It asks /userinfo for the roles, works out what that means here, and
 *      issues its own pass.
 *
 * What the Hub never does is trust the browser. Every step above is checked
 * against something the Hub itself wrote down.
 *
 * Two deliberate choices, both the church's:
 *
 *   The role is worked out, not asked for. Whoever administers the church in
 *   iKharis is the office here, and everybody else is somebody who books a
 *   room. There is no third thing: a member, a group leader and a pastor all
 *   ask the office for a room and all wait for the same yes.
 *
 *   If the church knows you, you can use the Hub. Somebody signing in with
 *   iKharis for the first time is added and let straight in — no queue, no
 *   Owner having to tick them. Ruth's decision, and the right one for a
 *   church: the people who book rooms are the people the church already has
 *   on its books.
 *
 *   An Owner can still bar somebody, and signing in does not undo it. That
 *   is what people.barred_at is for, and it is a different thing from never
 *   having signed in — which is why it is a column of its own.
 */

import { hashToken, newToken, startSession, tidyEmail, issueCode } from './auth.js';
import { sendCode } from './mail.js';

/* How long somebody has to get through iKharis and back. Long enough to
 * find a password, short enough that a link left in a browser history is
 * worthless by the time anybody finds it. */
export const HANDSHAKE_MINUTES = 15;

/* ----------------------------------------------------------- where iKharis is */

/* The one setting. Everything else — the endpoints, the signing keys — is
 * read from iKharis itself, so moving from staging to production is this
 * line and nothing more. */
export const issuerOf = env => (env.IKHARIS_ISSUER || '').replace(/\/+$/, '');
export const ssoReady = env =>
  Boolean(issuerOf(env) && env.IKHARIS_CLIENT_ID && env.IKHARIS_CLIENT_SECRET && env.IKHARIS_REDIRECT_URI);

/* Ask iKharis where its endpoints are, rather than writing them down here.
 * Held for an hour: long enough to save a round trip on every sign-in, short
 * enough that a key rotation is picked up the same morning. */
let discovered = null;
export async function discover(env, { force = false } = {}) {
  const issuer = issuerOf(env);
  if (!issuer) throw new Error('iKharis sign-in is not set up.');
  if (!force && discovered && discovered.issuer === issuer && discovered.at > Date.now() - 3600_000) {
    return discovered.doc;
  }
  const res = await fetch(issuer + '/.well-known/openid-configuration');
  if (!res.ok) throw new Error('iKharis did not answer. Sign-in by code still works.');
  const doc = await res.json();
  if (doc.issuer !== issuer) {
    // An issuer that does not match the address it was fetched from is the
    // classic way a look-alike provider gets itself trusted.
    throw new Error('iKharis answered for a different address than the one asked.');
  }
  discovered = { issuer, doc, at: Date.now() };
  return doc;
}

/* Where people are sent to sign in.
 *
 * Normally whatever iKharis's discovery document says, because asking is
 * better than writing it down. But a provider can advertise a page it has not
 * deployed — iKharis's staging did exactly that on 14 December, pointing at
 * /oauth/authorize and serving a 404 there — and when that happens the church
 * should not have to wait for a code change to be unblocked.
 *
 * So IKHARIS_AUTHORIZE_URL overrides it. Set it and the Hub sends people
 * there instead; unset it and nothing changes. One `wrangler secret put` or a
 * line in wrangler.jsonc, no deploy of mine needed.
 */
export const authorizeUrl = (env, doc) =>
  (env.IKHARIS_AUTHORIZE_URL || '').trim() || (doc && doc.authorization_endpoint) || '';

/* Does the page we send people to actually exist?
 *
 * Ruth, 14 December: "tried to sign in through kharis — not functioning."
 *
 * iKharis's own discovery document says to send people to
 * .../oauth/authorize, and on 14 December that page answered 200 with a
 * Next.js "This page could not be found" in it. Everything else of theirs was
 * healthy — token, userinfo and the signing keys all answered properly — so
 * nothing the Hub could see was wrong, and pressing the one button on the
 * sign-in screen took somebody to a dead page with no way back.
 *
 * This file already says what should happen: "one button that goes nowhere is
 * a locked door, and the church should not be shut out of its own room
 * booking because another system is having a bad morning." It only ever
 * checked that iKharis was *set up*, which it was. So now it checks that the
 * door opens.
 *
 * A soft 404 — the 200 that is really a 404 — is what has to be caught, so
 * the body is read rather than the status trusted. Anything that is clearly a
 * not-found page counts as a shut door. Everything else is treated as open,
 * because a login page can look like almost anything and refusing to show the
 * button on a guess would be its own locked door.
 *
 * Held for five minutes. Long enough not to ask on every page load, short
 * enough that the church is not shut out of iKharis for an hour after it
 * comes back.
 */
let doorChecked = null;

export async function authorizeOpens(env, { force = false } = {}) {
  const issuer = issuerOf(env);
  if (!issuer) return { open: false, why: 'iKharis sign-in is not set up.' };
  if (!force && doorChecked && doorChecked.issuer === issuer &&
      doorChecked.at > Date.now() - 300_000) {
    return doorChecked.answer;
  }

  let answer;
  try {
    const doc = await discover(env);
    const where = authorizeUrl(env, doc);
    if (!where) {
      answer = { open: false, why: 'iKharis did not say where people should sign in.' };
    } else {
      const res = await fetch(where + (where.includes('?') ? '&' : '?') +
                              'client_id=' + encodeURIComponent(env.IKHARIS_CLIENT_ID || '') +
                              '&response_type=code', {
        redirect: 'manual',
        headers: { accept: 'text/html' },
      });
      /* The status, and nothing else.
       *
       * This used to read the page body and call it shut if it found "this
       * page could not be found" in it. That phrase ships inside the Next.js
       * error template on EVERY page of a Next.js site, rendered or not — so
       * iKharis's perfectly healthy sign-in page was read as a 404 and the
       * Hub locked the church out of its own identity system. Ruth,
       * 14 December: "before it was working then somehow its not working."
       *
       * Guessing wrong in this direction is far worse than not guessing: a
       * door wrongly called shut stops everybody, while a door wrongly called
       * open costs one press and a message. So only an answer the server
       * itself gives counts, and anything short of a refusal is open. */
      answer = res.status < 400
        ? { open: true }
        : { open: false, why: `The Kharis sign-in page answered ${res.status}.` };
    }
  } catch (e) {
    answer = { open: false, why: 'iKharis could not be reached.' };
  }

  doorChecked = { issuer, answer, at: Date.now() };
  return answer;
}

/* ------------------------------------------------------------------ PKCE */

const b64url = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes)))
  .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export const newVerifier = () => b64url(crypto.getRandomValues(new Uint8Array(32)));

export async function challengeFor(verifier) {
  return b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
}

/* --------------------------------------------------------------- step one */

/* Begin. Returns the address to send the person to. */
export async function begin(sql, env, { returnTo } = {}) {
  const doc = await discover(env);

  const state = newToken();
  const nonce = newToken();
  const verifier = newVerifier();

  await sql`
    insert into public.sso_handshakes (state, code_verifier, nonce, return_to, expires_at)
    values (${state}, ${verifier}, ${nonce}, ${returnTo || null},
            now() + ${HANDSHAKE_MINUTES + ' minutes'}::interval)`;

  const to = new URL(authorizeUrl(env, doc));
  to.searchParams.set('response_type', 'code');
  to.searchParams.set('client_id', env.IKHARIS_CLIENT_ID);
  to.searchParams.set('redirect_uri', env.IKHARIS_REDIRECT_URI);
  to.searchParams.set('scope', 'openid profile email kairos:grants');
  to.searchParams.set('state', state);
  to.searchParams.set('nonce', nonce);
  to.searchParams.set('code_challenge', await challengeFor(verifier));
  to.searchParams.set('code_challenge_method', 'S256');

  return { url: to.toString(), state };
}

/* ------------------------------------------------- checking what came back */

/* Verify the ID token against iKharis's published signing keys.
 *
 * Without this the Hub would be trusting a string the browser handed it. The
 * signature is what makes it iKharis's word rather than anybody's. */
export async function verifyIdToken(env, idToken, { nonce }) {
  const doc = await discover(env);
  const parts = String(idToken).split('.');
  const [headerB64, payloadB64, sigB64] = parts;
  // An empty signature is allowed this far on purpose, so that the 'alg: none'
  // token — a signature-free token dressed as a signed one, and the oldest
  // trick there is — is turned away by the algorithm check below and says so,
  // rather than being turned away as malformed.
  if (parts.length !== 3 || !headerB64 || !payloadB64) {
    throw new Error('iKharis sent something that is not a token.');
  }

  const un64 = s => Uint8Array.from(
    atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)),
    c => c.charCodeAt(0));
  const json = s => JSON.parse(new TextDecoder().decode(un64(s)));

  const header = json(headerB64);
  const claims = json(payloadB64);

  if (header.alg !== 'ES256') {
    throw new Error('iKharis signed that in a way the Hub does not accept.');
  }
  if (!sigB64) throw new Error('That token carries no signature at all.');

  const jwks = await (await fetch(doc.jwks_uri)).json();
  const jwk = (jwks.keys || []).find(k => k.kid === header.kid) || (jwks.keys || [])[0];
  if (!jwk) throw new Error('iKharis published no signing key.');

  const key = await crypto.subtle.importKey('jwk',
    { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y, ext: true },
    { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);

  const signed = new TextEncoder().encode(headerB64 + '.' + payloadB64);
  const good = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, un64(sigB64), signed);
  if (!good) throw new Error('That sign-in could not be shown to come from iKharis.');

  // A valid signature on somebody else's token is still somebody else's token.
  const now = Math.floor(Date.now() / 1000);
  if (claims.iss !== doc.issuer) throw new Error('That token was not issued by iKharis.');
  const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!audience.includes(env.IKHARIS_CLIENT_ID)) throw new Error('That token was issued for a different app.');
  if (typeof claims.exp !== 'number' || claims.exp < now - 60) throw new Error('That sign-in has expired.');
  if (typeof claims.iat === 'number' && claims.iat > now + 300) throw new Error('That sign-in is dated in the future.');
  if (nonce && claims.nonce !== nonce) throw new Error('That sign-in does not match the one that was started.');
  if (!claims.sub) throw new Error('iKharis did not say who that was.');

  return claims;
}

/* ------------------------------------------------------ what a role means here */

/* iKharis knows somebody is a DepartmentLeader for Music at a branch. The Hub
 * needs to know whether they may book Room 4. This is where one becomes the
 * other, and it is deliberately the only place.
 *
 * Whoever administers the church is the office here. Anybody holding any
 * functional grant runs something, so they are a group leader. Everybody else
 * is a member, which is the honest default: a member asks for a room.
 *
 * Owner is never given out by this. An Owner appoints an Owner.
 */
export function roleFor({ systemRole, grants }) {
  if (systemRole === 'admin') return 'admin';
  // Leading a department in iKharis used to make somebody a group leader
  // here, which let them book where a member could only ask. That difference
  // is gone, everybody asks the same way, so the label would now promise
  // something it does not give.
  //
  // Somebody arriving through iKharis is a user: they book their own rooms.
  // Viewer is the onsite team and is given by the office, never guessed at
  // the door. Ruth, 26 December.
  return 'user';
}

/* ------------------------------------------------------------- step two */

/* Finish. Swaps the code, works out who it is, and either issues a pass or
 * says why not.
 *
 * Returns { ok: true, token, person } or { ok: false, why, waiting? }.
 */
export async function finish(sql, env, { code, state }) {
  if (!code || !state) return { ok: false, why: 'That sign-in did not come back complete.' };

  // The state has to be one the Hub started, still live, and not already spent.
  const [hand] = await sql`
    update public.sso_handshakes set used_at = now()
     where state = ${state} and used_at is null and failed_reason is null and expires_at > now()
    returning id, code_verifier, nonce, return_to`;
  if (!hand) return { ok: false, why: 'That sign-in has expired or was already used. Try again.' };

  const fail = async why => {
    await sql`update public.sso_handshakes set used_at = null, failed_reason = ${why} where id = ${hand.id}`;
    return { ok: false, why };
  };

  const doc = await discover(env);

  // Swap the code for tokens. The verifier proves this is the same journey.
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    redirect_uri: env.IKHARIS_REDIRECT_URI,
    client_id: env.IKHARIS_CLIENT_ID,
    code_verifier: hand.code_verifier,
  });
  const tokenRes = await fetch(doc.token_endpoint, {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      authorization: 'Basic ' + btoa(`${env.IKHARIS_CLIENT_ID}:${env.IKHARIS_CLIENT_SECRET}`),
    },
    body,
  });
  if (!tokenRes.ok) {
    return fail('iKharis would not complete that sign-in.');
  }
  const tokens = await tokenRes.json();
  if (!tokens.id_token) return fail('iKharis did not say who that was.');

  let claims;
  try {
    claims = await verifyIdToken(env, tokens.id_token, { nonce: hand.nonce });
  } catch (e) {
    return fail(e.message);
  }

  // The roles come from /userinfo rather than the token, which is how iKharis
  // keeps the token small. Not fatal if it fails — they are a member until it
  // works, which errs towards less access rather than more.
  let info = {};
  try {
    const res = await fetch(doc.userinfo_endpoint, {
      headers: { authorization: 'Bearer ' + tokens.access_token },
    });
    if (res.ok) info = await res.json();
  } catch { /* a member, then */ }

  const ikharisId = String(claims.sub);
  const email = tidyEmail(info.email || claims.email);
  const name = String(info.name || claims.name || email || 'Somebody').trim();
  /* What iKharis said, and what the Hub makes of it. They used to be the same
     word, so one column held both. From 26 December they are not: iKharis
     says 'member' and the Hub makes that a user. The column named after
     iKharis keeps iKharis's own word, which is the only way the two can be
     compared when they disagree. */
  const saidThere = info.kairos_system_role ?? claims.kairos_system_role ?? null;
  const wanted = roleFor({ systemRole: saidThere, grants: info.grants });

  const person = await sql.begin(async sql => {
    // Already linked? Then it is them, whatever address they use now.
    let [row] = await sql`
      select id, name, email, role, signs_in, barred_at, verified_at from public.people
       where ikharis_id = ${ikharisId}`;

    // Not linked, but the church already knows the address — link the two
    // rather than making a second person with the same email.
    if (!row && email) {
      [row] = await sql`
        update public.people
           set ikharis_id = ${ikharisId}, ikharis_linked_at = now()
         where lower(email) = ${email} and ikharis_id is null
        returning id, name, email, role, signs_in, barred_at, verified_at`;
    }

    // Nobody at all. Add them, and let them in: if iKharis knows them, the
    // church knows them.
    if (!row) {
      if (!email) throw new Error('iKharis did not give an email address for that person.');
      [row] = await sql`
        insert into public.people (name, email, role, signs_in, ikharis_id, ikharis_linked_at)
        values (${name}, ${email}, ${wanted}, true, ${ikharisId}, now())
        returning id, name, email, role, signs_in, barred_at, verified_at`;
    }

    /* An Owner has said no. Signing in does not argue with that — which is
       the whole reason barring is a separate thing from never having been
       here before. */
    if (row.barred_at) return { ...row, barred: true };

    /* What iKharis says they are, applied — except that an Owner is never
       demoted by a sign-in, and never appointed by one either. Both are
       recorded whether or not they match, so an Owner who overrules the
       mapping leaves the difference visible rather than mysterious. */
    const apply = row.role !== 'owner' && wanted !== row.role;

    /* An address changed in iKharis is followed here.
     *
     * Without this, somebody who corrects a wrong address in iKharis would
     * keep getting the Hub's codes at the old one and never understand why —
     * which is exactly how this was found. The one case it will not do is
     * take an address somebody else in the Hub already has: that is two
     * people to be merged by a person, not a thing to decide here.
     *
     * A changed address is a changed address, so it has to be proved again.
     */
    let nowEmail = row.email;
    let reverify = false;
    if (email && email !== String(row.email).toLowerCase()) {
      const [taken] = await sql`
        select id from public.people where lower(email) = ${email} and id <> ${row.id}`;
      if (!taken) { nowEmail = email; reverify = true; }
    }

    await sql`
      update public.people
         set ikharis_seen_at = now(),
             ikharis_role = ${saidThere},
             /* What iKharis said, kept whether or not the Hub can read it.
                Its grants carry department ids with no names — iKharis signs
                its OAuth tokens one way and checks its own API another, so
                there is no looking them up. When names are added over there,
                this is what gets matched up, and nothing will have been lost
                in the meantime. */
             ikharis_grants = ${info.grants ? sql.json(info.grants) : null},
             name = ${name || row.name},
             email = ${nowEmail},
             verified_at = ${reverify ? null : row.verified_at},
             signs_in = true,
             role = ${apply ? wanted : row.role}
       where id = ${row.id}`;

    return { ...row, email: nowEmail, signs_in: true,
             verified_at: reverify ? null : row.verified_at,
             role: apply ? wanted : row.role };
  });

  /* An Owner has said no. Signing in does not argue with that. */
  if (person.barred) {
    return {
      ok: false,
      barred: true,
      why: 'Your access to room booking has been stopped. Speak to the church office.',
    };
  }

  /* The first time only, a code to the address iKharis gave.
   *
   * This is the moment the two accounts are tied together for good, and
   * everything afterwards hangs off that link. Proving the person is reading
   * that mailbox, once, is cheap at the one moment it is worth doing — and
   * it is the moment an address typed wrongly into iKharis would otherwise
   * quietly become somebody's Hub account. */
  if (!person.verified_at) {
    const code = await issueCode(sql, person.id, 'sign-in');
    const out = await sendCode(sql, env, { id: person.id, email: person.email }, code);
    return {
      ok: false,
      verify: true,
      email: person.email,
      ...(out.code ? { code: out.code } : {}),
      why: 'First time here. We have emailed a 6-digit code to ' + person.email +
           ' \u2014 type it in and you are set up.',
    };
  }

  const { token } = await startSession(sql, person.id);
  return {
    ok: true,
    token,
    returnTo: hand.return_to || null,
    person: { id: person.id, name: person.name, email: person.email, role: person.role },
  };
}
