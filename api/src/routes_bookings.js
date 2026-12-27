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
import { isTheCode, looksLikeCard, cardFor } from './door.js';
import { releaseUnscanned } from './sweep.js';
import { LONDON, clockTrouble, clockNote } from './clock.js';
import { prayerInTheWay } from './routes_prayer.js';

const isDay = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));

/* A time from the screen, which counts in minutes since midnight. */
function asTime(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'string' && /^\d{1,2}:\d{2}$/.test(v)) return timeOf(minutesOf(v));
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 && n < 24 * 60 ? timeOf(n) : null;
}

/* Who may ask for which room.
 *
 * Anybody. The office answers.
 *
 * There used to be a rule here — a room kept for particular departments, or
 * for the office only — and it was a second gate in front of the one that
 * actually decides. Nothing is booked until the office says yes, so all the
 * first gate did was turn somebody away before the office had seen the ask.
 * Kept as a function because every caller asks the question, and because the
 * day a room genuinely cannot be asked for, this is where that goes.
 *
 * That day came on 26 December. The onsite team are Viewers: they see the
 * calendar and book nothing. Ruth: "a Viewer can see the bookings calendar
 * (the onsite team) and a User make and cancel bookings."
 */
export function mayBook(who) { return !!who && who.role !== 'viewer'; }

async function roomBySlug(sql, slug) {
  const [room] = await sql`
    select r.id, r.slug, r.name, r.active,
           -- as JSON, so a church that has not run migration 0022 yet can
           -- still book a room rather than being told it has no rooms
           to_jsonb(r) ->> 'bookable_by' as bookable_by
      from public.rooms r
     where lower(r.slug) = lower(${String(slug || '')})`;
  return room || null;
}

/* A room the office keeps for itself.
 *
 * Ruth, 11 December: "put a anyone section and make it work !! dont just write
 * it." The Add a room form had asked this question since the beginning and
 * nothing had ever read the answer — every room was bookable by anybody who
 * could sign in, whatever the box said.
 *
 * Refused here rather than left to the office to decline later: a group leader
 * who is told now can ring the office this morning. One who finds out on
 * Thursday has already told everybody where to meet.
 */
/* Is that hour already somebody's?
 *
 * Ruth, 12 December: "i also made more than 2 people book a room, and it
 * worked unfortunately, they booked the same room."
 *
 * Until now the only thing standing between two groups and one room was the
 * database's exclusion constraint, and that constraint deliberately ignores an
 * ask nobody has answered — so a pending ask held nothing. Three people could
 * ask for Room 2 at seven on the Saturday and all three were told their ask
 * had gone to the office. Worse, somebody could ask for an hour the office had
 * already given away and hear nothing about it until the refusal came back
 * days later.
 *
 * So an unanswered ask now holds the hour too. The office can still choose
 * between two groups — that is what the waiting list is for, and the refusal
 * says so — but the second person finds out while they are still looking at
 * the screen, rather than waiting a week to be told no.
 *
 * The range is built the same way the generated `period` column builds it, so
 * this question and the constraint can never disagree. Both ends are already
 * known good: create refuses to <= from unless the meeting runs past midnight,
 * and refuses to > from when it does.
 */
export async function alreadyTheirs(sql, room, on, from, to, overnight, ignoreId) {
  const [taken] = await sql`
    select b.status, b.starts_at, b.ends_at
      from public.bookings b
     where b.room_id = ${room.id}
       and b.status in ('pending', 'booked', 'in-use')
       and b.id <> ${ignoreId || 0}
       and b.period && tsrange(
             ${on}::date + ${from}::time,
             ${on}::date + ${to}::time
               + (case when ${overnight === true} then interval '1 day'
                       else interval '0 day' end),
             '[)')
     -- a room somebody has been given is reported before a room somebody has
     -- merely asked for, because it is the firmer answer of the two
     order by (b.status = 'pending'), b.starts_at
     limit 1`;
  if (!taken) return null;

  const span = String(taken.starts_at).slice(0, 5) + ' to ' + String(taken.ends_at).slice(0, 5);
  /* Never whose it is. Who meets where is between them and the office, and a
     refusal is not the place that gets told. */
  return taken.status === 'pending'
    ? 'Somebody has already asked for ' + room.name + ' from ' + span + ', and the ' +
      'office has not answered them yet. Ask the office to put you on the waiting ' +
      'list for it, or pick another time.'
    : room.name + ' is already booked from ' + span + '. Pick another time, ' +
      'or another room.';
}

export function roomRefusal(room, who) {
  if (!room || room.bookable_by !== 'admins' || isAdmin(who)) return null;
  return room.name + ' is one the church office books itself. ' +
    'Ring or email the office and they will put it in for you.';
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
    select b.id, b.on_date, b.starts_at, b.ends_at, b.ends_next_day, b.status, b.holder,
           b.booked_by, b.series_id, b.series_week, b.checked_in_at,
           (b.checked_in_at at time zone ${LONDON})::time as checked_in_local,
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
  /* The onsite team reads the building and books nothing. Ruth,
     26 December: a Viewer "can see the bookings calendar". */
  if (!mayBook(who)) return refuse('Only somebody who books rooms can do that.', 403);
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
  const overnight = body.endsNextDay === true;
  if (!on) return refuse('Which day is it for?');
  if (!from || !to) return refuse('What time does it start and finish?');
  if (!overnight && to <= from) {
    return refuse('The finish time has to be after the start time, ' +
                  'unless the meeting runs past midnight.');
  }
  if (overnight && to > from) {
    return refuse('That finishes the same evening, so it does not run past midnight.');
  }

  /* An hour that has been and gone cannot be booked.
   *
   * Nothing stopped it. Ruth, 15 December, at 22:06, offered a 19:00 to
   * 21:00 slot for today: "its 22:06 so i dont know whats going on." The
   * form was wrong to offer it and the API would have taken it.
   *
   * Wholly past, not merely started: somebody booking the room they are
   * already standing in is doing a reasonable thing, and the register wants
   * that booking to exist. */
  if (on === isoDay() && !overnight && minutesOf(to) <= minutesNow()) {
    return refuse('That hour has already gone today.');
  }

  // The hour March skips: refused rather than released as absent later.
  const trouble = clockTrouble(on, minutesOf(from), minutesOf(to), { overnight });
  if (trouble) return refuse(trouble);
  const clocks = clockNote(on, minutesOf(from));

  const room = await roomBySlug(sql, body.room);
  if (!room || !room.active) return refuse('That is not one of our rooms.');
  const kept = roomRefusal(room, who);
  if (kept) return refuse(kept, 403);

  /* One room, one group. An ask nobody has answered counts, which it did not
     until 12 December — see alreadyTheirs. */
  const theirs = await alreadyTheirs(sql, room, on, from, to, overnight, null);
  if (theirs) return refuse(theirs, 409);

  // An admin is the office, so their own booking is approved as it is made —
  // and their name goes on the decision.
  const office = isAdmin(who);

  const made = await sql.begin(async sql => {
    const deptId = await departmentId(sql, body.dept);
    const [row] = await sql`
      insert into public.bookings
        (room_id, on_date, starts_at, ends_at, ends_next_day, department_id, booked_by,
         holder, status, approved_by, approved_at)
      values (${room.id}, ${on}, ${from}, ${to}, ${overnight}, ${deptId}, ${who.id},
              ${String(body.holder || '').trim() || null},
              ${office ? 'booked' : 'pending'},
              ${office ? who.id : null}, ${office ? new Date() : null})
      returning id`;

    await record(sql, { bookingId: row.id, action: 'created', who,
                        note: (office ? 'Booked by the office.' : 'Waiting for the office.') +
                              (clocks ? ' ' + clocks : '') });
    if (office) await record(sql, { bookingId: row.id, action: 'approved', who,
                                    note: 'Made by the office, so approved as it was made.' });
    return row;
  });

  // Told after the booking is safely in, never as part of it: an email that
  // will not send must not undo a room somebody has.
  await tell(sql, env, office ? 'booked' : 'request', made.id);

  /* The other half of 'prayer and the diary are one system'. Somebody may
     already have been told they can come and pray in that room at that hour.
     The meeting still wins — the church's own diary comes first — but the
     person who booked it is told, while they are still looking at the screen,
     that there are people to move. Never a name: who prays where is between
     them and the office. */
  const prayerWarning = await prayerInTheWay(sql, room.id, on, from, to, overnight);

  return json({ ok: true, booking: await readBack(sql, made.id, who),
                ...(prayerWarning ? { prayerWarning } : {}) }, 201);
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
    select b.*, r.slug as room_slug, d.name as dept_name from public.bookings b
      join public.rooms r on r.id = b.room_id
      left join public.departments d on d.id = b.department_id where b.id = ${id}`;
  if (!row) return refuse('That booking is not there any more.', 404);
  if (!mayChange(row, who)) return refuse('That is not your booking to change.', 403);
  if (row.status === 'cancelled') return refuse('That booking was cancelled.', 409);

  const after = {
    on_date: isDay(body.on) ? body.on : dayOf(row.on_date),
    starts_at: asTime(body.from) || row.starts_at,
    ends_at: asTime(body.to) || row.ends_at,
    holder: body.holder === undefined ? row.holder : (String(body.holder || '').trim() || null),
    ends_next_day: typeof body.endsNextDay === 'boolean' ? body.endsNextDay : row.ends_next_day === true,
    // Left empty is left as it was: a booking always says what it is for.
    purpose: String(body.dept || '').trim() || row.dept_name,
  };
  const overnight = after.ends_next_day;
  if (!overnight && after.ends_at <= after.starts_at) {
    return refuse('The finish time has to be after the start time, ' +
                  'unless the meeting runs past midnight.');
  }
  if (overnight && after.ends_at > after.starts_at) {
    return refuse('That finishes the same evening, so it does not run past midnight.');
  }

  /* To another day. Not one that has gone, and not once somebody has checked
     in: that meeting happened on the day it happened. */
  if (after.on_date !== dayOf(row.on_date)) {
    if (row.checked_in_at) return refuse('Somebody has already checked in, so it cannot move to another day.', 409);
    if (after.on_date < isoDay()) return refuse('That day has already gone.');
    if (after.on_date === isoDay() && !overnight && minutesOf(after.ends_at) <= minutesNow()) {
      return refuse('That hour has already gone today.');
    }
  }

  // Same for moving one into it.
  const movedTrouble = clockTrouble(after.on_date,
    minutesOf(after.starts_at), minutesOf(after.ends_at),
    { overnight });
  if (movedTrouble) return refuse(movedTrouble);

  let roomId = row.room_id;
  /* The room it is in, by the name a person would say out loud, so a refusal
     reads 'Room 2 is already booked' rather than 'r2 is already booked'. */
  let where = { id: row.room_id, name: row.room_slug };
  if (body.room && String(body.room) !== row.room_slug) {
    const room = await roomBySlug(sql, body.room);
    if (!room || !room.active) return refuse('That is not one of our rooms.');
    // Moving into a room the office keeps is the same as booking it.
    const keptRoom = roomRefusal(room, who);
    if (keptRoom) return refuse(keptRoom, 403);
    roomId = room.id;
    where = { id: room.id, name: room.name || room.slug };
    after.room = room.slug;
  } else {
    const [here] = await sql`select name from public.rooms where id = ${row.room_id}`;
    if (here) where.name = here.name;
  }

  /* Moving a booking into a taken hour is the same thing as booking one, and
     was the way round the rule for as long as the rule only lived in create. */
  const moveClash = await alreadyTheirs(sql, where, after.on_date, after.starts_at,
                                        after.ends_at, overnight, id);
  if (moveClash) return refuse(moveClash, 409);

  const before = {
    on_date: dayOf(row.on_date), starts_at: row.starts_at.slice(0, 5),
    ends_at: row.ends_at.slice(0, 5), holder: row.holder,
    ends_next_day: row.ends_next_day === true, purpose: row.dept_name,
    ...(after.room ? { room: row.room_slug } : {}),
  };
  const moved = whatMoved(before, {
    ...after, starts_at: after.starts_at.slice(0, 5), ends_at: after.ends_at.slice(0, 5),
  });
  if (!moved) return json({ ok: true, booking: await readBack(sql, id, who), changed: false });

  await sql.begin(async sql => {
    const deptId = moved.purpose ? await departmentId(sql, after.purpose) : row.department_id;
    await sql`
      update public.bookings
         set on_date = ${after.on_date}, starts_at = ${after.starts_at},
             ends_at = ${after.ends_at}, holder = ${after.holder}, room_id = ${roomId},
             ends_next_day = ${overnight}, department_id = ${deptId}
       where id = ${id}`;
    await record(sql, { bookingId: id, action: 'changed', who, changes: moved,
                        note: String(body.why || '').trim() || null });
  });

  await tell(sql, env, 'change', id);
  // Moved on top of somebody praying is the same as booked on top of them.
  const slotMoved = ['room', 'on_date', 'starts_at', 'ends_at', 'ends_next_day'].some(k => moved[k]);
  const prayerWarning = slotMoved
    ? await prayerInTheWay(sql, roomId, after.on_date, after.starts_at, after.ends_at, overnight) : null;
  return json({ ok: true, booking: await readBack(sql, id, who), changed: true,
                ...(prayerWarning ? { prayerWarning } : {}) });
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
 * scan, and that is recorded as a different thing from a scan.
 *
 * Whoever gets there first opens the room.
 *
 * Ruth, 11 December: "people who arrive first before the one who booked it,
 * and their invited, should be able to check in for them." They always could,
 * here — it was the screens that never offered it, because they were never
 * told who else was on a booking. What was missing was the record: the room
 * said it was in use and nothing said who had actually walked in.
 *
 * So two things. The person who scanned is written down, every time, not only
 * when an admin waves somebody through. And when the scanner is not the
 * person who booked it, they are asked which they are before it counts —
 * because 'are you the one who booked this, or somebody else' is a question
 * with two true answers. The office books a room in its own name for a group
 * leader, who then arrives and is both the right person and not the booker.
 *
 * Asked only when it is a real question. The booker scanning their own
 * booking is asked nothing.
 *
 * The code itself is checked here, not in the browser. It used to be checked
 * only in the browser, against a code the browser worked out for itself from
 * a string printed in the page source — so the check could be skipped by
 * calling this endpoint directly, and the code could be produced by anybody
 * who opened the developer tools. Both are now the server's business.
 */
export async function checkIn(sql, request, who, id, body, env) {
  const [row] = await sql`
    select b.*, r.slug as room_slug, p.name as booked_by_name,
           coalesce(array_agg(g.person_id) filter (where g.person_id is not null), '{}') as guest_ids
      from public.bookings b
      join public.rooms r on r.id = b.room_id
      join public.people p on p.id = b.booked_by
      left join public.booking_guests g on g.booking_id = b.id
     where b.id = ${id} group by b.id, r.slug, p.name`;
  if (!row) return refuse('That booking is not there any more.', 404);

  const office = isAdmin(who);
  if (!office && !namedOn(row, who)) {
    return refuse('That booking is not yours to check in to.', 403);
  }
  if (row.status === 'pending') return refuse('The office has not answered that booking yet.', 409);
  if (row.status === 'cancelled') return refuse('That booking was cancelled.', 409);
  if (row.checked_in_at) return json({ ok: true, booking: await readBack(sql, id, who), already: true });

  /* Who is at the door?
   *
   * Known to be somebody else — a guest, or the office — or not knowable,
   * which is the holder matched by name rather than by account. Either way
   * the answer goes on the record rather than being guessed at. */
  const theBooker = row.booked_by === who.id;
  const arrivedAs = String(body.arrivedAs || '').trim();
  /* The office waving somebody through is not somebody at the door, and is
     already recorded as its own kind of thing. There is nobody to ask. */
  const waving = office && body.byHand === true;
  if (!theBooker && !waving &&
      arrivedAs !== 'the-booker' && arrivedAs !== 'somebody-else') {
    return json({
      ok: false,
      ask: 'who-arrived',
      bookedBy: row.booked_by_name || null,
      heldFor: row.holder || null,
      message: 'Are you the one who booked this, or are you here for somebody else?',
    }, 409);
  }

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

  /* How they got in. An admin waving somebody through is its own thing and is
     recorded as such; everybody else has to have been at the door. */
  const byHand = office && body.byHand === true;
  let how = 'code';
  if (byHand) {
    how = 'by-hand';
  } else {
    const given = String(body.code || '').trim();
    if (!given) {
      return refuse('Point the camera at the square by the door. ' +
                    'A booking cannot be checked in from anywhere else.', 400);
    }
    if (looksLikeCard(given)) {
      const card = await cardFor(sql, row.room_id, given);
      if (!card) {
        return refuse('That card is not in use any more. ' +
                      'Ask the office to print another one.', 403);
      }
      how = 'card';
    } else if (!(await isTheCode(env, row.room_slug, given))) {
      return refuse('That code has expired \u2014 the screen by the door shows a new one ' +
                    'every minute. Point the camera at it again.', 403);
    }
  }

  /* What happened, in a sentence, for the record somebody reads a year later.
     'The room was in use' is not the same as 'Joy opened it for Daniel'. */
  const says = [];
  if (byHand) says.push(String(body.note || '').trim() || 'The code would not scan.');
  else if (how === 'card') says.push('Printed card.');
  if (!theBooker && !byHand && arrivedAs) {
    says.push(arrivedAs === 'the-booker'
      ? 'Said they are the one the booking is for.'
      : 'Arrived first and opened the room for ' +
        (row.booked_by_name || 'whoever booked it') + '.');
  }

  await sql.begin(async sql => {
    await sql`
      update public.bookings
         set status = 'in-use', checked_in_at = now(), checked_in_how = ${how},
             -- who actually walked in, every time. It used to be filled in
             -- only when an admin waved somebody through, so a room could be
             -- in use with nothing saying who had opened it.
             checked_in_by = ${who.id}, released_at = null
       where id = ${id}`;
    await record(sql, {
      bookingId: id, action: byHand ? 'marked-used' : 'checked-in', who,
      note: says.length ? says.join(' ') : null,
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

/* ------------------------------------------------- scanning at the door */

/* Walk up to a free room and scan the square on the door.
 *
 * A booking that is already yours is checked in, including one the grace
 * period released, as long as nobody else has taken the room since. A room
 * nobody holds becomes yours from this minute, for an hour or until the next
 * booking, whichever is sooner. The code is the proof you are at the door.
 */
/* Scanning the square by the door.
 *
 * This used to be the 'open plan' rule: a free room became yours for an hour
 * simply because you stood at its door and scanned. Ruth, 12 December, having
 * found that a person who had booked nothing was recorded as attending:
 * "they need to book it before they can, even if its empty."
 *
 * So a scan no longer makes a booking. It opens one you already have — your
 * own, one held in your name, or one you were invited onto — and refuses
 * everything else, an empty room included. An empty room is still the
 * church's room.
 */
export async function openPlan(sql, request, who, slug, body, env) {
  await releaseUnscanned(sql, env);

  const [room] = await sql`
    select id, slug, name, active from public.rooms
     where lower(slug) = lower(${String(slug || '')})`;
  if (!room || !room.active) return refuse('That is not one of our rooms.');

  const given = String(body.code || '').trim();
  if (!given) {
    return refuse('Point the camera at the square by the door. ' +
                  'That is how a booking of yours is opened.', 400);
  }
  if (looksLikeCard(given)) {
    const card = await cardFor(sql, room.id, given);
    if (!card) {
      return refuse('That card is not in use any more. Ask the office to print another one.', 403);
    }
  } else if (!(await isTheCode(env, room.slug, given))) {
    return refuse('That code has expired \u2014 the screen by the door shows a new one ' +
                  'every minute. Point the camera at it again.', 403);
  }

  const today = isoDay(new Date());
  const now = minutesNow();
  const nowTime = timeOf(now);

  const [{ open_early_minutes }] = await sql`
    select coalesce((select value from public.settings where key = 'open_early_minutes'), '5')::int
             as open_early_minutes`;

  const rows = await sql`
    select b.*,
           coalesce(array_agg(g.person_id) filter (where g.person_id is not null), '{}') as guest_ids
      from public.bookings b
      left join public.booking_guests g on g.booking_id = b.id
     where b.room_id = ${room.id}
       and b.on_date = ${today}
       and b.status in ('pending', 'booked', 'in-use', 'released')
       and b.ends_at > ${nowTime}
     group by b.id`;

  const covering = r => minutesOf(r.starts_at) <= now && minutesOf(r.ends_at) > now;
  const mine = rows.filter(r => namedOn(r, who));

  /* Already open, and theirs. Nothing to do but say so. */
  const already = mine.find(r => r.status === 'in-use' && minutesOf(r.starts_at) <= now);
  if (already) return json({ ok: true, booking: await readBack(sql, already.id, who), already: true });

  /* Theirs, answered, and due. This is what a scan is for. */
  const waiting = mine.find(r =>
    (r.status === 'booked' || r.status === 'released') &&
    now >= minutesOf(r.starts_at) - open_early_minutes);
  if (waiting) return checkIn(sql, request, who, waiting.id, body, env);

  /* Theirs, but the office has not answered it. */
  const myAsk = mine.find(r => r.status === 'pending' && covering(r));
  if (myAsk) {
    return refuse('The office has not answered your booking for ' + room.name +
                  ' yet, so there is nothing to scan into.', 409);
  }

  /* Somebody else's. Said in the words the Rooms screen already uses, and
     without saying whose it is. */
  const asked = rows.find(r => r.status === 'pending' && covering(r));
  if (asked) {
    return refuse('Somebody has asked for ' + room.name + ' at this time and the office ' +
                  'has not answered them yet, so it is not a free room to walk into.', 409);
  }
  const held = rows.find(r =>
    (r.status === 'booked' || r.status === 'in-use') && covering(r));
  if (held) {
    return refuse(room.name + ' is in use. The square by the door is for the people who have it.', 409);
  }

  /* Nobody's \u2014 and still not yours. */
  return refuse('Nothing of yours is booked in ' + room.name + ' now. A room has to be booked ' +
                'before the door will open it, even an empty one. Book it on the Hub and the ' +
                'code will work.', 409);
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
