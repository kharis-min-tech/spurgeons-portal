/* Booking a room, and everything that can happen to a booking afterwards.
 *
 * Two things these are really about:
 *
 *   the house rule  nothing is booked until the office says yes, and a member
 *                   cannot book at all — they ask.
 *   the record      every approval, change and cancellation leaves an entry
 *                   saying who did it and when. Not as a nicety: the church
 *                   has to be able to answer 'what happened to our room' a
 *                   year later.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import api from '../src/index.js';
import { startSession } from '../src/auth.js';
import { minutesNow, timeOf, isoDay } from '../src/shape.js';
import { buildChurch, caller, skipWithoutPostgres, dayShift, doorCode } from './fixture.js';
import { clockChange, addDays } from '../src/clock.js';
import { dayOf } from '../src/shape.js';

const DB = 'seats_book_' + process.pid;

test('booking a room', { skip: skipWithoutPostgres }, async t => {
  const church = await buildChurch(DB);
  const { sql, people } = church;
  const c = caller(DB);
  const call = (method, path, body, token) => c(api, method, path, body, token);
  const read = async (...a) => { const r = await call(...a); return { status: r.status, body: await r.json() }; };

  const token = {};
  for (const k of ['owner', 'admin', 'leader', 'other', 'member']) {
    token[k] = (await startSession(sql, people[k])).token;
  }

  const today = isoDay(new Date());
  const soon = dayShift(today, 7);

  const historyOf = id => sql`
    select action, actor_role, note, changes from public.booking_events
     where booking_id = ${id} order by at, id`;

  try {
    await t.test('a member asks for a room exactly as anybody else does', async () => {
      // There used to be a rule that a member could not, and had to use a
      // different screen. A member, a group leader and a pastor all want the
      // same thing and all wait for the same yes.
      const { status, body } = await read('POST', '/bookings',
        { room: 'r2', on: soon, from: 900, to: 960, dept: 'Prayer' }, token.member);
      assert.equal(status, 201);
      assert.equal(body.booking.status, 'pending', 'and it waits for the office, as theirs does');
    });

    let joys;
    await t.test('a leader’s booking waits for the office', async () => {
      const { status, body } = await read('POST', '/bookings',
        { room: 'r2', on: soon, from: 1140, to: 1260, dept: 'Youth' }, token.leader);
      assert.equal(status, 201);
      assert.equal(body.booking.status, 'pending');
      assert.equal(body.booking.from, 1140);
      assert.equal(body.booking.dept, 'Youth');
      joys = body.booking.id;

      const h = await historyOf(joys);
      assert.equal(h.length, 1);
      assert.equal(h[0].action, 'created');
      assert.equal(h[0].actor_role, 'user');
    });

    await t.test('the office booking its own room is approved as it is made', async () => {
      const { body } = await read('POST', '/bookings',
        { room: 'hb', on: soon, from: 600, to: 720, dept: 'Hospitality' }, token.admin);
      assert.equal(body.booking.status, 'booked');

      const h = await historyOf(body.booking.id);
      assert.deepEqual(h.map(x => x.action), ['created', 'approved'],
        'the approval is recorded, not skipped');
      assert.equal(h[1].actor_role, 'admin', 'with the name of whoever in the office did it');
    });

    await t.test('an unanswered ask does hold the room', async () => {
      /* It used to not. This test asserted the opposite until 12 December:
         two groups could ask for the same hall on the same Saturday and the
         office chose between them. Ruth ran a demonstration and found what
         that meant in practice — "i made more than 2 people book a room, and
         it worked unfortunately, they booked the same room" — so the second
         person is now told while they are still looking at the screen. The
         office can still choose; that is what the waiting list is for, and
         the refusal says so. */
      const { status, body } = await read('POST', '/bookings',
        { room: 'r2', on: soon, from: 1140, to: 1260, dept: 'Choir' }, token.other);
      assert.equal(status, 409, 'a second ask for the same slot is refused');
      assert.match(body.message, /already asked/);
      assert.match(body.message, /waiting list/i, 'and says where a queue is kept');
      assert.doesNotMatch(body.message, /Joy|Mensah/, 'and never says whose it is');
    });

    await t.test('AN HOUR THAT HAS BEEN AND GONE CANNOT BE BOOKED', async () => {
      /* Ruth, 15 December, at 22:06, looking at today offered for a 19:00
         to 21:00 slot: "its 22:06 so i dont know whats going on." The form
         was wrong to offer it and nothing here would have stopped it. */
      const { status, body } = await read('POST', '/bookings',
        { room: 'r4', on: isoDay(), from: '00:00', to: '00:01', dept: 'Youth' }, token.admin);
      if (minutesNow() < 1) return;      // the first minute of the day has no past hour
      assert.equal(status, 400);
      assert.match(body.message, /already gone today/);
    });

    await t.test('but the room somebody is standing in can still be booked', async () => {
      // started, not finished: the register wants that booking to exist
      const now = minutesNow();
      if (now < 5 || now > 22 * 60) return;        // needs an hour either side
      const hhmm = n => String(Math.floor(n / 60)).padStart(2, '0') + ':' +
                        String(n % 60).padStart(2, '0');
      const { status } = await read('POST', '/bookings',
        { room: 'main', on: isoDay(), from: hhmm(now - 4), to: hhmm(now + 9), dept: 'Youth' },
        token.admin);
      assert.equal(status, 201, 'it has not finished, so it is not gone');
    });

    await t.test('two groups cannot be given the same room at once', async () => {
      await read('POST', `/bookings/${joys}/approve`, {}, token.admin);
      const { status, body } = await read('POST', '/bookings',
        { room: 'r2', on: soon, from: 1200, to: 1320, dept: 'Drama' }, token.admin);
      assert.equal(status, 409);
      /* The API says it now, in a sentence with the hour in it. The database's
         exclusion constraint is still there behind it and still refuses the
         same thing — see routes.oneroom.test.js — but a person asking
         for a room should not have to reach it to be told no. */
      assert.match(body.message, /already booked from 19:00 to 21:00/);
    });

    await t.test('approving is recorded with who did it', async () => {
      const h = await historyOf(joys);
      assert.deepEqual(h.map(x => x.action), ['created', 'approved']);
      const [row] = await sql`select status, approved_by from public.bookings where id = ${joys}`;
      assert.equal(row.status, 'booked');
      assert.equal(row.approved_by, people.admin);
    });

    await t.test('only the office can approve', async () => {
      const { body } = await read('POST', '/bookings',
        { room: 'r5', on: soon, from: 540, to: 600, dept: 'Prayer' }, token.leader);
      const { status } = await read('POST', `/bookings/${body.booking.id}/approve`, {}, token.leader);
      assert.equal(status, 403, 'a leader must not be able to approve her own booking');
    });

    await t.test('declining says no and says why, and keeps the record', async () => {
      const { body } = await read('POST', '/bookings',
        { room: 'r5', on: soon, from: 900, to: 960, dept: 'Drama' }, token.other);
      const id = body.booking.id;
      await read('POST', `/bookings/${id}/decline`, { note: 'Room 5 is being painted that week.' }, token.admin);

      const [row] = await sql`select status, cancel_reason, decision_note from public.bookings where id = ${id}`;
      assert.equal(row.status, 'cancelled');
      assert.match(row.decision_note, /being painted/);

      const h = await historyOf(id);
      assert.deepEqual(h.map(x => x.action), ['created', 'declined']);
      assert.match(h[1].note, /being painted/);
    });

    await t.test('a change says exactly what moved', async () => {
      const { status, body } = await read('PATCH', `/bookings/${joys}`, { from: 1170 }, token.leader);
      assert.equal(status, 200);
      assert.equal(body.booking.from, 1170);

      const h = await historyOf(joys);
      const changed = h.find(x => x.action === 'changed');
      assert.ok(changed, 'a change has to be recorded');
      assert.deepEqual(changed.changes, { starts_at: { from: '19:00', to: '19:30' } },
        'and has to say what moved, not just that something did');
    });

    await t.test('somebody else’s booking is not theirs to change', async () => {
      const { status } = await read('PATCH', `/bookings/${joys}`, { from: 60 }, token.other);
      assert.equal(status, 403);
    });

    await t.test('a booking can move to another day, run past midnight, and say something else', async () => {
      const from = dayShift(isoDay(), 40), to = dayShift(isoDay(), 41);
      const { body: made } = await read('POST', '/bookings',
        { room: 'r4', on: from, from: 1200, to: 1260, dept: 'Music' }, token.admin);
      const id = made.booking.id;

      const { status, body } = await read('PATCH', `/bookings/${id}`,
        { on: to, from: 1320, to: 60, endsNextDay: true, dept: 'All night prayer' }, token.admin);
      assert.equal(status, 200, body.message);
      assert.equal(body.booking.on, to);
      assert.equal(body.booking.endsNextDay, true);
      assert.equal(body.booking.dept, 'All night prayer');

      const changed = (await historyOf(id)).find(x => x.action === 'changed').changes;
      assert.deepEqual(changed.on_date, { from, to });
      assert.deepEqual(changed.purpose, { from: 'Music', to: 'All night prayer' });

      const again = await read('PATCH', `/bookings/${id}`, { from: 1350 }, token.admin);
      assert.equal(again.status, 200, 'and one past midnight can still be changed afterwards');

      const back = await read('PATCH', `/bookings/${id}`,
        { from: 1200, to: 1260, endsNextDay: false }, token.admin);
      assert.equal(back.body.booking.endsNextDay || false, false);

      const gone = await read('PATCH', `/bookings/${id}`, { on: dayShift(isoDay(), -1) }, token.admin);
      assert.equal(gone.status, 400);
      assert.match(gone.body.message, /already gone/);
      const wrong = await read('PATCH', `/bookings/${id}`, { from: 1260, to: 1200 }, token.admin);
      assert.equal(wrong.status, 400, 'a finish before the start is still a mistake unless it says so');
      await read('POST', `/bookings/${id}/cancel`, { reason: 'Only a check.' }, token.admin);
    });

    await t.test('a booking is cancelled, never deleted', async () => {
      const { body } = await read('POST', '/bookings',
        { room: 'r4', on: soon, from: 600, to: 660, dept: 'Music' }, token.admin);
      const id = body.booking.id;
      await read('POST', `/bookings/${id}/cancel`, { reason: 'The group is away.' }, token.admin);

      const [row] = await sql`select status, cancel_reason from public.bookings where id = ${id}`;
      assert.ok(row, 'THE ROW MUST STILL BE THERE');
      assert.equal(row.status, 'cancelled');
      assert.match(row.cancel_reason, /away/);
    });

    await t.test('anybody may ask for any room, and the office answers', async () => {
      /* There used to be two rules here: a room kept for the office only, and
         a room kept for particular departments. Both were a second gate in
         front of the one that decides — nothing is booked until the office
         says yes — so all they did was turn somebody away before the office
         had seen the ask. */
      const theBigHall = await read('POST', '/bookings',
        { room: 'main', on: dayShift(today, 14), from: 540, to: 600, dept: 'Youth' }, token.leader);
      assert.equal(theBigHall.status, 201);
      assert.equal(theBigHall.body.booking.status, 'pending',
        'and it waits for the office, which is the rule that matters');

      const theKidsRoom = await read('POST', '/bookings',
        { room: 'r4', on: dayShift(today, 14), from: 540, to: 600, dept: 'Prayer' }, token.member);
      assert.equal(theKidsRoom.status, 201);
      assert.equal(theKidsRoom.body.booking.status, 'pending');
    });

    await t.test('a backwards booking is refused in words, not in Postgres', async () => {
      const { status, body } = await read('POST', '/bookings',
        { room: 'r5', on: soon, from: 1200, to: 1100, dept: 'Prayer' }, token.admin);
      assert.equal(status, 400);
      assert.match(body.message, /finish time has to be after/);
    });

    await t.test('a department nobody listed is kept from then on', async () => {
      await read('POST', '/bookings',
        { room: 'r5', on: dayShift(today, 11), from: 600, to: 660, dept: 'Toddler group' }, token.admin);
      const [d] = await sql`select name, source from public.departments where name = 'Toddler group'`;
      assert.ok(d, 'what somebody typed has to be kept, not thrown away');
      assert.equal(d.source, 'written-in', 'and marked as theirs rather than the church’s list');
    });

    /* ------------------------------------------------------------ the door */

    await t.test('the scan at the door, and who may do it', async () => {
      // A booking happening right now.
      const now = minutesNow();
      const from = Math.max(0, now - 10), to = Math.min(24 * 60 - 1, now + 50);
      const { body } = await read('POST', '/bookings',
        { room: 'hb', on: today, from, to, dept: 'Youth' }, token.admin);
      const id = body.booking.id;

      const stranger = await read('POST', `/bookings/${id}/check-in`,
        { code: await doorCode('hb') }, token.member);
      assert.equal(stranger.status, 403, 'somebody not on the booking cannot check it in');

      const noCode = await read('POST', `/bookings/${id}/check-in`, {}, token.admin);
      assert.equal(noCode.status, 400,
        'EVEN THE OFFICE HAS TO HAVE BEEN AT THE DOOR, unless it says it is by hand');

      const wrong = await read('POST', `/bookings/${id}/check-in`, { code: 'ZZZZZZ' }, token.admin);
      assert.equal(wrong.status, 403, 'and the server is what decides, not the browser');

      const scan = await read('POST', `/bookings/${id}/check-in`,
        { code: await doorCode('hb') }, token.admin);
      assert.equal(scan.status, 200);
      assert.equal(scan.body.booking.status, 'in-use');
      assert.ok(scan.body.booking.checkInAt >= from, 'the scan is timed');

      const h = await historyOf(id);
      assert.ok(h.some(x => x.action === 'checked-in'), 'the scan is recorded');
    });

    await t.test('a room cannot be checked into the night before', async () => {
      const { body } = await read('POST', '/bookings',
        { room: 'r5', on: dayShift(today, 2), from: 600, to: 660, dept: 'Prayer' }, token.leader);
      await read('POST', `/bookings/${body.booking.id}/approve`, {}, token.admin);
      const early = await read('POST', `/bookings/${body.booking.id}/check-in`,
        { code: await doorCode('r5') }, token.leader);
      assert.equal(early.status, 409);
      assert.match(early.body.message, /not today/);
    });

    await t.test('a booking the office has not answered cannot be checked into', async () => {
      const now = minutesNow();
      const { body } = await read('POST', '/bookings',
        { room: 'r2', on: today, from: Math.max(0, now - 5), to: Math.min(1439, now + 30),
          dept: 'Prayer' }, token.leader);
      const out = await read('POST', `/bookings/${body.booking.id}/check-in`,
        { code: await doorCode('r2') }, token.leader);
      assert.equal(out.status, 409);
      assert.match(out.body.message, /has not answered/);
    });

    await t.test('the office can mark a room used when the code will not scan', async () => {
      const now = minutesNow();
      const { body } = await read('POST', '/bookings',
        { room: 'r4', on: today, from: Math.max(0, now - 5), to: Math.min(1439, now + 30),
          dept: 'Music' }, token.admin);
      const id = body.booking.id;
      await read('POST', `/bookings/${id}/check-in`, { byHand: true, note: 'Code would not read.' }, token.admin);

      const h = await historyOf(id);
      const marked = h.find(x => x.action === 'marked-used');
      assert.ok(marked, 'marking by hand is recorded as a different thing from a scan');
      assert.match(marked.note, /would not read/);
      const [row] = await sql`select checked_in_by from public.bookings where id = ${id}`;
      assert.equal(row.checked_in_by, people.admin, 'and says who did it');
    });

    await t.test('giving a room back says whether anybody came', async () => {
      const { body } = await read('POST', '/bookings',
        { room: 'r5', on: dayShift(today, 5), from: 600, to: 660, dept: 'Prayer' }, token.admin);
      await read('POST', `/bookings/${body.booking.id}/release`, {}, token.admin);
      const h = await historyOf(body.booking.id);
      const gone = h.find(x => x.action === 'released');
      assert.ok(gone);
      assert.match(gone.note, /Nobody came/);
    });

    /* ----------------------------------------------------------- the record */

    await t.test('the record is there to be read, by the right people', async () => {
      const mine = await read('GET', `/bookings/${joys}/history`, null, token.leader);
      assert.equal(mine.status, 200);
      assert.ok(mine.body.history.length >= 3);
      assert.equal(mine.body.history[0].action, 'created');
      assert.ok(mine.body.history.every(e => e.by && e.role), 'every entry names somebody');

      const office = await read('GET', `/bookings/${joys}/history`, null, token.owner);
      assert.equal(office.status, 200);

      const nosy = await read('GET', `/bookings/${joys}/history`, null, token.other);
      assert.equal(nosy.status, 403, 'somebody else’s record is not theirs to read');
    });

    await t.test('the record only ever grows', async () => {
      // That the API *cannot* rewrite this is proved in schema.test.js, which
      // runs as the API's own limited database login and is refused. These
      // tests run as the database owner, who can do anything, so the thing to
      // check here is the shape: every action appends, and nothing replaces.
      const h = await historyOf(joys);
      assert.deepEqual(h.map(x => x.action), ['created', 'approved', 'changed'],
        'each thing that happened is its own entry, in the order it happened');

      await read('POST', `/bookings/${joys}/cancel`, { reason: 'Called off.' }, token.admin);
      const after = await historyOf(joys);
      assert.deepEqual(after.map(x => x.action), ['created', 'approved', 'changed', 'cancelled'],
        'cancelling adds to the record rather than tidying it away');
    });

  } finally {
    await church.close();
  }
});

test('accepting an invite', { skip: skipWithoutPostgres }, async t => {
  const church = await buildChurch(DB + '_inv');
  const { sql, people } = church;
  const c = caller(DB + '_inv');
  const read = async (m, p, b, tk) => { const r = await c(api, m, p, b, tk); return { status: r.status, body: await r.json() }; };

  const token = {};
  for (const k of ['admin', 'leader', 'other', 'member']) token[k] = (await startSession(sql, people[k])).token;
  const today = isoDay(new Date());

  try {
    const { body } = await read('POST', '/bookings',
      { room: 'r2', on: dayShift(today, 2), from: 1140, to: 1260, dept: 'Youth' }, token.admin);
    const id = body.booking.id;

    await t.test('having the link is not enough; accepting is what names you', async () => {
      const before = await read('POST', `/bookings/${id}/check-in`,
        { code: await doorCode('r2') }, token.member);
      assert.equal(before.status, 403, 'a stranger with the link cannot check the room in');

      const accepted = await read('POST', `/bookings/${id}/accept-invite`, {}, token.member);
      assert.equal(accepted.status, 200);

      const [g] = await sql`select person_id from public.booking_guests where booking_id = ${id}`;
      assert.equal(g.person_id, people.member);
    });

    await t.test('and being named on it is recorded', async () => {
      const [ev] = await sql`select action, note from public.booking_events
                              where booking_id = ${id} and note like '%accepted the invite%'`;
      assert.ok(ev, 'somebody joining a booking is a change to it, and is written down');
    });

    await t.test('once named, they see the scan state the booker sees', async () => {
      const s = await (await c(api, 'GET', '/state', null, token.member)).json();
      const b = s.bookings.find(x => x.id === id);
      assert.equal(b.mine, true, 'they are on the booking now');
      assert.equal(b.by, 'Samuel Boateng', 'and may see whose it is');

      const nosy = await (await c(api, 'GET', '/state', null, token.other)).json();
      const theirs = nosy.bookings.find(x => x.id === id);
      assert.equal(theirs.by, null, 'somebody who did not accept still sees nothing');
    });

    await t.test('accepting twice does not name them twice', async () => {
      await read('POST', `/bookings/${id}/accept-invite`, {}, token.member);
      const rows = await sql`select person_id from public.booking_guests where booking_id = ${id}`;
      assert.equal(rows.length, 1);
    });

    await t.test('an invite to a meeting that has been and gone is no use', async () => {
      const old = await read('POST', '/bookings',
        { room: 'r5', on: dayShift(today, -3), from: 600, to: 700, dept: 'Prayer' }, token.admin);
      const out = await read('POST', `/bookings/${old.body.booking.id}/accept-invite`, {}, token.member);
      assert.equal(out.status, 409);
    });
  } finally {
    await church.close();
  }
});

test('a meeting that runs past midnight', { skip: skipWithoutPostgres }, async t => {
  const db = DB + '_night';
  const church = await buildChurch(db);
  const { sql, people } = church;
  const c = caller(db);
  const read = async (m, p, b, tk) => { const r = await c(api, m, p, b, tk); return { status: r.status, body: await r.json() }; };
  const admin = (await startSession(sql, people.admin)).token;
  const today = isoDay(new Date());
  const eve = dayShift(today, 20);

  try {
    await t.test('a watchnight service can be booked at all', async () => {
      // 22:00 to 01:00 the following morning. The old rule refused this
      // outright, with a message about the finish time being wrong.
      const { status, body } = await read('POST', '/bookings',
        { room: 'hb', on: eve, from: 22 * 60, to: 60, endsNextDay: true,
          dept: 'Prayer' }, admin);
      assert.equal(status, 201);
      assert.equal(body.booking.from, 1320);
      assert.equal(body.booking.to, 60);
      assert.equal(body.booking.endsNextDay, true);
    });

    await t.test('and the room is held into the small hours', async () => {
      const clash = await read('POST', '/bookings',
        { room: 'hb', on: dayShift(eve, 1), from: 30, to: 120, dept: 'Youth' }, admin);
      assert.equal(clash.status, 409,
        'HALF PAST MIDNIGHT IS STILL IN THE MEETING');
      /* The API says this now, with the hour in it, rather than leaving it to
         the database's exclusion constraint and its 'already taken for part of
         that time'. Both still refuse it; this is the one a person reads. */
      assert.match(clash.body.message, /already booked from 22:00 to 01:00/);
    });

    await t.test('but the room is free again once it ends', async () => {
      const after = await read('POST', '/bookings',
        { room: 'hb', on: dayShift(eve, 1), from: 90, to: 180, dept: 'Youth' }, admin);
      assert.equal(after.status, 201);
    });

    await t.test('a backwards time is still a typo, not an all-nighter', async () => {
      const { status, body } = await read('POST', '/bookings',
        { room: 'r5', on: eve, from: 19 * 60, to: 18 * 60, dept: 'Prayer' }, admin);
      assert.equal(status, 400);
      assert.match(body.message, /finish time has to be after/);
      assert.match(body.message, /unless the meeting runs past midnight/,
        'and the message says what to do about it');
    });

    await t.test('saying it runs past midnight when it plainly does not is refused', async () => {
      const { status, body } = await read('POST', '/bookings',
        { room: 'r5', on: eve, from: 10 * 60, to: 12 * 60, endsNextDay: true,
          dept: 'Prayer' }, admin);
      assert.equal(status, 400);
      assert.match(body.message, /does not run past midnight/);
    });

    await t.test('nothing may be booked for more than a day', async () => {
      await assert.rejects(
        () => sql`insert into public.bookings
                    (room_id, on_date, starts_at, ends_at, ends_next_day, booked_by, status)
                  select r.id, ${eve}, '10:00', '11:00', true, ${people.admin}, 'booked'
                    from public.rooms r where r.slug = 'r4'`,
        /bookings_not_longer_than_a_day/,
        'a day and an hour is not a booking, it is a mistake');
    });
  } finally {
    await church.close();
  }
});

/* The clocks changing. The days are worked out, not written down, so these do
 * not go stale. */
test('the clocks changing', { skip: skipWithoutPostgres }, async t => {
  const db = DB + '_clocks';
  const church = await buildChurch(db);
  const { sql, people } = church;
  const c = caller(db);
  const call = (method, path, body, token) => c(api, method, path, body, token);
  const read = async (...a) => { const r = await call(...a); return { status: r.status, body: await r.json() }; };

  const admin = (await startSession(sql, people.admin)).token;
  const member = (await startSession(sql, people.member)).token;

  const nextChange = dir => {
    let day = isoDay(new Date());
    for (let i = 0; i < 400; i++) {
      day = addDays(day, 1);
      if (clockChange(day) === dir) return day;
    }
    throw new Error('no clock change in the next year, which cannot be');
  };
  const forward = nextChange('forward');
  const back = nextChange('back');

  try {
    await t.test('a room cannot be asked for in the hour that never happens', async () => {
      const { status, body } = await read('POST', '/bookings',
        { room: 'r2', on: forward, from: 90, to: 150, dept: 'Prayer' }, admin);
      assert.equal(status, 400);
      assert.match(body.message, /clocks go forward/);
      assert.match(body.message, /no 01:30 that night/);
      assert.match(body.message, /before 01:00, or from 02:00/,
        'and it says what to ask for instead');
    });

    await t.test('the same evening is booked as any other', async () => {
      const { status, body } = await read('POST', '/bookings',
        { room: 'r2', on: forward, from: 19 * 60, to: 21 * 60, dept: 'Prayer' }, admin);
      assert.equal(status, 201);
      assert.equal(body.booking.from, 19 * 60, 'nineteen hundred is nineteen hundred');
    });

    await t.test('asking for it as a member is refused the same way', async () => {
      const { status, body } = await read('POST', '/requests',
        { room: 'r4', on: forward, from: 60, to: 120, detail: 'Vigil' }, member);
      assert.equal(status, 400);
      assert.match(body.message, /clocks go forward/);
    });

    await t.test('a booking cannot be moved into it either', async () => {
      const made = await read('POST', '/bookings',
        { room: 'r5', on: forward, from: 10 * 60, to: 11 * 60, dept: 'Prayer' }, admin);
      assert.equal(made.status, 201);
      const { status, body } = await read('PATCH', '/bookings/' + made.body.booking.id,
        { from: 90, to: 150 }, admin);
      assert.equal(status, 400);
      assert.match(body.message, /clocks go forward/);
    });

    await t.test('a term of weeks is refused if one of its weeks is that hour', async () => {
      // Three weeks before, same weekday, so week four lands on it — and
      // four weeks is the most anybody may plan.
      const start = addDays(forward, -21);
      const { status, body } = await read('POST', '/recurring',
        { room: 'hb', startDate: start, from: '01:30', to: '02:30', weeks: 4,
          dept: 'Prayer' }, admin);
      assert.equal(status, 400);
      assert.match(body.message, /clocks go forward/,
        'and the plan is not booked with a hole in it');
    });

    await t.test('and a term at a sensible hour runs straight through it', async () => {
      const start = addDays(forward, -21);
      const { status, body } = await read('POST', '/recurring',
        { room: 'hb', startDate: start, from: '19:00', to: '20:30', weeks: 4,
          dept: 'Youth' }, admin);
      assert.equal(status, 201);
      assert.equal(body.booked, 4);
      const weeks = await sql`
        select on_date, starts_at from public.bookings
          where series_id = ${body.seriesId} order by on_date`;
      assert.equal(weeks.length, 4);
      for (const w of weeks) {
        assert.equal(String(w.starts_at).slice(0, 5), '19:00',
          'every week at seven, whatever the clocks did in between');
      }
      assert.ok(weeks.some(w => dayOf(w.on_date) === forward),
        'including the Sunday the clocks went forward');
    });

    await t.test('the hour that comes round twice is taken, and said which', async () => {
      const { status, body } = await read('POST', '/bookings',
        { room: 'r2', on: back, from: 90, to: 150, dept: 'Prayer' }, admin);
      assert.equal(status, 201, 'it does happen — twice');

      const [event] = await sql`
        select note from public.booking_events
         where booking_id = ${body.booking.id} and action = 'created'`;
      assert.match(event.note, /clocks go back/);
      assert.match(event.note, /01:30 BST/,
        'the record says which of the two the room is held for');
    });
  } finally {
    await church.close();
  }
});
