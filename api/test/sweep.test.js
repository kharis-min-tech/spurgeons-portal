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
import { isoDay, timeOf } from '../src/shape.js';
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

  /* Midday, not this moment.
   *
   * These bookings are built behind the clock — one that started forty
   * minutes ago, one five hours ago — and at twenty past midnight today has
   * no forty minutes behind it, so the booking came out ending before it
   * started and the whole check fell over. It passed or failed by the hour
   * somebody happened to run it at, which is no kind of check.
   *
   * So the sweep is handed a time instead. Only the checks ever do; the
   * Worker runs it against the real clock. */
  const now = 12 * 60;
  const noon = new Date(`${today}T12:00:00`);
  const runSweep = () => sweep(env, ctx, noon);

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
      const out = await runSweep();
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
      const out = await runSweep();
      assert.equal(out.released, 0, 'the same room must not be released twice');
    });

    await t.test('the warning goes out once, not every minute', async () => {
      // Grace 15, so the warning is at 5 minutes in. A booking 12 minutes old
      // is inside the warning window and not yet overdue.
      await makeBooking('main', 12, 120, 'booked', false);
      const first = await runSweep();
      assert.equal(first.warned, 1);
      const again = await runSweep();
      assert.equal(again.warned, 0, 'a warning every minute would be a nuisance, not a warning');
    });

    await t.test('IT DOES NOT TOUCH THE DATABASE WHILE THE CHURCH IS SHUT', async () => {
      /* Ruth, 15 December: "this will be an expensive thing as it will
         always be querying pulling data, we could just pull and update as
         needed."
         
         A room cannot be let go for not being scanned into at four in the
         morning, because nothing starts then. Asking anyway opened a
         connection sixty times an hour all night to be told nothing. */
      const night = new Date(noon);
      night.setHours(4, 0, 0, 0);
      const out = await sweep(env, ctx, night);
      assert.equal(out.asleep, true, 'it says so rather than pretending it looked');
      assert.equal(out.released, 0);
      assert.equal(out.warned, 0);

      const early = new Date(noon); early.setHours(5, 55, 0, 0);
      assert.equal((await sweep(env, ctx, early)).asleep, true, 'before six');
      const late = new Date(noon); late.setHours(23, 5, 0, 0);
      assert.equal((await sweep(env, ctx, late)).asleep, true, 'after eleven');
      const open = new Date(noon); open.setHours(9, 0, 0, 0);
      assert.notEqual((await sweep(env, ctx, open)).asleep, true, 'but it works in the day');
    });

    await t.test('the church can change the grace period and it is obeyed', async () => {
      await sql`update public.settings set value = '60'::jsonb where key = 'grace_minutes'`;
      const [slow] = await makeBooking('r2', 30, 120, 'booked', false);
      const out = await runSweep();
      const [row] = await sql`select status from public.bookings where id = ${slow.id}`;
      assert.equal(row.status, 'booked', 'half an hour is inside an hour of grace');
      assert.ok(out);
    });

  } finally {
    await church.close();
  }
});

test('what the church does not keep', { skip: skipWithoutPostgres }, async t => {
  const name = 'seats_tidy_' + process.pid;
  const church = await buildChurch(name);
  const { sql, rooms, people } = church;
  const env = { SEATS_DATABASE_URL: `postgres:///${name}` };

  try {
    await t.test('an answered request goes after the fortnight', async () => {
      await sql`insert into public.requests
                  (room_id, on_date, starts_at, ends_at, requested_by, status, note, ruled_by, ruled_at)
                values (${rooms.r2}, current_date - 30, '10:00', '11:00', ${people.member},
                        'declined', 'Not this time.', ${people.admin}, now() - interval '30 days')`;
      await sql`insert into public.requests
                  (room_id, on_date, starts_at, ends_at, requested_by, status)
                values (${rooms.r2}, current_date + 3, '10:00', '11:00', ${people.member},
                        'processing')`;

      const [out] = await sql`select * from public.tidy_old_records()`;
      assert.equal(out.requests, 1);
      const left = await sql`select status from public.requests`;
      assert.equal(left.length, 1);
      assert.equal(left[0].status, 'processing',
        'SOMEBODY STILL WAITING TO HEAR IS NEVER TIDIED AWAY');
    });

    await t.test('the register goes back four hundred days and no further', async () => {
      const made = async days => sql`
        insert into public.bookings (room_id, on_date, starts_at, ends_at, booked_by, status)
        values (${rooms.hb}, (current_date - ${days}::int), '10:00', '11:00', ${people.admin}, 'booked')
        returning id`;
      const old = (await made(401))[0];
      const recent = (await made(399))[0];

      const [out] = await sql`select * from public.tidy_old_records()`;
      assert.equal(out.bookings, 1);
      assert.equal(out.kept_register, 400);

      const [stillThere] = await sql`select id from public.bookings where id = ${recent.id}`;
      assert.ok(stillThere, 'last Christmas is still there to compare against');
      const [gone] = await sql`select id from public.bookings where id = ${old.id}`;
      assert.equal(gone, undefined);
    });

    await t.test('and the throwaways go with it', async () => {
      await sql`insert into public.auth_codes (person_id, code_hash, expires_at, created_at)
                values (${people.member}, 'x', now() - interval '30 days',
                        now() - interval '31 days')`;
      const [out] = await sql`select * from public.tidy_old_records()`;
      assert.equal(out.codes, 1);
    });

    /* An address that let itself in to ask for a code and never answered it.
       The row has to exist for the code to hang off it; what it must not do
       is sit in public.people for ever. Ruth, 21 December: "some emails are
       not even real emails". */
    await t.test('a sign-in nobody ever finished is cleared out', async () => {
      await sql`insert into public.people (name, email, role, signs_in, signed_up_at, verified_at)
                values ('Never Came', 'nevercame@gmail.com', 'member', true,
                        now() - interval '3 days', null)`;
      const [out] = await sql`select * from public.tidy_old_records()`;
      assert.equal(out.half_signed_in, 1);
      const [left] = await sql`select id from public.people where email = 'nevercame@gmail.com'`;
      assert.equal(left, undefined, 'it is still there');
    });

    await t.test('one from this morning is given its two days', async () => {
      await sql`insert into public.people (name, email, role, signs_in, signed_up_at, verified_at)
                values ('Just Now', 'justnow@gmail.com', 'member', true, now(), null)`;
      const [out] = await sql`select * from public.tidy_old_records()`;
      assert.equal(out.half_signed_in, 0);
      const [still] = await sql`select id from public.people where email = 'justnow@gmail.com'`;
      assert.ok(still, 'somebody who asked for a code an hour ago was thrown away');
      await sql`delete from public.people where email = 'justnow@gmail.com'`;
    });

    await t.test('and somebody the office added is never touched', async () => {
      /* signed_up_at is null when the office typed them in, so a member who
         has simply never signed in is not a half-finished sign-in. */
      await sql`insert into public.people (name, email, role, signs_in, signed_up_at, verified_at)
                values ('Office Added', 'added@kharis.org', 'member', true, null, null)`;
      const [out] = await sql`select * from public.tidy_old_records()`;
      assert.equal(out.half_signed_in, 0);
      const [still] = await sql`select id from public.people where email = 'added@kharis.org'`;
      assert.ok(still, 'THE OFFICE PUT THEM THERE');
    });

    await t.test('and one who left a trace stays, whatever the clock says', async () => {
      const [them] = await sql`
        insert into public.people (name, email, role, signs_in, signed_up_at, verified_at)
        values ('Left A Trace', 'trace@gmail.com', 'member', true,
                now() - interval '9 days', null)
        returning id`;
      await sql`insert into public.prayer_signups (person_id, name, on_date, starts_at, ends_at, how_many)
                values (${them.id}, 'Left A Trace', current_date + 1, '19:00', '20:00', 1)`;
      const [out] = await sql`select * from public.tidy_old_records()`;
      assert.equal(out.half_signed_in, 0);
      const [still] = await sql`select id from public.people where email = 'trace@gmail.com'`;
      assert.ok(still, 'a row that something else points at was deleted');
      await sql`delete from public.prayer_signups where person_id = ${them.id}`;
      await sql`delete from public.people where id = ${them.id}`;
    });

    await t.test('the sweep cannot be aimed at today', async () => {
      // It takes no arguments at all. There is no date to pass and no row to
      // name, which is the point: the API can ask for the sweep and cannot
      // ask for anything else.
      await assert.rejects(() => sql`select * from public.tidy_old_records(1)`,
        /does not exist/,
        'no argument, so nothing to get wrong');
    });

    await t.test('and the settings cannot be used to sweep away last week', async () => {
      await sql`update public.settings set value = '1'::jsonb where key = 'register_keep_days'`;
      const [out] = await sql`select * from public.tidy_old_records()`;
      assert.equal(out.kept_register, 30,
        'THIRTY DAYS IS THE FLOOR, WHATEVER THE SETTING SAYS');
      await sql`update public.settings set value = '400'::jsonb where key = 'register_keep_days'`;
    });
  } finally {
    await church.close();
  }
});
