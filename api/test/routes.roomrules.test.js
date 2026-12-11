/* A room has its own rules, and they are kept.
 *
 * Ruth, 11 December, looking at the Add a room form: "put a anyone section and
 * make it work !! dont just write it."
 *
 * She was right, and it was worse than she knew. The form had asked 'Who may
 * book' since the beginning, the screen sent the answer, and the API threw it
 * away — every room was bookable by anybody who could sign in, whatever the
 * box said. The office believed the hall was theirs alone and it never was.
 *
 * So what is worth testing is that the answer is now kept, on every way into a
 * room: booking one, asking for one, moving into one, and planning a term of
 * one. A rule enforced on three of the four is not a rule.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import api from '../src/index.js';
import { startSession } from '../src/auth.js';
import { isoDay } from '../src/shape.js';
import { buildChurch, caller, skipWithoutPostgres, dayShift } from './fixture.js';

const DB = 'seats_rules_' + process.pid;

test('a room the office keeps for itself', { skip: skipWithoutPostgres }, async t => {
  const church = await buildChurch(DB);
  const { sql, people, rooms } = church;
  const c = caller(DB);
  const read = async (m, p, b, tk) => {
    const r = await c(api, m, p, b, tk);
    return { status: r.status, body: await r.json() };
  };

  const token = {};
  for (const k of ['admin', 'leader', 'member']) {
    token[k] = (await startSession(sql, people[k])).token;
  }
  const today = isoDay(new Date());
  const soon = dayShift(today, 3);

  try {
    await t.test('every room starts open to anybody', async () => {
      const { body } = await read('GET', '/state', null, token.leader);
      assert.ok(body.rooms.every(r => r.bookableBy === 'anyone'),
        'a migration must not quietly lock doors that were open yesterday');
    });

    await t.test('and a leader can book one', async () => {
      const { status } = await read('POST', '/bookings',
        { room: 'main', on: soon, from: 600, to: 660, dept: 'Youth' }, token.leader);
      assert.equal(status, 201);
    });

    // the office decides the Main Hall is its own
    await t.test('the office can keep a room for itself', async () => {
      const { status, body } = await read('PATCH', '/rooms/main',
        { may: 'admins', usedFor: 'Sunday services. Weddings and funerals.' }, token.admin);
      assert.equal(status, 200);
      const { body: state } = await read('GET', '/state', null, token.admin);
      const hall = state.rooms.find(r => r.id === 'main');
      assert.equal(hall.bookableBy, 'admins');
      assert.equal(hall.usedFor, 'Sunday services. Weddings and funerals.');
    });

    await t.test('now a leader cannot book it', async () => {
      const { status, body } = await read('POST', '/bookings',
        { room: 'main', on: soon, from: 900, to: 960, dept: 'Youth' }, token.leader);
      assert.equal(status, 403, 'the box said admins only, so it has to mean it');
      assert.match(body.message, /the church office books itself/i);
      assert.match(body.message, /Ring or email the office/,
        'told what to do instead, not just no');
    });

    await t.test('nor a member ask for it', async () => {
      const { status, body } = await read('POST', '/requests',
        { room: 'main', on: soon, from: 900, to: 960, dept: 'Youth',
          detail: 'Youth social.' }, token.member);
      assert.equal(status, 403,
        'better told now than declined on Thursday, when they have told everybody');
      assert.match(body.message, /church office books itself/i);
    });

    await t.test('nor plan a whole term of it', async () => {
      // the weekday has to match the first date, or the plan is refused for
      // that instead and the room never gets looked at
      const day = new Date(soon + 'T12:00:00Z');
      const weekday = ((day.getUTCDay() + 6) % 7) + 1;      // 1 = Monday
      const { status, body } = await read('POST', '/recurring',
        { room: 'main', weekday, from: 1080, to: 1200, weeks: 6,
          startDate: soon, dept: 'Youth' }, token.leader);
      assert.equal(status, 403, 'a term at a time is where getting it wrong costs most');
      assert.match(body.message, /church office books itself/i);
    });

    await t.test('nor move a booking they already have into it', async () => {
      const made = await read('POST', '/bookings',
        { room: 'r2', on: soon, from: 1080, to: 1140, dept: 'Youth' }, token.leader);
      assert.equal(made.status, 201);
      const moved = await read('PATCH', `/bookings/${made.body.booking.id}`,
        { room: 'main' }, token.leader);
      assert.equal(moved.status, 403, 'the back way in is still the way in');
    });

    await t.test('the office itself still can', async () => {
      const { status } = await read('POST', '/bookings',
        { room: 'main', on: soon, from: 1200, to: 1260, dept: 'Administration' }, token.admin);
      assert.equal(status, 201);
    });

    await t.test('and every other room is untouched', async () => {
      const { status } = await read('POST', '/bookings',
        { room: 'r4', on: soon, from: 600, to: 660, dept: 'Youth' }, token.leader);
      assert.equal(status, 201);
    });

    await t.test('opening it again lets everybody back in', async () => {
      await read('PATCH', '/rooms/main', { may: 'anyone' }, token.admin);
      const { status } = await read('POST', '/bookings',
        { room: 'main', on: soon, from: 1320, to: 1380, dept: 'Youth' }, token.leader);
      assert.equal(status, 201);
    });

    await t.test('an answer that is neither is refused', async () => {
      const { status, body } = await read('PATCH', '/rooms/main',
        { may: 'certain departments' }, token.admin);
      assert.equal(status, 400);
      assert.match(body.message, /anyone may book it, or the office only/);
    });

    await t.test('and only the office may set it', async () => {
      const { status } = await read('PATCH', '/rooms/main', { may: 'admins' }, token.leader);
      assert.equal(status, 403);
    });

    /* Last, because it takes the columns away. Migration 0022 is run by hand
       in Supabase like every other, so between deploying this Worker and
       running it the columns are not there — and the rooms query is the one
       every screen in the Hub is built on. */
    await t.test('and before the migration the Hub still works', async () => {
      await sql`alter table public.rooms drop column bookable_by`;
      await sql`alter table public.rooms drop column used_for`;

      const { status, body } = await read('GET', '/state', null, token.leader);
      assert.equal(status, 200, 'one un-run migration must not take every screen down');
      assert.equal(body.rooms.length, 5, 'the building is still there');
      assert.ok(body.rooms.every(r => r.bookableBy === 'anyone'),
        'which is what every room was before 0022 anyway');

      const booked = await read('POST', '/bookings',
        { room: 'r5', on: dayShift(today, 8), from: 600, to: 660, dept: 'Youth' }, token.leader);
      assert.equal(booked.status, 201, 'and a room can still be booked');
    });
  } finally {
    await church.close();
  }
});
