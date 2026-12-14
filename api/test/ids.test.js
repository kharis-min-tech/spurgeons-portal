/* An id is a number by the time it leaves the API.
 *
 * Every id in this database is `bigint generated always as identity`, and the
 * driver hands a bigint back as a string — rightly, in general, because a
 * bigint can hold numbers JavaScript cannot. Ours never will.
 *
 * Left as strings they went out as "77", and every screen that compares an id
 * with === quietly stopped matching. Nothing threw and nothing was logged.
 * Pressing a booking in the Register did nothing; so did approving a room.
 * The portal's own checks could not see it, because the sample building they
 * run against is written in JavaScript with real numbers in it.
 *
 * Ruth said three times that pressing a booking did nothing, and three times
 * I looked at the screens. This is the check that would have found it on the
 * first telling.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import api from '../src/index.js';
import { startSession } from '../src/auth.js';
import { isoDay } from '../src/shape.js';
import { buildChurch, caller, skipWithoutPostgres, dayShift } from './fixture.js';

const DB = 'seats_ids_' + process.pid;

test('every id the API sends is a number', { skip: skipWithoutPostgres }, async t => {
  const church = await buildChurch(DB);
  const { sql, people } = church;
  const c = caller(DB);
  const read = async (m, p, b, tk) => {
    const r = await c(api, m, p, b, tk);
    return { status: r.status, body: await r.json() };
  };

  const token = {};
  for (const k of ['admin', 'leader']) token[k] = (await startSession(sql, people[k])).token;
  const today = isoDay(new Date());
  const soon = dayShift(today, 3);

  try {
    await t.test('a row straight out of the database', async () => {
      const [row] = await sql`select id from public.rooms limit 1`;
      assert.equal(typeof row.id, 'number',
        'the driver gives a bigint back as a string unless it is told otherwise');
    });

    let made;
    await t.test('the booking that comes back from making one', async () => {
      const { status, body } = await read('POST', '/bookings',
        { room: 'r2', on: soon, from: 1140, to: 1260, dept: 'Youth' }, token.leader);
      assert.equal(status, 201);
      assert.equal(typeof body.booking.id, 'number');
      made = body.booking.id;
    });

    await t.test('and the one every screen is built from', async () => {
      const { body } = await read('GET', '/state', null, token.admin);
      assert.ok(body.bookings.length, 'there is a booking to look at');
      for (const b of body.bookings) {
        assert.equal(typeof b.id, 'number', 'a booking id');
      }
      for (const p of body.people || []) assert.equal(typeof p.id, 'number', 'a person id');
      for (const q of body.requests || []) assert.equal(typeof q.id, 'number', 'a request id');
    });

    await t.test('so a screen can find the row it was given', async () => {
      const { body } = await read('GET', '/state', null, token.admin);
      const found = body.bookings.find(b => b.id === made);
      assert.ok(found, 'THE WHOLE POINT: === has to match, or no row ever opens');
    });

    await t.test('a number sent back in a path still finds it', async () => {
      const { status } = await read('POST', `/bookings/${made}/approve`, {}, token.admin);
      assert.equal(status, 200);
    });
  } finally {
    await church.close();
  }
});
