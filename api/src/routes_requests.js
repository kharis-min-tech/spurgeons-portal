/* Spurgeons Hub — asking for a room.
 *
 * A member cannot book. They ask, in their own words, and the office answers
 * with a decision and a note. That is the whole difference between a request
 * and a booking: a request is the conversation, and the booking it produces is
 * the record.
 *
 * They may type a room the portal does not know — 'the room behind the stage'
 * — and the office works out what they meant. Refusing a request because the
 * person used the wrong name for a room would be the portal being difficult.
 */

import { json, refuse } from './http.js';
import { record } from './record.js';
import { timeOf, minutesOf, dayOf, isAdmin, mayBook, requestFor } from './shape.js';
import { tell, tellDeclined } from './notify.js';
import { clockTrouble } from './clock.js';
import { prayerInTheWay } from './routes_prayer.js';
import { roomRefusal, alreadyTheirs } from './routes_bookings.js';

const isDay = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));

function asTime(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'string' && /^\d{1,2}:\d{2}$/.test(v)) return timeOf(minutesOf(v));
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 && n < 24 * 60 ? timeOf(n) : null;
}

async function departmentId(sql, name) {
  const n = String(name || '').trim();
  if (!n) return null;
  const [found] = await sql`select id from public.departments where lower(name) = lower(${n})`;
  if (found) return found.id;
  const [made] = await sql`
    insert into public.departments (name, source) values (${n}, 'written-in') returning id`;
  return made.id;
}

async function readBack(sql, id) {
  const [row] = await sql`
    select q.id, q.on_date, q.starts_at, q.ends_at, q.status, q.holder, q.detail,
           q.note, q.typed_room, q.booking_id,
           r.slug as room_slug, d.name as dept_name,
           p.name as requested_by_name, rb.name as ruled_by_name
      from public.requests q
      join public.people p on p.id = q.requested_by
      left join public.rooms r on r.id = q.room_id
      left join public.departments d on d.id = q.department_id
      left join public.people rb on rb.id = q.ruled_by
     where q.id = ${id}`;
  return row ? requestFor(row) : null;
}

/* ------------------------------------------------------------------ asking */

export async function create(sql, request, who, body, env) {
  /* The onsite team reads the building and books nothing. Ruth,
     26 December: a Viewer "can see the bookings calendar". */
  if (!mayBook(who)) return refuse('Only somebody who books rooms can do that.', 403);
  const on = isDay(body.on) ? body.on : null;
  const from = asTime(body.from);
  const to = asTime(body.to);
  if (!on) return refuse('Which day is it for?');
  if (!from || !to) return refuse('What time does it start and finish?');
  if (to <= from) return refuse('The finish time has to be after the start time.');

  // The hour March skips, which no room can be held for.
  const trouble = clockTrouble(on, minutesOf(from), minutesOf(to));
  if (trouble) return refuse(trouble);

  const typed = String(body.typedRoom || '').trim();
  let roomId = null;
  if (body.room) {
    const [room] = await sql`
      select r.id, r.name, to_jsonb(r) ->> 'bookable_by' as bookable_by
        from public.rooms r
       where lower(r.slug) = lower(${String(body.room)}) and r.active`;
    /* A room the office keeps for itself is not one to ask for either. Better
       told now than declined on Thursday, when they have already said where
       to meet. */
    const kept = roomRefusal(room, who);
    if (kept) return refuse(kept, 403);
    if (room) roomId = room.id;
  }
  if (!roomId && !typed) return refuse('Which room are you asking for?');

  const made = await sql.begin(async sql => {
    const deptId = await departmentId(sql, body.dept);
    const [row] = await sql`
      insert into public.requests
        (room_id, typed_room, on_date, starts_at, ends_at, department_id,
         requested_by, holder, detail, status)
      values (${roomId}, ${roomId ? null : typed}, ${on}, ${from}, ${to}, ${deptId},
              ${who.id}, ${String(body.holder || '').trim() || null},
              ${String(body.detail || '').trim()}, 'processing')
      returning id`;
    await record(sql, { requestId: row.id, action: 'created', who,
                        note: 'Asked the office for a room.' });
    return row;
  });

  return json({ ok: true, request: await readBack(sql, made.id) }, 201);
}

/* --------------------------------------------------------- the office answers */

export async function rule(sql, request, who, id, body, env) {
  if (!isAdmin(who)) return refuse('Only the church office can answer a request.', 403);

  const [q] = await sql`select * from public.requests where id = ${id}`;
  if (!q) return refuse('That request is not there any more.', 404);

  const decision = String(body.status || '').trim();
  if (!['approved', 'declined', 'waiting'].includes(decision)) {
    return refuse('An answer is yes, no, or the waiting list.');
  }
  if (q.status === 'approved' || q.status === 'declined') {
    return refuse('That request has already been answered.', 409);
  }

  const note = String(body.note || '').trim();
  // Saying no, or putting somebody on the waiting list, without a word of
  // explanation is the thing people complain about. The portal insists.
  if (decision !== 'approved' && !note) {
    return refuse('Say why, so they know where they stand.');
  }

  // The office may move the ask onto a room that exists, or to a different
  // time, as part of saying yes. That is the normal case, not an edge one.
  const roomSlug = body.room || null;
  let roomId = q.room_id;
  if (roomSlug) {
    const [room] = await sql`select id from public.rooms
                              where lower(slug) = lower(${String(roomSlug)}) and active`;
    if (!room) return refuse('That is not one of our rooms.');
    roomId = room.id;
  }
  const from = asTime(body.from) || q.starts_at;
  const to = asTime(body.to) || q.ends_at;
  const on = isDay(body.on) ? body.on : dayOf(q.on_date);
  if (to <= from) return refuse('The finish time has to be after the start time.');

  if (decision === 'approved' && !roomId) {
    return refuse('Say which room they are getting before saying yes.');
  }

  /* The office saying yes to a request is the fourth way a booking is made,
     and the rule about one room holding one group has to hold here too.
     The exclusion constraint already stopped two confirmed bookings landing
     on each other; it says nothing about an hour somebody has asked for and
     not been answered on, and laying a booking over one of those left an ask
     that could never afterwards be approved. */
  if (decision === 'approved') {
    const [room] = await sql`select id, name from public.rooms where id = ${roomId}`;
    const theirs = room &&
      await alreadyTheirs(sql, room, on, from, to, false, null);
    if (theirs) return refuse(theirs, 409);
  }

  const out = await sql.begin(async sql => {
    let bookingId = null;

    if (decision === 'approved') {
      const [made] = await sql`
        insert into public.bookings
          (room_id, on_date, starts_at, ends_at, department_id, booked_by, holder,
           status, approved_by, approved_at, decision_note)
        values (${roomId}, ${on}, ${from}, ${to}, ${q.department_id}, ${q.requested_by},
                ${q.holder}, 'booked', ${who.id}, now(), ${note || null})
        returning id`;
      bookingId = made.id;
      await record(sql, { bookingId, requestId: id, action: 'created', who,
                          note: 'Made from a request the office said yes to.' });
      await record(sql, { bookingId, action: 'approved', who, note: note || null });
    }

    await sql`
      update public.requests
         set status = ${decision}, note = ${note},
             room_id = ${roomId}, on_date = ${on}, starts_at = ${from}, ends_at = ${to},
             -- The waiting list is an answer somebody gave, at a time, and is
             -- recorded as one. It is not a final answer, which is why the
             -- fortnight sweep only takes the approved and the declined.
             ruled_by = ${who.id}, ruled_at = now(),
             booking_id = ${bookingId}
       where id = ${id}`;

    await record(sql, {
      requestId: id,
      action: decision === 'approved' ? 'approved' : decision === 'declined' ? 'declined' : 'waitlisted',
      who, note: note || null,
    });

    return { bookingId };
  });

  // Whatever the answer, they hear it. Being left wondering is the thing
  // people actually complain about.
  if (out.bookingId) await tell(sql, env, 'approval', out.bookingId);
  else await tellDeclined(sql, env, id);

  /* Saying yes to a request puts a meeting into a room somebody may already
     have been told they can pray in. The meeting wins, and the office is told
     so it can move them — the same line it gets when it books one straight
     off. See prayerInTheWay in routes_prayer.js. */
  const prayerWarning = out.bookingId
    ? await prayerInTheWay(sql, roomId, on, from, to, false) : null;

  return json({ ok: true, request: await readBack(sql, id), bookingId: out.bookingId,
                ...(prayerWarning ? { prayerWarning } : {}) });
}

/* The person who asked, changing their mind. */
export async function withdraw(sql, request, who, id, body) {
  const [q] = await sql`select * from public.requests where id = ${id}`;
  if (!q) return refuse('That request is not there any more.', 404);
  if (q.requested_by !== who.id && !isAdmin(who)) {
    return refuse('That is not your request to withdraw.', 403);
  }
  if (q.status === 'approved' || q.status === 'declined') {
    return refuse('That request has already been answered.', 409);
  }

  await sql.begin(async sql => {
    await sql`update public.requests
                 set status = 'declined', note = ${String(body.reason || '').trim() || 'Withdrawn.'},
                     ruled_by = ${who.id}, ruled_at = now()
               where id = ${id}`;
    await record(sql, { requestId: id, action: 'cancelled', who,
                        note: String(body.reason || '').trim() || 'Withdrawn by the person who asked.' });
  });

  return json({ ok: true, request: await readBack(sql, id) });
}

/* An answered request is kept a fortnight and then goes. The booking it made
 * is the record; the request is only the conversation that led to it, and
 * nobody needs a year of those on their screen.
 *
 * The office asks for this; it is not done behind anybody's back on a timer
 * nobody can see. */
export async function prune(sql, request, who) {
  if (!isAdmin(who)) return refuse('Only the church office can tidy the requests.', 403);
  /* The same sweep the Worker runs hourly, asked for by hand. It deletes by
     the church's own settings and cannot be aimed at anything else. */
  const [out] = await sql`select * from public.tidy_old_records()`;
  return json({ ok: true, removed: out.requests, keptForDays: out.kept_requests });
}
