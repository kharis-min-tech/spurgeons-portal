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
import { isAdmin, roomFor } from './shape.js';
import { keep, forget, photoUrl, canStorePhotos } from './photos.js';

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

  const made = await sql.begin(async sql => {
    const [room] = await sql`
      insert into public.rooms (slug, name, seats, facilities)
      values (${slug}, ${name}, ${seats},
              ${String(body.facilities || '').trim() || '—'})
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

export async function editRoom(sql, request, who, slug, body, env) {
  const no = office(who, 'change a room'); if (no) return no;

  const [room] = await sql`select * from public.rooms where lower(slug) = lower(${slug})`;
  if (!room) return refuse('That is not one of our rooms.', 404);

  const name = body.name === undefined ? room.name : String(body.name).trim();
  const seats = body.seats === undefined ? room.seats : Number(body.seats);
  if (!name) return refuse('What is the room called?');
  if (!Number.isInteger(seats) || seats < 1) return refuse('How many people does it seat?');

  await sql.begin(async sql => {
    await sql`
      update public.rooms
         set name = ${name}, seats = ${seats},
             facilities = ${body.facilities === undefined ? room.facilities
                            : (String(body.facilities).trim() || '—')},
             active = ${body.active === undefined ? room.active : body.active !== false}
       where id = ${room.id}`;
  });

  return json({ ok: true, room: await readRoom(sql, env, room.id) });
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

export async function addPerson(sql, request, who, body) {
  const no = office(who, 'add somebody'); if (no) return no;

  const name = String(body.name || '').trim();
  const email = tidyEmail(body.email);
  const role = String(body.role || 'member');
  if (!name) return refuse('What is their name?');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return refuse('That does not look like an email address.');
  if (!['member', 'leader', 'admin', 'owner'].includes(role)) return refuse('Member, group leader, admin or owner.');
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


  return json({ ok: true, person: {
    id: made.id, name: made.name, email: made.email, role: made.role, signsIn: made.signs_in,
  } }, 201);
}

export async function editPerson(sql, request, who, id, body) {
  const no = office(who, 'change somebody'); if (no) return no;

  const [person] = await sql`select * from public.people where id = ${id}`;
  if (!person) return refuse('There is nobody with that number.', 404);

  const wantsRole = body.role !== undefined && body.role !== person.role;
  const wantsSignIn = body.signsIn !== undefined && body.signsIn !== person.signs_in;

  if ((wantsRole || wantsSignIn) && !isOwner(who)) {
    return refuse('Only an Owner can change what somebody may do.', 403);
  }
  if (wantsRole && !['member', 'leader', 'admin', 'owner'].includes(String(body.role))) {
    return refuse('Member, group leader, admin or owner.');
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
      // An Owner's no is not undone by a browser remembering something.
      await forgetDevices(sql, id, 'access-removed');
    } else if (wantsRole) {
      await sql`update public.sessions set ended_at = now(), ended_reason = 'role-changed'
                 where person_id = ${id} and ended_at is null`;
      /* A change of role does not forget the device. They are still the same
         person who read the same mailbox; what they may do has changed, and
         ending the pass is what makes that take effect this minute. */
    }
  });

  const [after] = await sql`
    select id, name, email, role, signs_in, barred_at,
           (password_hash is not null) as has_password
      from public.people where id = ${id}`;

  return json({ ok: true, person: {
    id: after.id, name: after.name, email: after.email, role: after.role,
    signsIn: after.signs_in, barred: after.barred_at != null,
    hasPassword: after.has_password,
  } });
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

/* The numbers an admin sets on Door codes. Each has a sensible range, because
 * a grace period of nine hours is not a setting, it is a mistake.
 *
 * The two keeping numbers are here so the church can change its mind without
 * anybody opening the database. Their floors are not arbitrary: the function
 * that does the actual deleting — tidy_old_records, in migration 0012 — will
 * not sweep below them whatever is written here, so the same numbers are used
 * in both places. A setting the API accepts and the database then quietly
 * overrules is worse than no setting at all.
 *
 * The ceilings are only there to catch a typo. Ten years of a church's
 * register is a decision; ten thousand days is a slipped finger. */
const SETTINGS = {
  grace_minutes: { min: 1, max: 120, label: 'the grace period' },
  open_early_minutes: { min: 0, max: 60, label: 'how early check-in opens' },
  remind_minutes: { min: 5, max: 1440, label: 'when the reminder goes out' },
  request_keep_days: { min: 1, max: 365, label: 'how long an answered request is kept' },
  register_keep_days: { min: 30, max: 3650, label: 'how far back the register goes' },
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
