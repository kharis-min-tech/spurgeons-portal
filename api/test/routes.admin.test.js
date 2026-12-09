/* The screens the church office runs the building from.
 *
 * The rule these are mostly about: only an Owner appoints an admin, and only
 * an Owner lets somebody sign in. An admin who could promote themselves is not
 * a role, it is a formality.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import api from '../src/index.js';
import { startSession, whoIs } from '../src/auth.js';
import { buildChurch, caller, skipWithoutPostgres } from './fixture.js';

const DB = 'seats_admin_' + process.pid;

test('running the building', { skip: skipWithoutPostgres }, async t => {
  const church = await buildChurch(DB);
  const { sql, people } = church;
  const c = caller(DB);
  const read = async (m, p, b, tk) => { const r = await c(api, m, p, b, tk); return { status: r.status, body: await r.json() }; };

  const token = {};
  for (const k of ['owner', 'admin', 'leader', 'member']) token[k] = (await startSession(sql, people[k])).token;

  try {
    /* ---------------------------------------------------------------- rooms */

    const PICTURE = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQ';

    await t.test('a room cannot be added without a picture of it', async () => {
      const { status, body } = await read('POST', '/rooms',
        { id: 'r9', name: 'Room 9', seats: 10 }, token.admin);
      assert.equal(status, 400);
      assert.match(body.message, /at least one photograph/);

      const [none] = await sql`select id from public.rooms where slug = 'r9'`;
      assert.equal(none, undefined, 'and nothing half-made is left behind');
    });

    await t.test('nor with something that is not a picture', async () => {
      const { status } = await read('POST', '/rooms',
        { id: 'r9', name: 'Room 9', seats: 10, photo: 'not-a-picture' }, token.admin);
      assert.equal(status, 400);
    });

    await t.test('the office adds a room, with a picture', async () => {
      const { status, body } = await read('POST', '/rooms',
        { id: 'r7', name: 'Room 7', seats: 25, facilities: 'screen',
          photos: [PICTURE, PICTURE + 'x'] }, token.admin);
      assert.equal(status, 201);
      assert.equal(body.room.id, 'r7');
      assert.equal(body.room.may, 'any');
      assert.equal(body.room.photos.length, 2, 'and they come back with it');
      assert.equal(body.room.photos[0], PICTURE, 'in the order they were given');
    });

    await t.test('the pictures are kept, not just shown once', async () => {
      const s = await (await c(api, 'GET', '/state', null, token.admin)).json();
      const r7 = s.rooms.find(r => r.id === 'r7');
      assert.equal(r7.photos.length, 2,
        'THE PROTOTYPE KEPT THESE IN THE BROWSER AND LOST THEM WITH THE TAB');
    });

    await t.test('a room needs a name and a number of seats that make sense', async () => {
      const p = { photo: PICTURE };
      assert.equal((await read('POST', '/rooms', { ...p, id: 'r8', name: '', seats: 10 }, token.admin)).status, 400);
      assert.equal((await read('POST', '/rooms', { ...p, id: 'r8', name: 'Room 8', seats: 0 }, token.admin)).status, 400);
      assert.equal((await read('POST', '/rooms', { ...p, id: 'Room 8!', name: 'Room 8', seats: 9 }, token.admin)).status, 400);
    });

    await t.test('a room can be kept for particular departments', async () => {
      const { body } = await read('PATCH', '/rooms/r7',
        { may: ['Music', 'Drama'] }, token.admin);
      assert.deepEqual(body.room.may, ['Drama', 'Music']);

      const back = await read('PATCH', '/rooms/r7', { may: 'any' }, token.admin);
      assert.equal(back.body.room.may, 'any');
    });

    await t.test('a leader cannot add or change a room', async () => {
      assert.equal((await read('POST', '/rooms',
        { id: 'x', name: 'X', seats: 5, photo: PICTURE }, token.leader)).status, 403);
      assert.equal((await read('PATCH', '/rooms/r7', { seats: 999 }, token.leader)).status, 403);
    });

    /* --------------------------------------------------------------- people */

    let added;
    await t.test('an admin adds somebody, but cannot let them in', async () => {
      const { status, body } = await read('POST', '/people',
        { name: 'Grace Adeyemi', email: 'grace@kharis.org', role: 'leader',
          departments: ['Music'] }, token.admin);
      assert.equal(status, 201);
      assert.equal(body.person.signsIn, false, 'a new person starts unable to sign in');
      added = body.person.id;

      const over = await read('POST', '/people',
        { name: 'Sneaky', email: 'sneaky@kharis.org', role: 'member', signsIn: true }, token.admin);
      assert.equal(over.status, 403);
      assert.match(over.body.message, /Only an Owner can let somebody sign in/);
    });

    await t.test('only an Owner appoints an admin', async () => {
      const no = await read('POST', '/people',
        { name: 'Would Be', email: 'wouldbe@kharis.org', role: 'admin' }, token.admin);
      assert.equal(no.status, 403);
      assert.match(no.body.message, /Only an Owner can appoint an admin/);

      const yes = await read('POST', '/people',
        { name: 'Really Admin', email: 'reallyadmin@kharis.org', role: 'admin' }, token.owner);
      assert.equal(yes.status, 201);
    });

    await t.test('an admin cannot promote themselves', async () => {
      const { status } = await read('PATCH', `/people/${people.admin}`, { role: 'owner' }, token.admin);
      assert.equal(status, 403);
    });

    await t.test('an Owner lets somebody sign in', async () => {
      const { body } = await read('PATCH', `/people/${added}`, { signsIn: true }, token.owner);
      assert.equal(body.person.signsIn, true);
    });

    await t.test('taking access away ends their pass that second', async () => {
      const theirs = (await startSession(sql, added)).token;
      assert.ok(await whoIs(sql, theirs), 'they should be able to work');

      await read('PATCH', `/people/${added}`, { signsIn: false }, token.owner);
      assert.equal(await whoIs(sql, theirs), null, 'and be out immediately, not when it expires');

      const [row] = await sql`select ended_reason from public.sessions
                               where person_id = ${added} order by id desc limit 1`;
      assert.equal(row.ended_reason, 'access-removed', 'and the record says why');
    });

    await t.test('the last Owner cannot step down and leave nobody', async () => {
      const { status, body } = await read('PATCH', `/people/${people.owner}`,
        { role: 'admin' }, token.owner);
      assert.equal(status, 409);
      assert.match(body.message, /only Owner/);
    });

    await t.test('demoting an admin takes their password with them', async () => {
      const [newAdmin] = await sql`select id from public.people where email = 'reallyadmin@kharis.org'`;
      await read('PATCH', `/people/${newAdmin.id}`, { signsIn: true }, token.owner);
      await read('POST', `/people/${newAdmin.id}/password`,
        { password: 'a-long-enough-password' }, token.owner);

      let [row] = await sql`select password_hash from public.people where id = ${newAdmin.id}`;
      assert.ok(row.password_hash);

      await read('PATCH', `/people/${newAdmin.id}`, { role: 'member' }, token.owner);
      [row] = await sql`select password_hash from public.people where id = ${newAdmin.id}`;
      assert.equal(row.password_hash, null,
        'a member has no password — the database insists, so the API must too');
    });

    await t.test('a password is yours, or an Owner’s to set', async () => {
      const short = await read('POST', `/people/${people.owner}/password`,
        { password: 'short' }, token.owner);
      assert.equal(short.status, 400);

      const notMine = await read('POST', `/people/${people.owner}/password`,
        { password: 'a-long-enough-password' }, token.admin);
      assert.equal(notMine.status, 403);

      const member = await read('POST', `/people/${people.member}/password`,
        { password: 'a-long-enough-password' }, token.owner);
      assert.equal(member.status, 409, 'a member signs in with a code and has no password');
    });

    await t.test('changing a password signs out everywhere', async () => {
      const first = (await startSession(sql, people.admin)).token;
      const second = (await startSession(sql, people.admin)).token;
      await read('POST', `/people/${people.admin}/password`,
        { password: 'a-brand-new-password' }, token.owner);
      assert.equal(await whoIs(sql, first), null);
      assert.equal(await whoIs(sql, second), null, 'every device, which is what somebody worried wants');
    });

    /* ---------------------------------------------------------- departments */

    await t.test('departments can be added and retired', async () => {
      const made = await read('POST', '/departments', { name: 'Bereavement Support' }, token.owner);
      assert.equal(made.status, 201);
      const again = await read('POST', '/departments', { name: 'bereavement support' }, token.owner);
      assert.equal(again.status, 409, 'the same name twice is refused however it is capitalised');

      const [d] = await sql`select id from public.departments where name = 'Drama'`;
      await read('PATCH', `/departments/${d.id}`, { active: false }, token.owner);
      const state = await (await c(api, 'GET', '/state', null, token.owner)).json();
      assert.ok(!state.departments.includes('Drama'), 'a retired department stops being offered');
    });

    /* ------------------------------------------------------------- settings */

    await t.test('the numbers on Door codes can be set, within reason', async () => {
      const ok = await read('PATCH', '/settings', { grace_minutes: 20, remind_minutes: 90 }, token.owner);
      assert.equal(ok.status, 200);

      const state = await (await c(api, 'GET', '/state', null, token.owner)).json();
      assert.equal(state.settings.graceMin, 20);
      assert.equal(state.settings.remindMin, 90);

      for (const silly of [{ grace_minutes: 0 }, { grace_minutes: 540 }, { open_early_minutes: -5 }]) {
        const out = await read('PATCH', '/settings', silly, token.owner);
        assert.equal(out.status, 400, JSON.stringify(silly) + ' should be refused');
      }
    });

    await t.test('a leader cannot change the grace period', async () => {
      assert.equal((await read('PATCH', '/settings', { grace_minutes: 1 }, token.leader)).status, 403);
    });

    /* --------------------------------------------------------------- emails */

    await t.test('the office can see what the portal sent, and what it did not', async () => {
      // The password test just now signed this admin out of everywhere, which
      // is the point of it. So they sign in again, as they would have to.
      token.admin = (await startSession(sql, people.admin)).token;

      await sql`insert into public.emails (kind, to_email, subject, body, sent_at)
                values ('booked', 'joy@kharis.org', 'Hall B is yours', 'Saturday, 10:00.', now())`;
      await sql`insert into public.emails (kind, to_email, subject, body, suppressed_reason)
                values ('reminder', 'mary@kharis.org', 'Room 2 in an hour', 'Room 2, 19:00.',
                        'They have turned this kind of email off.')`;

      const { status, body } = await read('GET', '/emails', null, token.admin);
      assert.equal(status, 200);
      assert.ok(body.emails.length >= 2);
      const sent = body.emails.find(e => e.subject === 'Hall B is yours');
      const not = body.emails.find(e => e.subject === 'Room 2 in an hour');
      assert.equal(sent.sent, true);
      assert.equal(not.sent, false);
      assert.match(not.why, /turned this kind of email off/);
    });

    await t.test('the email record is the office’s, not everybody’s', async () => {
      assert.equal((await read('GET', '/emails', null, token.member)).status, 403);
    });

  } finally {
    await church.close();
  }
});
