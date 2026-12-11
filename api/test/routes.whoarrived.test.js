/* Whoever gets there first opens the room.
 *
 * Ruth, 11 December: "people who arrive first before the one who booked it,
 * and their invited, should be able to check in for them. A notification will
 * come up saying 'are you the one that booked it or someone else' — only when
 * the system is unsure or when it knows its not the same person."
 *
 * Two halves. A guest could always check in here; what was missing was the
 * record — the room said it was in use and nothing said who had walked in.
 * And the question has to be a real one: refused until it is answered, so it
 * cannot be skipped by anybody calling this endpoint directly, and never
 * asked of the booker scanning their own booking.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import api from '../src/index.js';
import { startSession } from '../src/auth.js';
import { isoDay, minutesNow } from '../src/shape.js';
import { buildChurch, caller, skipWithoutPostgres, doorCode } from './fixture.js';

const DB = 'seats_arrive_' + process.pid;

test('who is at the door', { skip: skipWithoutPostgres }, async t => {
  const church = await buildChurch(DB);
  const { sql, people, rooms } = church;
  const c = caller(DB);
  const read = async (m, p, b, tk) => {
    const r = await c(api, m, p, b, tk);
    return { status: r.status, body: await r.json() };
  };

  const token = {};
  for (const k of ['owner', 'admin', 'leader', 'member', 'other']) {
    token[k] = (await startSession(sql, people[k])).token;
  }

  const today = isoDay(new Date());
  const now = minutesNow();
  // a booking running right now, so the door is open
  const from = Math.max(0, now - 10), to = Math.min(24 * 60 - 1, now + 50);

  /* Joy books Room 2 and invites Esther. Esther gets there first. */
  const made = await read('POST', '/bookings',
    { room: 'r2', on: today, from, to, dept: 'Youth' }, token.leader);
  const id = made.body.booking.id;
  await sql`update public.bookings set status = 'booked', approved_by = ${people.admin},
                                       approved_at = now() where id = ${id}`;
  await sql`insert into public.booking_guests (booking_id, person_id)
            values (${id}, ${people.member})`;

  try {
    await t.test('the screens are told who else is named on it', async () => {
      const { body } = await read('GET', '/state', null, token.leader);
      const b = body.bookings.find(x => x.id === id);
      assert.deepEqual(b.guests, ['Esther Nwosu'],
        'without this an invited person is refused by their own screen');
      assert.equal(b.mine, true);
    });

    await t.test('and an invited person is told it is theirs to open', async () => {
      const { body } = await read('GET', '/state', null, token.member);
      const b = body.bookings.find(x => x.id === id);
      assert.equal(b.mine, true, 'which is what the check-in button goes by');
      assert.equal(b.by, 'Joy Mensah', 'so she can be told whose booking it is');
    });

    await t.test('somebody not on it is told none of that', async () => {
      const { body } = await read('GET', '/state', null, token.other);
      const b = body.bookings.find(x => x.id === id);
      assert.equal(b.mine, false);
      assert.deepEqual(b.guests, [], 'who is coming is not everybody’s business');
      assert.equal(b.by, null);
    });

    await t.test('the guest arriving first is asked which she is', async () => {
      const { status, body } = await read('POST', `/bookings/${id}/check-in`,
        { code: await doorCode('r2') }, token.member);
      assert.equal(status, 409);
      assert.equal(body.ask, 'who-arrived');
      assert.equal(body.bookedBy, 'Joy Mensah', 'so the question can name them');
      assert.match(body.message, /booked this, or are you here for somebody else/);

      const [row] = await sql`select status, checked_in_at from public.bookings where id = ${id}`;
      assert.equal(row.checked_in_at, null, 'and nothing happened until she answers');
      assert.equal(row.status, 'booked');
    });

    await t.test('an answer that is neither is no answer', async () => {
      const { status } = await read('POST', `/bookings/${id}/check-in`,
        { code: await doorCode('r2'), arrivedAs: 'yes' }, token.member);
      assert.equal(status, 409, 'the question has two answers, not any string');
    });

    await t.test('she answers, and the room opens', async () => {
      const { status, body } = await read('POST', `/bookings/${id}/check-in`,
        { code: await doorCode('r2'), arrivedAs: 'somebody-else' }, token.member);
      assert.equal(status, 200);
      assert.equal(body.booking.status, 'in-use');
    });

    await t.test('and the record says who actually walked in', async () => {
      const [row] = await sql`
        select m.name as who, b.checked_in_how from public.bookings b
          join public.people m on m.id = b.checked_in_by where b.id = ${id}`;
      assert.equal(row.who, 'Esther Nwosu',
        'it used to be filled in only when an admin waved somebody through');
      assert.equal(row.checked_in_how, 'code');

      const [note] = await sql`
        select note from public.booking_events
         where booking_id = ${id} and action = 'checked-in' order by id desc limit 1`;
      assert.match(note.note, /opened the room for Joy Mensah/,
        '“the room was in use” is not the same as “Esther opened it for Joy”');
    });

    await t.test('the booker is never asked about her own booking', async () => {
      const second = await read('POST', '/bookings',
        { room: 'r4', on: today, from, to, dept: 'Youth' }, token.leader);
      const two = second.body.booking.id;
      await sql`update public.bookings set status = 'booked' where id = ${two}`;

      const { status, body } = await read('POST', `/bookings/${two}/check-in`,
        { code: await doorCode('r4') }, token.leader);
      assert.equal(status, 200, 'there is nothing to ask her');
      assert.equal(body.booking.status, 'in-use');

      const [note] = await sql`
        select note from public.booking_events
         where booking_id = ${two} and action = 'checked-in' order by id desc limit 1`;
      assert.equal(note.note, null, 'and nothing to say about it either');
    });

    await t.test('somebody arriving who says the booking is theirs is believed, and written down',
      async () => {
        const third = await read('POST', '/bookings',
          { room: 'hb', on: today, from, to, dept: 'Youth', holder: 'Esther Nwosu' },
          token.admin);
        const three = third.body.booking.id;
        await sql`insert into public.booking_guests (booking_id, person_id)
                  values (${three}, ${people.member})`;

        const { status } = await read('POST', `/bookings/${three}/check-in`,
          { code: await doorCode('hb'), arrivedAs: 'the-booker' }, token.member);
        assert.equal(status, 200, 'the office books in its own name for somebody else');

        const [note] = await sql`
          select note from public.booking_events
           where booking_id = ${three} and action = 'checked-in' order by id desc limit 1`;
        assert.match(note.note, /the one the booking is for/);
      });

    await t.test('somebody not on the booking at all is still refused', async () => {
      const fourth = await read('POST', '/bookings',
        { room: 'r5', on: today, from, to, dept: 'Youth' }, token.leader);
      const four = fourth.body.booking.id;
      await sql`update public.bookings set status = 'booked' where id = ${four}`;

      const { status, body } = await read('POST', `/bookings/${four}/check-in`,
        { code: await doorCode('r5'), arrivedAs: 'somebody-else' }, token.other);
      assert.equal(status, 403, 'answering the question is not a way in');
      assert.match(body.message, /not yours to check in/);
    });

    await t.test('and the office waving somebody through is asked nothing', async () => {
      const fifth = await read('POST', '/bookings',
        { room: 'main', on: today, from, to, dept: 'Youth' }, token.leader);
      const five = fifth.body.booking.id;
      await sql`update public.bookings set status = 'booked' where id = ${five}`;

      const { status } = await read('POST', `/bookings/${five}/check-in`,
        { byHand: true, note: 'The code would not scan.' }, token.admin);
      assert.equal(status, 200);

      const [row] = await sql`
        select m.name as who, b.checked_in_how from public.bookings b
          join public.people m on m.id = b.checked_in_by where b.id = ${five}`;
      assert.equal(row.who, 'Samuel Boateng');
      assert.equal(row.checked_in_how, 'by-hand', 'a different thing from a scan, as before');
    });
  } finally {
    await church.close();
  }
});
