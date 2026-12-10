/* The door code.
 *
 * Six letters on a screen by the door, new every minute. They used to be
 * worked out in the browser from a string printed in the page source, which
 * made them a decoration rather than a lock: anybody who opened the developer
 * tools could produce any room's code, for any minute, from anywhere.
 *
 * They are now an HMAC of the room and the minute under a secret the Worker
 * holds. The browser is told this minute's code only if the person asking is
 * the office, and only the server can tell whether a code is right.
 *
 * Two things follow from the code being short:
 *   - It is checked at the server, where guessing is answered one request at
 *     a time, rather than in a loop in somebody's browser.
 *   - Six characters out of thirty-two is a thousand million. A code lives for
 *     two minutes. Guessing is not the way in.
 */

import { hashToken, sameBytes } from './auth.js';

export const CODE_SECONDS = 60;

/* No letter anybody mistypes: no I, O, 0 or 1. */
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export const slotNow = (at = Date.now()) => Math.floor(at / (CODE_SECONDS * 1000));
export const secondsLeft = (at = Date.now()) =>
  CODE_SECONDS - Math.floor((at / 1000) % CODE_SECONDS);

function secretOf(env) {
  const s = env && env.DOOR_CODE_SECRET;
  if (!s || String(s).length < 32) {
    // Refusing is the only safe answer. A fallback secret would be a secret
    // in the source, which is the thing this file exists to stop.
    throw new Error('DOOR_CODE_SECRET is not set, so no door code can be made.');
  }
  return String(s);
}

/* The code for one room in one minute. */
export async function codeFor(env, roomSlug, slot = slotNow()) {
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(secretOf(env)),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign(
    'HMAC', key, new TextEncoder().encode(`door|${roomSlug}|${slot}`)));
  let out = '';
  for (let i = 0; i < 6; i++) out += ALPHABET[mac[i] % ALPHABET.length];
  return out;
}

/* Is this the code on the screen by that door?
 *
 * This minute's, or the one before. Somebody who points a camera at the
 * screen as the clock turns should not be told to try again, and a minute of
 * slack is not what lets anybody in — being named on a booking is. */
export async function isTheCode(env, roomSlug, given) {
  const code = String(given || '').toUpperCase();
  if (!/^[A-Z2-9]{6}$/.test(code)) return false;
  const slot = slotNow();
  const [now, before] = await Promise.all([
    codeFor(env, roomSlug, slot), codeFor(env, roomSlug, slot - 1)]);
  // Both are compared, always, so the answer takes the same time either way.
  const enc = new TextEncoder();
  const a = sameBytes(enc.encode(code), enc.encode(now));
  const b = sameBytes(enc.encode(code), enc.encode(before));
  return a || b;
}

/* A printed card.
 *
 * A card cannot carry a code that changes every minute, so it carries a token
 * of its own — real randomness, kept as a hash, shown in full once as it is
 * printed. The difference between the two is worth keeping: a screen's code
 * says somebody was at that door this minute, a card says they hold the card.
 */
export const newCardToken = () =>
  'card' + [...crypto.getRandomValues(new Uint8Array(16))]
    .map(b => b.toString(16).padStart(2, '0')).join('');

export const looksLikeCard = s => /^card[0-9a-f]{32}$/.test(String(s || ''));

/* The live card for a room, if the token given is it. */
export async function cardFor(sql, roomId, token) {
  if (!looksLikeCard(token)) return null;
  const [row] = await sql`
    select id from public.door_cards
     where room_id = ${roomId} and token_hash = ${await hashToken(token)}
       and revoked_at is null`;
  return row || null;
}
