/* Asking for a room, and the office answering.
 *
 * A request is the conversation; the booking it produces is the record. These
 * check that the conversation is kept honestly — including that saying no
 * without a word of explanation is not allowed.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import api from '../src/index.js';
import { startSession } from '../src/auth.js';
import { isoDay } from '../src/shape.js';
import { buildChurch, caller, skipWithoutPostgres, dayShift } from './fixture.js';

const DB = 'seats_req_' + process.pid;

test('asking for a room', { skip: skipWithoutPostgres }, async t => {
  const church = await buildChurch(DB);
  const { sql, people } = church;
  const c = caller(DB);
  const read = async (m, p, b, tk) => { const r = await c(api, m, p, b, tk); return { status: r.status, body: await r.json() }; };

  const token = {};
  for (const k of ['owner', 'admin', 'leader', 'member']) token[k] = (await startSession(sql, people[k])).token;

  const today = isoDay(new Date());
  const sat = dayShift(today, 5);

  try {
    let asked;
    await t.test('a member asks, in their own words', async () => {
      const { status, body } = await read('POST', '/requests', {
        room: 'hb', on: sat, from: 600, to: 720, dept: "Men's breakfast",
        detail: 'About fifteen of us, once a month. We bring our own food and clear up after.',
      }, token.member);
      assert.equal(status, 201);
      assert.equal(body.request.status, 'processing');
      assert.match(body.request.detail, /clear up after/);
      asked = body.request.id;
    });

    await t.test('they may type a room the portal does not know', async () => {
      const { status, body } = await read('POST', '/requests', {
        typedRoom: 'the room behind the stage', on: sat, from: 900, to: 1000,
        dept: 'Drama', detail: 'For the nativity run-through.',
      }, token.member);
      assert.equal(status, 201, 'the office works out what they meant; the portal does not refuse them');
      assert.equal(body.request.typedRoom, 'the room behind the stage');
      assert.equal(body.request.room, null);
    });

    await t.test('a request with no room at all is refused', async () => {
      const { status } = await read('POST', '/requests',
        { on: sat, from: 600, to: 700, dept: 'Prayer' }, token.member);
      assert.equal(status, 400);
    });

    await t.test('only the office answers', async () => {
      const { status } = await read('PATCH', `/requests/${asked}`,
        { status: 'approved', room: 'hb' }, token.leader);
      assert.equal(status, 403);
    });

    await t.test('saying no without saying why is refused', async () => {
      const { status, body } = await read('PATCH', `/requests/${asked}`,
        { status: 'declined' }, token.admin);
      assert.equal(status, 400);
      assert.match(body.message, /Say why, so they know where they stand/);
    });

    await t.test('the waiting list is an answer, and needs a reason too', async () => {
      const { body } = await read('POST', '/requests',
        { room: 'main', on: sat, from: 840, to: 960, dept: 'Baby shower',
          detail: 'For my daughter, about forty people.' }, token.member);
      const id = body.request.id;

      const bare = await read('PATCH', `/requests/${id}`, { status: 'waiting' }, token.admin);
      assert.equal(bare.status, 400);

      const kind = await read('PATCH', `/requests/${id}`, { status: 'waiting',
        note: 'Main Hall is held for the service until the trustees decide. I will come back to you Monday.',
      }, token.admin);
      assert.equal(kind.status, 200);
      assert.equal(kind.body.request.status, 'waiting');
      assert.match(kind.body.request.note, /trustees/);

      const [row] = await sql`select ruled_by, ruled_at from public.requests where id = ${id}`;
      assert.equal(row.ruled_by, people.admin, 'somebody put them on the list');
      assert.ok(row.ruled_at, 'and did it at a time — the schema insists on both');

      // But the waiting list is not a final answer, so it is never swept away
      // under somebody while they are still waiting to hear.
      await sql`update public.requests set ruled_at = now() - interval '60 days' where id = ${id}`;
      await read('POST', '/requests/prune', {}, token.admin);
      const [still] = await sql`select id from public.requests where id = ${id}`;
      assert.ok(still, 'SOMEBODY STILL WAITING MUST NOT BE TIDIED AWAY');
    });

    await t.test('saying yes makes a real booking, and links the two', async () => {
      const { status, body } = await read('PATCH', `/requests/${asked}`, {
        status: 'approved', room: 'hb',
        note: 'Yes, Hall B is yours. The key is on the hook in the office.',
      }, token.admin);
      assert.equal(status, 200);
      assert.ok(body.bookingId, 'an approval has to produce a booking');

      const [b] = await sql`select * from public.bookings where id = ${body.bookingId}`;
      assert.equal(b.status, 'booked');
      assert.equal(b.booked_by, people.member, 'the booking belongs to whoever asked, not the admin');
      assert.equal(b.approved_by, people.admin);

      const [q] = await sql`select booking_id, status from public.requests where id = ${asked}`;
      assert.equal(Number(q.booking_id), Number(body.bookingId));
      assert.equal(q.status, 'approved');

      const events = await sql`select action from public.booking_events
                                where booking_id = ${body.bookingId} order by at, id`;
      assert.deepEqual(events.map(e => e.action), ['created', 'approved']);
    });

    await t.test('a request already answered cannot be answered again', async () => {
      const { status } = await read('PATCH', `/requests/${asked}`,
        { status: 'declined', note: 'Changed my mind.' }, token.admin);
      assert.equal(status, 409);
    });

    await t.test('saying yes without saying which room is refused', async () => {
      const { body } = await read('POST', '/requests',
        { typedRoom: 'somewhere quiet', on: sat, from: 1200, to: 1260, dept: 'Prayer' }, token.member);
      const { status, body: out } = await read('PATCH', `/requests/${body.request.id}`,
        { status: 'approved' }, token.admin);
      assert.equal(status, 400);
      assert.match(out.message, /which room they are getting/);
    });

    await t.test('the person who asked can withdraw, and nobody else can', async () => {
      const { body } = await read('POST', '/requests',
        { room: 'r5', on: sat, from: 1300, to: 1380, dept: 'Prayer' }, token.member);
      const id = body.request.id;

      const nosy = await read('POST', `/requests/${id}/withdraw`, {}, token.leader);
      assert.equal(nosy.status, 403);

      const mine = await read('POST', `/requests/${id}/withdraw`,
        { reason: 'We found somewhere else.' }, token.member);
      assert.equal(mine.status, 200);

      const events = await sql`select action, note from public.booking_events
                                where request_id = ${id} order by at, id`;
      assert.ok(events.some(e => e.action === 'cancelled'));
    });

    await t.test('a member sees their own asks and nobody else’s', async () => {
      const mine = await (await c(api, 'GET', '/state', null, token.member)).json();
      assert.ok(mine.requests.length >= 3);

      const leaders = await (await c(api, 'GET', '/state', null, token.leader)).json();
      assert.equal(leaders.requests.length, 0, 'a leader is not shown other people’s asks');

      const office = await (await c(api, 'GET', '/state', null, token.owner)).json();
      assert.ok(office.requests.length >= 3, 'the office sees them all');
    });

    await t.test('an answered request is kept a fortnight, then the office tidies it', async () => {
      const before = (await sql`select count(*)::int as n from public.requests`)[0].n;

      const early = await read('POST', '/requests/prune', {}, token.admin);
      assert.equal(early.body.removed, 0, 'nothing answered recently should go');

      await sql`update public.requests set ruled_at = now() - interval '20 days'
                 where status in ('approved', 'declined')`;
      const later = await read('POST', '/requests/prune', {}, token.admin);
      assert.ok(later.body.removed > 0, 'an old answered request should go');
      assert.equal(later.body.keptForDays, 14);

      const left = (await sql`select count(*)::int as n from public.requests`)[0].n;
      assert.ok(left < before);

      const still = await sql`select count(*)::int as n from public.bookings where status = 'booked'`;
      assert.ok(still[0].n > 0, 'THE BOOKINGS IT MADE MUST STILL BE THERE');
    });

    await t.test('only the office can tidy', async () => {
      assert.equal((await read('POST', '/requests/prune', {}, token.member)).status, 403);
    });

  } finally {
    await church.close();
  }
});
