/* What the portal is told about the building — and what it is not.
 *
 * The house rule this is mostly about: whether somebody turned up is between
 * them and the office. A group leader sees the scan state of their own
 * bookings and nobody else's. Everybody else sees that a room is taken and
 * until when, which is all anybody needs in order to find somewhere to meet.
 *
 * In the prototype that rule lived in a screen, which means the answer was in
 * the browser and the screen chose not to show it. Now it never leaves here.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import api from '../src/index.js';
import { startSession } from '../src/auth.js';
import { buildChurch, caller, skipWithoutPostgres, dayShift } from './fixture.js';

const DB = 'seats_state_' + process.pid;

test('the state of the building', { skip: skipWithoutPostgres }, async t => {
  const church = await buildChurch(DB);
  const { sql, rooms, people } = church;
  const call = caller(DB);
  const ask = (path, token) => call(api, 'GET', path, null, token);

  const today = new Date().toISOString().slice(0, 10);

  // Joy's booking, which she has scanned into. Mary's, which she has too —
  // Joy must be told the room is taken, and not that Mary scanned.
  const [joys] = await sql`
    insert into public.bookings (room_id, on_date, starts_at, ends_at, booked_by, status,
                                 checked_in_at, department_id)
    values (${rooms.r2}, ${today}, '19:00', '21:00', ${people.leader}, 'in-use',
            (${today}::date + time '19:02') at time zone 'Europe/London',
            (select id from public.departments where name = 'Music'))
    returning id`;
  await sql`
    insert into public.bookings (room_id, on_date, starts_at, ends_at, booked_by, status,
                                 checked_in_at, department_id)
    values (${rooms.hb}, ${today}, '10:00', '12:00', ${people.other}, 'in-use',
            (${today}::date + time '10:05') at time zone 'Europe/London',
            (select id from public.departments where name = 'Drama'))`;
  // And a booking nobody has approved yet.
  await sql`
    insert into public.bookings (room_id, on_date, starts_at, ends_at, booked_by, status)
    values (${rooms.r5}, ${dayShift(today, 3)}, '14:00', '15:00', ${people.other}, 'pending')`;

  const tokenFor = async id => (await startSession(sql, id)).token;
  const owner = await tokenFor(people.owner);
  const joy = await tokenFor(people.leader);
  const member = await tokenFor(people.member);

  try {
    await t.test('a screen cannot ask without being signed in', async () => {
      assert.equal((await ask('/state')).status, 401);
    });

    await t.test('the building comes back in one answer', async () => {
      const s = await (await ask('/state', owner)).json();
      assert.equal(s.ok, true);
      assert.equal(s.today, today);
      assert.equal(s.rooms.length, 5);
      assert.equal(s.departments.length, 24);
      assert.equal(s.settings.graceMin, 15);
      assert.equal(s.settings.openEarlyMin, 5);
      assert.equal(s.me.role, 'owner');
    });

    await t.test('a room speaks the names the screens already use', async () => {
      const s = await (await ask('/state', owner)).json();
      const r2 = s.rooms.find(r => r.id === 'r2');
      assert.equal(r2.name, 'Room 2');
      assert.equal(r2.seats, 40);
      assert.equal('may' in r2, false,
        'a room is no longer kept for anybody \u2014 the office answers instead');
      assert.ok(Array.isArray(r2.photos));
    });

    await t.test('times come back as the minutes the screens count in', async () => {
      const s = await (await ask('/state', owner)).json();
      const b = s.bookings.find(x => x.id === joys.id);
      assert.equal(b.from, 19 * 60, '19:00 is 1140 minutes');
      assert.equal(b.to, 21 * 60);
      assert.equal(b.room, 'r2');
      assert.equal(b.dept, 'Music');
    });

    await t.test('an admin sees every scan', async () => {
      const s = await (await ask('/state', owner)).json();
      const b = s.bookings.find(x => x.id === joys.id);
      assert.equal(b.checkInAt, 19 * 60 + 2, 'the office can see who turned up');
      assert.equal(b.status, 'in-use');
      assert.equal(b.by, 'Joy Mensah');
    });

    await t.test('a leader sees the scan on her own booking', async () => {
      const s = await (await ask('/state', joy)).json();
      const b = s.bookings.find(x => x.id === joys.id);
      assert.equal(b.mine, true);
      assert.equal(b.status, 'in-use');
      assert.equal(b.checkInAt, 19 * 60 + 2);
      assert.equal(b.by, 'Joy Mensah');
    });

    await t.test('and not on anybody else’s', async () => {
      const s = await (await ask('/state', joy)).json();
      const hers = s.bookings.find(x => x.room === 'hb');
      assert.ok(hers, 'she can still see the room is taken, and until when');
      assert.equal(hers.from, 10 * 60);
      assert.equal(hers.dept, 'Drama');
      assert.equal('checkInAt' in hers, false, 'WHETHER THEY TURNED UP IS NOT HERS TO KNOW');
      assert.equal(hers.status, 'booked', 'nor that they scanned');
      assert.equal(hers.by, null, 'nor whose booking it is');
    });

    await t.test('a member is told no more than a leader', async () => {
      const s = await (await ask('/state', member)).json();
      for (const b of s.bookings) {
        assert.equal('checkInAt' in b, false, 'a member sees no scan at all');
        assert.notEqual(b.status, 'in-use', 'nor that anybody scanned');
        assert.equal(b.by, null);
      }
      const joysBooking = s.bookings.find(b => b.id === joys.id);
      assert.equal(joysBooking.status, 'booked');
    });

    await t.test('a booking nobody has approved is nobody else’s business', async () => {
      const asOwner = await (await ask('/state', owner)).json();
      assert.ok(asOwner.bookings.some(b => b.status === 'pending'),
        'the office has to see what is waiting');

      const asJoy = await (await ask('/state', joy)).json();
      assert.equal(asJoy.bookings.some(b => b.status === 'pending'), false,
        'somebody else’s unapproved ask must not show');
    });

    await t.test('only the office is given the people list', async () => {
      assert.ok((await (await ask('/state', owner)).json()).people.length >= 5);
      assert.deepEqual((await (await ask('/state', joy)).json()).people, [],
        'a leader is not handed the church directory');
    });

    /* Ruth, 21 December: "just put 'made by you' ... admin and themselves
       should see their meeting". The screen can only say that if the API
       tells it whose booking it is, and it must be the id that says so: two
       people called the same thing are two people. */
    await t.test('a booking says whether it is the reader’s own', async () => {
      const hers = await (await ask('/state', joy)).json();
      const herBooking = hers.bookings.find(b => b.id === joys.id);
      assert.equal(herBooking.byMe, true, 'she made it');

      const office = await (await ask('/state', owner)).json();
      assert.equal(office.bookings.find(b => b.id === joys.id).byMe, false,
        'the office did not make it, however much else it may see');

      const other = office.bookings.find(b => b.id !== joys.id && b.room === 'hb');
      assert.equal(hers.bookings.find(b => b.id === other.id).byMe, false,
        'and somebody else’s is not hers either');
    });

    /* Ruth, 21 December, looking at a prayer meeting in a room she had
       retired: "r5". Retiring a room keeps everything booked into it, and
       the portal had no name for the room any more, so it printed the slug
       the door codes use. The names come through now — names, not rooms. */
    await t.test('a retired room keeps its name, without becoming a room again', async () => {
      await sql`update public.rooms set active = false where id = ${rooms.r5}`;
      try {
        const out = await (await ask('/state', owner)).json();
        assert.ok(!out.rooms.some(r => r.id === 'r5'),
          'nobody can book it, so it is not in the room list');
        assert.deepEqual(out.retiredRooms.filter(r => r.id === 'r5'),
          [{ id: 'r5', name: 'Room 5' }],
          'but the record can still say what it was called');
        assert.ok(out.bookings.some(b => b.room === 'r5'),
          'and what was booked into it is still there, which is the promise');

        const keys = Object.keys(out.retiredRooms[0]);
        assert.deepEqual(keys.sort(), ['id', 'name'],
          'a name and nothing else: it must not be mistaken for a bookable room');
      } finally {
        await sql`update public.rooms set active = true where id = ${rooms.r5}`;
      }
    });

    await t.test('and with nothing retired, the list is simply empty', async () => {
      const out = await (await ask('/state', owner)).json();
      assert.deepEqual(out.retiredRooms, []);
    });

    await t.test('the window can be asked for, and cannot be made silly', async () => {
      const narrow = await (await ask(`/state?from=${today}&to=${today}`, owner)).json();
      assert.equal(narrow.window.from, today);
      assert.ok(narrow.bookings.every(b => b.on === today));

      const silly = await (await ask('/state?from=1900-01-01&to=2999-01-01', owner)).json();
      const span = (new Date(silly.window.to) - new Date(silly.window.from)) / 86400000;
      assert.ok(span <= 400, 'a window nobody meant must be trimmed, not served');
    });


  /* Ruth, 28 December 2026: "add a toogle instead of giving admin to remove
   * it and create another one." A switch needs something to switch back on.
   * A closed room used to leave the portal altogether, and the only way back
   * was to make it again under its old short name. */

  await t.test('the office is sent the rooms it has closed, in full', async () => {
    await sql`update public.rooms set active = false where slug = 'r4'`;

    const mine = await (await ask('/state', owner)).json();
    assert.ok(!mine.rooms.find(r => r.id === 'r4'),
      'still not among the rooms anybody can book');
    const shut = mine.closedRooms.find(r => r.id === 'r4');
    assert.ok(shut, 'THE SWITCH NEEDS SOMETHING TO SWITCH BACK ON');
    assert.equal(shut.name, 'Room 4');
    assert.equal(shut.open, false, 'and it says which way the switch is set');
    assert.ok(shut.seats > 0, 'a whole room, not just a name');

    assert.ok(mine.rooms.every(r => r.open === true),
      'and a room that is open says so too');
  });

  await t.test('and nobody else is sent them at all', async () => {
    const theirs = await (await ask('/state', joy)).json();
    assert.deepEqual(theirs.closedRooms, [],
      'a closed room is the office\u2019s business, and must never be offered to book');
    assert.ok(!theirs.rooms.find(r => r.id === 'r4'));
  });

  await t.test('the switch turns it back on', async () => {
    const res = await call(api, 'PATCH', '/rooms/r4', { active: true }, owner);
    assert.equal(res.status, 200);
    const mine = await (await ask('/state', owner)).json();
    assert.ok(mine.rooms.find(r => r.id === 'r4'), 'back among the rooms that can be booked');
    assert.ok(!mine.closedRooms.find(r => r.id === 'r4'));
  });

  } finally {
    await church.close();
  }
});
