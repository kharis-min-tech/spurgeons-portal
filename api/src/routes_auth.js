/* Spurgeons Hub — the sign-in routes.
 *
 * Three steps, matching the screens the portal already has: an address, then a
 * password if they are an admin, then a 6-digit code.
 *
 * The rule running through all of it: the answer never reveals whether an
 * address belongs to somebody — that would be a way to read the church
 * directory one guess at a time. An address nobody has makes itself an
 * account on the way past, so a stranger gets a code of their own.
 */

import { json, refuse, bodyOf, tokenFrom } from './http.js';
import { judgeEmail } from './email.js';
import { sendCode } from './mail.js';
import {
  beginSignIn, passwordIsRight, issueCode, redeemCode,
  whoIs, endSession, tidyEmail, startSession, admit,
  rememberDevice, deviceRemembered,
} from './auth.js';

/* Step one. Which box does the portal show next? */
export async function begin(sql, env, request) {
  const { email, remember } = await bodyOf(request);
  if (!tidyEmail(email)) return refuse('Type your email address.');

  const { method, person } = await beginSignIn(sql, email);

  /* A code the first time, and not again on the device that answered it. The
     device is recognised, never the address. An admin still gives their
     password: this takes away the code, not the password. */
  if (person && remember && method !== 'open' &&
      await deviceRemembered(sql, person.id, remember)) {
    if (method === 'password') {
      return json({ ok: true, next: 'password', known: true });
    }
    const { token } = await startSession(sql, person.id);
    return json({
      ok: true, next: 'in', token,
      person: { id: person.id, name: person.name, email: person.email, role: person.role },
    });
  }

  /* The demo account. Straight in, no code — which is why the database
     refuses to let it be anything but an ordinary person, and why the
     health check says out loud that one is open. */
  if (method === 'open' && person) {
    const { token } = await startSession(sql, person.id);
    return json({
      ok: true, next: 'in', token,
      person: { id: person.id, name: person.name, email: person.email, role: person.role },
      demo: true,
    });
  }

  // Somebody the church already knows gets a code now.
  if (method === 'code' && person) {
    const code = await issueCode(sql, person.id, 'sign-in');
    const out = await sendCode(sql, env, person, code);
    return json({ ok: true, next: 'code', ...(out.code ? { code: out.code } : {}) });
  }

  /* Nobody of that address yet, so make the account and send the code. A
     barred or switched-off address is already in the table, so admit() makes
     nothing and the silence stays. */
  if (method === 'code' && !person) {
    /* Judged here and nowhere else on this path, so that somebody who really
       is at a near-miss domain is never second-guessed once they have an
       account. The cost is that a near-miss domain tells a stranger the
       address is not known; the alternative is a member whose code goes
       quietly nowhere for ever, which is the bug Ruth found. */
    const verdict = judgeEmail(email);
    if (!verdict.ok) {
      return refuse(verdict.why, 400, verdict.meant ? { meant: verdict.meant } : {});
    }

    const newcomer = await admit(sql, env, email);
    if (newcomer) {
      const code = await issueCode(sql, newcomer.id, 'sign-in');
      const out = await sendCode(sql, env, newcomer, code);
      return json({ ok: true, next: 'code', ...(out.code ? { code: out.code } : {}) });
    }
  }

  if (method === 'code') return json({ ok: true, next: 'code' });

  return json({ ok: true, next: 'password' });
}

/* Step two, for an admin. A code goes out, unless this device has already
 * answered one — then the password was the second thing. */
export async function password(sql, env, request) {
  const { email, password: given, remember } = await bodyOf(request);
  const { person } = await beginSignIn(sql, email);

  const right = person ? await passwordIsRight(person, given) : false;
  if (!right) return refuse('That password is not right.', 401);

  if (remember && await deviceRemembered(sql, person.id, remember)) {
    const { token } = await startSession(sql, person.id);
    return json({
      ok: true, next: 'in', token,
      person: { id: person.id, name: person.name, email: person.email, role: person.role },
    });
  }

  const code = await issueCode(sql, person.id, 'second-step');
  const out = await sendCode(sql, env, person, code);
  return json({ ok: true, next: 'code', ...(out.code ? { code: out.code } : {}) });
}

/* Send the code again. Same answer whoever asks. */
export async function again(sql, env, request) {
  const { email } = await bodyOf(request);
  const { person } = await beginSignIn(sql, email);
  if (!person) return json({ ok: true, next: 'code' });

  const code = await issueCode(sql, person.id, person.password_hash ? 'second-step' : 'sign-in');
  const out = await sendCode(sql, env, person, code);
  return json({ ok: true, next: 'code', ...(out.code ? { code: out.code } : {}) });
}

/* Step three. The code, and the pass if it is right. */
export async function verify(sql, env, request) {
  const { email, code } = await bodyOf(request);
  const { person } = await beginSignIn(sql, email);

  // A stranger gets the same words somebody with a wrong code gets.
  if (!person) return refuse('That code is not right.', 401);
  if (!/^\d{6}$/.test(String(code || ''))) return refuse('Type all six digits.', 400);

  const out = await redeemCode(sql, person.id, String(code));
  if (!out.ok) return refuse(out.why, 401);

  // Getting a code right is what proves somebody reads that mailbox. After
  // the first time, signing in with iKharis is enough on its own.
  await sql`update public.people set verified_at = coalesce(verified_at, now())
             where id = ${person.id}`;

  // This device has answered a code, so it is not asked again.
  const { remember } = await rememberDevice(
    sql, person.id, request.headers.get('user-agent'));

  return json({
    ok: true,
    token: out.token,
    remember,
    person: { id: person.id, name: person.name, email: tidyEmail(email), role: person.role },
  });
}

/* Who is holding this pass? The portal asks on every reload, so a pass that
 * has been cancelled puts somebody back on the sign-in page straight away. */
export async function me(sql, request, who) {
  if (!who) return refuse('You are not signed in.', 401);
  const [row] = await sql`
    select id, name, email, role from public.people where id = ${who.id}`;
  return json({ ok: true, person: row });
}

/* Signing out. 'everywhere' is for a lost phone. */
export async function signOut(sql, request, who) {
  const token = tokenFrom(request);
  if (!token) return refuse('You are not signed in.', 401);
  const { everywhere } = await bodyOf(request);
  await endSession(sql, token, everywhere === true);
  return json({ ok: true });
}

/* Hand the router the person holding the pass, or null. */
export const signedInAs = (sql, request) => whoIs(sql, tokenFrom(request));
