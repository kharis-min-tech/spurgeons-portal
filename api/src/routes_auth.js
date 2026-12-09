/* Spurgeons Hub — the sign-in routes.
 *
 * Three steps, matching the screens the portal already has: an address, then a
 * password if they are an admin, then a 6-digit code.
 *
 * The rule running through all of it: the portal's answer never reveals
 * whether an address belongs to somebody. 'No account with that address' is a
 * way to read the church directory one guess at a time. Every path here ends
 * the same way for a stranger as for a member — the code simply never arrives.
 */

import { json, refuse, bodyOf, tokenFrom } from './http.js';
import { sendCode } from './mail.js';
import {
  beginSignIn, passwordIsRight, issueCode, redeemCode,
  whoIs, endSession, tidyEmail,
} from './auth.js';

/* Step one. Which box does the portal show next? */
export async function begin(sql, env, request) {
  const { email } = await bodyOf(request);
  if (!tidyEmail(email)) return refuse('Type your email address or mobile number.');

  const { method, person } = await beginSignIn(sql, email);

  // Somebody who signs in with a code gets one now. A stranger gets the same
  // wait and the same words, and no email.
  if (method === 'code' && person) {
    const code = await issueCode(sql, person.id, 'sign-in');
    const out = await sendCode(sql, env, person, code);
    return json({ ok: true, next: 'code', ...(out.code ? { code: out.code } : {}) });
  }
  if (method === 'code') return json({ ok: true, next: 'code' });

  return json({ ok: true, next: 'password' });
}

/* Step two, for an admin. Right password, and a code goes out. */
export async function password(sql, env, request) {
  const { email, password: given } = await bodyOf(request);
  const { person } = await beginSignIn(sql, email);

  const right = person ? await passwordIsRight(person, given) : false;
  if (!right) return refuse('That password is not right.', 401);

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

  return json({
    ok: true,
    token: out.token,
    person: { id: person.id, name: person.name, email: tidyEmail(email), role: person.role },
  });
}

/* Who is holding this pass? The portal asks on every reload, so a pass that
 * has been cancelled puts somebody back on the sign-in page straight away. */
export async function me(sql, request, who) {
  if (!who) return refuse('You are not signed in.', 401);
  const [row] = await sql`
    select p.id, p.name, p.email, p.role,
           coalesce(array_agg(d.name order by d.name) filter (where d.name is not null), '{}') as departments
      from public.people p
      left join public.person_departments pd on pd.person_id = p.id
      left join public.departments d on d.id = pd.department_id
     where p.id = ${who.id}
     group by p.id`;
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
