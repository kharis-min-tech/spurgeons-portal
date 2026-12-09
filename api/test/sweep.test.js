/* The grace period, run by the church rather than by a browser.
 *
 * A room booked and not scanned into goes back to free. The thing worth
 * proving is that it happens with nobody watching — the prototype left this
 * to whichever browser was open, which meant a Sunday with nobody's laptop on
 * left the room held all day.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sweep } from '../src/sweep.js';
import { isoDay, minutesNow, timeOf } from '../src/shape.js';
import { buildChurch, skipWithoutPostgres } from './fixture.js';

const DB = 'seats_sweep_' + process.pid;

test('the grace period', { skip: skipWithoutPostgres }, async t => {
  const church = await buildChurch(DB);
  const { sql, rooms, people } = church;

  const sent = [];
  const env = {
    SEATS_DATABASE_URL: `postgres:///${DB}`,
    SEATS_MAIL_FROM: 'noreply@kharis.org',
    EMAIL: { send: async m => { sent.push(m); return { messageId: 'x' }; } },
  };
  const ctx = {};
  const today = isoDay(new Date());
  const now = minutesNow();

  const makeBooking = (room, startedMinutesAgo, lastsMinutes, status, checkedIn) => sql`
    insert into public.bookings (room_id, on_date, starts_at, ends_at, booked_by, status,
                                 checked_in_at, department_id)
    values (${rooms[room]}, ${today},
            ${timeOf(Math.max(0, now - startedMinutesAgo))},
            ${timeOf(Math.min(1439, now - startedMinutesAgo + lastsMinutes))},
            ${people.leader}, ${status},
            ${checkedIn ? new Date() : null},
            (select id from public.departments where name = 'Music'))
    returning id`;

  try {
    // Grace is 15 minutes by default.
    const [overdue]  = await makeBooking('r2', 40, 120, 'booked', false);
    const [scanned]  = await makeBooking('r4', 40, 120, 'in-use', true);
    const [justnow]  = await makeBooking('hb', 2,  120, 'booked', false);
    const [finished] = await makeBooking('r5', 300, 60, 'booked', false);

    await t.test('a room nobody scanned into goes back to free', async () => {
      const out = await sweep(env, ctx);
      assert.equal(out.released, 1, 'exactly the one that was overdue');

      const [row] = await sql`select status, released_at from public.bookings where id = ${overdue.id}`;
      assert.equal(row.status, 'released');
      assert.ok(row.released_at);
    });

    await t.test('and the record says the portal did it, not a person', async () => {
      const [ev] = await sql`select actor_id, actor_role, note from public.booking_events
                              where booking_id = ${overdue.id} and action = 'released'`;
      assert.equal(ev.actor_id, null, 'nobody pressed anything');
      assert.equal(ev.actor_role, 'system');
      assert.match(ev.note, /Nobody scanned within 15 minutes/);
    });

    await t.test('whoever booked it is told', async () => {
      assert.ok(sent.some(m => /Released/.test(m.subject)), 'they should hear it was let go');
    });

    await t.test('a room somebody scanned into is left alone', async () => {
      const [row] = await sql`select status from public.bookings where id = ${scanned.id}`;
      assert.equal(row.status, 'in-use');
    });

    await t.test('a booking still inside its grace period is left alone', async () => {
      const [row] = await sql`select status from public.bookings where id = ${justnow.id}`;
      assert.equal(row.status, 'booked');
    });

    await t.test('a meeting already over is not released after the fact', async () => {
      const [row] = await sql`select status from public.bookings where id = ${finished.id}`;
      assert.equal(row.status, 'booked',
        'releasing something that has been and gone helps nobody and clutters the record');
    });

    await t.test('running it again changes nothing', async () => {
      const out = await sweep(env, ctx);
      assert.equal(out.released, 0, 'the same room must not be released twice');
    });

    await t.test('the warning goes out once, not every minute', async () => {
      // Grace 15, so the warning is at 5 minutes in. A booking 12 minutes old
      // is inside the warning window and not yet overdue.
      await makeBooking('main', 12, 120, 'booked', false);
      const first = await sweep(env, ctx);
      assert.equal(first.warned, 1);
      const again = await sweep(env, ctx);
      assert.equal(again.warned, 0, 'a warning every minute would be a nuisance, not a warning');
    });

    await t.test('the church can change the grace period and it is obeyed', async () => {
      await sql`update public.settings set value = '60'::jsonb where key = 'grace_minutes'`;
      const [slow] = await makeBooking('r2', 30, 120, 'booked', false);
      const out = await sweep(env, ctx);
      const [row] = await sql`select status from public.bookings where id = ${slow.id}`;
      assert.equal(row.status, 'booked', 'half an hour is inside an hour of grace');
      assert.ok(out);
    });

  } finally {
    await church.close();
  }
});
