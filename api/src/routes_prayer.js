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
 *   hour is the point of the thing, so no clash is looked for and a time is
 *   never refused for being taken. What the office is weighing is whether the
 *   building can be open, lit and staffed — not whether the room is free.
 *
 * Nothing is ever deleted. A declined ask and a cancelled one both stay,
 * because 'what did we say to them, and when' is a question somebody will
 * ask.
 */

import { json, refuse } from './http.js';
import { timeOf, minutesOf, isAdmin, prayerFor } from './shape.js';
import { today as churchDay } from './clock.js';
import { admit, tidyEmail } from './auth.js';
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

  /* The office putting down somebody who rang up.
   *
   * Their address, not their name, so the booking belongs to them: the
   * confirmation and the answer go to the person who is coming, and it shows
   * up on their own screen rather than on the office's. An address the church
   * has never seen gets an account, the same as if they had signed in. */
  let person = who;
  if (body.forEmail !== undefined && String(body.forEmail).trim()) {
    if (!isAdmin(who)) {
      return refuse('Only the church office can put somebody else down.', 403);
    }
    const address = tidyEmail(body.forEmail);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(address)) {
      return refuse('That is not an email address.');
    }
    const [found] = await sql`
      select id, name from public.people where lower(email) = ${address}`;
    person = found || await admit(sql, env, address);
    if (!person) {
      return refuse('That address cannot be given an account here.', 403);
    }
  }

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
  const reason = isAdmin(who) ? String(body.reason || '').trim() : '';
  if (office && !reason) {
    return refuse('Say why, so they are not turning up to a locked building.');
  }

  await sql`update public.prayer_signups set status = 'cancelled' where id = ${id}`;
  /* The office taking somebody off says why, and signs it. Somebody taking
     their own name off owes nobody an explanation. */
  if (reason) {
    await sql`update public.prayer_signups
                 set office_note = ${reason}, noted_by = ${who.id}, noted_at = now()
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
