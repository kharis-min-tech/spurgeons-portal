/* Spurgeons Hub — the screens the church office runs the building from.
 *
 * Rooms, people, departments, the numbers on Door codes, and the record of
 * what the portal has emailed.
 *
 * One rule runs through the People screen and is not negotiable: only an Owner
 * appoints an admin, and only an Owner lets somebody sign in. An admin who
 * could promote themselves is not a role, it is a formality.
 */

import { json, refuse } from './http.js';
import { record } from './record.js';
import { hashPassword, tidyEmail, forgetDevices } from './auth.js';
import { judgeEmail } from './email.js';
import { isAdmin, roomFor, isoDay, minutesNow, minutesOf, timeOf } from './shape.js';
import { keep, forget, photoUrl, canStorePhotos } from './photos.js';
import { tellTheirRole, tellRemoved, tellRoomGone } from './notify.js';
import { LONDON } from './clock.js';

const isOwner = who => who?.role === 'owner';

/* Pictures of a room, however the screen sent them. */
const picturesIn = body => (Array.isArray(body.photos) ? body.photos
  : body.photo ? [body.photo] : [])
  .map(x => String(x || '').trim()).filter(Boolean);

/* How many a room may have. Enough to show a space; not a gallery. */
const MAX_PHOTOS = 6;

/* A room with its departments and its pictures, in the shape the screens
 * read. One place, so adding and changing a room answer the same way. */
async function readRoom(sql, env, id) {
  const [row] = await sql`
    select r.*,
           coalesce((select array_agg(ph.key order by ph.position, ph.id)
                       from public.room_photos ph where ph.room_id = r.id), '{}') as photo_keys
      from public.rooms r
     where r.id = ${id}`;
  return row ? roomFor({ ...row, photos: (row.photo_keys || []).map(k => photoUrl(env, k)) }) : null;
}
const office = (who, what) => isAdmin(who) ? null : refuse(`Only the church office can ${what}.`, 403);

/* -------------------------------------------------------------------- rooms */

export async function addRoom(sql, request, who, body, env) {
  const no = office(who, 'add a room'); if (no) return no;

  const slug = String(body.id || body.slug || '').trim().toLowerCase();
  const name = String(body.name || '').trim();
  const seats = Number(body.seats);
  if (!/^[a-z0-9-]{1,20}$/.test(slug)) {
    return refuse('A room needs a short name: letters, numbers and dashes.');
  }
  if (!name) return refuse('What is the room called?');
  if (!Number.isInteger(seats) || seats < 1) return refuse('How many people does it seat?');

  /* No room without a picture of it.
   *
   * Somebody choosing between Room 4 and Hall B is choosing a space, and a
   * name and a seat count do not tell them whether it has windows or where
   * the chairs are. */
  const photos = picturesIn(body);
  if (!photos.length) return refuse('Add at least one photograph of the room.');
  if (!canStorePhotos(env)) {
    return refuse('The portal has nowhere to keep photographs yet.', 503);
  }

  /* Written to R2 before the room exists, so a picture that will not go
     anywhere stops the whole thing rather than leaving a room with no
     photograph of it. Anything already written is tidied away. */
  const kept = [];
  for (const value of photos.slice(0, MAX_PHOTOS)) {
    const out = await keep(env, value);
    if (out.bad) {
      for (const done of kept) await forget(env, done.key);
      return refuse(out.bad);
    }
    kept.push(out);
  }

  /* Who may book it. Ruth, 11 December: "put a anyone section and make it
     work !! dont just write it." The form had always asked and the answer had
     always been thrown away here. Two answers, because that is what she
     asked for — anybody signed in, or the church office only. */
  const may = String(body.may || 'anyone').trim().toLowerCase();
  if (may !== 'anyone' && may !== 'admins') {
    return refuse('Say whether anyone may book it, or the office only.');
  }
  // What the church actually uses it for, in its own words.
  const usedFor = String(body.usedFor || '').trim().slice(0, 400);

  /* Removing a room does not delete it. It cannot: the register has to keep
   * saying where last month's meetings were, and deleting the room would take
   * that with it. So the row stays, holding its short name, which is unique
   * across every room there has ever been.
   *
   * Ruth, 26 December 2026, with an empty Rooms screen in front of her:
   * "tried to create a room with the same name as i dont have a room yet
   * existing, showe me this bug ... i dont have a room yet." She was right.
   * Every short name she had ever used was taken for good by a room she
   * could no longer see, and the portal told her a room existed that it was
   * also refusing to show her. Nothing she could do on any screen would
   * free the name again.
   *
   * So adding a room by the short name of a removed one brings that room
   * back, with everything on the form written over it. It is the same room
   * returning, which is what removing it always promised: "the room is not
   * deleted". What was booked into it is still booked into it, and the
   * answer says so, so nothing reappears unannounced. */
  const [standing] = await sql`
    select id, name, active from public.rooms where lower(slug) = lower(${slug})`;

  if (standing && standing.active) {
    return refuse('There is already a room with that short name.');
  }

  if (standing) {
    const back = await sql.begin(async sql => {
      await sql`
        update public.rooms
           set name = ${name}, seats = ${seats},
               facilities = ${String(body.facilities || '').trim() || '—'},
               bookable_by = ${may}, used_for = ${usedFor}, active = true
         where id = ${standing.id}`;
      /* The form was filled in fresh, so these are the room's pictures now.
         The old ones go, rows and files alike, rather than being left in R2
         with nothing pointing at them. */
      const was = await sql`select key from public.room_photos where room_id = ${standing.id}`;
      await sql`delete from public.room_photos where room_id = ${standing.id}`;
      for (const old of was) await forget(env, old.key);
      for (const [at, pic] of kept.entries()) {
        await sql`insert into public.room_photos
                    (room_id, key, content_type, bytes, position, added_by)
                  values (${standing.id}, ${pic.key}, ${pic.type}, ${pic.bytes}, ${at}, ${who.id})`;
      }
      const [{ count }] = await sql`
        select count(*)::int as count from public.bookings
         where room_id = ${standing.id} and status <> 'cancelled'`;
      return { id: standing.id, held: count };
    });
    return json({ ok: true, broughtBack: true, held: back.held,
                  room: await readRoom(sql, env, back.id) }, 200);
  }

  const made = await sql.begin(async sql => {
    const [room] = await sql`
      insert into public.rooms (slug, name, seats, facilities, bookable_by, used_for)
      values (${slug}, ${name}, ${seats},
              ${String(body.facilities || '').trim() || '—'},
              ${may}, ${usedFor})
      returning id`;
    for (const [at, pic] of kept.entries()) {
      await sql`insert into public.room_photos
                  (room_id, key, content_type, bytes, position, added_by)
                values (${room.id}, ${pic.key}, ${pic.type}, ${pic.bytes}, ${at}, ${who.id})`;
    }
    return room;
  });

  return json({ ok: true, room: await readRoom(sql, env, made.id) }, 201);
}

/* Everything still outstanding against a room that is being taken out.
 *
 * Ruth, 28 December 2026: "if a room is deleted and people were requesting
 * that room, make sure theres an automatic email on rejection due to the
 * fact that the room was deleted/removed."
 *
 * An ask for a removed room used to simply sit there. Nobody had answered it
 * and nobody could: the room was off every screen, so the office never saw
 * the ask again, and the person who made it waited for a letter that was
 * never coming. A booking still waiting to be approved was in the same
 * position. Neither could ever happen, and neither was ever said.
 *
 * So taking a room out answers everything outstanding against it, and says
 * why rather than leaving somebody to work it out.
 *
 * Bookings already approved were deliberately left alone, on the reasoning
 * that calling off somebody's Sunday was the office's decision to make.
 * Ruth, 29 December 2026, looking at a confirmed booking standing in a room
 * that had been shut: "The user was not emailed about this." The reasoning
 * was wrong. A confirmed booking in a closed room is the one that matters
 * most — that is the person who turns up at a locked door, and leaving it
 * to be noticed by hand means it is noticed by nobody.
 *
 * So everything still to come goes: waiting or confirmed. What has already
 * happened stays exactly as it was, because the church has to be able to
 * answer what went on in that room a year later, and a booking that has
 * already started is left to finish rather than called off underneath the
 * people sitting in it.
 */
const roomIsGone = name =>
  `${name} has been closed, so this cannot go ahead.`;

async function answerWhatIsLeft(sql, room, who) {
  const said = roomIsGone(room.name);

  const asks = await sql`
    update public.requests
       set status = 'declined', note = ${said},
           ruled_by = ${who.id}, ruled_at = now()
     where room_id = ${room.id} and status in ('processing', 'waiting')
    returning id`;
  for (const a of asks) {
    await record(sql, { requestId: a.id, action: 'declined', who, note: said });
  }

  /* Still to come: on a later day, or later today and not yet begun. Read
     first, because what the letter has to say depends on whether they had
     the room already, and an update cannot report the status it overwrote.
     Safe to read and then write: the caller holds a transaction open. */
  const day = isoDay();
  const byNow = timeOf(minutesNow());
  const due = await sql`
    select id, status from public.bookings
     where room_id = ${room.id}
       and status in ('pending', 'booked')
       and (on_date > ${day} or (on_date = ${day} and starts_at > ${byNow}))
     order by id`;

  /* The approver is kept where there was one: who said yes is part of the
     record, and a cancellation is written where cancellations go. */
  if (due.length) {
    await sql`
      update public.bookings
         set status = 'cancelled', cancelled_at = now(),
             approved_by = coalesce(approved_by, ${who.id}),
             approved_at = coalesce(approved_at, now()),
             decision_note = coalesce(decision_note, ${said}),
             cancel_reason = ${said}
       where id in ${sql(due.map(b => b.id))}`;
  }
  for (const b of due) {
    await record(sql, { bookingId: b.id, action: 'cancelled', who, note: said });
  }

  return { asks: asks.map(a => a.id),
           held: due.map(b => ({ id: b.id, confirmed: b.status === 'booked' })) };
}

export async function editRoom(sql, request, who, slug, body, env) {
  const no = office(who, 'change a room'); if (no) return no;

  const [room] = await sql`select * from public.rooms where lower(slug) = lower(${slug})`;
  if (!room) return refuse('That is not one of our rooms.', 404);

  const name = body.name === undefined ? room.name : String(body.name).trim();
  const seats = body.seats === undefined ? room.seats : Number(body.seats);
  if (!name) return refuse('What is the room called?');
  if (!Number.isInteger(seats) || seats < 1) return refuse('How many people does it seat?');

  /* Who may book it, and what it is for, are changeable like everything else
     about a room — a hall the office decides to keep should not need a new
     room making. */
  const may = body.may === undefined ? (room.bookable_by || 'anyone')
            : String(body.may).trim().toLowerCase();
  if (may !== 'anyone' && may !== 'admins') {
    return refuse('Say whether anyone may book it, or the office only.');
  }
  const usedFor = body.usedFor === undefined ? (room.used_for || '')
                : String(body.usedFor).trim().slice(0, 400);

  /* Only on the way out, and only once. Changing anything else about a room
     that is already out must not answer anything a second time. */
  const goingOut = body.active !== undefined && body.active === false && room.active;
  let cleared = { asks: [], held: [] };

  await sql.begin(async sql => {
    await sql`
      update public.rooms
         set name = ${name}, seats = ${seats},
             facilities = ${body.facilities === undefined ? room.facilities
                            : (String(body.facilities).trim() || '—')},
             bookable_by = ${may},
             used_for = ${usedFor},
             active = ${body.active === undefined ? room.active : body.active !== false}
       where id = ${room.id}`;
    if (goingOut) cleared = await answerWhatIsLeft(sql, { ...room, name }, who);
  });

  /* After the change is safely down, never inside it. An email that will not
     send must not undo the removal, which is the same rule the rest of the
     portal keeps. */
  for (const id of cleared.asks) await tellRoomGone(sql, env, { requestId: id });
  for (const b of cleared.held) {
    await tellRoomGone(sql, env, { bookingId: b.id, confirmed: b.confirmed });
  }

  return json({ ok: true, room: await readRoom(sql, env, room.id),
                told: cleared.asks.length + cleared.held.length });
}

/* A room gone for good.
 *
 * Ruth, 28 December 2026: "add a remove button when admin wants room
 * actually gone completely."
 *
 * Closing a room keeps it, which is the point of the switch. This is the
 * other thing: a room added by mistake, or one the church no longer has at
 * all, taken off the database entirely.
 *
 * Two rules, and the database holds the second one itself.
 *
 *   It must be closed first. Deleting a room somebody can still book is a
 *   way to lose a meeting by accident, and closing it is what tells the
 *   people waiting on it.
 *
 *   Nothing may ever have been booked into it. bookings and
 *   recurring_bookings point at a room with 'on delete restrict', so the
 *   register cannot be left saying a meeting happened nowhere. The check
 *   below is so the office is told why in words; the database would refuse
 *   it regardless, which is what makes the promise worth anything.
 */
export async function deleteRoom(sql, request, who, slug, env) {
  const no = office(who, 'remove a room'); if (no) return no;

  const [room] = await sql`select * from public.rooms where lower(slug) = lower(${slug})`;
  if (!room) return refuse('That is not one of our rooms.', 404);

  if (room.active) {
    return refuse('Close ' + room.name + ' first. A room that can still be booked ' +
                  'is not one to delete.');
  }

  const [{ held }] = await sql`
    select (select count(*) from public.bookings where room_id = ${room.id})
         + (select count(*) from public.recurring_bookings where room_id = ${room.id})
           as held`;
  if (Number(held) > 0) {
    return refuse(room.name + ' cannot be deleted, because the register still has ' +
      Number(held) + (Number(held) === 1 ? ' booking' : ' bookings') + ' in it. ' +
      'Deleting the room would take that part of the building\u2019s record with it. ' +
      'Leave it closed instead: it is off every list either way.', 409);
  }

  /* The pictures go too, out of R2 as well as out of the table, or the
     church pays to store photographs of a room that no longer exists. */
  const shots = await sql`select key from public.room_photos where room_id = ${room.id}`;
  await sql`delete from public.rooms where id = ${room.id}`;
  for (const shot of shots) await forget(env, shot.key);

  return json({ ok: true, deleted: room.slug, name: room.name });
}

/* Another photograph of a room somebody already added. */
export async function addRoomPhotos(sql, request, who, slug, body, env) {
  const no = office(who, 'add a photograph'); if (no) return no;
  if (!canStorePhotos(env)) return refuse('The portal has nowhere to keep photographs yet.', 503);

  const [room] = await sql`select id, name from public.rooms where lower(slug) = lower(${slug})`;
  if (!room) return refuse('That is not one of our rooms.', 404);

  const [{ have }] = await sql`
    select count(*)::int as have from public.room_photos where room_id = ${room.id}`;
  const photos = picturesIn(body);
  if (!photos.length) return refuse('Choose a photograph.');
  if (have + photos.length > MAX_PHOTOS) {
    return refuse(`A room shows ${MAX_PHOTOS} photographs at most. ` +
                  `${room.name} already has ${have}.`);
  }

  const kept = [];
  for (const value of photos) {
    const out = await keep(env, value);
    if (out.bad) {
      for (const done of kept) await forget(env, done.key);
      return refuse(out.bad);
    }
    kept.push(out);
  }

  await sql.begin(async sql => {
    for (const [at, pic] of kept.entries()) {
      await sql`insert into public.room_photos
                  (room_id, key, content_type, bytes, position, added_by)
                values (${room.id}, ${pic.key}, ${pic.type}, ${pic.bytes},
                        ${have + at}, ${who.id})`;
    }
  });

  return json({ ok: true, room: await readRoom(sql, env, room.id) }, 201);
}

/* Taking one down. The file goes from R2 as well as the row from the table —
 * a bucket quietly filling with pictures nothing points at is somebody's
 * problem later. */
export async function removeRoomPhoto(sql, request, who, slug, key, env) {
  const no = office(who, 'remove a photograph'); if (no) return no;

  const [row] = await sql`
    delete from public.room_photos ph
     using public.rooms r
     where ph.room_id = r.id and lower(r.slug) = lower(${slug}) and ph.key = ${key}
    returning ph.key, r.id as room_id`;
  if (!row) return refuse('That photograph is not there.', 404);

  const [{ left }] = await sql`
    select count(*)::int as left from public.room_photos where room_id = ${row.room_id}`;
  if (left === 0) {
    // Put it back. A room without a picture of it is the thing the church
    // asked the portal to stop.
    await sql`insert into public.room_photos (room_id, key, content_type, position, added_by)
              select ${row.room_id}, ${row.key}, 'image/jpeg', 0, ${who.id}`;
    return refuse('That is the only photograph of the room. Add another first.', 409);
  }

  await forget(env, row.key);
  return json({ ok: true, room: await readRoom(sql, env, row.room_id) });
}

/* ------------------------------------------------------------------- people */

export async function addPerson(sql, request, who, body, env) {
  const no = office(who, 'add somebody'); if (no) return no;

  const name = String(body.name || '').trim();
  const email = tidyEmail(body.email);
  const role = String(body.role || 'user');
  if (!name) return refuse('What is their name?');
  /* The same judge the sign-in box uses, so the office cannot type in an
     address the front door would have turned away. */
  const verdict = judgeEmail(email);
  if (!verdict.ok) return refuse(verdict.why, 400, verdict.meant ? { meant: verdict.meant } : {});
  /* Ruth, 22 December: "theres no such thing as group leader anymore everyone
     apart from admin and owner are members". Nobody new can be made one.
     The column still accepts it, because people stored as one are real
     people and their rows are put right by hand, not by a refusal here. */
  if (!['viewer', 'user', 'admin', 'owner'].includes(role)) {
    return refuse('Viewer, user, admin or owner.');
  }
  if (!isOwner(who) && (role === 'admin' || role === 'owner')) {
    return refuse('Only an Owner can appoint an admin.', 403);
  }
  if (body.signsIn === true && !isOwner(who)) {
    return refuse('Only an Owner can let somebody sign in.', 403);
  }

  const [made] = await sql`
    insert into public.people (name, email, role, signs_in)
    values (${name}, ${email}, ${role}, ${body.signsIn === true})
    returning id, name, email, role, signs_in`;


  // Somebody added straight into the office is told the same thing somebody
  // promoted into it is told. One rule, whichever way they arrived.
  let told = null;
  if (made.role === 'admin' || made.role === 'owner') {
    told = await tellTheirRole(sql, env, made.id, null);
  }

  return json({ ok: true, person: {
    id: made.id, name: made.name, email: made.email, role: made.role, signsIn: made.signs_in,
  }, ...(told ? { emailed: told.sent === true } : {}) }, 201);
}

export async function editPerson(sql, request, who, id, body, env) {
  const no = office(who, 'change somebody'); if (no) return no;

  const [person] = await sql`select * from public.people where id = ${id}`;
  if (!person) return refuse('There is nobody with that number.', 404);

  const wantsRole = body.role !== undefined && body.role !== person.role;
  const wantsSignIn = body.signsIn !== undefined && body.signsIn !== person.signs_in;

  if ((wantsRole || wantsSignIn) && !isOwner(who)) {
    return refuse('Only an Owner can change what somebody may do.', 403);
  }
  if (wantsRole && !['viewer', 'user', 'admin', 'owner'].includes(String(body.role))) {
    return refuse('Viewer, user, admin or owner.');
  }
  // An Owner who demotes themselves leaves the church with nobody able to
  // appoint anybody. The portal will not let that happen by accident.
  if (person.id === who.id && wantsRole && body.role !== 'owner') {
    const [{ count }] = await sql`select count(*)::int from public.people where role = 'owner'`;
    if (count <= 1) return refuse('You are the only Owner. Appoint another one first.', 409);
  }

  const role = wantsRole ? String(body.role) : person.role;
  // A password belongs to an admin or an owner. Demoting somebody takes it
  // with them, which is also what the database insists on.
  const losesPassword = person.password_hash && role !== 'admin' && role !== 'owner';

  /* With the approval queue gone, unticking somebody has to mean something
     stronger than 'not yet'. It means barred, and signing in with iKharis
     will not undo it. Ticking them again lifts the bar. */
  const barring = wantsSignIn && body.signsIn !== true;
  const unbarring = wantsSignIn && body.signsIn === true;

  await sql.begin(async sql => {
    await sql`
      update public.people
         set name = ${body.name === undefined ? person.name : String(body.name).trim() || person.name},
             role = ${role},
             signs_in = ${wantsSignIn ? body.signsIn === true : person.signs_in},
             barred_at = ${barring ? new Date() : (unbarring ? null : person.barred_at)},
             barred_by = ${barring ? who.id : (unbarring ? null : person.barred_by)},
             barred_reason = ${barring ? (String(body.reason || '').trim() || null)
                                       : (unbarring ? null : person.barred_reason)},
             password_hash = ${losesPassword ? null : person.password_hash},
             password_set_at = ${losesPassword ? null : person.password_set_at}
       where id = ${id}`;

    // Taking somebody's access away, or changing what they may do, ends every
    // pass they are holding. Waiting for it to run out is not good enough.
    if (wantsSignIn && body.signsIn !== true) {
      await sql`update public.sessions set ended_at = now(), ended_reason = 'access-removed'
                 where person_id = ${id} and ended_at is null`;
      // And every device that would otherwise walk back in without a code.
      await forgetDevices(sql, id, 'access-removed');
    } else if (wantsRole) {
      await sql`update public.sessions set ended_at = now(), ended_reason = 'role-changed'
                 where person_id = ${id} and ended_at is null`;
      // A change of role keeps the device: same person, same mailbox.
    }
  });

  const [after] = await sql`
    select id, name, email, role, signs_in, barred_at,
           (password_hash is not null) as has_password
      from public.people where id = ${id}`;

  /* Told what they may do now, after the change is safely made and never as
     part of it. Being given the office's screens is the difference between
     asking for a room and deciding who gets one, and somebody should not
     find that out by noticing new buttons. */
  let told = null;
  if (wantsRole) told = await tellTheirRole(sql, env, id, person.role);

  return json({ ok: true, person: {
    id: after.id, name: after.name, email: after.email, role: after.role,
    signsIn: after.signs_in, barred: after.barred_at != null,
    hasPassword: after.has_password,
  }, ...(told ? { emailed: told.sent === true } : {}) });
}

/* Taking somebody out of the Hub altogether.
 *
 * Ruth, 15 December: "give admin the ability to delete user, put an are you
 * sure button first, then if deleted send an email to the user."
 *
 * Five tables will not let a person go: bookings, requests, prayer sign-ups,
 * term plans and share links all point at who made them with RESTRICT. That
 * is on purpose. The building's record of who booked what is the point of
 * having a register at all, and a church that can erase a person can erase
 * the evidence of a room being used. So somebody with any history is
 * refused, in words, with the count in them, and the office is pointed at
 * the thing it actually wants: taking their way in away and leaving the
 * record alone.
 */
export async function removePerson(sql, request, who, id, env) {
  const no = office(who, 'remove somebody'); if (no) return no;

  const [person] = await sql`
    select id, name, email, role from public.people where id = ${id}`;
  if (!person) return refuse('There is nobody with that number.', 404);

  if (person.id === who.id) {
    return refuse('You cannot remove yourself. Ask another Owner.', 409);
  }
  /* The same rule as changing a role: only an Owner decides what the people
     who run the Hub may do, and removing one is the strongest version of
     that. */
  if ((person.role === 'admin' || person.role === 'owner') && !isOwner(who)) {
    return refuse('Only an Owner can remove an Admin or an Owner.', 403);
  }
  if (person.role === 'owner') {
    const [{ count }] = await sql`select count(*)::int from public.people where role = 'owner'`;
    if (count <= 1) return refuse('That is the last Owner. Appoint another one first.', 409);
  }

  const [held] = await sql`
    select (select count(*) from public.bookings           where booked_by    = ${id})::int as bookings,
           (select count(*) from public.requests           where requested_by = ${id})::int as requests,
           (select count(*) from public.prayer_signups     where person_id    = ${id})::int as prayer,
           (select count(*) from public.recurring_bookings where created_by   = ${id})::int as plans,
           (select count(*) from public.share_links        where created_by   = ${id})::int as links`;
  const kept = [
    [held.bookings, 'booking'], [held.requests, 'request'],
    [held.prayer, 'prayer booking'], [held.plans, 'term plan'], [held.links, 'shared link'],
  ].filter(([n]) => n > 0);

  if (kept.length) {
    const words = kept.map(([n, w]) => `${n} ${w}${n === 1 ? '' : 's'}`);
    const list = words.length === 1 ? words[0]
      : words.slice(0, -1).join(', ') + ' and ' + words[words.length - 1];
    return refuse(
      `${person.name} cannot be removed: the building's record has ${list} ` +
      `against them, and the register would lose who booked what. Untick ` +
      `'They may sign in' instead. That stops them getting in and leaves the ` +
      `record as it is.`, 409);
  }

  await sql.begin(async sql => {
    await sql`update public.sessions set ended_at = now(), ended_reason = 'access-removed'
               where person_id = ${id} and ended_at is null`;
    await forgetDevices(sql, id, 'access-removed');
    await sql`delete from public.people where id = ${id}`;
  });

  // Read before the row went, because there is nothing to read now.
  const told = await tellRemoved(sql, env, person);
  return json({ ok: true, removed: { name: person.name, email: person.email },
                emailed: told.sent === true });
}

/* Setting a password. Your own, always. Somebody else's, only an Owner — and
 * only for an admin or an owner, because nobody else has one. */
export async function setPassword(sql, request, who, id, body) {
  const mine = Number(id) === who.id;
  if (!mine && !isOwner(who)) return refuse('Only an Owner can set somebody else’s password.', 403);

  const [person] = await sql`select id, role from public.people where id = ${id}`;
  if (!person) return refuse('There is nobody with that number.', 404);
  if (person.role !== 'admin' && person.role !== 'owner') {
    return refuse('Only an admin or an owner has a password. Everybody else signs in with a code.', 409);
  }

  const given = String(body.password || '');
  if (given.length < 10) return refuse('A password needs to be at least ten characters.');

  await sql.begin(async sql => {
    await sql`update public.people
                 set password_hash = ${await hashPassword(given)}, password_set_at = now()
               where id = ${id}`;
    // A new password signs out everywhere. That is what somebody changing it
    // because they are worried actually wants.
    await sql`update public.sessions set ended_at = now(), ended_reason = 'signed-out-everywhere'
               where person_id = ${id} and ended_at is null`;
  });

  return json({ ok: true, signedOutEverywhere: true });
}

/* -------------------------------------------------------------- departments */

export async function addDepartment(sql, request, who, body) {
  const no = office(who, 'add a department'); if (no) return no;
  const name = String(body.name || '').trim();
  if (!name) return refuse('What is the department called?');
  const [made] = await sql`
    insert into public.departments (name, source) values (${name}, 'church')
    on conflict do nothing returning id, name`;
  if (!made) return refuse('There is already a department with that name.', 409);
  return json({ ok: true, department: made.name }, 201);
}

export async function editDepartment(sql, request, who, id, body) {
  const no = office(who, 'change a department'); if (no) return no;
  const [row] = await sql`select * from public.departments where id = ${id}`;
  if (!row) return refuse('There is no department with that number.', 404);
  await sql`
    update public.departments
       set name = ${body.name === undefined ? row.name : String(body.name).trim() || row.name},
           active = ${body.active === undefined ? row.active : body.active !== false}
     where id = ${id}`;
  return json({ ok: true });
}

/* ----------------------------------------------------------------- settings */

/* The numbers an admin sets on Door codes. Each has a range, because a grace
 * period of nine hours is a mistake, not a setting.
 *
 * The keeping floors match tidy_old_records (migration 0012), which will not
 * sweep below them whatever is written here. A setting the API accepts and the
 * database overrules is worse than no setting. */
const SETTINGS = {
  grace_minutes: { min: 1, max: 120, label: 'the grace period' },
  open_early_minutes: { min: 0, max: 60, label: 'how early check-in opens' },
  remind_minutes: { min: 5, max: 1440, label: 'when the reminder goes out' },
  request_keep_days: { min: 1, max: 365, label: 'how long an answered request is kept' },
  register_keep_days: { min: 30, max: 3650, label: 'how far back the register goes' },
  /* The longest one time of prayer may be. Ruth, 11 December: "there's now no
     slots for as long as they want, this needs to be managed." The office
     manages it, which is why it is a setting and not a number in the code. */
  prayer_max_minutes: { min: 15, max: 1440, label: 'the longest a time of prayer may be' },
};
/* How to reach the office. Words, not numbers, and either may be left empty. */
const OFFICE_CONTACT = {
  office_email: { max: 120, ok: v => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), label: 'an email address' },
  office_phone: { max: 30, ok: v => /^\+?[\d\s()-]{6,}$/.test(v), label: 'a phone number' },
};

export async function editSettings(sql, request, who, body) {
  const no = office(who, 'change these settings'); if (no) return no;

  const changing = {};
  for (const [key, rule] of Object.entries(SETTINGS)) {
    if (body[key] === undefined) continue;
    const n = Number(body[key]);
    if (!Number.isInteger(n) || n < rule.min || n > rule.max) {
      return refuse(`Set ${rule.label} to between ${rule.min} and ${rule.max}.`);
    }
    changing[key] = n;
  }
  for (const [key, rule] of Object.entries(OFFICE_CONTACT)) {
    if (body[key] === undefined) continue;
    const v = String(body[key] ?? '').trim();
    if (v && (v.length > rule.max || !rule.ok(v))) return refuse(`That does not look like ${rule.label}.`);
    changing[key] = v;
  }
  if (!Object.keys(changing).length) return refuse('There is nothing there to change.');

  await sql.begin(async sql => {
    for (const [key, value] of Object.entries(changing)) {
      await sql`
        insert into public.settings (key, value, updated_by, updated_at)
        values (${key}, ${sql.json(value)}, ${who.id}, now())
        on conflict (key) do update
          set value = excluded.value, updated_by = excluded.updated_by, updated_at = now()`;
    }
  });

  return json({ ok: true, settings: changing });
}

/* -------------------------------------------------------------------- logs */

/* The investigation record. Every booking change is already written down.
 * This is that record for the whole building, newest first, so the office
 * can answer who was in a room and when. */
const LOG_ACTIONS = {
  'check-in': ['checked-in', 'marked-used', 'released', 'handed-back'],
  bookings: ['created', 'approved', 'declined', 'waitlisted', 'changed',
             'cancelled', 'series-created', 'series-cancelled'],
};

/* What the room was doing at this moment in the record.
 * Somebody in the room: in use. Booked and empty: booked. */
function standingOf(action, status) {
  if (action === 'checked-in' || action === 'marked-used') return 'in use';
  if (action === 'released' || action === 'handed-back' || action === 'cancelled') return 'freed';
  if (status === 'in-use') return 'in use';
  if (status === 'released' || status === 'cancelled') return 'freed';
  return 'booked';
}

/* And what it is doing now, which is not the same question.
 *
 * A booking keeps the status 'in-use' for good once somebody has scanned
 * in: that is the register's record that they came, not a statement about
 * the present. The log was reading it as one. Ruth, 15 December, at 22:08,
 * on a meeting that ended at 21:00: "not updated, its 22:08 now."
 *
 * The day first, then the time, and a meeting running past midnight ends on
 * the following day. */
function nowOf(r, today, clock) {
  if (r.status === 'released') return 'freed';
  if (r.status === 'cancelled') return 'cancelled';
  if (!r.on_date) return r.status || '';

  const lastDay = r.ends_next_day ? nextDay(r.on_date) : r.on_date;
  const ended = lastDay < today ||
    (lastDay === today && minutesOf(r.ends_at) <= clock);
  if (ended) return 'finished';

  if (r.status === 'in-use') return 'in use';
  if (r.status === 'booked' || r.status === 'pending') return 'booked';
  return r.status || '';
}
/* A day that exists. '2026-02-30' is shaped like one and is not one: the
   round trip through a Date catches what the shape cannot. */
function isRealDay(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const d = new Date(iso + 'T12:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso;
}

const nextDay = iso => {
  const d = new Date(iso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

/* Which days of a month have anything in the record.
 *
 * Ruth, 21 December, on the log's calendar: "there were logs on the 12th but
 * it wasnt counted for like theres nothing to show that there were, like the
 * 15th". The dots were coming from the bookings the portal happens to be
 * holding, which is a different question from what was recorded. A booking
 * made in March and swept away since leaves entries behind on the day it was
 * made, and a day the portal has not fetched the bookings for had no dot at
 * all.
 *
 * So the record answers for itself, one month at a time, under the same kind
 * and room the screen is showing — a dot has to mean there is something to
 * see, or it is worse than no dot.
 */
export async function logDays(sql, request, who) {
  const no = office(who, 'read the record'); if (no) return no;
  const url = new URL(request.url);
  const month = String(url.searchParams.get('month') || '');
  if (!/^\d{4}-\d{2}$/.test(month) || !isRealDay(month + '-01')) {
    return refuse('That is not a month.');
  }
  const kind = url.searchParams.get('kind') || 'all';
  const room = String(url.searchParams.get('room') || '');
  const actions = LOG_ACTIONS[kind] || [
    ...LOG_ACTIONS['check-in'], ...LOG_ACTIONS.bookings,
  ];

  const rows = await sql`
    select distinct (e.at at time zone ${LONDON})::date::text as day
      from public.booking_events e
      left join public.bookings b on b.id = e.booking_id
      left join public.rooms r on r.id = b.room_id
     where e.action = any(${actions})
       and (${room === ''} or lower(r.slug) = lower(${room}))
       and (e.at at time zone ${LONDON}) >= ${month + '-01'}::date
       and (e.at at time zone ${LONDON}) <  (${month + '-01'}::date + interval '1 month')
     order by day`;

  return json({ ok: true, month, days: rows.map(r => r.day) });
}

export async function logs(sql, request, who) {
  const no = office(who, 'read the record'); if (no) return no;
  const url = new URL(request.url);
  const kind = url.searchParams.get('kind') || 'all';
  const room = String(url.searchParams.get('room') || '');
  /* One day of the record. Ruth, 21 December: "calendar needs to be added to
     logs." It is the day the thing happened, which is the date at the top of
     every entry, not the day the booking was for — those are different when
     somebody books a room in March for Easter.

     Read in the church's own day. 'at' is a moment, and a moment just after
     midnight in July belongs to the day England was having, not the day UTC
     was having an hour earlier. */
  const day = String(url.searchParams.get('day') || '');
  /* The shape alone is not enough: 2026-13-40 is shaped like a day and is not
     one, and handing it to the database is a 500 rather than an answer. */
  if (day && !isRealDay(day)) return refuse('That is not a day.');
  const actions = LOG_ACTIONS[kind] || [
    ...LOG_ACTIONS['check-in'], ...LOG_ACTIONS.bookings,
  ];

  const rows = await sql`
    select e.id, e.action, e.actor_role, e.note, e.changes, e.at,
           p.name as actor_name, p.email as actor_email,
           b.id as booking_id, b.on_date::text as on_date,
           b.starts_at::text as starts_at, b.ends_at::text as ends_at,
           b.status, b.holder, b.ends_next_day,
           r.name as room_name, r.slug as room_slug,
           d.name as dept_name
      from public.booking_events e
      left join public.people p on p.id = e.actor_id
      left join public.bookings b on b.id = e.booking_id
      left join public.rooms r on r.id = b.room_id
      left join public.departments d on d.id = b.department_id
     where e.action = any(${actions})
       and (${room === ''} or lower(r.slug) = lower(${room}))
       and (${day === ''} or (e.at at time zone ${LONDON})::date = ${day || '2000-01-01'}::date)
     order by e.at desc, e.id desc
     limit 200`;

  const logToday = isoDay();
  const logClock = minutesNow();

  return json({ ok: true, logs: rows.map(r => ({
    id: r.id,
    at: r.at,
    action: r.action,
    standing: standingOf(r.action, r.status),
    now: nowOf(r, logToday, logClock),
    who: r.actor_name || 'The portal',
    email: r.actor_email || '',
    role: r.actor_role || 'system',
    room: r.room_name || '',
    roomSlug: r.room_slug || '',
    bookingId: r.booking_id,
    on: r.on_date,
    from: r.starts_at ? String(r.starts_at).slice(0, 5) : '',
    to: r.ends_at ? String(r.ends_at).slice(0, 5) : '',
    dept: r.dept_name || '',
    holder: r.holder || '',
    note: r.note || '',
    changes: r.changes || null,
  })) });
}

/* ------------------------------------------------------------------- emails */

/* What the portal has sent, and what it did not send and why. The prototype
 * kept this in the browser, so it vanished with the tab; the church needs to
 * be able to say what it sent. */
export async function emails(sql, request, who) {
  const no = office(who, 'read the email record'); if (no) return no;
  const url = new URL(request.url);
  const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit')) || 50));

  const rows = await sql`
    select e.id, e.kind, e.to_email, e.subject, e.sent_at, e.suppressed_reason, e.created_at,
           p.name as to_name
      from public.emails e
      left join public.people p on p.id = e.to_person
     order by e.created_at desc
     limit ${limit}`;

  return json({ ok: true, emails: rows.map(r => ({
    id: r.id, kind: r.kind, to: r.to_name || r.to_email, address: r.to_email,
    subject: r.subject, at: r.created_at,
    sent: r.sent_at != null,
    why: r.suppressed_reason,
  })) });
}
