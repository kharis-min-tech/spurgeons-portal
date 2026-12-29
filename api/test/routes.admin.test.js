/* The screens the church office runs the building from.
 *
 * The rule these are mostly about: only an Owner appoints an admin, and only
 * an Owner lets somebody sign in. An admin who could promote themselves is not
 * a role, it is a formality.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import api from '../src/index.js';
import { startSession, whoIs, rememberDevice, deviceRemembered } from '../src/auth.js';
import { buildChurch, caller, fakeBucket, skipWithoutPostgres } from './fixture.js';

const DB = 'seats_admin_' + process.pid;

test('running the building', { skip: skipWithoutPostgres }, async t => {
  const church = await buildChurch(DB);
  const { sql, people } = church;
  const c = caller(DB);
  const read = async (m, p, b, tk) => { const r = await c(api, m, p, b, tk); return { status: r.status, body: await r.json() }; };

  const token = {};
  for (const k of ['owner', 'admin', 'leader', 'member']) token[k] = (await startSession(sql, people[k])).token;

  try {
    /* ---------------------------------------------------------------- rooms */

    // A real, if tiny, JPEG. The API decodes what it is sent rather than
    // trusting the label on it.
    const PICTURE = 'data:image/jpeg;base64,' + Buffer.from([0xFF,0xD8,0xFF,0xE0,0,16,74,70,73,70,0,1]).toString('base64');

    await t.test('a room cannot be added without a picture of it', async () => {
      const { status, body } = await read('POST', '/rooms',
        { id: 'r9', name: 'Room 9', seats: 10 }, token.admin);
      assert.equal(status, 400);
      assert.match(body.message, /at least one photograph/);

      const [none] = await sql`select id from public.rooms where slug = 'r9'`;
      assert.equal(none, undefined, 'and nothing half-made is left behind');
    });

    await t.test('nor with something that is not a picture', async () => {
      const { status } = await read('POST', '/rooms',
        { id: 'r9', name: 'Room 9', seats: 10, photo: 'not-a-picture' }, token.admin);
      assert.equal(status, 400);
    });

    await t.test('the office adds a room, with a picture', async () => {
      const { status, body } = await read('POST', '/rooms',
        { id: 'r7', name: 'Room 7', seats: 25, facilities: 'screen',
          photos: [PICTURE, PICTURE] }, token.admin);
      assert.equal(status, 201);
      assert.equal(body.room.id, 'r7');
      assert.equal(body.room.photos.length, 2, 'and they come back with it');
      assert.match(body.room.photos[0], /^https:\/\/api\.test\/photos\/[0-9a-f]{32}$/,
        'as links to the file, not as the picture itself');

      const [row] = await sql`select key, content_type, bytes from public.room_photos
                               join public.rooms r on r.id = room_id
                              where r.slug = 'r7' order by position limit 1`;
      assert.match(row.key, /^[0-9a-f]{32}$/);
      assert.equal(row.content_type, 'image/jpeg');
      assert.ok(row.bytes > 0, 'THE PICTURE ITSELF IS NOT IN THE DATABASE');
    });

    await t.test('the pictures are kept, not just shown once', async () => {
      const s = await (await c(api, 'GET', '/state', null, token.admin)).json();
      const r7 = s.rooms.find(r => r.id === 'r7');
      assert.equal(r7.photos.length, 2,
        'THE PROTOTYPE KEPT THESE IN THE BROWSER AND LOST THEM WITH THE TAB');
    });

    /* Ruth, 26 December 2026, looking at a Rooms screen with nothing on it:
     * "tried to create a room with the same name as i dont have a room yet
     * existing, showe me this bug ... i dont have a room yet."
     *
     * Removing a room cannot delete it, because the register has to keep
     * saying where last month's meetings were. So the row stayed, holding
     * its short name for good, and every name she had ever used was taken
     * by a room she could not see, could not list and could not bring back.
     * The portal insisted a room existed while refusing to show it to her.
     *
     * Naming a removed room now brings it back. */

    await t.test('a removed room still holds its short name', async () => {
      await read('POST', '/rooms',
        { id: 'r6', name: 'Room 6', seats: 12, photo: PICTURE }, token.admin);
      const { status } = await read('PATCH', '/rooms/r6', { active: false }, token.admin);
      assert.equal(status, 200);

      const s = await (await c(api, 'GET', '/state', null, token.admin)).json();
      assert.equal(s.rooms.find(r => r.id === 'r6'), undefined,
        'it is off the Rooms screen, which is why she believed it was gone');
      const [still] = await sql`select active from public.rooms where slug = 'r6'`;
      assert.equal(still.active, false, 'but the row is still there holding the name');
    });

    await t.test('and adding it again brings it back rather than refusing', async () => {
      const { status, body } = await read('POST', '/rooms',
        { id: 'r6', name: 'Room Six', seats: 30, may: 'admins',
          usedFor: 'Youth', photo: PICTURE }, token.admin);

      assert.equal(status, 200, 'SHE COULD NOT MAKE A ROOM AT ALL BEFORE THIS');
      assert.equal(body.broughtBack, true, 'and the screen is told, so it can say so');
      assert.equal(body.room.id, 'r6');
      assert.equal(body.room.name, 'Room Six', 'with what she just typed, not what was there');
      assert.equal(body.room.seats, 30);

      const rows = await sql`select active from public.rooms where slug = 'r6'`;
      assert.equal(rows.length, 1, 'ONE ROOM, NOT TWO SHARING A NAME');
      assert.equal(rows[0].active, true);

      const s = await (await c(api, 'GET', '/state', null, token.admin)).json();
      assert.ok(s.rooms.find(r => r.id === 'r6'), 'and it is on the Rooms screen again');
    });

    await t.test('bringing it back replaces its pictures, leaving none orphaned', async () => {
      const keys = await sql`select ph.key from public.room_photos ph
                               join public.rooms r on r.id = ph.room_id
                              where r.slug = 'r6'`;
      assert.equal(keys.length, 1, 'the one just sent, not the old one as well');
    });

    await t.test('a room that is still here is still refused', async () => {
      const { status, body } = await read('POST', '/rooms',
        { id: 'r6', name: 'Room 6 again', seats: 10, photo: PICTURE }, token.admin);
      assert.equal(status, 400);
      assert.match(body.message, /already a room with that short name/);
    });

    /* Ruth, 28 December 2026: "if a room is deleted and people were
     * requesting that room, make sure theres an automatic email on rejection
     * due to the fact that the room was deleted/removed."
     *
     * An ask for a removed room used to just sit there. Nobody had answered
     * it and nobody could: the room was off every screen, so the office
     * never saw the ask again and the person who made it waited for a letter
     * that was never coming. */

    await t.test('taking a room out answers what is still waiting on it', async () => {
      const [room] = await sql`select id from public.rooms where slug = 'r4'`;
      const [ask] = await sql`
        insert into public.requests (room_id, requested_by, on_date, starts_at, ends_at, status)
        values (${room.id}, ${people.member}, current_date + 3, '19:00', '21:00', 'processing')
        returning id`;
      const [held] = await sql`
        insert into public.bookings (room_id, booked_by, on_date, starts_at, ends_at, status)
        values (${room.id}, ${people.other}, current_date + 3, '14:00', '15:00', 'pending')
        returning id`;
      /* One that has already been said yes to. Left alone until 29 December,
         on the reasoning that calling off somebody's Sunday was the office's
         decision. Ruth, looking at exactly this standing in a shut room:
         "The user was not emailed about this." It is the booking that
         matters most \u2014 that is the person who turns up at a locked door. */
      const [standing] = await sql`
        insert into public.bookings (room_id, booked_by, on_date, starts_at, ends_at, status)
        values (${room.id}, ${people.other}, current_date + 4, '10:00', '11:00', 'booked')
        returning id`;
      /* And one that has already happened. The church has to be able to
         answer what went on in that room a year later. */
      const [past] = await sql`
        insert into public.bookings (room_id, booked_by, on_date, starts_at, ends_at, status)
        values (${room.id}, ${people.other}, current_date - 7, '10:00', '11:00', 'booked')
        returning id`;

      const { status, body } = await read('PATCH', '/rooms/r4', { active: false }, token.admin);
      assert.equal(status, 200);
      assert.equal(body.told, 3,
        'the ask, the booking still waiting, and the one already confirmed');

      const [a] = await sql`select status, note, ruled_at from public.requests where id = ${ask.id}`;
      assert.equal(a.status, 'declined', 'NOBODY MAY BE LEFT WAITING ON A ROOM THAT HAS GONE');
      assert.match(a.note, /Room 4 has been closed/);
      assert.ok(a.ruled_at, 'and it counts as answered, so the sweep can clear it');

      const [h] = await sql`select status, cancel_reason from public.bookings where id = ${held.id}`;
      assert.equal(h.status, 'cancelled');
      assert.match(h.cancel_reason, /has been closed/);

      const [confirmed] = await sql`
        select status, cancel_reason, approved_by from public.bookings where id = ${standing.id}`;
      assert.equal(confirmed.status, 'cancelled',
        'A CONFIRMED BOOKING IN A SHUT ROOM IS THE ONE THAT MATTERS MOST');
      assert.match(confirmed.cancel_reason, /has been closed/);

      const [old] = await sql`select status from public.bookings where id = ${past.id}`;
      assert.equal(old.status, 'booked',
        'what has already happened is the record, and the record does not change');
    });

    /* A meeting that has already begun is left to finish rather than called
       off underneath the people sitting in it. */
    await t.test('and a meeting already under way is left to run', async () => {
      const [room] = await sql`select id from public.rooms where slug = 'r2'`;
      const [running] = await sql`
        insert into public.bookings (room_id, booked_by, on_date, starts_at, ends_at, status)
        values (${room.id}, ${people.other}, current_date, '00:01', '23:59', 'booked')
        returning id`;
      const [later] = await sql`
        insert into public.bookings (room_id, booked_by, on_date, starts_at, ends_at, status)
        values (${room.id}, ${people.other}, current_date + 5, '10:00', '11:00', 'booked')
        returning id`;

      await read('PATCH', '/rooms/r2', { active: false }, token.admin);

      const [now] = await sql`select status from public.bookings where id = ${running.id}`;
      assert.equal(now.status, 'booked', 'it started before the room was shut');
      const [next] = await sql`select status from public.bookings where id = ${later.id}`;
      assert.equal(next.status, 'cancelled', 'everything after it goes');

      await read('PATCH', '/rooms/r2', { active: true }, token.admin);
    });

    await t.test('and everybody it touched is emailed to say why', async () => {
      const out = await sql`select kind, subject, body, booking_id, request_id
                              from public.emails order by id desc limit 6`;
      const gone = out.filter(e => e.kind === 'roomgone' && /Room 4 is closed/.test(e.subject));
      assert.equal(gone.length, 3,
        'THE WHOLE POINT: AN EMAIL ON REJECTION, BECAUSE THE ROOM WAS REMOVED');
      for (const e of gone) {
        assert.match(e.body, /has been closed/);
        assert.ok(!/free for anybody now/.test(e.body),
          'the released letter invites them to book it again, and there is nothing to book');
        assert.ok(!/book it again/.test(e.body));
      }
      assert.ok(gone.some(e => e.request_id), 'the one whose ask was waiting');
      assert.equal(gone.filter(e => e.booking_id).length, 2,
        'the booking still waiting, and the one already confirmed');

      /* The same closure reaches two different people, and they were not
         told the same thing. One was waiting to hear; the other had the
         room and is about to turn up at a locked door. */
      assert.equal(gone.filter(e => /booked and confirmed/.test(e.body)).length, 1,
        'THE ONE WHO HAD THE ROOM IS NOT TOLD NOBODY HAS SAID NO TO IT');
      assert.equal(gone.filter(e => /Nobody has said no/.test(e.body)).length, 2,
        'and the two who were still waiting are told nobody turned them down');
    });

    /* Ruth, 28 December 2026: "add an alternative potentially saying check
       other rooms available." Named, not hinted at: they would otherwise
       have to sign in and pick the day and the hour again to find out what
       the letter already knows. */
    await t.test('and is told where else it could have gone', async () => {
      const [gone] = await sql`select body from public.emails
                                where kind = 'roomgone' order by id desc limit 1`;
      assert.match(gone.body, /free at that hour:/,
        'a pointer at the Rooms screen is not an alternative');
      assert.match(gone.body, /Main Hall|Hall B|Room 2|Room 5/,
        'and the rooms are named');
      assert.match(gone.body, /Nothing is being held/,
        'an email holds nothing, and must not suggest it does');
      assert.ok(!/Room 4/.test(gone.body.split('free at that hour:')[1] || ''),
        'the room that has just gone is never offered as somewhere to go instead');
    });

    await t.test('and when there is genuinely nowhere else, it says that instead', async () => {
      const rooms = await sql`select id from public.rooms where active`;
      const [who] = await sql`select id from public.people where email = 'esther@kharis.org'`;
      for (const r of rooms) {
        await sql`insert into public.bookings (room_id, booked_by, on_date, starts_at, ends_at, status)
                  values (${r.id}, ${who.id}, current_date + 9, '19:00', '21:00', 'booked')`;
      }
      const [room] = await sql`select id from public.rooms where slug = 'r5'`;
      await sql`insert into public.bookings (room_id, booked_by, on_date, starts_at, ends_at, status)
                values (${room.id}, ${who.id}, current_date + 9, '19:30', '20:00', 'pending')`;

      await read('PATCH', '/rooms/r5', { active: false }, token.admin);
      const [gone] = await sql`select body from public.emails
                                where kind = 'roomgone' order by id desc limit 1`;
      assert.match(gone.body, /Every other room was busy at that hour/);
      assert.ok(!/free at that hour:/.test(gone.body),
        'and it does not offer a list with nothing in it');
    });

    await t.test('changing a room that is already out answers nothing twice', async () => {
      const before = await sql`select count(*)::int as n from public.emails`;
      const { body } = await read('PATCH', '/rooms/r4', { seats: 31 }, token.admin);
      assert.equal(body.told, 0);
      const after = await sql`select count(*)::int as n from public.emails`;
      assert.equal(after[0].n, before[0].n, 'and sends nothing a second time');
    });

    await t.test('bringing that room back leaves the answers as they were', async () => {
      const { status } = await read('POST', '/rooms',
        { id: 'r4', name: 'Room 4', seats: 30, photo: PICTURE }, token.admin);
      assert.equal(status, 200);
      const [a] = await sql`select status from public.requests
                             where room_id = (select id from public.rooms where slug = 'r4')
                             order by id desc limit 1`;
      assert.equal(a.status, 'declined',
        'they were told no and emailed; the room coming back does not unsay that');
    });

    /* Ruth, 28 December 2026: "add a remove button when admin wants room
     * actually gone completely." The switch keeps the room; this does not.
     * Two rules, and the database holds the second one itself. */

    await t.test('a room that can still be booked is not one to delete', async () => {
      const { status, body } = await read('DELETE', '/rooms/r7', null, token.admin);
      assert.equal(status, 400);
      assert.match(body.message, /Close Room 7 first/);
      const [still] = await sql`select id from public.rooms where slug = 'r7'`;
      assert.ok(still, 'and it is still there');
    });

    await t.test('nor is one the register has anything in', async () => {
      const [room] = await sql`select id from public.rooms where slug = 'r7'`;
      await sql`insert into public.bookings (room_id, booked_by, on_date, starts_at, ends_at, status)
                values (${room.id}, ${people.other}, current_date + 20, '09:00', '10:00', 'booked')`;
      await read('PATCH', '/rooms/r7', { active: false }, token.admin);

      const { status, body } = await read('DELETE', '/rooms/r7', null, token.admin);
      assert.equal(status, 409);
      assert.match(body.message, /the register still has \d+ bookings? in it/, body.message);
      assert.match(body.message, /Leave it closed instead/, 'and says what to do instead');
      const [still] = await sql`select id from public.rooms where slug = 'r7'`;
      assert.ok(still, 'THE RECORD MUST NOT BE DELETABLE BY DELETING A ROOM');
    });

    await t.test('a closed room nobody ever booked goes, photographs and all', async () => {
      await read('POST', '/rooms',
        { id: 'r8', name: 'Room 8', seats: 8, photo: PICTURE }, token.admin);
      await read('PATCH', '/rooms/r8', { active: false }, token.admin);

      const { status, body } = await read('DELETE', '/rooms/r8', null, token.admin);
      assert.equal(status, 200);
      assert.equal(body.deleted, 'r8');

      const left = await sql`select id from public.rooms where slug = 'r8'`;
      assert.equal(left.length, 0);
      const shots = await sql`select key from public.room_photos ph
                               where not exists (select 1 from public.rooms r where r.id = ph.room_id)`;
      assert.equal(shots.length, 0, 'and no photograph row is left pointing at nothing');
    });

    await t.test('and the short name is free for a new room afterwards', async () => {
      const { status } = await read('POST', '/rooms',
        { id: 'r8', name: 'Room Eight', seats: 9, photo: PICTURE }, token.admin);
      assert.equal(status, 201, 'a brand new room, not one brought back');
    });

    await t.test('only the office may delete a room', async () => {
      const { status } = await read('DELETE', '/rooms/r8', null, token.leader);
      assert.equal(status, 403);
    });

    await t.test('a room needs a name and a number of seats that make sense', async () => {
      const p = { photo: PICTURE };
      assert.equal((await read('POST', '/rooms', { ...p, id: 'r8', name: '', seats: 10 }, token.admin)).status, 400);
      assert.equal((await read('POST', '/rooms', { ...p, id: 'r8', name: 'Room 8', seats: 0 }, token.admin)).status, 400);
      assert.equal((await read('POST', '/rooms', { ...p, id: 'Room 8!', name: 'Room 8', seats: 9 }, token.admin)).status, 400);
    });

    await t.test('a leader cannot add or change a room', async () => {
      assert.equal((await read('POST', '/rooms',
        { id: 'x', name: 'X', seats: 5, photo: PICTURE }, token.leader)).status, 403);
      assert.equal((await read('PATCH', '/rooms/r7', { seats: 999 }, token.leader)).status, 403);
    });

    /* --------------------------------------------------------------- people */

    let added;
    await t.test('an admin adds somebody, but cannot let them in', async () => {
      const { status, body } = await read('POST', '/people',
        { name: 'Grace Adeyemi', email: 'grace@kharis.org', role: 'user',
          departments: ['Music'] }, token.admin);
      assert.equal(status, 201);
      assert.equal(body.person.signsIn, false, 'a new person starts unable to sign in');
      added = body.person.id;

      const over = await read('POST', '/people',
        { name: 'Sneaky', email: 'sneaky@kharis.org', role: 'user', signsIn: true }, token.admin);
      assert.equal(over.status, 403);
      assert.match(over.body.message, /Only an Owner can let somebody sign in/);
    });

    /* Ruth, 22 December: "theres no such thing as group leader anymore everyone
       apart from admin and owner are members". */
    await t.test('and group leader is not a role anybody can be given', async () => {
      const no = await read('POST', '/people',
        { name: 'Would Lead', email: 'wouldlead@kharis.org', role: 'leader' }, token.owner);
      assert.equal(no.status, 400);
      assert.match(no.body.message, /Viewer, user, admin or owner/);
      assert.doesNotMatch(no.body.message, /group leader/i, 'and it is not offered in the refusal');

      const nor = await read('PATCH', `/people/${added}`, { role: 'leader' }, token.owner);
      assert.equal(nor.status, 400, 'nor can somebody be moved to it');
    });

    await t.test('only an Owner appoints an admin', async () => {
      const no = await read('POST', '/people',
        { name: 'Would Be', email: 'wouldbe@kharis.org', role: 'admin' }, token.admin);
      assert.equal(no.status, 403);
      assert.match(no.body.message, /Only an Owner can appoint an admin/);

      const yes = await read('POST', '/people',
        { name: 'Really Admin', email: 'reallyadmin@kharis.org', role: 'admin' }, token.owner);
      assert.equal(yes.status, 201);
    });

    await t.test('an admin cannot promote themselves', async () => {
      const { status } = await read('PATCH', `/people/${people.admin}`, { role: 'owner' }, token.admin);
      assert.equal(status, 403);
    });

    await t.test('an Owner lets somebody sign in', async () => {
      const { body } = await read('PATCH', `/people/${added}`, { signsIn: true }, token.owner);
      assert.equal(body.person.signsIn, true);
    });

    await t.test('taking access away ends their pass that second', async () => {
      const theirs = (await startSession(sql, added)).token;
      assert.ok(await whoIs(sql, theirs), 'they should be able to work');

      await read('PATCH', `/people/${added}`, { signsIn: false }, token.owner);
      assert.equal(await whoIs(sql, theirs), null, 'and be out immediately, not when it expires');

      const [row] = await sql`select ended_reason from public.sessions
                               where person_id = ${added} order by id desc limit 1`;
      assert.equal(row.ended_reason, 'access-removed', 'and the record says why');
    });

    await t.test('and forgets any device that would walk back in without a code', async () => {
      // Remembering a device must not become a way round an Owner's no.
      await read('PATCH', `/people/${added}`, { signsIn: true }, token.owner);
      const { remember } = await rememberDevice(sql, added, 'Chrome on a Mac');
      assert.equal(await deviceRemembered(sql, added, remember), true);

      await read('PATCH', `/people/${added}`, { signsIn: false }, token.owner);
      assert.equal(await deviceRemembered(sql, added, remember), false,
        'signing in does not argue with an Owner');

      const [row] = await sql`
        select forgotten_reason from public.remembered_devices
         where person_id = ${added} order by id desc limit 1`;
      assert.equal(row.forgotten_reason, 'access-removed');
    });

    await t.test('the last Owner cannot step down and leave nobody', async () => {
      const { status, body } = await read('PATCH', `/people/${people.owner}`,
        { role: 'admin' }, token.owner);
      assert.equal(status, 409);
      assert.match(body.message, /only Owner/);
    });

    await t.test('demoting an admin takes their password with them', async () => {
      const [newAdmin] = await sql`select id from public.people where email = 'reallyadmin@kharis.org'`;
      await read('PATCH', `/people/${newAdmin.id}`, { signsIn: true }, token.owner);
      await read('POST', `/people/${newAdmin.id}/password`,
        { password: 'a-long-enough-password' }, token.owner);

      let [row] = await sql`select password_hash from public.people where id = ${newAdmin.id}`;
      assert.ok(row.password_hash);

      await read('PATCH', `/people/${newAdmin.id}`, { role: 'user' }, token.owner);
      [row] = await sql`select password_hash from public.people where id = ${newAdmin.id}`;
      assert.equal(row.password_hash, null,
        'a member has no password — the database insists, so the API must too');
    });

    await t.test('a password is yours, or an Owner’s to set', async () => {
      const short = await read('POST', `/people/${people.owner}/password`,
        { password: 'short' }, token.owner);
      assert.equal(short.status, 400);

      const notMine = await read('POST', `/people/${people.owner}/password`,
        { password: 'a-long-enough-password' }, token.admin);
      assert.equal(notMine.status, 403);

      const member = await read('POST', `/people/${people.member}/password`,
        { password: 'a-long-enough-password' }, token.owner);
      assert.equal(member.status, 409, 'a member signs in with a code and has no password');
    });

    await t.test('changing a password signs out everywhere', async () => {
      const first = (await startSession(sql, people.admin)).token;
      const second = (await startSession(sql, people.admin)).token;
      await read('POST', `/people/${people.admin}/password`,
        { password: 'a-brand-new-password' }, token.owner);
      assert.equal(await whoIs(sql, first), null);
      assert.equal(await whoIs(sql, second), null, 'every device, which is what somebody worried wants');
    });

    /* ---------------------------------------------------------- departments */

    await t.test('departments can be added and retired', async () => {
      const made = await read('POST', '/departments', { name: 'Bereavement Support' }, token.owner);
      assert.equal(made.status, 201);
      const again = await read('POST', '/departments', { name: 'bereavement support' }, token.owner);
      assert.equal(again.status, 409, 'the same name twice is refused however it is capitalised');

      const [d] = await sql`select id from public.departments where name = 'Drama'`;
      await read('PATCH', `/departments/${d.id}`, { active: false }, token.owner);
      const state = await (await c(api, 'GET', '/state', null, token.owner)).json();
      assert.ok(!state.departments.includes('Drama'), 'a retired department stops being offered');
    });

    /* ------------------------------------------------------------- settings */

    await t.test('the numbers on Door codes can be set, within reason', async () => {
      const ok = await read('PATCH', '/settings', { grace_minutes: 20, remind_minutes: 90 }, token.owner);
      assert.equal(ok.status, 200);

      const state = await (await c(api, 'GET', '/state', null, token.owner)).json();
      assert.equal(state.settings.graceMin, 20);
      assert.equal(state.settings.remindMin, 90);

      for (const silly of [{ grace_minutes: 0 }, { grace_minutes: 540 }, { open_early_minutes: -5 }]) {
        const out = await read('PATCH', '/settings', silly, token.owner);
        assert.equal(out.status, 400, JSON.stringify(silly) + ' should be refused');
      }
    });

    await t.test('the office can say how to reach it, and everybody is told', async () => {
      const ok = await read('PATCH', '/settings',
        { office_email: ' office@church.test ', office_phone: '020 7946 0000' }, token.owner);
      assert.equal(ok.status, 200, ok.body.message);
      const { body } = await read('GET', '/state', undefined, token.leader);
      assert.equal(body.settings.officeEmail, 'office@church.test');
      assert.equal(body.settings.officePhone, '020 7946 0000');
      for (const silly of [{ office_email: 'the office' }, { office_phone: 'ring us' }]) {
        assert.equal((await read('PATCH', '/settings', silly, token.owner)).status, 400);
      }
      assert.equal((await read('PATCH', '/settings', { office_email: 'me@church.test' }, token.leader)).status, 403);
      assert.equal((await read('PATCH', '/settings', { office_email: '', office_phone: '' }, token.owner)).status, 200,
        'and it can be taken off again');
    });

    await t.test('a leader cannot change the grace period', async () => {
      assert.equal((await read('PATCH', '/settings', { grace_minutes: 1 }, token.leader)).status, 403);
    });

    /* The church's decision, so the church can change it. */
    await t.test('how long things are kept is the church’s to change', async () => {
      const ok = await read('PATCH', '/settings',
        { request_keep_days: 30, register_keep_days: 1000 }, token.owner);
      assert.equal(ok.status, 200);

      const state = await (await c(api, 'GET', '/state', null, token.owner)).json();
      assert.equal(state.settings.requestKeepDays, 30);
      assert.equal(state.settings.registerKeepDays, 1000);

      // And the database is what actually does the deleting, so it has to be
      // reading the same numbers.
      const [tidy] = await sql`select * from public.tidy_old_records()`;
      assert.equal(tidy.kept_requests, 30);
      assert.equal(tidy.kept_register, 1000);
    });

    await t.test('and it will not take a number that would sweep away last week', async () => {
      // The floor the tidying function enforces anyway.
      for (const silly of [{ register_keep_days: 29 }, { register_keep_days: 4000 },
                           { request_keep_days: 0 }, { register_keep_days: 1.5 }]) {
        const out = await read('PATCH', '/settings', silly, token.owner);
        assert.equal(out.status, 400, JSON.stringify(silly) + ' should be refused');
      }
      assert.match((await read('PATCH', '/settings',
        { register_keep_days: 10 }, token.owner)).body.message,
        /between 30 and 3650/, 'and it says what the range is');

      // Put the church back the way it was.
      await read('PATCH', '/settings',
        { request_keep_days: 14, register_keep_days: 400 }, token.owner);
    });

    /* --------------------------------------------------------------- emails */

    await t.test('the office can see what the portal sent, and what it did not', async () => {
      // The password test just now signed this admin out of everywhere, which
      // is the point of it. So they sign in again, as they would have to.
      token.admin = (await startSession(sql, people.admin)).token;

      await sql`insert into public.emails (kind, to_email, subject, body, sent_at)
                values ('booked', 'joy@kharis.org', 'Hall B is yours', 'Saturday, 10:00.', now())`;
      await sql`insert into public.emails (kind, to_email, subject, body, suppressed_reason)
                values ('reminder', 'mary@kharis.org', 'Room 2 in an hour', 'Room 2, 19:00.',
                        'They have turned this kind of email off.')`;

      const { status, body } = await read('GET', '/emails', null, token.admin);
      assert.equal(status, 200);
      assert.ok(body.emails.length >= 2);
      const sent = body.emails.find(e => e.subject === 'Hall B is yours');
      const not = body.emails.find(e => e.subject === 'Room 2 in an hour');
      assert.equal(sent.sent, true);
      assert.equal(not.sent, false);
      assert.match(not.why, /turned this kind of email off/);
    });

    await t.test('the email record is the office’s, not everybody’s', async () => {
      assert.equal((await read('GET', '/emails', null, token.member)).status, 403);
    });

  } finally {
    await church.close();
  }
});

test('photographs of the rooms', { skip: skipWithoutPostgres }, async t => {
  const db = 'seats_pics_' + process.pid;
  const church = await buildChurch(db);
  const { sql, people } = church;
  const bucket = fakeBucket();
  const c = caller(db, { PHOTOS: bucket });
  const read = async (m, p, b, tk) => { const r = await c(api, m, p, b, tk); return { status: r.status, body: await r.json() }; };
  const admin = (await startSession(sql, people.admin)).token;

  const jpeg = n => 'data:image/jpeg;base64,' +
    Buffer.from([0xFF, 0xD8, 0xFF, 0xE0, ...Array(n).fill(0x41)]).toString('base64');

  try {
    await t.test('the picture goes to storage, and only its key to the database', async () => {
      const { status, body } = await read('POST', '/rooms',
        { id: 'p1', name: 'Picture Room', seats: 12, photo: jpeg(200) }, admin);
      assert.equal(status, 201);

      const [row] = await sql`select key, content_type, bytes from public.room_photos ph
                               join public.rooms r on r.id = ph.room_id where r.slug = 'p1'`;
      assert.ok(bucket.held.has(row.key), 'the file is in the bucket');
      assert.equal(row.bytes, 204, 'and the database knows only how big it is');
      assert.ok(!JSON.stringify(body).includes('base64'),
        'THE PICTURE ITSELF NEVER COMES BACK THROUGH THE API');
    });

    await t.test('and is served from its own address, cached for a year', async () => {
      const [row] = await sql`select ph.key from public.room_photos ph
                               join public.rooms r on r.id = ph.room_id where r.slug = 'p1'`;
      const res = await c(api, 'GET', '/photos/' + row.key);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('content-type'), 'image/jpeg');
      assert.match(res.headers.get('cache-control'), /max-age=31536000/);
      assert.match(res.headers.get('cache-control'), /immutable/);
    });

    await t.test('a key nobody issued finds nothing', async () => {
      assert.equal((await c(api, 'GET', '/photos/' + 'a'.repeat(32))).status, 404);
      assert.equal((await c(api, 'GET', '/photos/not-a-key')).status, 401,
        'and a malformed one is not even an address');
    });

    await t.test('something that is not a picture at all is refused', async () => {
      const { status, body } = await read('POST', '/rooms',
        { id: 'p2', name: 'No', seats: 8, photo: 'data:text/plain;base64,aGVsbG8=' }, admin);
      assert.equal(status, 400);
      assert.match(body.message, /not a picture/);
    });

    await t.test('and a kind of picture the portal does not serve is named', async () => {
      const { status, body } = await read('POST', '/rooms',
        { id: 'p2', name: 'No', seats: 8,
          photo: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=' }, admin);
      assert.equal(status, 400);
      assert.match(body.message, /JPEG, a PNG or a WebP/,
        'so somebody knows what to send instead');
    });

    await t.test('a photograph too big to be a thumbnail is refused', async () => {
      const huge = 'data:image/jpeg;base64,' + Buffer.alloc(2 * 1024 * 1024 + 10, 0x41).toString('base64');
      const { status, body } = await read('POST', '/rooms',
        { id: 'p3', name: 'Huge', seats: 8, photo: huge }, admin);
      assert.equal(status, 400);
      assert.match(body.message, /too big/);
    });

    await t.test('a room that cannot be given its picture is not half-made', async () => {
      const before = bucket.held.size;
      const { status } = await read('POST', '/rooms',
        { id: 'p4', name: 'Half', seats: 8,
          photos: [jpeg(50), 'data:text/plain;base64,bm8='] }, admin);
      assert.equal(status, 400);

      const [none] = await sql`select id from public.rooms where slug = 'p4'`;
      assert.equal(none, undefined, 'no room');
      assert.equal(bucket.held.size, before,
        'AND THE PICTURE THAT DID GO UP IS TIDIED AWAY AGAIN');
    });
  } finally {
    await church.close();
  }
});
