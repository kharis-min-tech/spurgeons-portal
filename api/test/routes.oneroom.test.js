/* One room, one group. What Ruth found on 12 December.
 *
 * She ran a demonstration and wrote: "i did a demo example, i didnt book a
 * room nor was invited to a room, yet i scanned a barcode and it worked
 * saying attended, also i didnt see anything on admins section, i also made
 * more than 2 people book a room, and it worked unfortunately, they booked
 * the same room, also the room is still saying free or available despite
 * someone using that room."
 *
 * Four complaints, one cause. An ask that nobody has answered was invisible
 * and held nothing:
 *
 *   - two people could ask for the same room at the same hour, and neither
 *     was told about the other;
 *   - somebody could ask for an hour the office had already given away, and
 *     be told only that their ask had "gone to the office";
 *   - a walk-in could scan the square by the door and be handed a room
 *     somebody was waiting to hear about, which is how a person who had
 *     booked nothing came to be marked attended. Told what that rule was,
 *     Ruth settled it: "they need to book it before they can, even if its
 *     empty." So a scan no longer makes a booking at all — it opens one you
 *     already have, and an empty room is still the church's room;
 *   - and the room read as free throughout, because nothing on it counted.
 *
 * The office choosing between two asks still matters, so the second person is
 * not silently queued behind the first — they are told, in words, that
 * somebody is ahead of them and that the waiting list is how you join a
 * queue.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import api from '../src/index.js';
import { startSession } from '../src/auth.js';
import { isoDay } from '../src/shape.js';
import { buildChurch, caller, skipWithoutPostgres, dayShift, doorCode } from './fixture.js';

const DB = 'seats_oneroom_' + process.pid;

const pad = n => String(n).padStart(2, '0');
const timeWords = m => pad(Math.floor(m / 60)) + ':' + pad(m % 60);

test('a room holds one group at a time', { skip: skipWithoutPostgres }, async t => {
  const church = await buildChurch(DB);
  const { sql, people } = church;
  const c = caller(DB);
  const read = async (m, p, b, tk) => {
    const r = await c(api, m, p, b, tk);
    return { status: r.status, body: await r.json() };
  };

  const token = {};
  for (const k of ['admin', 'leader', 'other', 'member']) {
    token[k] = (await startSession(sql, people[k])).token;
  }
  const today = isoDay(new Date());
  const soon = dayShift(today, 4);

  try {
    await t.test('two people cannot ask for the same room at the same hour', async () => {
      const first = await read('POST', '/bookings',
        { room: 'r2', on: soon, from: 1140, to: 1260, dept: 'Youth' }, token.leader);
      assert.equal(first.status, 201);
      assert.equal(first.body.booking.status, 'pending');

      const second = await read('POST', '/bookings',
        { room: 'r2', on: soon, from: 1200, to: 1320, dept: 'Choir' }, token.other);
      assert.equal(second.status, 409, 'the second ask has to be refused');
      assert.match(second.body.message, /already asked/,
        'and it has to say somebody is ahead of them');
      assert.match(second.body.message, /waiting list/i,
        'and where to go instead');
    });

    await t.test('and the refusal does not name who it was', async () => {
      const first = await read('POST', '/bookings',
        { room: 'r4', on: soon, from: 600, to: 720, dept: 'Prayer' }, token.leader);
      assert.equal(first.status, 201);
      const second = await read('POST', '/bookings',
        { room: 'r4', on: soon, from: 660, to: 780, dept: 'Drama' }, token.member);
      assert.equal(second.status, 409);
      assert.doesNotMatch(second.body.message, /Joy|Mensah/,
        'who asked for a room is between them and the office');
    });

    await t.test('a different hour in the same room is still free to ask for', async () => {
      const { status } = await read('POST', '/bookings',
        { room: 'r2', on: soon, from: 1320, to: 1380, dept: 'Choir' }, token.other);
      assert.equal(status, 201, 'the rule is about the hour, not the room');
    });

    await t.test('nobody may ask for an hour the office has already given away', async () => {
      const given = await read('POST', '/bookings',
        { room: 'hb', on: soon, from: 900, to: 1020, dept: 'Hospitality' }, token.admin);
      assert.equal(given.body.booking.status, 'booked');

      const late = await read('POST', '/bookings',
        { room: 'hb', on: soon, from: 960, to: 1080, dept: 'Youth' }, token.leader);
      assert.equal(late.status, 409, 'a booked room is booked');
      assert.match(late.body.message, /already booked/,
        'and says so plainly, rather than "gone to the office"');
    });

    await t.test('the office is told when it is about to double-book', async () => {
      const { status, body } = await read('POST', '/bookings',
        { room: 'hb', on: soon, from: 1000, to: 1100, dept: 'Drama' }, token.admin);
      assert.equal(status, 409);
      assert.match(body.message, /already booked/);
    });

    await t.test('two asks already in the book cannot both be approved', async () => {
      /* Rows like these exist. Ruth's demonstration made several of them on
         11 December, while an ask still held nothing, and they are in the
         church's own database now. The API will not make another pair, but the
         database's exclusion constraint is what actually stops the office
         handing the same room out twice, and it has to keep doing it. */
      const ask = async person => {
        const [r] = await sql`
          insert into public.bookings (room_id, on_date, starts_at, ends_at, booked_by, status)
          values ((select id from public.rooms where slug = 'r5'), ${soon}::date,
                  '14:00', '16:00', ${person}, 'pending')
          returning id`;
        return r.id;
      };
      const first = await ask(people.leader);
      const second = await ask(people.other);

      const yes = await read('POST', `/bookings/${first}/approve`, {}, token.admin);
      assert.equal(yes.status, 200);

      const no = await read('POST', `/bookings/${second}/approve`, {}, token.admin);
      assert.equal(no.status, 409, 'the room cannot be given away twice');
      assert.match(no.body.message, /already taken for part of that time/,
        'and the constraint has a plain sentence, not a Postgres error');
    });

    await t.test('a walk-in cannot take a room somebody is waiting to hear about', async () => {
      /* Ruth's scan. An ask covering right now, unanswered, and a person who
         is not on it pointing a camera at the door. */
      const now = new Date();
      const nowMin = now.getHours() * 60 + now.getMinutes();
      const from = Math.max(8 * 60, nowMin - 30);
      const to = Math.min(22 * 60, nowMin + 90);
      if (to - from < 30) return;                 // too near closing to test

      const asked = await read('POST', '/bookings',
        { room: 'r5', on: today, from, to, dept: 'Prayer' }, token.leader);
      assert.equal(asked.status, 201);
      assert.equal(asked.body.booking.status, 'pending');

      const walkIn = await read('POST', '/rooms/r5/open',
        { code: await doorCode('r5') }, token.member);
      assert.equal(walkIn.status, 409,
        'a room with an unanswered ask on it is not a free room');
      assert.match(walkIn.body.message, /has not answered|waiting/i);

      const [{ count }] = await sql`
        select count(*)::int as count from public.bookings
         where booked_by = ${people.member} and on_date = ${today}::date`;
      assert.equal(count, 0, 'and nothing was created in their name');
    });

    /* There are four ways a booking gets made: asking for one, changing one,
       the office saying yes to a request, and planning a term. A rule kept by
       two of the four is not a rule. */

    await t.test('a term of Tuesdays is not laid over an unanswered ask', async () => {
      const tue = dayShift(today, ((9 - new Date(today + 'T00:00:00').getDay()) % 7) || 7);
      const ask = await read('POST', '/bookings',
        { room: 'r4', on: tue, from: 1080, to: 1200, dept: 'Youth' }, token.leader);
      assert.equal(ask.status, 201);
      assert.equal(ask.body.booking.status, 'pending');

      const term = await read('POST', '/recurring',
        { room: 'r4', startDate: tue, from: 1140, to: 1260, weeks: 4, dept: 'Music' },
        token.admin);
      assert.equal(term.status, 409, 'the first week is already asked for');
      assert.match(term.body.message, /asked for/,
        'and it does not call an ask a booking');
      assert.equal(term.body.clashes[0].dept, '',
        'nor say what somebody else asked for it for');

      const [{ n }] = await sql`
        select count(*)::int as n from public.bookings where series_id is not null`;
      assert.equal(n, 0, 'and nothing was booked');
    });

    await t.test('the office cannot say yes to a request on top of an ask', async () => {
      const far = dayShift(today, 11);
      const ask = await read('POST', '/bookings',
        { room: 'hb', on: far, from: 600, to: 720, dept: 'Prayer' }, token.leader);
      assert.equal(ask.status, 201);

      const asked = await read('POST', '/requests',
        { room: 'hb', on: far, from: 660, to: 780, dept: "Men's breakfast",
          detail: 'Fifteen of us, once a month.' }, token.member);
      assert.equal(asked.status, 201, 'asking in words is still allowed');

      const yes = await read('PATCH', `/requests/${asked.body.request.id}`,
        { status: 'approved', room: 'hb', note: 'Yes, that is fine.' }, token.admin);
      assert.equal(yes.status, 409);
      assert.match(yes.body.message, /already asked/);

      const [{ n }] = await sql`
        select count(*)::int as n from public.bookings
         where room_id = (select id from public.rooms where slug = 'hb')
           and on_date = ${far}::date and status = 'booked'`;
      assert.equal(n, 0, 'and no booking was made from it');
    });


    await t.test('an empty room still has to be booked before the door opens it', async () => {
      const code = await doorCode('r2');
      const scan = await read('POST', '/rooms/r2/open', { code }, token.member);
      assert.equal(scan.status, 409, 'nothing of hers is booked in there');
      assert.match(scan.body.message, /has to be booked/);
      assert.match(scan.body.message, /even an empty one/);

      const [{ n }] = await sql`
        select count(*)::int as n from public.bookings where booked_by = ${people.member}`;
      assert.equal(n, 0, 'A SCAN MUST NOT MAKE A BOOKING');
    });

    await t.test('but her own booking opens on the same scan', async () => {
      const now = new Date();
      const nowMin = now.getHours() * 60 + now.getMinutes();
      const from = Math.max(0, nowMin - 10);
      const to = Math.min(23 * 60 + 59, nowMin + 60);
      if (to - from < 20) return;                      // too near midnight to test

      const [made] = await sql`
        insert into public.bookings
          (room_id, on_date, starts_at, ends_at, booked_by, status, approved_by, approved_at)
        values ((select id from public.rooms where slug = 'r2'), ${today}::date,
                ${timeWords(from)}, ${timeWords(to)}, ${people.member}, 'booked',
                ${people.admin}, now())
        returning id`;

      const scan = await read('POST', '/rooms/r2/open',
        { code: await doorCode('r2') }, token.member);
      assert.equal(scan.status, 200, 'this is what a scan is for');
      assert.equal(scan.body.booking.id, made.id);

      const [row] = await sql`select status, checked_in_by from public.bookings where id = ${made.id}`;
      assert.equal(row.status, 'in-use');
      assert.equal(row.checked_in_by, people.member, 'and it records who walked in');
    });

  } finally {
    await church.close();
  }
});
