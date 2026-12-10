/* What the office is told about door codes, and what a card is.
 *
 * Only the office. A member has no reason to know the code for a room they
 * are not standing outside, and every reason not to be able to look one up:
 * the whole point of the square by the door is that scanning it proves
 * somebody was at that door.
 */

import { json, refuse } from './http.js';
import { isAdmin } from './shape.js';
import { hashToken } from './auth.js';
import { record } from './record.js';
import { codeFor, secondsLeft, newCardToken, slotNow } from './door.js';

/* Every room's code this minute, for the Door codes screen and the foyer
 * screen. One call rather than one per room, because they are all on screen
 * together and they all turn over at the same moment. */
export async function doorCodes(sql, request, who, env) {
  if (!isAdmin(who)) {
    return refuse('Door codes are the church office’s. ' +
                  'Point your camera at the screen by the door instead.', 403);
  }
  const rooms = await sql`select slug, name from public.rooms where active order by name`;
  const slot = slotNow();
  const codes = {};
  for (const r of rooms) codes[r.slug] = await codeFor(env, r.slug, slot);
  return json({ ok: true, codes, secondsLeft: secondsLeft(), slot });
}

/* Printing a card.
 *
 * The token is shown in full here and nowhere else, ever again — only its
 * hash is kept. Printing a room's card again stops the old one working, which
 * is what a card left in a corridor needs.
 */
export async function printCard(sql, request, who, slug, env) {
  if (!isAdmin(who)) return refuse('Only the church office prints door cards.', 403);

  const [room] = await sql`
    select id, slug, name from public.rooms where lower(slug) = lower(${String(slug || '')})`;
  if (!room) return refuse('There is no room by that name.', 404);

  const token = newCardToken();
  const replaced = await sql.begin(async sql => {
    const [old] = await sql`
      update public.door_cards set revoked_at = now(), revoked_by = ${who.id}
       where room_id = ${room.id} and revoked_at is null
      returning id`;
    await sql`
      insert into public.door_cards (room_id, token_hash, issued_by)
      values (${room.id}, ${await hashToken(token)}, ${who.id})`;
    return old || null;
  });

  return json({ ok: true, room: room.slug, token,
    replaced: replaced != null,
    message: replaced
      ? `A new card for ${room.name}. The one printed before it has stopped working.`
      : `A card for ${room.name}. Printing another one later will stop this one.` });
}

/* Which rooms have a live card, so the office can see what is in circulation
 * without being shown any token. */
export async function cardsInUse(sql, request, who) {
  if (!isAdmin(who)) return refuse('Only the church office can see this.', 403);
  const rows = await sql`
    select r.slug, r.name, c.issued_at, p.name as issued_by
      from public.door_cards c
      join public.rooms r on r.id = c.room_id
      left join public.people p on p.id = c.issued_by
     where c.revoked_at is null
     order by r.name`;
  return json({ ok: true, cards: rows.map(r => ({
    room: r.slug, name: r.name, issuedAt: r.issued_at, issuedBy: r.issued_by })) });
}

/* Stopping a card without printing another. A card nobody can find. */
export async function stopCard(sql, request, who, slug) {
  if (!isAdmin(who)) return refuse('Only the church office can stop a door card.', 403);
  const [room] = await sql`
    select id, name from public.rooms where lower(slug) = lower(${String(slug || '')})`;
  if (!room) return refuse('There is no room by that name.', 404);

  const [stopped] = await sql`
    update public.door_cards set revoked_at = now(), revoked_by = ${who.id}
     where room_id = ${room.id} and revoked_at is null
    returning id`;
  if (!stopped) return refuse(`There is no card out for ${room.name}.`, 409);
  return json({ ok: true,
    message: `${room.name}’s card has stopped working. Print another when you need one.` });
}
