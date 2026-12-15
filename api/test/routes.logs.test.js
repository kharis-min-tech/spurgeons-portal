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

    await t.test('and the record is the office’s to read, nobody else’s', async () => {
      assert.equal((await read('GET', '/logs', null, token.leader)).status, 403);
      assert.equal((await read('GET', '/logs', null, token.member)).status, 403);
      assert.equal((await read('GET', '/logs', null, token.owner)).status, 200);
    });
  } finally {
    await church.close();
  }
});
