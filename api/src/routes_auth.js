/* Spurgeons Hub — the sign-in routes.
 *
 * Three steps, matching the screens the portal already has: an address, then a
 * password if they are an admin, then a 6-digit code.
 *
 * The rule running through all of it: the portal's answer never reveals
 * whether an address belongs to somebody. 'No account with that address' is a
 * way to read the church directory one guess at a time, so every path here
 * answers a stranger in the same words it answers a member.
 *
 * Which used to mean the code never arrived for anybody the office had not
 * already added. It does now: an address nobody has makes itself an account
 * on the way past, and the code goes to it. Reading that mailbox is still the
 * only way anybody gets in. See admit() in auth.js and migration 0018.
 */

import { json, refuse, bodyOf, tokenFrom } from './http.js';
import { sendCode } from './mail.js';
import {
  beginSignIn, passwordIsRight, issueCode, redeemCode,
  whoIs, endSession, tidyEmail, startSession, admit,
  rememberDevice, deviceRemembered,
} from './auth.js';

/* Step one. Which box does the portal show next? */
export async function begin(sql, env, request) {
  const { email, remember } = await bodyOf(request);
  if (!tidyEmail(email)) return refuse('Type your email address or mobile number.');

  const { method, person } = await beginSignIn(sql, email);

  /* A code the first time, and not again on the device that answered it.
   *
   * Ruth, 10 Dec: once is fine, every morning is not. A pass lasts twelve
   * hours, so before this the office typed a code every day for ever.
   *
   * What is recognised is the device, not the address — this browser is
   * holding a token it earned by answering a code, for this person. An
   * address on its own is never enough, because everybody's address is on
   * the church's website. See auth.js and migration 0019.
   *
   * An admin still gives their password. This takes away the code, not the
   * password: they can change anybody's booking, so two things is the rule.
   */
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

  /* Nobody of that address yet. Anybody who can read their own email may use
     the Hub, so the account is made now and the code goes out as it does for
     everybody else. The address still has to be read for anybody to get in.

     An address an Owner has barred, or switched off, is already in the people
     table — so nothing is made, and the silence it used to get it still gets.
     See auth.js and migration 0018. */
  if (method === 'code' && !person) {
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

/* Step two, for an admin. Right password, and a code goes out — unless this
 * device has already answered one, in which case the password was the second
 * thing and they are in. */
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

  /* And this device has now answered a code, so it is not asked again. The
     browser keeps the token; the database only ever sees its hash. */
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
