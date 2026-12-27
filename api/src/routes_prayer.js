/* Spurgeons Hub — coming in to pray.
 *
 * Somebody asks to come in and pray. The office answers. Both ends of that
 * are emailed, so nobody is left wondering and nobody turns up to a building
 * that was never going to be open.
 *
 * Still not a room booking:
 *
 *   Nothing is held against anybody else, there is no code by the door and
 *   nothing frees itself. Two people praying in the same room at the same
 *   hour is the point of the thing, so one person praying is never a clash
 *   with another.
 *
 * But it is not separate from the diary either.
 *
 *   Ruth, 11 December: "people shouldn't come if the rooms are in use, so the
 *   system should work together and not separate." So three things are checked
 *   here, and they are checked here rather than on a screen, because a screen
 *   can be read and re-run by anybody:
 *
 *     the diary     a room with a church meeting in it is not a room anybody
 *                   can pray in. Prayer gives way to the meeting — the church's
 *                   own diary wins — and the person is told which meeting and
 *                   when, so they can pick round it.
 *
 *     the spaces    a room holds what it holds. Three hundred spaces cannot
 *                   take four hundred people, so the four hundred and first is
 *                   refused while they are still at the form rather than
 *                   finding out at the door.
 *
 *     how long      a time of prayer has a longest, which the office sets.
 *                   Without one, 'from 06:00 until 23:45' holds a room all day
 *                   and nobody meant it to.
 *
 * Nothing is ever deleted. A declined ask and a cancelled one both stay,
 * because 'what did we say to them, and when' is a question somebody will
 * ask.
 */

import { json, refuse } from './http.js';
import { timeOf, minutesOf, isAdmin, mayBook, prayerFor, dayOf } from './shape.js';
import { today as churchDay } from './clock.js';
import { tellPrayer, tellPrayerOff, tellPrayerYes, tellPrayerNo } from './notify.js';

const isDay = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));

function asTime(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'string' && /^\d{1,2}:\d{2}$/.test(v)) return timeOf(minutesOf(v));
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 && n < 24 * 60 ? timeOf(n) : null;
}

/* How far ahead somebody may put their name down. A year is plenty, and it
 * keeps a mistyped year out of the office's list for ever. */
const MONTHS_AHEAD = 12;
const monthsOn = (iso, n) => {
  const d = new Date(iso + 'T12:00:00Z');
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 10);
};
const dayOn = (iso, n) => {
  const d = new Date(iso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/* ------------------------------------------------- how long, and how full */

/* The shortest and the longest a time of prayer may be.
 *
 * The longest is the office's to set, and lives in the settings table under
 * prayer_max_minutes — so Ruth can change it on the Prayer screen without
 * anybody deploying anything. There is no migration for that row: the
 * settings table takes any key, and a church that has never set it gets four
 * hours, which is long enough for a prayer morning and short enough that a
 * mistyped finish time does not hold a room until midnight.
 */
export const PRAYER_MIN_MINUTES = 15;
/* Ruth, 11 December: "for the times up to 4 hours, one can pray for more than
   four hours so dont restrict it." So out of the box there is no limit — the
   day itself is the limit. The setting stays, because a church that one day
   finds somebody has booked a hall from six until midnight should be able to
   put a stop to it without waiting for anybody to deploy anything. */
export const PRAYER_MAX_DEFAULT = 24 * 60;

export async function longestPrayer(sql) {
  const [row] = await sql`
    select value from public.settings where key = 'prayer_max_minutes'`;
  const n = Number(row && row.value);
  return Number.isInteger(n) && n >= PRAYER_MIN_MINUTES && n <= 24 * 60
    ? n : PRAYER_MAX_DEFAULT;
}

/* '4 hours', '90 minutes' — however it reads most plainly. */
export function spanWords(mins) {
  if (mins % 60 === 0) {
    const h = mins / 60;
    return h === 1 ? 'an hour' : h + ' hours';
  }
  if (mins < 60) return mins + ' minutes';
  const h = Math.floor(mins / 60), m = mins % 60;
  return h + (h === 1 ? ' hour ' : ' hours ') + m + ' minutes';
}

const clockOf = t => String(t).slice(0, 5);

/* What else is happening in that room at that time.
 *
 * One query for the church's diary and one for the people already praying,
 * which is the whole of what 'can somebody pray here' turns on. Both the form
 * and a change go through this, so the two cannot drift apart.
 *
 * `ignoreId` is the sign-up being moved: a booking does not clash with where
 * it already is.
 */
export async function roomLoad(sql, roomId, on, from, to, ignoreId) {
  const [room] = await sql`
    select id, slug, name, seats from public.rooms where id = ${roomId}`;
  if (!room) return null;

  /* The diary, read through the bookings' own period column — so a meeting
     that runs past midnight is caught by the same arithmetic that stops two
     meetings being booked on top of each other, rather than by a second copy
     of it here. Only a meeting that is actually on: one waiting for the
     office is not a meeting yet, and a released one has given the room back. */
  const meetings = await sql`
    select b.starts_at, b.ends_at, b.ends_next_day, coalesce(d.name, '') as dept
      from public.bookings b
      left join public.departments d on d.id = b.department_id
     where b.room_id = ${roomId}
       and b.status in ('booked', 'in-use')
       and b.period && tsrange(${on}::date + ${from}::time,
                               ${on}::date + ${to}::time, '[)')
     order by b.starts_at`;

  /* Everybody whose prayer overlaps this one, whether the office has answered
     them or not. A room does not care which of them has been confirmed, and a
     space somebody is waiting on is not a space going spare. */
  const [{ taken }] = await sql`
    select coalesce(sum(how_many), 0)::int as taken
      from public.prayer_signups
     where room_id = ${roomId}
       and on_date = ${on}::date
       and status in ('coming', 'waiting')
       and starts_at < ${to}::time
       and ends_at > ${from}::time
       and id <> ${ignoreId || 0}`;

  return { room, meetings, taken, left: room.seats - taken };
}

/* The room is in use. Which meeting, and when, so they can pick round it. */
function diaryRefusal(load) {
  if (!load.meetings.length) return null;
  const m = load.meetings[0];
  const whose = m.dept ? ' for ' + m.dept : '';
  const until = clockOf(m.ends_at) + (m.ends_next_day ? ' the next morning' : '');
  return load.room.name + ' is in use then. There is a meeting' + whose + ' from ' +
    clockOf(m.starts_at) + ' to ' + until +
    ', so nobody can pray in there at that time. Please pick another time, or another room.';
}

/* The room is full, or too full for this many. */
function fullRefusal(load, howMany) {
  if (howMany <= load.left) return null;
  if (load.left <= 0) {
    return load.room.name + ' is full at that time. All ' + load.room.seats +
      ' spaces are taken. Please pick another time, or another room.';
  }
  return 'There ' + (load.left === 1 ? 'is only 1 space' : 'are only ' + load.left + ' spaces') +
    ' left in ' + load.room.name + ' at that time, and you have asked for ' + howMany + '.';
}

/* Ruth, 11 December: "every time a person books 'room 2' the system should say
 * for example 2 more spaces left". Said after the sign-up is in, counting this
 * one, so the number is what the next person will actually find.
 */
export function spacesWords(load, howMany) {
  const left = load.left - howMany;
  return load.room.name + ' — ' +
    (left <= 0 ? 'that was the last space at that time.'
     : left === 1 ? '1 more space left at that time.'
     : left + ' more spaces left at that time.');
}

/* The three of them, in the order somebody would ask. Returns a sentence to
   refuse with, or null if they may come. */
async function mayPray(sql, { roomId, on, from, to, howMany, ignoreId, cap }) {
  const span = minutesOf(to) - minutesOf(from);
  if (span < PRAYER_MIN_MINUTES) {
    return { refusal: 'A time of prayer has to be at least ' +
      spanWords(PRAYER_MIN_MINUTES) + ' long.' };
  }
  if (cap < 24 * 60 && span > cap) {
    return { refusal: 'That is ' + spanWords(span) + '. The longest one booking can be is ' +
      spanWords(cap) + ' — ask the office if you would like longer than that.' };
  }
  const load = await roomLoad(sql, roomId, on, from, to, ignoreId);
  if (!load) return { refusal: 'That is not one of our rooms.' };
  return { load, refusal: diaryRefusal(load) || fullRefusal(load, howMany) };
}

/* The other half of 'the system should work together'.
 *
 * A church meeting going into a room somebody has already been told they may
 * pray in. The meeting wins, because the church's own diary comes first — but
 * somebody has to tell them, and nothing did. So the office is handed a line
 * about it while it is still looking at the screen it booked from.
 *
 * Never throws, and that is the whole of why it is wrapped. It is called after
 * a booking is already committed, and the prayer table arrives in a migration
 * somebody runs by hand — so on a church that has not run it yet, a question
 * about prayer must not be able to fail a room booking that has already
 * happened. No answer is a missing warning; a thrown one is a 500 on a
 * booking that is sitting in the database.
 */
export async function prayerInTheWay(sql, roomId, on, from, to, overnight) {
  const spans = overnight
    ? [[on, from, '23:59:59'], [dayOn(on, 1), '00:00:00', to]]
    : [[on, from, to]];
  let times = 0, people = 0;
  try {
    for (const [day, a, b] of spans) {
      const [row] = await sql`
        select count(*)::int as times, coalesce(sum(how_many), 0)::int as people
          from public.prayer_signups
         where room_id = ${roomId} and on_date = ${day}::date
           and status in ('coming', 'waiting')
           and starts_at < ${b}::time and ends_at > ${a}::time`;
      times += row.times;
      people += row.people;
    }
  } catch (e) {
    console.error('Hub API could not look for prayer in the way:', e && (e.message || e));
    return null;
  }
  if (!times) return null;
  return (people === 1 ? 'Somebody is' : people + ' people are') +
    ' already down to pray in that room at that time, and they have not been told. ' +
    'Open Prayer and either move them or let them know.';
}

async function readBack(sql, id, who) {
  const [row] = await sql`
    select s.id, s.on_date, s.starts_at, s.ends_at, s.how_many, s.first_time,
           s.focus, s.status, s.name, s.contact, s.office_note, s.person_id,
           s.decision_note, s.created_at, r.slug as room_slug,
           nb.name as noted_by_name, rb.name as ruled_by_name
      from public.prayer_signups s
      left join public.rooms r on r.id = s.room_id
      left join public.people nb on nb.id = s.noted_by
      left join public.people rb on rb.id = s.ruled_by
     where s.id = ${id}`;
  return row ? prayerFor(row, who) : null;
}

async function roomIdFor(sql, slug) {
  if (!slug) return null;
  const [room] = await sql`select id from public.rooms
                            where lower(slug) = lower(${String(slug)}) and active`;
  return room ? room.id : undefined;      // undefined: asked for, and not ours
}

/* ------------------------------------------------- putting your name down */

export async function create(sql, request, who, body, env) {
  /* The onsite team reads the building and books nothing. Ruth,
     26 December: a Viewer "can see the bookings calendar". */
  if (!mayBook(who)) return refuse('Only somebody who books rooms can do that.', 403);
  const on = isDay(body.on) ? body.on : null;
  const from = asTime(body.from);
  const to = asTime(body.to);
  if (!on) return refuse('Which day are you coming?');
  if (!from || !to) return refuse('What time are you coming, and until when?');
  if (to <= from) return refuse('The finish time has to be after the start time.');

  const today = churchDay();
  if (on < today) return refuse('That day has already gone.');
  if (on > monthsOn(today, MONTHS_AHEAD)) {
    return refuse('That is more than a year away. Check the year on the date.');
  }

  const roomId = await roomIdFor(sql, body.room);
  if (roomId === undefined) return refuse('That is not one of our rooms.');
  /* A room has to be named. 'Wherever there is room' came off the list on
     11 December, because a room nobody names cannot be counted against its
     seats — and the seats are the whole reason the office needs to know. */
  if (!roomId) return refuse('Which room are you coming to?');

  const howMany = Number(body.howMany ?? 1);
  if (!Number.isInteger(howMany) || howMany < 1 || howMany > 500) {
    return refuse('How many of you are coming? One or more.');
  }

  /* How long, whether the room is in use, and whether it has the space. All
     three before anything is written down, so nobody is told 'thank you' for
     a time they cannot have. */
  const cap = await longestPrayer(sql);
  const check = await mayPray(sql, { roomId, on, from, to, howMany, cap });
  if (check.refusal) return refuse(check.refusal, 409);

  /* Whoever is signed in is whoever is coming.
   *
   * Ruth, 11 December: "the same email one used to login should be the same
   * email to send it to, so this is not needed, it should be automatic."
   *
   * The screen used to have a box for somebody else's address, so the office
   * could put down a person who had rung up. It is gone, and so is the box —
   * the address is already known, it was typed to get in, and asking for it
   * again is asking somebody to prove who they already are. One fewer thing
   * to type wrong, and no way at all to send a stranger's confirmation to the
   * wrong inbox.
   *
   * The office putting somebody else down is a different job. It belongs on
   * the office's own screen, where it can be done deliberately, and it is not
   * here until it is built there. */
  const person = who;

  const name = String(body.name || '').trim() || person.name;
  if (name.length > 80) return refuse('That name is too long for the list.');

  const [made] = await sql`
    insert into public.prayer_signups
      (on_date, starts_at, ends_at, room_id, person_id, name, contact,
       how_many, first_time, focus, status)
    values (${on}, ${from}, ${to}, ${roomId}, ${person.id}, ${name},
            ${String(body.contact || '').trim().slice(0, 120)},
            ${howMany}, ${body.firstTime === true},
            ${String(body.focus || '').trim().slice(0, 1000)}, 'waiting')
    returning id`;

  /* Straight away, so nobody is left wondering whether it got through. It
     says what was asked for and that it is not confirmed yet.
     What the sending did comes back with the answer, so the screen can say
     'we have emailed you' only when that is true. */
  const post = await tellPrayer(sql, env, made.id);

  return json({
    ok: true,
    prayer: await readBack(sql, made.id, who),
    /* What the next person will find in that room at that time, counting this
       one. Ruth asked for it to be said every time somebody books. */
    spaces: { left: Math.max(0, check.load.left - howMany),
              of: check.load.room.seats,
              words: spacesWords(check.load, howMany) },
    emailed: Boolean(post && post.sent),
    ...(post && !post.sent
      ? { emailProblem: post.detail || (post.why === 'no-provider'
            ? 'The portal has nowhere to send email from yet.'
            : post.why === 'turned-off'
            ? 'You have turned this kind of email off on your People entry.'
            : 'The email was refused.') }
      : {}),
  }, 201);
}

/* ------------------------------------------------------- the office answers */

export async function rule(sql, request, who, id, decision, body, env) {
  if (!isAdmin(who)) return refuse('Only the church office can answer a prayer booking.', 403);

  const [s] = await sql`select * from public.prayer_signups where id = ${id}`;
  if (!s) return refuse('That is not on the list any more.', 404);
  if (s.status === 'coming' || s.status === 'declined') {
    return refuse('That one has already been answered.', 409);
  }
  if (s.status === 'cancelled') {
    return refuse('They took their own name off that one.', 409);
  }

  const note = String(body.note || '').trim();
  // Saying no with nothing after it is the thing people actually complain
  // about. They will have planned round it.
  if (decision === 'decline' && !note) {
    return refuse('Say why, so they know where they stand.');
  }

  await sql`
    update public.prayer_signups
       set status = ${decision === 'approve' ? 'coming' : 'declined'},
           decision_note = ${note},
           ruled_by = ${who.id}, ruled_at = now()
     where id = ${id}`;

  // Whatever the answer, they hear it.
  if (decision === 'approve') await tellPrayerYes(sql, env, id);
  else await tellPrayerNo(sql, env, id);

  return json({ ok: true, prayer: await readBack(sql, id, who) });
}

/* ------------------------------------------------------- changing your mind */

export async function cancel(sql, request, who, id, body, env) {
  const [s] = await sql`select * from public.prayer_signups where id = ${id}`;
  if (!s) return refuse('That is not on the list any more.', 404);
  if (s.person_id !== who.id && !isAdmin(who)) {
    return refuse('That is not yours to take off the list.', 403);
  }
  if (s.status === 'cancelled') {
    return refuse('That one is already off the list.', 409);
  }
  if (s.status === 'declined') {
    return refuse('The office has already said no to that one.', 409);
  }

  const office = isAdmin(who) && s.person_id !== who.id;
  /* The office cannot take somebody off without saying why. They will have
     got up at five for it; 'no' with nothing after it is not an answer. */
  const reason = office ? String(body.reason || '').trim() : '';
  if (office && !reason) {
    return refuse('Say why, so they are not turning up to a locked building.');
  }

  await sql`update public.prayer_signups set status = 'cancelled' where id = ${id}`;
  /* The office taking somebody off says why, and signs it. Somebody taking
     their own name off owes nobody an explanation.
     It is kept with the office's answers, which are for the person. The
     office's own note is a different thing: it stays as it was, unsent. */
  if (reason) {
    await sql`update public.prayer_signups
                 set decision_note = ${reason}, ruled_by = ${who.id}, ruled_at = now()
               where id = ${id}`;
  }

  // Taken off by somebody else means somebody else has to tell them.
  if (office) await tellPrayerOff(sql, env, id);

  return json({ ok: true, prayer: await readBack(sql, id, who) });
}

/* ---------------------------------------------- changing what you put down */

export async function change(sql, request, who, id, body) {
  const [s] = await sql`select * from public.prayer_signups where id = ${id}`;
  if (!s) return refuse('That is not on the list any more.', 404);

  const office = isAdmin(who);
  if (s.person_id !== who.id && !office) {
    return refuse('That is not yours to change.', 403);
  }

  /* The office writing a note on somebody's sign-up is the office's own
     doing, and it is signed. Nobody else may write in that column. */
  if (body.note !== undefined && !office) {
    return refuse('Only the church office writes notes on the prayer list.', 403);
  }

  const on = body.on === undefined ? null : (isDay(body.on) ? body.on : false);
  if (on === false) return refuse('Which day are you coming?');
  const from = body.from === undefined ? null : asTime(body.from);
  const to = body.to === undefined ? null : asTime(body.to);
  if (body.from !== undefined && !from) return refuse('What time are you coming?');
  if (body.to !== undefined && !to) return refuse('What time are you going until?');

  const nextFrom = from || s.starts_at;
  const nextTo = to || s.ends_at;
  if (String(nextTo) <= String(nextFrom)) {
    return refuse('The finish time has to be after the start time.');
  }

  let roomId = s.room_id;
  if (body.room !== undefined) {
    const found = await roomIdFor(sql, body.room);
    if (found === undefined) return refuse('That is not one of our rooms.');
    roomId = found;
  }

  let howMany = s.how_many;
  if (body.howMany !== undefined) {
    howMany = Number(body.howMany);
    if (!Number.isInteger(howMany) || howMany < 1 || howMany > 500) {
      return refuse('How many of you are coming? One or more.');
    }
  }

  /* Moved, so the diary, the spaces and the length are all asked again — it
     is the same question as asking in the first place, and the answer must be
     the same. The sign-up being moved is left out of its own sum. */
  if (body.on !== undefined || body.from !== undefined || body.to !== undefined ||
      body.room !== undefined || body.howMany !== undefined) {
    const cap = await longestPrayer(sql);
    const check = await mayPray(sql, {
      roomId, on: on || dayOf(s.on_date), from: nextFrom, to: nextTo,
      howMany, ignoreId: s.id, cap,
    });
    if (check.refusal) return refuse(check.refusal, 409);
  }

  const note = body.note === undefined ? null : String(body.note).trim();

  /* A note that has been rubbed out is not a note somebody wrote, so the name
     and the date go with it rather than standing over an empty box. */
  const signedBy = note === null ? s.noted_by : (note ? who.id : null);
  const signedAt = note === null ? s.noted_at : (note ? new Date() : null);

  await sql`
    update public.prayer_signups
       set on_date   = ${on || s.on_date},
           starts_at = ${nextFrom},
           ends_at   = ${nextTo},
           room_id   = ${roomId},
           how_many  = ${howMany},
           focus     = ${body.focus === undefined ? s.focus : String(body.focus).trim().slice(0, 1000)},
           contact   = ${body.contact === undefined ? s.contact : String(body.contact).trim().slice(0, 120)},
           office_note = ${note === null ? s.office_note : note},
           noted_by  = ${signedBy},
           noted_at  = ${signedAt}
     where id = ${id}`;

  return json({ ok: true, prayer: await readBack(sql, id, who) });
}
