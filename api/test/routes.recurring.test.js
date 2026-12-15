/* A term booked in one go.
 *
 * The thing worth proving: the weeks are real bookings, so week nine clashing
 * with a wedding is caught by exactly the rule that catches any other clash,
 * and nothing is created quietly behind somebody's back.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import api from '../src/index.js';
import { startSession } from '../src/auth.js';
import { isoDay } from '../src/shape.js';
import { buildChurch, caller, skipWithoutPostgres, dayShift } from './fixture.js';

const DB = 'seats_term_' + process.pid;

test('booking a term', { skip: skipWithoutPostgres }, async t => {
  const church = await buildChurch(DB);
  const { sql, people } = church;
  const c = caller(DB);
  const read = async (m, p, b, tk) => { const r = await c(api, m, p, b, tk); return { status: r.status, body: await r.json() }; };

  const token = {};
  for (const k of ['owner', 'admin', 'leader', 'member']) token[k] = (await startSession(sql, people[k])).token;

  // The next Wednesday, so the weekday maths is real rather than assumed.
  const today = isoDay(new Date());
  let wed = today;
  while (new Date(wed + 'T12:00:00Z').getUTCDay() !== 3) wed = dayShift(wed, 1);

  try {
    await t.test('a preview says what would happen before anything does', async () => {
      // four, because a leader is not the office — see the cap below
      const { status, body } = await read('POST', '/recurring/preview',
        { room: 'r5', startDate: wed, from: 1080, to: 1200, weeks: 4, dept: 'Youth' }, token.leader);
      assert.equal(status, 200);
      assert.equal(body.weeks.length, 4);
      assert.equal(body.weeks[0].on, wed);
      assert.equal(body.weeks[3].on, dayShift(wed, 21), 'four weeks is three jumps of seven days');
      assert.deepEqual(body.clashes, []);

      const [{ n }] = await sql`select count(*)::int as n from public.bookings`;
      assert.equal(n, 0, 'A PREVIEW MUST NOT BOOK ANYTHING');
    });

    await t.test('FOUR WEEKS IS THE MOST ANYBODY MAY PLAN, OFFICE INCLUDED', async () => {
      /* Ruth, 15 December: "can the limit for check in bookings be up to 4
         weeks so people dont take advantage." A plan is the one way to hold
         a room for a long time in a single press. */
      const tooLong = await read('POST', '/recurring',
        { room: 'r4', startDate: wed, from: 600, to: 660, weeks: 5, dept: 'Youth' }, token.leader);
      assert.equal(tooLong.status, 400);
      assert.match(tooLong.body.message, /Between 1 and 4/);
      assert.match(tooLong.body.message, /Book the next four when these are done/);

      const fine = await read('POST', '/recurring',
        { room: 'r4', startDate: wed, from: 600, to: 660, weeks: 4, dept: 'Youth' }, token.leader);
      assert.equal(fine.status, 201, 'four is allowed');

      /* The office too. I had let it past the cap on my own reckoning;
         Ruth, seeing eleven weeks in the dropdown: "i said max one can book
         is 4 weeks." */
      const office = await read('POST', '/recurring',
        { room: 'hb', startDate: wed, from: 1300, to: 1360, weeks: 12, dept: 'Choir' }, token.admin);
      assert.equal(office.status, 400, 'FOUR IS FOUR, FOR THE OFFICE AS WELL');
      assert.match(office.body.message, /Between 1 and 4/);
    });

    await t.test('a preview is held to the same cap', async () => {
      const { status, body } = await read('POST', '/recurring/preview',
        { room: 'r5', startDate: wed, from: 1080, to: 1200, weeks: 9, dept: 'Youth' }, token.member);
      assert.equal(status, 400, 'or it would promise what the booking refuses');
      assert.match(body.message, /Between 1 and 4/);
    });

    await t.test('a term becomes real bookings, one a week', async () => {
      const { status, body } = await read('POST', '/recurring',
        { room: 'r5', startDate: wed, from: 1080, to: 1200, weeks: 4, dept: 'Youth' }, token.admin);
      assert.equal(status, 201);
      assert.equal(body.booked, 4);

      const rows = await sql`select on_date, series_week, status from public.bookings
                              where series_id = ${body.seriesId} order by series_week`;
      assert.equal(rows.length, 4);
      assert.equal(rows[0].status, 'booked', 'the office books it outright');
      assert.deepEqual(rows.map(r => r.series_week), [1, 2, 3, 4],
        'each week knows which week it is');
    });

    await t.test('a leader’s term waits for the office, every week of it', async () => {
      const { body } = await read('POST', '/recurring',
        { room: 'hb', startDate: wed, from: 600, to: 720, weeks: 3, dept: 'Youth' }, token.leader);
      assert.equal(body.waiting, true);
      const rows = await sql`select status from public.bookings where series_id = ${body.seriesId}`;
      assert.ok(rows.every(r => r.status === 'pending'));
    });

    await t.test('a member may plan a term too, and it waits like anybody else\u2019s', async () => {
      const { status, body } = await read('POST', '/recurring',
        { room: 'r5', startDate: wed, from: 540, to: 600, weeks: 2, dept: 'Prayer' }, token.member);
      assert.equal(status, 201);
      assert.equal(body.waiting, true);
    });

    await t.test('a clash stops the whole term, and says which week', async () => {
      const before = (await sql`select count(*)::int as n from public.recurring_bookings`)[0].n;
      // A wedding in Room 2 on the third Wednesday.
      const third = dayShift(wed, 14);
      await read('POST', '/bookings',
        { room: 'r2', on: third, from: 1100, to: 1300, dept: 'Hospitality' }, token.admin);

      const { status, body } = await read('POST', '/recurring',
        { room: 'r2', startDate: wed, from: 1140, to: 1260, weeks: 4, dept: 'Music' }, token.admin);
      assert.equal(status, 409);
      assert.equal(body.clashes.length, 1);
      assert.equal(body.clashes[0].on, third);
      assert.match(body.message, /already taken on/);

      const [{ n }] = await sql`select count(*)::int as n from public.recurring_bookings`;
      assert.equal(n, before, 'NOTHING MUST HAVE BEEN CREATED');
    });

    await t.test('asked again, it books the rest and writes down what it skipped', async () => {
      const third = dayShift(wed, 14);
      const { status, body } = await read('POST', '/recurring',
        { room: 'r2', startDate: wed, from: 1140, to: 1260, weeks: 4, dept: 'Music',
          skipClashes: true }, token.admin);
      assert.equal(status, 201);
      assert.equal(body.booked, 3);
      assert.deepEqual(body.skipped, [third]);

      const rows = await sql`select series_week from public.bookings
                              where series_id = ${body.seriesId} order by series_week`;
      assert.deepEqual(rows.map(r => r.series_week), [1, 2, 4],
        'week three is simply not there, and the others keep their numbers');

      const [ev] = await sql`select note, changes from public.booking_events
                              where action = 'series-created' order by at desc limit 1`;
      assert.match(ev.note, /skipping 1 already taken/);
      assert.equal(ev.changes.weeks.filter(w => w.skipped).length, 1,
        'the record says exactly which week was skipped');
    });

    await t.test('the first date has to be the weekday it claims', async () => {
      const thu = dayShift(wed, 1);
      const { status, body } = await read('POST', '/recurring',
        { room: 'r4', startDate: thu, weekday: 3, from: 600, to: 700, weeks: 2, dept: 'Music' }, token.admin);
      assert.equal(status, 400);
      assert.match(body.message, /not the weekday the plan is for/);
    });

    await t.test('a term nobody meant is refused', async () => {
      for (const weeks of [0, -3, 500, 1.5]) {
        const { status } = await read('POST', '/recurring',
          { room: 'r4', startDate: wed, from: 600, to: 700, weeks, dept: 'Music' }, token.admin);
        assert.equal(status, 400, `${weeks} weeks should be refused`);
      }
    });

    await t.test('calling off a term leaves the weeks that have happened', async () => {
      // A term that started a fortnight ago.
      let past = today;
      while (new Date(past + 'T12:00:00Z').getUTCDay() !== 1) past = dayShift(past, -1);
      past = dayShift(past, -14);

      const { body } = await read('POST', '/recurring',
        { room: 'r4', startDate: past, from: 540, to: 600, weeks: 4, dept: 'Music' }, token.admin);

      const out = await read('POST', `/recurring/${body.seriesId}/cancel`,
        { reason: 'The group has finished for the year.' }, token.admin);
      assert.equal(out.status, 200);

      const rows = await sql`select on_date, status from public.bookings
                              where series_id = ${body.seriesId} order by on_date`;
      const gone = rows.filter(r => r.status === 'cancelled');
      const kept = rows.filter(r => r.status !== 'cancelled');
      assert.ok(gone.length > 0 && kept.length > 0, 'some called off, some left alone');
      assert.ok(kept.every(r => r.on_date < today),
        'WHAT THE BUILDING ALREADY DID IS NOT REWRITTEN');
      assert.ok(gone.every(r => r.on_date >= today));
    });

    await t.test('somebody else’s term is not theirs to call off', async () => {
      const { body } = await read('POST', '/recurring',
        { room: 'hb', startDate: dayShift(wed, 70), from: 900, to: 1000, weeks: 2, dept: 'Youth' }, token.leader);
      const { status } = await read('POST', `/recurring/${body.seriesId}/cancel`, {}, token.member);
      assert.equal(status, 403);
    });

  } finally {
    await church.close();
  }
});
