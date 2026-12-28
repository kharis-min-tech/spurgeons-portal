/* The record of what the building did.
 *
 * It had no checks at all, which is how this got out: every row carried a
 * 'Now:' worked out from the booking's stored status, and that status never
 * moves on. A meeting keeps 'in-use' for good once somebody scans in, which
 * is the register's record that they came, not a statement about the
 * present. Ruth, 15 December, at 22:08, on a meeting that ended at 21:00:
 * "not updated, its 22:08 now, fix this bug."
 *
 * So two different questions live on one row, and they must not be
 * confused. What the room was doing at that moment, which is history and
 * never changes. And what it is doing now, which is read off the clock.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import api from '../src/index.js';
import { startSession } from '../src/auth.js';
import { isoDay, minutesNow } from '../src/shape.js';
import { buildChurch, caller, skipWithoutPostgres, dayShift } from './fixture.js';

const DB = 'seats_logs_' + process.pid;
const hhmm = n => String(Math.floor(n / 60)).padStart(2, '0') + ':' +
                  String(((n % 60) + 60) % 60).padStart(2, '0');

test('the record of what the building did', { skip: skipWithoutPostgres }, async t => {
  const church = await buildChurch(DB);
  const { sql, people, rooms } = church;

  const c = caller(DB, {});
  const read = async (m, p, b, tk) => {
    const r = await c(api, m, p, b, tk);
    return { status: r.status, body: await r.json() };
  };
  const token = {};
  for (const k of ['owner', 'admin', 'leader', 'member']) {
    token[k] = (await startSession(sql, people[k])).token;
  }

  /* A booking is put straight into the table with the status and the hours
     each check wants, because the point here is how the row is read back,
     not how it came to be. */
  const put = async ({ on, from, to, status, overnight = false }) => {
    const [b] = await sql`
      insert into public.bookings
        (room_id, department_id, booked_by, on_date, starts_at, ends_at,
         ends_next_day, status, checked_in_at)
      values (${rooms.r5}, (select id from public.departments limit 1),
              ${people.member}, ${on}, ${from}, ${to}, ${overnight},
              ${status}, ${status === 'in-use' ? new Date() : null})
      returning id`;
    await sql`insert into public.booking_events (booking_id, actor_id, action, actor_role)
              values (${b.id}, ${people.member}, 'checked-in', 'member')`;
    return b.id;
  };
  const rowFor = async id => {
    const { body } = await read('GET', '/logs', null, token.admin);
    return body.logs.find(l => l.bookingId === id);
  };

  try {
    await t.test('A MEETING THAT HAS ENDED DOES NOT SAY IT IS IN USE NOW', async () => {
      const now = minutesNow();
      if (now < 150) return;                  // needs a finished hour today
      const id = await put({ on: isoDay(), from: hhmm(now - 140), to: hhmm(now - 60),
                             status: 'in-use' });
      const row = await rowFor(id);
      assert.equal(row.now, 'finished', 'THE WHOLE BUG: it used to say in use');
    });

    await t.test('but the record of that moment still says in use', async () => {
      // its own hour: one room cannot hold two meetings at once, and the
      // database is right to say so
      const now = minutesNow();
      if (now < 260) return;
      const id = await put({ on: isoDay(), from: hhmm(now - 250), to: hhmm(now - 160),
                             status: 'in-use' });
      const row = await rowFor(id);
      assert.equal(row.standing, 'in use',
        'somebody was in that room at that moment, and always will have been');
    });

    await t.test('a meeting going on right now does say in use', async () => {
      const now = minutesNow();
      if (now < 90 || now > 22 * 60) return;
      const id = await put({ on: isoDay(), from: hhmm(now - 30), to: hhmm(now + 30),
                             status: 'in-use' });
      assert.equal((await rowFor(id)).now, 'in use');
    });

    await t.test('a meeting still to come says booked', async () => {
      const id = await put({ on: dayShift(isoDay(), 3), from: '19:00', to: '21:00',
                             status: 'booked' });
      assert.equal((await rowFor(id)).now, 'booked');
    });

    await t.test('one on an earlier day is finished whatever the clock says', async () => {
      const id = await put({ on: dayShift(isoDay(), -3), from: '19:00', to: '21:00',
                             status: 'in-use' });
      assert.equal((await rowFor(id)).now, 'finished');
    });

    await t.test('A MEETING RUNNING PAST MIDNIGHT ENDS ON THE FOLLOWING DAY', async () => {
      /* Tonight at 23:00 until 01:00 tomorrow. Read off the end time alone
         it looks finished for most of the day, because 01:00 went by hours
         ago. Its last day is tomorrow. */
      const id = await put({ on: isoDay(), from: '23:00', to: '01:00',
                             status: 'booked', overnight: true });
      assert.notEqual((await rowFor(id)).now, 'finished',
        'it has not happened yet, let alone finished');
    });

    await t.test('a room let go still reads freed, not finished', async () => {
      const id = await put({ on: dayShift(isoDay(), -3), from: '19:00', to: '21:00',
                             status: 'released' });
      assert.equal((await rowFor(id)).now, 'freed');
    });

    /* Ruth, 21 December: "calendar needs to be added to logs." One day of
       the record, picked off a month grid. The day is the day the thing
       happened, which is the date at the top of every entry — not the day
       the booking was for, which can be months later. */
    await t.test('one day of the record can be asked for on its own', async () => {
      /* Far from today on purpose. This booking is only somewhere to hang
         the entries below; every check here reads the 'at' timestamps, not
         the day it was booked for. Putting it on today put it in the way of
         the bookings above, which are placed by the clock, so the whole file
         passed in the morning and failed in the afternoon. Ruth ran it at
         twenty past four on 28 December 2026 and it fell over. */
      const [mine] = await sql`
        insert into public.bookings
          (room_id, department_id, booked_by, on_date, starts_at, ends_at, status)
        values (${rooms.r5}, (select id from public.departments limit 1),
                ${people.member}, ${dayShift(isoDay(), 30)}, '09:00', '10:00', 'booked')
        returning id`;
      /* Two entries, one on each of two days, both about the same booking. */
      await sql`insert into public.booking_events (booking_id, actor_id, action, actor_role, at)
                values (${mine.id}, ${people.admin}, 'approved', 'admin',
                        ${'2026-03-04 11:00+00'}::timestamptz)`;
      await sql`insert into public.booking_events (booking_id, actor_id, action, actor_role, at)
                values (${mine.id}, ${people.admin}, 'cancelled', 'admin',
                        ${'2026-03-05 11:00+00'}::timestamptz)`;

      const onThe4th = await read('GET', '/logs?day=2026-03-04', null, token.admin);
      assert.equal(onThe4th.status, 200);
      const actions = onThe4th.body.logs.filter(l => l.bookingId === mine.id).map(l => l.action);
      assert.deepEqual(actions, ['approved'], 'only what happened that day');

      const onThe5th = await read('GET', '/logs?day=2026-03-05', null, token.admin);
      assert.deepEqual(
        onThe5th.body.logs.filter(l => l.bookingId === mine.id).map(l => l.action),
        ['cancelled']);

      const quiet = await read('GET', '/logs?day=2026-03-06', null, token.admin);
      assert.equal(quiet.body.logs.filter(l => l.bookingId === mine.id).length, 0,
        'a day nothing happened on comes back empty, not full');

      const everyDay = await read('GET', '/logs', null, token.admin);
      assert.equal(everyDay.body.logs.filter(l => l.bookingId === mine.id).length, 2,
        'and with no day asked for, both are there');
    });

    /* A moment just after midnight in summer belongs to the day England was
       having, not the day UTC was having an hour earlier. */
    await t.test('a day is the church’s day, not the clock in Greenwich', async () => {
      const [b] = await sql`
        insert into public.bookings
          (room_id, department_id, booked_by, on_date, starts_at, ends_at, status)
        values (${rooms.r5}, (select id from public.departments limit 1),
                ${people.member}, ${dayShift(isoDay(), 31)}, '11:00', '12:00', 'booked')
        returning id`;
      /* 23:30 UTC on 4 July is half past midnight on 5 July in London. */
      await sql`insert into public.booking_events (booking_id, actor_id, action, actor_role, at)
                values (${b.id}, ${people.admin}, 'approved', 'admin',
                        ${'2026-07-04 23:30+00'}::timestamptz)`;
      const july5 = await read('GET', '/logs?day=2026-07-05', null, token.admin);
      assert.equal(july5.body.logs.filter(l => l.bookingId === b.id).length, 1,
        'it happened on the 5th as far as the church is concerned');
      const july4 = await read('GET', '/logs?day=2026-07-04', null, token.admin);
      assert.equal(july4.body.logs.filter(l => l.bookingId === b.id).length, 0);
    });

    await t.test('and a day that is not a day is refused', async () => {
      assert.equal((await read('GET', '/logs?day=yesterday', null, token.admin)).status, 400);
      assert.equal((await read('GET', '/logs?day=2026-13-40', null, token.admin)).status, 400,
        'shaped like a day, and not one');
      assert.equal((await read('GET', '/logs?day=2026-02-30', null, token.admin)).status, 400,
        'February has no 30th');
    });

    /* Ruth, 21 December: "there were logs on the 12th but it wasnt counted
       for like theres nothing to show that there were, like the 15th". The
       dots under the calendar came from the bookings the portal happened to
       be holding. The record answers for itself now. */
    await t.test('the calendar is told which days have anything on them', async () => {
      const [b] = await sql`
        insert into public.bookings
          (room_id, department_id, booked_by, on_date, starts_at, ends_at, status)
        values (${rooms.r5}, (select id from public.departments limit 1),
                ${people.member}, ${dayShift(isoDay(), 32)}, '13:00', '14:00', 'booked')
        returning id`;
      for (const at of ['2026-05-12 10:00+00', '2026-05-12 16:00+00', '2026-05-15 10:00+00']) {
        await sql`insert into public.booking_events (booking_id, actor_id, action, actor_role, at)
                  values (${b.id}, ${people.admin}, 'approved', 'admin', ${at}::timestamptz)`;
      }

      const { status, body } = await read('GET', '/logs/days?month=2026-05', null, token.admin);
      assert.equal(status, 200);
      assert.ok(body.days.includes('2026-05-12'), 'the 12th had entries, so the 12th is listed');
      assert.ok(body.days.includes('2026-05-15'));
      assert.ok(!body.days.includes('2026-05-13'), 'and a quiet day is not');
      assert.equal(body.days.filter(d => d === '2026-05-12').length, 1,
        'a day with two entries is still one day');

      /* Narrowed the way the screen is narrowed, so a dot always means
         there is something to see. */
      const checkIn = await read('GET', '/logs/days?month=2026-05&kind=check-in', null, token.admin);
      assert.ok(!checkIn.body.days.includes('2026-05-12'),
        'those were approvals, not check-ins');

      const elsewhere = await read('GET', '/logs/days?month=2026-05&room=r4', null, token.admin);
      assert.ok(!elsewhere.body.days.includes('2026-05-12'), 'they were in another room');
    });

    await t.test('a month that is not a month is refused', async () => {
      assert.equal((await read('GET', '/logs/days?month=2026-13', null, token.admin)).status, 400);
      assert.equal((await read('GET', '/logs/days?month=May', null, token.admin)).status, 400);
      assert.equal((await read('GET', '/logs/days', null, token.admin)).status, 400);
    });

    await t.test('and the days are the office’s to read, like the rest of it', async () => {
      assert.equal((await read('GET', '/logs/days?month=2026-05', null, token.member)).status, 403);
    });

    await t.test('and the record is the office’s to read, nobody else’s', async () => {
      assert.equal((await read('GET', '/logs', null, token.leader)).status, 403);
      assert.equal((await read('GET', '/logs', null, token.member)).status, 403);
      assert.equal((await read('GET', '/logs', null, token.owner)).status, 200);
    });
  } finally {
    await church.close();
  }
});
