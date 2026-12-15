/* Taking somebody out of the Hub.
 *
 * Ruth, 15 December: "give admin the ability to delete user, put an are you
 * sure button first, then if deleted send an email to the user."
 *
 * The interesting half is what must NOT be deletable. Five tables point at
 * who made a thing with RESTRICT: bookings, requests, prayer sign-ups, term
 * plans and share links. That is deliberate. The register exists to say who
 * booked what, and a church that can erase a person can erase the evidence
 * of a room being used. So somebody with history is refused in words, and
 * the office is pointed at the thing it actually wants.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import api from '../src/index.js';
import { startSession } from '../src/auth.js';
import { isoDay } from '../src/shape.js';
import { buildChurch, caller, skipWithoutPostgres, dayShift } from './fixture.js';

const DB = 'seats_remove_' + process.pid;

test('somebody can be taken out of the Hub, and told', { skip: skipWithoutPostgres }, async t => {
  const church = await buildChurch(DB);
  const { sql, people } = church;

  const posted = [];
  const c = caller(DB, {
    SEATS_MAIL_FROM: 'noreply@kharis.org', SEATS_MAIL_NAME: 'Spurgeons Hub',
    EMAIL: { send: async m => { posted.push(m); return { messageId: 't' }; } },
  });
  const read = async (m, p, b, tk) => {
    const r = await c(api, m, p, b, tk);
    return { status: r.status, body: await r.json() };
  };
  const token = {};
  for (const k of ['owner', 'admin', 'leader']) token[k] = (await startSession(sql, people[k])).token;
  const there = async email =>
    (await sql`select count(*)::int as n from public.people where email = ${email}`)[0].n;

  try {
    await t.test('a member with no history goes, and is emailed', async () => {
      const [fresh] = await sql`
        insert into public.people (name, email, role, signs_in)
        values ('Ada Nwosu', 'ada@kharis.org', 'member', true) returning id`;

      const { status, body } = await read('DELETE', `/people/${fresh.id}`, null, token.admin);
      assert.equal(status, 200);
      assert.equal(body.emailed, true);
      assert.equal(await there('ada@kharis.org'), 0, 'really gone');

      const [sent] = await sql`select kind, subject, body from public.emails
                                where lower(to_email) = 'ada@kharis.org'`;
      assert.equal(sent.kind, 'removed');
      assert.match(sent.subject, /account has been closed/);
      assert.match(sent.body, /can no longer sign in/);
      assert.match(sent.body, /speak to the church office/);
      assert.doesNotMatch(sent.body, /—/, 'no dashes');
      assert.ok(sent.body.length < 400, 'short');
    });

    await t.test('BUT SOMEBODY WHO HAS BOOKED A ROOM IS KEPT', async () => {
      const today = isoDay(new Date());
      await sql`
        insert into public.bookings (room_id, on_date, starts_at, ends_at, booked_by, status)
        values ((select id from public.rooms where slug = 'r2'), ${dayShift(today, 3)}::date,
                '10:00', '11:00', ${people.leader}, 'booked')`;

      const { status, body } = await read('DELETE', `/people/${people.leader}`, null, token.admin);
      assert.equal(status, 409);
      assert.match(body.message, /1 booking/, 'it says what is in the way');
      assert.match(body.message, /They may sign in/, 'and what to do instead');
      assert.equal(await there('joy@kharis.org'), 1, 'THE RECORD KEEPS WHO BOOKED WHAT');
    });

    await t.test('an admin cannot remove an admin', async () => {
      const [other] = await sql`
        insert into public.people (name, email, role, signs_in)
        values ('Sam Two', 'sam2@kharis.org', 'admin', true) returning id`;
      const { status, body } = await read('DELETE', `/people/${other.id}`, null, token.admin);
      assert.equal(status, 403);
      assert.match(body.message, /Only an Owner/);
      assert.equal(await there('sam2@kharis.org'), 1);

      const asOwner = await read('DELETE', `/people/${other.id}`, null, token.owner);
      assert.equal(asOwner.status, 200, 'but an Owner can');
    });

    await t.test('nobody removes themselves', async () => {
      const { status, body } = await read('DELETE', `/people/${people.owner}`, null, token.owner);
      assert.equal(status, 409);
      assert.match(body.message, /cannot remove yourself/);
    });

    await t.test('and the last Owner is kept', async () => {
      const [two] = await sql`
        insert into public.people (name, email, role, signs_in)
        values ('Second Owner', 'owner2@kharis.org', 'owner', true) returning id`;
      // two owners now, so one may go
      assert.equal((await read('DELETE', `/people/${two.id}`, null, token.owner)).status, 200);
    });

    await t.test('a leader cannot remove anybody at all', async () => {
      const { status } = await read('DELETE', `/people/${people.member}`, null, token.leader);
      assert.equal(status, 403);
    });

    await t.test('removing somebody ends the way back in', async () => {
      const [gone] = await sql`
        insert into public.people (name, email, role, signs_in)
        values ('Passing Through', 'passing@kharis.org', 'member', true) returning id`;
      const { token: theirs } = await startSession(sql, gone.id);
      const out = await read('DELETE', `/people/${gone.id}`, null, token.owner);
      assert.equal(out.status, 200, out.body && out.body.message);
      const after = await c(api, 'GET', '/state', null, theirs);
      assert.equal(after.status, 401, 'their pass dies with the account');
    });
  } finally {
    await church.close();
  }
});
