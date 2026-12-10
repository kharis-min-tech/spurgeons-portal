/* The links that work without an account.
 *
 * The prototype worked its tokens out in the browser from the booking's
 * number, with a hash function sitting in a public file — so anybody could
 * compute the link to anybody's booking without being given one, and no link
 * could ever be taken back. These check that is over.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import api from '../src/index.js';
import { startSession } from '../src/auth.js';
import { isoDay } from '../src/shape.js';
import { buildChurch, caller, skipWithoutPostgres, dayShift } from './fixture.js';

const DB = 'seats_share_' + process.pid;

test('sharing a calendar and an invitation', { skip: skipWithoutPostgres }, async t => {
  const church = await buildChurch(DB);
  const { sql, people } = church;
  const c = caller(DB);
  const read = async (m, p, b, tk) => { const r = await c(api, m, p, b, tk); return { status: r.status, body: await r.json() }; };

  const token = {};
  for (const k of ['owner', 'admin', 'leader', 'other', 'member']) {
    token[k] = (await startSession(sql, people[k])).token;
  }
  const today = isoDay(new Date());
  const soon = dayShift(today, 4);

  try {
    /* Something to look at: one of Joy's, one of somebody else's, and one
       the office has not answered. */
    const joys = (await read('POST', '/bookings',
      { room: 'r2', on: soon, from: 1140, to: 1260, dept: 'Youth' }, token.admin)).body.booking.id;
    await sql`update public.bookings set booked_by = ${people.leader} where id = ${joys}`;
    await read('POST', '/bookings',
      { room: 'hb', on: soon, from: 600, to: 720, dept: 'Drama' }, token.admin);
    await read('POST', '/bookings',
      { room: 'r5', on: soon, from: 900, to: 960, dept: 'Prayer' }, token.leader);

    let link;
    await t.test('a link is random, not worked out from anything', async () => {
      const a = await read('POST', '/share/calendar', {}, token.leader);
      assert.equal(a.status, 201);
      assert.match(a.body.token, /^[0-9a-f]{32}$/);
      assert.match(a.body.url, /#shared-[0-9a-f]{32}$/);
      link = a.body.token;

      const b = await read('POST', '/share/calendar', {}, token.other);
      assert.notEqual(b.body.token, link,
        'TWO PEOPLE MUST NOT GET THE SAME LINK');
    });

    await t.test('asking twice gives the same link back', async () => {
      const again = await read('POST', '/share/calendar', {}, token.leader);
      assert.equal(again.body.token, link,
        'a noticeboard should not stop working because somebody pressed the button again');
      assert.equal(again.body.existing, true);
    });

    await t.test('only the office may share the whole building', async () => {
      assert.equal((await read('POST', '/share/calendar', { building: true }, token.leader)).status, 403);
      assert.equal((await read('POST', '/share/calendar', { building: true }, token.admin)).status, 201);
    });

    await t.test('the link opens without an account', async () => {
      const res = await c(api, 'GET', '/shared/' + link);
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.kind, 'calendar');
      assert.ok(Array.isArray(body.days));
    });

    await t.test('and shows the room, the time and what it is for — nothing else', async () => {
      const body = await (await c(api, 'GET', '/shared/' + link)).json();
      assert.ok(body.days.length > 0);
      for (const d of body.days) {
        assert.ok(d.room && d.from != null, 'the useful part is there');
        assert.equal('by' in d, false, 'NEVER A NAME');
        assert.equal('checkInAt' in d, false, 'NEVER WHETHER ANYBODY TURNED UP');
        assert.equal('status' in d, false);
      }
      const whole = JSON.stringify(body);
      assert.ok(!/Joy Mensah|Mary Thompson|Samuel/.test(whole),
        'no name anywhere in the answer, so there is nothing to forget to strip');
    });

    await t.test('a person’s link shows their meetings and nobody else’s', async () => {
      const body = await (await c(api, 'GET', '/shared/' + link)).json();
      assert.equal(body.shows, 'one person’s meetings');
      assert.equal(body.days.length, 1, 'Joy has one approved booking');
      assert.equal(body.days[0].room, 'Room 2');
    });

    await t.test('and nothing the office has not answered', async () => {
      const body = await (await c(api, 'GET', '/shared/' + link)).json();
      assert.ok(!body.days.some(d => d.room === 'Room 5'),
        'an unapproved ask on a noticeboard tells the building something untrue');
    });

    await t.test('a token nobody issued opens nothing', async () => {
      assert.equal((await c(api, 'GET', '/shared/' + 'b'.repeat(32))).status, 404);
    });

    await t.test('a link can be taken back, which the old one never could', async () => {
      assert.equal((await read('POST', '/shared/' + link + '/revoke', {}, token.leader)).status, 200);
      const res = await c(api, 'GET', '/shared/' + link);
      assert.equal(res.status, 404);
      assert.match((await res.json()).message, /taken back/);
    });

    await t.test('and not by somebody else', async () => {
      const fresh = (await read('POST', '/share/calendar', {}, token.other)).body.token;
      assert.equal((await read('POST', '/shared/' + fresh + '/revoke', {}, token.member)).status, 403);
    });

    /* ------------------------------------------------------- invitations */

    let invite;
    await t.test('anybody named on a booking may invite others', async () => {
      const out = await read('POST', `/bookings/${joys}/invite`, {}, token.leader);
      assert.equal(out.status, 201);
      invite = out.body.token;

      const nosy = await read('POST', `/bookings/${joys}/invite`, {}, token.member);
      assert.equal(nosy.status, 403, 'and nobody else may');
    });

    await t.test('the invitation says what it is, and who it is from', async () => {
      const body = await (await c(api, 'GET', '/shared/' + invite)).json();
      assert.equal(body.kind, 'invite');
      assert.equal(body.room, 'Room 2');
      assert.equal(body.from, 1140);
      assert.ok(body.from_whom, 'an invitation from nobody is not an invitation');
      assert.equal('checkInAt' in body, false, 'but still not whether anybody scanned');
    });

    await t.test('accepting needs an account, however the link was come by', async () => {
      const out = await c(api, 'POST', '/shared/' + invite + '/accept', {});
      assert.equal(out.status, 401,
        'BEING NAMED ON A BOOKING LETS SOMEBODY SCAN THE ROOM IN');

      const done = await read('POST', '/shared/' + invite + '/accept', {}, token.member);
      assert.equal(done.status, 200);
      const [g] = await sql`select person_id from public.booking_guests where booking_id = ${joys}`;
      assert.equal(g.person_id, people.member);
    });

    await t.test('the office can see which links are out there', async () => {
      const body = (await read('GET', '/share/links', null, token.leader)).body;
      assert.ok(body.links.length >= 2);
      assert.ok(body.links.some(l => l.revoked), 'including the ones taken back');
      assert.ok(body.links.some(l => l.uses > 0), 'and how often each has been used');
    });
  } finally {
    await church.close();
  }
});
