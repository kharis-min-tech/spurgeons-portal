/* Spurgeons Hub — the links that work without an account.
 *
 * A calendar to put on a noticeboard or send to a visiting speaker, and an
 * invite that names somebody onto a booking.
 *
 * The token is the whole of the permission, so it is made here, from random
 * bytes, and written down. That is the difference from the prototype, where
 * the link was worked out in the browser from the booking's number — anybody
 * could compute anybody's. Being written down also means it can be taken
 * back, which arithmetic never could.
 *
 * What a shared calendar gives away is decided here and nowhere else:
 *
 *   the room, the time, and what the room is for.
 *
 * Never a name. Never whether anybody scanned in. Never a booking the office
 * has not answered — an unapproved ask is not news, and putting it on a
 * noticeboard would tell the building something that is not true yet.
 */

import { json, refuse, isAdmin } from './http.js';
import { minutesOf, dayOf, isoDay } from './shape.js';

/* How long a link lasts unless somebody says otherwise. A link with no end
 * is a link somebody forgets they made. */
export const LINK_DAYS = 90;

const newToken = () =>
  [...crypto.getRandomValues(new Uint8Array(16))]
    .map(b => b.toString(16).padStart(2, '0')).join('');

const linkUrl = (env, token) =>
  (env.SEATS_PORTAL_URL || 'http://localhost:8777').replace(/\/+$/, '') + '/#shared-' + token;

/* ------------------------------------------------------------ making one */

/* A calendar link. An admin may share the whole building; everybody else
 * shares their own meetings and nobody else's. */
export async function shareCalendar(sql, request, who, body, env) {
  const building = body.building === true;
  if (building && !isAdmin(who)) {
    return refuse('Only the church office can share the whole building.', 403);
  }
  const personId = building ? null : who.id;

  // The same person asking twice gets the same link, so a noticeboard does
  // not quietly stop working because somebody pressed the button again.
  const [already] = await sql`
    select token, expires_at from public.share_links
     where kind = 'calendar' and created_by = ${who.id}
       and person_id is not distinct from ${personId}
       and revoked_at is null and (expires_at is null or expires_at > now())
     order by created_at desc limit 1`;
  if (already) {
    return json({ ok: true, url: linkUrl(env, already.token), token: already.token,
                  expires: already.expires_at, existing: true });
  }

  const token = newToken();
  await sql`
    insert into public.share_links (token, kind, person_id, created_by, expires_at)
    values (${token}, 'calendar', ${personId}, ${who.id},
            now() + ${LINK_DAYS + ' days'}::interval)`;

  return json({ ok: true, url: linkUrl(env, token), token,
                shares: building ? 'the whole building' : 'your own meetings' }, 201);
}

/* An invite to one booking. Anybody named on it may invite others — that is
 * what being named on it means. */
export async function shareInvite(sql, request, who, id, body, env) {
  const [row] = await sql`
    select b.id, b.booked_by, b.holder, b.on_date, b.status,
           coalesce(array_agg(g.person_id) filter (where g.person_id is not null), '{}') as guest_ids
      from public.bookings b
      left join public.booking_guests g on g.booking_id = b.id
     where b.id = ${id} group by b.id`;
  if (!row) return refuse('That booking is not there any more.', 404);

  const named = isAdmin(who) || row.booked_by === who.id ||
    (row.guest_ids || []).includes(who.id) ||
    (row.holder && row.holder.trim().toLowerCase() === String(who.name).trim().toLowerCase());
  if (!named) return refuse('That is not your booking to share.', 403);
  if (row.status === 'cancelled') return refuse('That booking was cancelled.', 409);

  const [already] = await sql`
    select token from public.share_links
     where kind = 'invite' and booking_id = ${id} and revoked_at is null
       and (expires_at is null or expires_at > now())
     order by created_at desc limit 1`;
  if (already) {
    return json({ ok: true, url: linkUrl(env, already.token), token: already.token, existing: true });
  }

  const token = newToken();
  // An invite is for a meeting, so it dies with the meeting rather than
  // lingering for three months.
  await sql`
    insert into public.share_links (token, kind, booking_id, created_by, expires_at)
    values (${token}, 'invite', ${id}, ${who.id},
            (${dayOf(row.on_date)}::date + interval '2 days'))`;

  return json({ ok: true, url: linkUrl(env, token), token }, 201);
}

/* Taking one back. */
export async function revoke(sql, request, who, token, body) {
  const [row] = await sql`select id, created_by from public.share_links where token = ${token}`;
  if (!row) return refuse('There is no such link.', 404);
  if (!isAdmin(who) && row.created_by !== who.id) {
    return refuse('That is not your link to take back.', 403);
  }
  await sql`update public.share_links set revoked_at = now(), revoked_by = ${who.id}
             where id = ${row.id} and revoked_at is null`;
  return json({ ok: true });
}

/* The links somebody has made, so they can see what is out there. */
export async function mine(sql, request, who, env) {
  const rows = await sql`
    select s.token, s.kind, s.person_id, s.booking_id, s.created_at, s.expires_at,
           s.revoked_at, s.uses, s.last_used_at, r.name as room_name, b.on_date
      from public.share_links s
      left join public.bookings b on b.id = s.booking_id
      left join public.rooms r on r.id = b.room_id
     where s.created_by = ${who.id}
     order by s.created_at desc limit 50`;
  return json({ ok: true, links: rows.map(x => ({
    url: linkUrl(env, x.token), token: x.token, kind: x.kind,
    shares: x.kind === 'invite' ? `${x.room_name} on ${dayOf(x.on_date)}`
            : x.person_id ? 'your own meetings' : 'the whole building',
    booking: x.booking_id == null ? null : Number(x.booking_id),
    made: x.created_at, expires: x.expires_at,
    revoked: x.revoked_at != null, uses: x.uses, lastUsed: x.last_used_at,
  })) });
}

/* ------------------------------------------------------- following one */

/* Whoever has the link, without an account. Counted, so somebody can see
 * whether a link is being used and by how many. */
export async function open(sql, request, token, env) {
  const [link] = await sql`
    update public.share_links
       set uses = uses + 1, last_used_at = now()
     where token = ${token} and revoked_at is null
       and (expires_at is null or expires_at > now())
    returning id, kind, person_id, booking_id`;

  if (!link) {
    return refuse('That link has been taken back, or it has run out.', 404);
  }

  return link.kind === 'calendar'
    ? sharedCalendar(sql, request, link)
    : sharedInvite(sql, link);
}

async function sharedCalendar(sql, request, link) {
  const url = new URL(request.url);
  const good = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
  const [{ tz }] = await sql`
    select coalesce((select value #>> '{}' from public.settings where key = 'timezone'),
                    'Europe/London') as tz`;
  const today = isoDay(new Date(), tz);

  const from = good(url.searchParams.get('from')) ? url.searchParams.get('from') : today;
  const to = good(url.searchParams.get('to')) ? url.searchParams.get('to')
           : new Date(Date.parse(from + 'T12:00:00Z') + 27 * 86400000).toISOString().slice(0, 10);

  /* The house rules, in one query.
       - nothing the office has not answered
       - nothing released or cancelled
       - only this person's meetings, when the link is a person's
     And what comes back has no name and no scan in it at all, so there is
     nothing to strip out afterwards and nothing to forget to strip. */
  const rows = await sql`
    select b.on_date, b.starts_at, b.ends_at, b.ends_next_day,
           r.name as room_name, d.name as dept_name
      from public.bookings b
      join public.rooms r on r.id = b.room_id
      left join public.departments d on d.id = b.department_id
      left join public.booking_guests g on g.booking_id = b.id
     where b.on_date between ${from}::date and ${to}::date
       and b.status in ('booked', 'in-use')
       and (${link.person_id}::bigint is null
            or b.booked_by = ${link.person_id} or g.person_id = ${link.person_id})
     group by b.id, r.name, d.name
     order by b.on_date, b.starts_at, r.name`;

  return json({
    ok: true, kind: 'calendar', today, window: { from, to },
    shows: link.person_id ? 'one person’s meetings' : 'the whole building',
    days: rows.map(x => ({
      on: dayOf(x.on_date),
      room: x.room_name,
      from: minutesOf(x.starts_at),
      to: minutesOf(x.ends_at),
      ...(x.ends_next_day ? { endsNextDay: true } : {}),
      dept: x.dept_name || '',
    })),
  }, 200, { 'cache-control': 'no-store' });
}

async function sharedInvite(sql, link) {
  const [row] = await sql`
    select b.id, b.on_date, b.starts_at, b.ends_at, b.ends_next_day, b.status, b.holder,
           r.name as room_name, r.slug as room_slug, d.name as dept_name,
           p.name as booked_by_name
      from public.bookings b
      join public.rooms r on r.id = b.room_id
      join public.people p on p.id = b.booked_by
      left join public.departments d on d.id = b.department_id
     where b.id = ${link.booking_id}`;
  if (!row) return refuse('That booking is not there any more.', 404);
  if (row.status === 'cancelled') return refuse('That booking was called off.', 409);

  /* An invite names who is inviting you, because an invitation from nobody
     is not an invitation. It still says nothing about who else accepted, or
     whether anybody has scanned in. */
  return json({
    ok: true, kind: 'invite', bookingId: row.id,
    on: dayOf(row.on_date),
    room: row.room_name, roomId: row.room_slug,
    from: minutesOf(row.starts_at), to: minutesOf(row.ends_at),
    ...(row.ends_next_day ? { endsNextDay: true } : {}),
    dept: row.dept_name || '',
    from_whom: row.booked_by_name,
    holder: row.holder || null,
    status: row.status,
  }, 200, { 'cache-control': 'no-store' });
}

/* Accepting. This one does need an account: being named on a booking is what
 * lets somebody scan the room in at the door, and that cannot be handed to
 * whoever forwarded the link. */
export async function accept(sql, request, who, token) {
  const [link] = await sql`
    select booking_id from public.share_links
     where token = ${token} and kind = 'invite' and revoked_at is null
       and (expires_at is null or expires_at > now())`;
  if (!link) return refuse('That invitation has been taken back, or it has run out.', 404);
  /* A number, not whatever the driver felt like. Postgres hands bigints back
     as strings, and a string here went back to the browser as if it were an
     answer. */
  return Number(link.booking_id);
}
