/* Spurgeons Hub — proving who somebody is.
 *
 * From the build plan: members and group leaders get a 6-digit code, because a
 * password nobody can remember is the biggest single cause of support calls.
 * Admins give a password AND a code, because they can change anybody's booking.
 *
 * This is Kharis Login's job in the end. Until Login exists, the Hub does it in
 * the shape Login will take over: somebody proves who they are, and gets a pass.
 * When Login lands, the proving moves and the pass stays.
 *
 * One departure from the build plan, deliberately. The plan describes a signed
 * pass that expires in fifteen minutes and renews itself, so a stolen one is
 * worthless quickly. What is here instead is a pass the database knows about,
 * which lasts longer but can be cancelled the moment an Owner removes somebody.
 * A signed pass cannot be cancelled — it is valid until it expires, whatever
 * anybody does. For one church with one API, being able to lock somebody out
 * this minute is worth more than saving a lookup. When there are three apps
 * trusting one Login, that trade changes and so should this.
 *
 * Nothing here keeps a password or a code as it was typed.
 */

const enc = new TextEncoder();

/* How long things last. */
export const CODE_LIFE_MINUTES = 10;
export const CODE_MAX_ATTEMPTS = 3;
export const SESSION_HOURS = 12;

/* Rolling: using it puts the six months back, so a computer in daily use is
 * never asked again and one left in a drawer stops working. */
export const REMEMBER_DAYS = 180;

/* Passwords are hashed slowly on purpose. A fast hash is a list of passwords
 * to anybody who gets the table; a slow one is a year of computer time per
 * password. 210,000 rounds is OWASP's figure for PBKDF2-SHA256. */
const PBKDF2_ROUNDS = 210000;

const b64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const hex = bytes => [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, '0')).join('');

async function pbkdf2(password, salt, rounds) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  return crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: rounds, hash: 'SHA-256' }, key, 256);
}

/* Store a password. The result carries its own salt and round count, so a
 * password hashed today still checks out after the numbers here are raised. */
export async function hashPassword(password) {
  if (typeof password !== 'string' || password.length < 10) {
    throw new Error('A password needs to be at least ten characters.');
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const bits = await pbkdf2(password, salt, PBKDF2_ROUNDS);
  return `pbkdf2-sha256$${PBKDF2_ROUNDS}$${b64(salt)}$${b64(bits)}`;
}

/* Compare without leaking how much of it was right. A comparison that stops at
 * the first wrong character tells a patient attacker how far they got. */
export function sameBytes(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export async function checkPassword(password, stored) {
  if (typeof stored !== 'string') return false;
  const [scheme, rounds, salt, want] = stored.split('$');
  if (scheme !== 'pbkdf2-sha256') return false;
  const got = await pbkdf2(String(password), unb64(salt), Number(rounds));
  return sameBytes(new Uint8Array(got), unb64(want));
}

/* A 6-digit code, evenly spread. Math.random is not used anywhere a person
 * could be let in by guessing. */
export function newCode() {
  const n = crypto.getRandomValues(new Uint32Array(1))[0] % 1000000;
  return String(n).padStart(6, '0');
}

/* Codes and session tokens are hashed plainly — they are short-lived and
 * already unguessable, so the slow hash a password needs would only make
 * every page load slower. */
export async function hashToken(token) {
  return hex(await crypto.subtle.digest('SHA-256', enc.encode(String(token))));
}

/* A session token. 32 random bytes — not guessable in the life of the church. */
export function newToken() {
  return hex(crypto.getRandomValues(new Uint8Array(32)));
}

/* Normalise what somebody typed into the email box. */
export const tidyEmail = s => String(s || '').trim().toLowerCase();

/* --------------------------------------------------------------- the flow */

/* Step one: who is this, and how do they prove it?
 *
 * The answer is deliberately the same shape whether or not the account exists.
 * Telling somebody 'no account with that address' hands anybody who asks a way
 * to find out who is in the church directory, one address at a time. The
 * portal says the same thing either way and the code simply never arrives.
 */
export async function beginSignIn(sql, email) {
  const who = tidyEmail(email);
  const [person] = await sql`
    select id, name, email, role, signs_in, password_hash, email_prefs, is_demo
      from public.people where lower(email) = ${who} limit 1`;

  if (!person || !person.signs_in) return { method: 'code', person: null };

  /* The demo account walks in. There is no code and no mailbox behind it —
     that is the whole point of it, and the reason the database will not let
     it be an admin or an owner. See 0013. */
  if (person.is_demo) return { method: 'open', person };

  return { method: person.password_hash ? 'password' : 'code', person };
}

/* ------------------------------------------------- making oneself known */

/* An address nobody has makes itself an account when it asks for a code. The
 * code is still the proof. See migration 0018. */

/* Not a security boundary — the code is that. It stops made-up addresses
 * filling the directory or spending the day's email allowance. */
export const NEWCOMERS_AN_HOUR = 20;

/* SEATS_SIGN_IN_DOMAINS empty means anybody. A list narrows it; subdomains of
 * anything listed count. */
export function mayJoin(env, email) {
  const at = String(email).lastIndexOf('@');
  if (at < 1) return false;
  const domain = String(email).slice(at + 1);
  const allowed = String(env.SEATS_SIGN_IN_DOMAINS || '')
    .split(',').map(d => d.trim().toLowerCase()).filter(Boolean);
  if (!allowed.length) return true;
  return allowed.some(d => domain === d || domain.endsWith('.' + d));
}

/* 'rose.smith@kharis.org' -> 'Rose Smith'. A guess, meant to be corrected. */
export function nameFrom(email) {
  const local = String(email).slice(0, String(email).lastIndexOf('@'));
  const words = local.replace(/[0-9]+$/, '').split(/[._+-]+/).filter(Boolean)
    .map(w => w.charAt(0).toUpperCase() + w.slice(1));
  return words.join(' ').slice(0, 60) || 'Somebody';
}

/* Returns the new person, or null to go on saying nothing.
 *
 * The insert does nothing if the address is already here, which is what keeps
 * barring and switched-off accounts standing. */
export async function admit(sql, env, email) {
  const who = tidyEmail(email);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(who)) return null;
  if (!mayJoin(env, who)) return null;

  const [{ lately }] = await sql`
    select count(*)::int as lately from public.people
     where signed_up_at > now() - interval '1 hour'`;
  if (lately >= NEWCOMERS_AN_HOUR) return null;

  // A member, and nothing more.
  const [made] = await sql`
    insert into public.people (name, email, role, signs_in, signed_up_at)
    values (${nameFrom(who)}, ${who}, 'member', true, now())
    on conflict (lower(email)) do nothing
    returning id, name, email, role, signs_in, password_hash, email_prefs, is_demo`;
  return made || null;
}

/* Step two, for an admin: the password. */
export async function passwordIsRight(person, password) {
  if (!person || !person.password_hash) return false;
  return checkPassword(password, person.password_hash);
}

/* Make a code and record it. Returns the code so the caller can send it;
 * nothing ever writes it down. */
export async function issueCode(sql, personId, purpose = 'sign-in') {
  const code = newCode();
  const code_hash = await hashToken(code);
  // Any code already outstanding for this person is spent. Two live codes
  // means a code that arrived is refused because a newer one exists, which
  // looks like a broken portal.
  await sql`
    update public.auth_codes set used_at = now()
     where person_id = ${personId} and used_at is null and expires_at > now()`;
  await sql`
    insert into public.auth_codes (person_id, code_hash, purpose, expires_at)
    values (${personId}, ${code_hash}, ${purpose},
            now() + ${CODE_LIFE_MINUTES + ' minutes'}::interval)`;
  return code;
}

/* Step three: the code, and the pass if it is right.
 *
 * Returns { ok: true, token, person } or { ok: false, why }. 'why' is for the
 * screen, and says enough to be useful without saying whether the address was
 * one we know.
 */
export async function redeemCode(sql, personId, code) {
  const [row] = await sql`
    select id, code_hash, attempts, expires_at, used_at
      from public.auth_codes
     where person_id = ${personId}
     order by created_at desc limit 1`;

  if (!row || row.used_at || row.expires_at <= new Date()) {
    return { ok: false, why: 'That code has run out. Ask for a new one.' };
  }
  if (row.attempts >= CODE_MAX_ATTEMPTS) {
    return { ok: false, why: 'Too many tries. Ask for a new code.' };
  }

  const right = sameBytes(enc.encode(await hashToken(code)), enc.encode(row.code_hash));
  if (!right) {
    await sql`update public.auth_codes set attempts = attempts + 1 where id = ${row.id}`;
    const left = CODE_MAX_ATTEMPTS - row.attempts - 1;
    return {
      ok: false,
      why: left > 0 ? `That code is not right. ${left} ${left === 1 ? 'try' : 'tries'} left.`
                    : 'That code is not right. Ask for a new one.',
    };
  }

  await sql`update public.auth_codes set used_at = now() where id = ${row.id}`;
  return { ok: true, ...(await startSession(sql, personId)) };
}

/* The pass itself. */
export async function startSession(sql, personId) {
  const token = newToken();
  const token_hash = await hashToken(token);
  await sql`
    insert into public.sessions (person_id, token_hash, expires_at)
    values (${personId}, ${token_hash}, now() + ${SESSION_HOURS + ' hours'}::interval)`;
  return { token };
}

/* Who is holding this pass? Null if it is unknown, finished or run out.
 *
 * The role comes from the people table every time, not from the pass. An Owner
 * who takes somebody's admin away at ten past three means it at ten past three,
 * not whenever that person next signs in.
 */
export async function whoIs(sql, token) {
  if (!token) return null;
  const token_hash = await hashToken(token);
  const [row] = await sql`
    update public.sessions s set last_seen_at = now()
      from public.people p
     where s.token_hash = ${token_hash}
       and s.person_id = p.id
       and s.ended_at is null
       and s.expires_at > now()
       and p.signs_in
    returning s.id as session_id, p.id, p.name, p.email, p.role`;
  return row || null;
}

/* Signing out. 'everywhere' ends every pass this person holds, which is what
 * somebody wants when they have lost a phone. */
export async function endSession(sql, token, everywhere = false) {
  const token_hash = await hashToken(token);
  if (!everywhere) {
    // Leaves the device remembered, on purpose: otherwise tomorrow is a code.
    await sql`
      update public.sessions set ended_at = now(), ended_reason = 'signed-out'
       where token_hash = ${token_hash} and ended_at is null`;
    return;
  }
  const [mine] = await sql`
    select person_id from public.sessions where token_hash = ${token_hash}`;
  await sql`
    update public.sessions set ended_at = now(), ended_reason = 'signed-out-everywhere'
     where ended_at is null and person_id = ${mine?.person_id ?? null}`;
  // A lost phone must not walk back in without a code.
  if (mine) await forgetDevices(sql, mine.person_id, 'signed-out-everywhere');
}

/* ------------------------------------------------------- remembering a device */

/* A code the first time, and not again on the device that answered it.
 *
 * The DEVICE is remembered, never the address: a code is skipped because this
 * browser holds a token it earned, not because the Hub knows the address. A
 * known address must never be enough on its own — everybody's is public. */

/* For the person to recognise. Never proof of anything. */
export function looksLike(userAgent) {
  const ua = String(userAgent || '');
  const device = /iPhone/i.test(ua) ? 'an iPhone'
    : /iPad/i.test(ua) ? 'an iPad'
    : /Android/i.test(ua) ? 'an Android phone'
    : /Macintosh|Mac OS X/i.test(ua) ? 'a Mac'
    : /Windows/i.test(ua) ? 'a Windows computer'
    : /Linux/i.test(ua) ? 'a Linux computer'
    : null;
  const browser = /Edg\//i.test(ua) ? 'Edge'
    : /OPR\//i.test(ua) ? 'Opera'
    : /Chrome\//i.test(ua) ? 'Chrome'
    : /Firefox\//i.test(ua) ? 'Firefox'
    : /Safari\//i.test(ua) ? 'Safari'
    : null;
  if (browser && device) return `${browser} on ${device}`;
  if (device) return `a browser on ${device}`;
  if (browser) return browser;
  return null;
}

/* Returns the token for the browser to keep; only its hash is stored. */
export async function rememberDevice(sql, personId, userAgent) {
  const token = newToken();
  const token_hash = await hashToken(token);
  await sql`
    insert into public.remembered_devices (person_id, token_hash, looks_like, expires_at)
    values (${personId}, ${token_hash}, ${looksLike(userAgent)},
            now() + ${REMEMBER_DAYS + ' days'}::interval)`;
  return { remember: token };
}

/* Both halves matter: the token has to be live AND this person's, or a code
 * goes out as it did the first time. Using it rolls the six months on. */
export async function deviceRemembered(sql, personId, token) {
  if (!token || !personId) return false;
  const token_hash = await hashToken(token);
  const [row] = await sql`
    update public.remembered_devices d set
           last_used_at = now(),
           expires_at = now() + ${REMEMBER_DAYS + ' days'}::interval
      from public.people p
     where d.token_hash = ${token_hash}
       and d.person_id = ${personId}
       and d.person_id = p.id
       and d.forgotten_at is null
       and d.expires_at > now()
       and p.signs_in
       and p.barred_at is null
    returning d.id`;
  return Boolean(row);
}

/* For a lost phone, and for an Owner saying no. */
export async function forgetDevices(sql, personId, reason = 'signed-out-everywhere') {
  await sql`
    update public.remembered_devices
       set forgotten_at = now(), forgotten_reason = ${reason}
     where person_id = ${personId} and forgotten_at is null`;
}
