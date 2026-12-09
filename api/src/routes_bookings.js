/* Spurgeons Hub — booking a room, and everything that happens to a booking.
 *
 * The house rule, from the build plan: nothing is booked until the office says
 * yes — a member's room, a group leader's, a pastor's. An admin is the office,
 * so an admin's own booking is approved as it is made, and their name goes on
 * the decision rather than the decision being skipped.
 *
 * Everybody else is the same as everybody else. Whatever the church calls
 * them, they ask and they wait.
 *
 * Every change in here happens in one transaction with its entry in
 * booking_events. There is no path through this file that changes a booking
 * and leaves no record, because there is no way to write one.
 */

import { json, refuse } from './http.js';
import { record, whatMoved } from './record.js';
import { timeOf, minutesOf, dayOf, isoDay, minutesNow, namedOn, isAdmin, bookingFor } from './shape.js';
import { tell } from './notify.js';

const isDay = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));

/* A time from the screen, which counts in minutes since midnight. */
function asTime(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'string' && /^\d{1,2}:\d{2}$/.test(v)) return timeOf(minutesOf(v));
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 && n < 24 * 60 ? timeOf(n) : null;
}

/* Who may book which room.
 *
 * This decides whether the portal will take the booking. It is not the same
 * question as whether the group may use the room — the office decides that,
 * by approving it or not.
 */
export function mayBook(room, deptName, who) {
  if (isAdmin(who)) return true;
  if (room.may_book === 'admins') return false;
  if (room.may_book === 'any') return true;
  return (room.departments || []).some(d => d.toLowerCase() === String(deptName || '').toLowerCase());
}

async function roomBySlug(sql, slug) {
  const [room] = await sql`
    select r.id, r.slug, r.name, r.may_book, r.active,
           coalesce(array_agg(d.name) filter (where d.name is not null), '{}') as departments
      from public.rooms r
      left join public.room_departments rd on rd.room_id = r.id
      left join public.departments d on d.id = rd.department_id
     where lower(r.slug) = lower(${String(slug || '')})
     group by r.id`;
  return room || null;
}

/* A department, whether or not the church already had it on its list.
 * Somebody typing 'Toddler group' into a booking form should not be stopped;
 * it is kept from then on, marked as written in rather than one of the
 * church's own. */
async function departmentId(sql, name) {
  const n = String(name || '').trim();
  if (!n) return null;
  const [found] = await sql`select id from public.departments where lower(name) = lower(${n})`;
  if (found) return found.id;
  const [made] = await sql`
    insert into public.departments (name, source) values (${n}, 'written-in') returning id`;
  return made.id;
}

async function readBack(sql, id, who) {
  const [row] = await sql`
    select b.id, b.on_date, b.starts_at, b.ends_at, b.status, b.holder,
           b.booked_by, b.series_id, b.series_week, b.checked_in_at,
           (b.checked_in_at at time zone 'Europe/London')::time as checked_in_local,
           r.slug as room_slug, d.name as dept_name, br.name as branch_name,
           p.name as booked_by_name,
           coalesce(array_agg(g.person_id) filter (where g.person_id is not null), '{}') as guest_ids
      from public.bookings b
      join public.rooms r on r.id = b.room_id
      join public.people p on p.id = b.booked_by
      left join public.departments d on d.id = b.department_id
      left join public.branches br on br.id = b.branch_id
      left join public.booking_guests g on g.booking_id = b.id
     where b.id = ${id}
     group by b.id, r.slug, d.name, br.name, p.name`;
  return row ? bookingFor(row, who) : null;
}

/* ------------------------------------------------------------------ making */

export async function create(sql, request, who, body, env) {
  /* Anybody signed in may ask for a room.
   *
   * There used to be a rule here that a member could not, and had to use a
   * different screen. There is no such difference: a member, a group leader
   * and a pastor all want the same thing and all wait for the same yes. The
   * office is the only role that works differently, and that difference is
   * two lines further down — their own booking is approved as it is made.
   */

  const on = isDay(body.on) ? body.on : null;
  const from = asTime(body.from);
  const to = asTime(body.to);
  if (!on) return refuse('Which day is it for?');
  if (!from || !to) return refuse('What time does it start and finish?');
  if (to <= from) return refuse('The finish time has to be after the start time.');

  const room = await roomBySlug(sql, body.room);
  if (!room || !room.active) return refuse('That is not one of our rooms.');
  if (!mayBook(room, body.dept, who)) {
    return refuse(room.may_book === 'admins'
      ? `${room.name} is booked through the church office.`
      : `${room.name} is kept for ${(room.departments || []).join(' and ')}.`, 403);
  }

  // An admin is the office, so their own booking is approved as it is made —
  // and their name goes on the decision.
  const office = isAdmin(who);

  const made = await sql.begin(async sql => {
    const deptId = await departmentId(sql, body.dept);
    const [row] = await sql`
      insert into public.bookings
        (room_id, on_date, starts_at, ends_at, department_id, booked_by, holder, status,
         approved_by, approved_at)
      values (${room.id}, ${on}, ${from}, ${to}, ${deptId}, ${who.id},
              ${String(body.holder || '').trim() || null},
              ${office ? 'booked' : 'pending'},
              ${office ? who.id : null}, ${office ? new Date() : null})
      returning id`;

    await record(sql, { bookingId: row.id, action: 'created', who,
                        note: office ? 'Booked by the office.' : 'Waiting for the office.' });
    if (office) await record(sql, { bookingId: row.id, action: 'approved', who,
                                    note: 'Made by the office, so approved as it was made.' });
    return row;
  });

  // Told after the booking is safely in, never as part of it: an email that
  // will not send must not undo a room somebody has.
  await tell(sql, env, office ? 'booked' : 'request', made.id);

  return json({ ok: true, booking: await readBack(sql, made.id, who) }, 201);
}

/* ---------------------------------------------------------------- changing */

/* Who may touch an existing booking. The office may touch any; everybody else
 * only their own, and only while it is still theirs to change. */
function mayChange(row, who) {
  if (isAdmin(who)) return true;
  return row.booked_by === who.id;
}

export async function change(sql, request, who, id, body, env) {
  const [row] = await sql`
    select b.*, r.slug as room_slug from public.bookings b
      join public.rooms r on r.id = b.room_id where b.id = ${id}`;
  if (!row) return refuse('That booking is not there any more.', 404);
  if (!mayChange(row, who)) return refuse('That is not your booking to change.', 403);
  if (row.status === 'cancelled') return refuse('That booking was cancelled.', 409);

  const after = {
    on_date: isDay(body.on) ? body.on : dayOf(row.on_date),
    starts_at: asTime(body.from) || row.starts_at,
    ends_at: asTime(body.to) || row.ends_at,
    holder: body.holder === undefined ? row.holder : (String(body.holder || '').trim() || null),
  };
  if (after.ends_at <= after.starts_at) {
    return refuse('The finish time has to be after the start time.');
  }

  let roomId = row.room_id;
  if (body.room && String(body.room) !== row.room_slug) {
    const room = await roomBySlug(sql, body.room);
    if (!room || !room.active) return refuse('That is not one of our rooms.');
    if (!mayBook(room, body.dept, who)) return refuse(`${room.name} is not yours to book.`, 403);
    roomId = room.id;
    after.room = room.slug;
  }

  const before = {
    on_date: dayOf(row.on_date), starts_at: row.starts_at.slice(0, 5),
    ends_at: row.ends_at.slice(0, 5), holder: row.holder,
    ...(after.room ? { room: row.room_slug } : {}),
  };
  const moved = whatMoved(before, {
    ...after, starts_at: after.starts_at.slice(0, 5), ends_at: after.ends_at.slice(0, 5),
  });
  if (!moved) return json({ ok: true, booking: await readBack(sql, id, who), changed: false });

  await sql.begin(async sql => {
    await sql`
      update public.bookings
         set on_date = ${after.on_date}, starts_at = ${after.starts_at},
             ends_at = ${after.ends_at}, holder = ${after.holder}, room_id = ${roomId}
       where id = ${id}`;
    await record(sql, { bookingId: id, action: 'changed', who, changes: moved,
                        note: String(body.why || '').trim() || null });
  });

  await tell(sql, env, 'change', id);
  return json({ ok: true, booking: await readBack(sql, id, who), changed: true });
}

/* --------------------------------------------------------- what the office does */

export async function rule(sql, request, who, id, decision, body, env) {
  if (!isAdmin(who)) return refuse('Only the church office can answer a booking.', 403);

  const [row] = await sql`select * from public.bookings where id = ${id}`;
  if (!row) return refuse('That booking is not there any more.', 404);
  if (row.status !== 'pending') return refuse('That booking has already been answered.', 409);

  const note = String(body.note || '').trim() || null;

  if (decision === 'approve') {
    await sql.begin(async sql => {
      await sql`update public.bookings
                   set status = 'booked', approved_by = ${who.id}, approved_at = now(),
                       decision_note = ${note}
                 where id = ${id}`;
      await record(sql, { bookingId: id, action: 'approved', who, note });
    });
  } else {
    await sql.begin(async sql => {
      await sql`update public.bookings
                   set status = 'cancelled', cancelled_at = now(),
                       approved_by = ${who.id}, approved_at = now(),
                       decision_note = ${note}, cancel_reason = ${note || 'The office said no.'}
                 where id = ${id}`;
      await record(sql, { bookingId: id, action: 'declined', who, note });
    });
  }

  await tell(sql, env, decision === 'approve' ? 'approval' : 'released', id);
  return json({ ok: true, booking: await readBack(sql, id, who) });
}

/* ---------------------------------------------------------------- the door */

/* The scan at the door. Anybody named on the booking may do it — the booker,
 * the person it is held for, or somebody who accepted an invite. Nobody else,
 * invite link or not. An admin may mark a room used when the code will not
 * scan, and that is recorded as a different thing from a scan. */
export async function checkIn(sql, request, who, id, body) {
  const [row] = await sql`
    select b.*, r.slug as room_slug,
           coalesce(array_agg(g.person_id) filter (where g.person_id is not null), '{}') as guest_ids
      from public.bookings b
      join public.rooms r on r.id = b.room_id
      left join public.booking_guests g on g.booking_id = b.id
     where b.id = ${id} group by b.id, r.slug`;
  if (!row) return refuse('That booking is not there any more.', 404);

  const office = isAdmin(who);
  if (!office && !namedOn(row, who)) {
    return refuse('That booking is not yours to check in to.', 403);
  }
  if (row.status === 'pending') return refuse('The office has not answered that booking yet.', 409);
  if (row.status === 'cancelled') return refuse('That booking was cancelled.', 409);
  if (row.checked_in_at) return json({ ok: true, booking: await readBack(sql, id, who), already: true });

  const [{ open_early_minutes }] = await sql`
    select coalesce((select value from public.settings where key = 'open_early_minutes'), '5')::int
             as open_early_minutes`;

  const today = isoDay(new Date());
  const day = dayOf(row.on_date);
  if (!office) {
    if (day > today) return refuse('That is not today.', 409);
    if (day < today) return refuse('That booking has been and gone.', 409);
    const now = minutesNow();
    if (now < minutesOf(row.starts_at) - open_early_minutes) {
      return refuse(`Check-in opens ${open_early_minutes} minutes before the start.`, 409);
    }
    if (now >= minutesOf(row.ends_at)) return refuse('That booking has finished.', 409);
  }

  const byHand = office && body.byHand === true;
  await sql.begin(async sql => {
    await sql`
      update public.bookings
         set status = 'in-use', checked_in_at = now(),
             checked_in_by = ${byHand ? who.id : null}, released_at = null
       where id = ${id}`;
    await record(sql, {
      bookingId: id, action: byHand ? 'marked-used' : 'checked-in', who,
      note: byHand ? (String(body.note || '').trim() || 'The code would not scan.') : null,
    });
  });

  return json({ ok: true, booking: await readBack(sql, id, who) });
}

/* Giving the room back. */
export async function release(sql, request, who, id, body, env) {
  const [row] = await sql`
    select b.*, coalesce(array_agg(g.person_id) filter (where g.person_id is not null), '{}') as guest_ids
      from public.bookings b
      left join public.booking_guests g on g.booking_id = b.id
     where b.id = ${id} group by b.id`;
  if (!row) return refuse('That booking is not there any more.', 404);
  if (!isAdmin(who) && !namedOn(row, who)) return refuse('That is not your room to give back.', 403);
  if (row.status === 'released') return json({ ok: true, booking: await readBack(sql, id, who), already: true });
  if (row.status === 'cancelled') return refuse('That booking was cancelled.', 409);

  const handedBack = row.checked_in_at != null;
  await sql.begin(async sql => {
    await sql`update public.bookings set status = 'released', released_at = now() where id = ${id}`;
    await record(sql, {
      bookingId: id, action: handedBack ? 'handed-back' : 'released', who,
      note: String(body.note || '').trim() ||
            (handedBack ? 'Finished early.' : 'Nobody came.'),
    });
  });

  await tell(sql, env, 'released', id);
  return json({ ok: true, booking: await readBack(sql, id, who) });
}

/* Calling it off. A booking is never deleted — the church has to be able to
 * answer 'what happened to our room' a year later. */
export async function cancel(sql, request, who, id, body, env) {
  const [row] = await sql`select * from public.bookings where id = ${id}`;
  if (!row) return refuse('That booking is not there any more.', 404);
  if (!mayChange(row, who)) return refuse('That is not your booking to cancel.', 403);
  if (row.status === 'cancelled') return json({ ok: true, already: true });

  const why = String(body.reason || '').trim() || null;
  await sql.begin(async sql => {
    await sql`update public.bookings
                 set status = 'cancelled', cancelled_at = now(), cancel_reason = ${why}
               where id = ${id}`;
    await record(sql, { bookingId: id, action: 'cancelled', who, note: why });
  });

  // Whoever booked it hears, even when it was the office that called it off —
  // especially then.
  if (row.booked_by !== who.id) await tell(sql, env, 'released', id);

  return json({ ok: true });
}

/* --------------------------------------------------------------- invites */

/* Accepting an invite names you on the booking.
 *
 * That is the only thing that lets somebody who is not the booker scan the
 * room in at the door. Having the link is not enough — a link gets forwarded,
 * and a forwarded link should not hand the building to a stranger. Accepting
 * is a deliberate act by somebody the church already has an account for.
 */
export async function acceptInvite(sql, request, who, id) {
  const [row] = await sql`
    select b.id, b.status, b.on_date, r.name as room_name
      from public.bookings b join public.rooms r on r.id = b.room_id
     where b.id = ${id}`;
  if (!row) return refuse('That booking is not there any more.', 404);
  if (row.status === 'cancelled') return refuse('That booking was cancelled.', 409);
  if (dayOf(row.on_date) < isoDay(new Date())) {
    return refuse('That meeting has already been and gone.', 409);
  }

  await sql.begin(async sql => {
    const added = await sql`
      insert into public.booking_guests (booking_id, person_id)
      values (${id}, ${who.id})
      on conflict do nothing
      returning person_id`;
    if (added.length) {
      await record(sql, { bookingId: id, action: 'changed', who,
                          note: who.name + ' accepted the invite and is named on this booking.',
                          changes: { guests: { from: null, to: who.name } } });
    }
  });

  return json({ ok: true, booking: await readBack(sql, id, who) });
}

/* ----------------------------------------------------------------- history */

/* What happened to this booking, in order. Only the office and the people
 * named on it may read it. */
export async function history(sql, request, who, id) {
  const [row] = await sql`
    select b.booked_by, b.holder,
           coalesce(array_agg(g.person_id) filter (where g.person_id is not null), '{}') as guest_ids
      from public.bookings b
      left join public.booking_guests g on g.booking_id = b.id
     where b.id = ${id} group by b.id`;
  if (!row) return refuse('That booking is not there any more.', 404);
  if (!isAdmin(who) && !namedOn(row, who)) return refuse('That is not yours to look at.', 403);

  const events = await sql`
    select e.action, e.actor_role, e.note, e.changes, e.at, p.name as actor_name
      from public.booking_events e
      left join public.people p on p.id = e.actor_id
     where e.booking_id = ${id}
     order by e.at, e.id`;

  return json({ ok: true, history: events.map(e => ({
    action: e.action,
    by: e.actor_name || 'the portal',
    role: e.actor_role,
    note: e.note,
    changes: e.changes,
    at: e.at,
  })) });
}
