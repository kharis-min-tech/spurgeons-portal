/* Asking to come in and pray, and the office answering.
 *
 * Ruth, 10 December 2026: "they will get sent an automatic email saying thank
 * you for submitting, please wait till we approve it." So this is a request
 * and an answer, not somebody writing themselves into the diary.
 *
 * What is worth testing is what it is NOT. It is not a room booking: nothing
 * is held against anybody else, and two people praying in the same room at
 * the same hour is the point rather than a clash. And the house rule on
 * privacy holds — an ask nobody has answered is nobody else's business, and
 * the API is what makes that true, not a screen.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import api from '../src/index.js';
import { startSession } from '../src/auth.js';
import { isoDay } from '../src/shape.js';
import { buildChurch, caller, skipWithoutPostgres, dayShift } from './fixture.js';

const DB = 'seats_pray_' + process.pid;

test('coming in to pray', { skip: skipWithoutPostgres }, async t => {
  const church = await buildChurch(DB);
  const { sql, people } = church;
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
  const sat = dayShift(today, 2);

  try {
    let mine;
    await t.test('somebody asks for a time of their own choosing', async () => {
      const { status, body } = await read('POST', '/prayer', {
        on: sat, from: 360, to: 420, room: 'r5', contact: '07700 900123',
      }, token.member);
      assert.equal(status, 201);
      assert.equal(body.prayer.status, 'waiting',
        'nothing is booked until the office answers');
      assert.equal(body.prayer.room, 'r5');
      assert.equal(body.prayer.from, 360);
      mine = body.prayer.id;
    });

    await t.test('the answer says whether the email actually went', async () => {
      const { body } = await read('POST', '/prayer',
        { on: sat, from: 930, to: 990, room: 'hb' }, token.member);
      assert.equal(body.emailed, false,
        'these checks run with nowhere to send from, and the screen must be told so');
      assert.match(body.emailProblem, /nowhere to send email from/,
        'a confirmation nobody got is worse than no confirmation at all');
    });

    await t.test('and is emailed straight away that it is not confirmed', async () => {
      const [row] = await sql`select kind, subject, body from public.emails
                               where prayer_id = ${mine}`;
      assert.equal(row.kind, 'prayer');
      assert.match(row.subject, /We have your prayer booking request/);
      assert.match(row.body, /Nothing is confirmed yet/);
      assert.match(row.body, /wait for that email before making the journey/,
        'so nobody makes the journey to a building nobody has opened');

      /* Ruth, 11 December, going through the letter line by line. Four things
         came out of it, and they are checked here because wording is exactly
         the kind of thing that creeps back in. */
      assert.doesNotMatch(row.body, /usually within a day or two/,
        'the office is not promising how long it will take');
      assert.doesNotMatch(row.body, /standing outside a building/,
        'say what to do, not what will go wrong if they do not');
      assert.doesNotMatch(row.body, /You are getting this because you book rooms/,
        'somebody who asked to come and pray does not need telling why they were written to');
      assert.match(row.body, /Spurgeons Hub, Kharis Ministries/,
        'but a letter still says who it is from');
    });

    await t.test('somebody else asking for the same hour in the same room is fine', async () => {
      const { status } = await read('POST', '/prayer',
        { on: sat, from: 360, to: 420, room: 'r5' }, token.other);
      assert.equal(status, 201,
        'two people praying together is the point of the thing, not a clash');
    });

    await t.test('a booking with no room is refused', async () => {
      const { status, body } = await read('POST', '/prayer',
        { on: sat, from: 1260, to: 1320 }, token.member);
      assert.equal(status, 400);
      assert.match(body.message, /Which room/,
        'a room nobody names cannot be counted against its seats');
    });

    /* Ruth, 11 December: "the same email one used to login should be the same
       email to send it to, so this is not needed, it should be automatic."
       There was a box for somebody else's address so the office could put down
       a person who had rung up. It is gone, and the address it would have
       taken is now ignored — there is no way at all to send a stranger's
       confirmation to an inbox they did not sign in with. */
    await t.test('a booking always belongs to whoever is signed in', async () => {
      const { status, body } = await read('POST', '/prayer', {
        on: sat, from: 600, to: 660, room: 'r4', forEmail: 'grace@example.com',
      }, token.admin);
      assert.equal(status, 201);

      const [row] = await sql`
        select p.email from public.prayer_signups s
          join public.people p on p.id = s.person_id where s.id = ${body.prayer.id}`;
      assert.equal(row.email, 'samuel@kharis.org',
        'the address they signed in with, and no other');
    });

    await t.test('and an address sent anyway makes nobody an account', async () => {
      const [made] = await sql`
        select count(*)::int as n from public.people
         where lower(email) = 'grace@example.com'`;
      assert.equal(made.n, 0,
        'a box that is gone must not still be a way in through the back');
    });

    await t.test('a day that has gone is refused', async () => {
      const { status, body } = await read('POST', '/prayer',
        { on: dayShift(today, -1), from: 360, to: 420, room: 'r5' }, token.member);
      assert.equal(status, 400);
      assert.match(body.message, /already gone/);
    });

    await t.test('a mistyped year does not sit in the office list for ever', async () => {
      const { status, body } = await read('POST', '/prayer',
        { on: dayShift(today, 500), from: 360, to: 420, room: 'r5' }, token.member);
      assert.equal(status, 400);
      assert.match(body.message, /more than a year away/);
    });

    await t.test('a finish before a start is refused', async () => {
      const { status } = await read('POST', '/prayer',
        { on: sat, from: 420, to: 360, room: 'r5' }, token.member);
      assert.equal(status, 400);
    });

    await t.test('a room that is not ours is refused', async () => {
      const { status, body } = await read('POST', '/prayer',
        { on: sat, from: 360, to: 420, room: 'the-vestry' }, token.member);
      assert.equal(status, 400);
      assert.match(body.message, /not one of our rooms/);
    });

    /* ------------------------------------- the diary, the spaces, how long
       Ruth, 11 December: "people shouldn't come if the rooms are in use, so
       the system should work together and not separate." Prayer gives way to
       a church meeting, a room holds what it holds, and a time of prayer has
       a longest. All three are the API's to enforce, because a screen can be
       read and re-run by anybody. */

    const mon = dayShift(today, 4);

    await t.test('a room the church is using cannot be prayed in', async () => {
      // the office books Room 4 for the youth, that morning
      const booked = await read('POST', '/bookings',
        { room: 'r4', on: mon, from: 600, to: 720, dept: 'Youth' }, token.admin);
      assert.equal(booked.status, 201);

      const { status, body } = await read('POST', '/prayer',
        { on: mon, from: 630, to: 690, room: 'r4' }, token.member);
      assert.equal(status, 409);
      assert.match(body.message, /in use then/);
      assert.match(body.message, /10:00 to 12:00/, 'which meeting, so they can pick round it');
      assert.match(body.message, /Youth/);
    });

    await t.test('the edges of that meeting are not in it', async () => {
      const { status } = await read('POST', '/prayer',
        { on: mon, from: 480, to: 600, room: 'r4' }, token.member);
      assert.equal(status, 201, 'finishing as the meeting starts is not a clash');
    });

    await t.test('the same room at another hour is fine', async () => {
      const { status } = await read('POST', '/prayer',
        { on: mon, from: 780, to: 840, room: 'r4' }, token.member);
      assert.equal(status, 201);
    });

    await t.test('a room only waiting on the office is not in use yet', async () => {
      await read('POST', '/bookings',
        { room: 'hb', on: mon, from: 600, to: 720, dept: 'Drama' }, token.leader);
      const { status } = await read('POST', '/prayer',
        { on: mon, from: 630, to: 690, room: 'hb' }, token.member);
      assert.equal(status, 201,
        'nothing is booked until the office answers, so nothing is in the way yet');
    });

    await t.test('the answer says how many spaces that leaves', async () => {
      const { body } = await read('POST', '/prayer',
        { on: mon, from: 360, to: 420, room: 'r5', howMany: 12 }, token.member);
      assert.equal(body.spaces.of, 15, 'Room 5 holds 15');
      assert.equal(body.spaces.left, 3);
      assert.match(body.spaces.words, /Room 5 \u2014 3 more spaces left/,
        'Ruth asked for it to be said every time somebody books');
    });

    await t.test('a room cannot be taken past what it holds', async () => {
      const { status, body } = await read('POST', '/prayer',
        { on: mon, from: 390, to: 450, room: 'r5', howMany: 4 }, token.member);
      assert.equal(status, 409);
      assert.match(body.message, /only 3 spaces left in Room 5/);
      assert.match(body.message, /asked for 4/);
    });

    await t.test('and the last three can still have it', async () => {
      const { body } = await read('POST', '/prayer',
        { on: mon, from: 390, to: 450, room: 'r5', howMany: 3 }, token.other);
      assert.equal(body.spaces.left, 0);
      assert.match(body.spaces.words, /that was the last space/);
    });

    await t.test('a full room says so, and says how big it is', async () => {
      const { status, body } = await read('POST', '/prayer',
        { on: mon, from: 390, to: 420, room: 'r5' }, token.leader);
      assert.equal(status, 409);
      assert.match(body.message, /Room 5 is full at that time/);
      assert.match(body.message, /All 15 spaces are taken/);
    });

    await t.test('somebody waiting on the office still takes a space', async () => {
      const [{ waiting }] = await sql`
        select count(*)::int as waiting from public.prayer_signups
         where room_id = (select id from public.rooms where slug = 'r5')
           and on_date = ${mon}::date and status = 'waiting'`;
      assert.ok(waiting > 0,
        'the room above was full of people nobody had answered yet, and it was still full');
    });

    /* Ruth, 11 December: "one can pray for more than four hours so dont
       restrict it." So out of the box there is no longest, and the office's
       setting is a stop for the day somebody holds a hall until midnight —
       not something anybody runs into by praying for a morning. */
    await t.test('nobody is restricted by default', async () => {
      const { status } = await read('POST', '/prayer',
        { on: mon, from: 360, to: 1080, room: 'main' }, token.member);
      assert.equal(status, 201, 'twelve hours, and nothing to stop it');
    });

    await t.test('and a shortest, so a slip of the finger is not a booking', async () => {
      const { status, body } = await read('POST', '/prayer',
        { on: mon, from: 360, to: 365, room: 'main' }, token.member);
      assert.equal(status, 409);
      assert.match(body.message, /at least 15 minutes/);
    });

    await t.test('but the office can set one, and it bites at once', async () => {
      const { status } = await read('PATCH', '/settings',
        { prayer_max_minutes: 120 }, token.admin);
      assert.equal(status, 200);

      const tooLong = await read('POST', '/prayer',
        { on: mon, from: 780, to: 1020, room: 'hb' }, token.member);
      assert.equal(tooLong.status, 409);
      assert.match(tooLong.body.message, /That is 4 hours/);
      assert.match(tooLong.body.message, /longest one booking can be is 2 hours/);

      const fine = await read('POST', '/prayer',
        { on: mon, from: 780, to: 900, room: 'hb' }, token.member);
      assert.equal(fine.status, 201, 'and two hours still goes in');
    });

    await t.test('the screens are told what the longest is', async () => {
      const { body } = await read('GET', '/state', null, token.member);
      assert.equal(body.settings.prayerMaxMin, 120,
        'so the form stops offering finishes it would only be refused for');
    });

    await t.test('and taking the limit off puts everybody back', async () => {
      await read('PATCH', '/settings', { prayer_max_minutes: 24 * 60 }, token.admin);
      const { body } = await read('GET', '/state', null, token.member);
      assert.equal(body.settings.prayerMaxMin, 24 * 60);
      const { status } = await read('POST', '/prayer',
        { on: dayShift(today, 11), from: 360, to: 1080, room: 'main' }, token.member);
      assert.equal(status, 201, 'twelve hours again');
    });

    await t.test('moving a booking is checked the same way', async () => {
      const made = await read('POST', '/prayer',
        { on: mon, from: 900, to: 960, room: 'r4' }, token.member);
      assert.equal(made.status, 201);
      const moved = await read('PATCH', `/prayer/${made.body.prayer.id}`,
        { from: 630, to: 690 }, token.member);
      assert.equal(moved.status, 409, 'that is the hour the youth have Room 4');
      assert.match(moved.body.message, /in use then/);
    });

    await t.test('and a booking does not clash with where it already is', async () => {
      const made = await read('POST', '/prayer',
        { on: mon, from: 1020, to: 1080, room: 'r2' }, token.member);
      const same = await read('PATCH', `/prayer/${made.body.prayer.id}`,
        { howMany: 2 }, token.member);
      assert.equal(same.status, 200, 'it was counting itself out of its own room');
    });

    await t.test('a meeting booked afterwards shows on the sign-up', async () => {
      const made = await read('POST', '/prayer',
        { on: dayShift(today, 6), from: 600, to: 660, room: 'r2' }, token.member);
      const id = made.body.prayer.id;
      assert.equal(made.body.prayer.roomInUse, false, 'nothing in the way when they asked');

      // and then the office books that very room for a meeting
      const over = await read('POST', '/bookings',
        { room: 'r2', on: dayShift(today, 6), from: 600, to: 720, dept: 'Music' }, token.admin);
      assert.equal(over.status, 201);
      assert.match(over.body.prayerWarning, /already down to pray in that room/,
        'the meeting wins, but somebody still has to tell them');

      const { body } = await read('GET', '/state', null, token.member);
      const after = body.prayer.find(p => p.id === id);
      assert.equal(after.roomInUse, true,
        'so nobody turns up to a room full of the music team');
    });

    /* ------------------------------------------------------------ privacy */

    await t.test('an ask nobody has answered is nobody else’s business', async () => {
      const { body } = await read('GET', '/state', null, token.leader);
      assert.equal(body.prayer.find(p => p.id === mine), undefined,
        'the same rule a booking waiting for the office keeps');
    });

    await t.test('the person who asked still sees their own', async () => {
      const { body } = await read('GET', '/state', null, token.member);
      const theirs = body.prayer.find(p => p.id === mine);
      assert.equal(theirs.status, 'waiting');
      assert.equal(theirs.contact, '07700 900123');
      assert.equal(theirs.yours, true);
    });

    await t.test('and the office sees it, which is the whole purpose', async () => {
      const { body } = await read('GET', '/state', null, token.admin);
      const theirs = body.prayer.find(p => p.id === mine);
      assert.equal(theirs.name, 'Esther Nwosu');
      assert.equal(theirs.mine, true, 'the office may read it');
      assert.equal(theirs.yours, false,
        'and it is still not the office’s own booking');
      assert.equal(body.prayerEver.signups, 0,
        'nothing is counted as coming until somebody says yes');
    });

    await t.test('a member is not handed the running total', async () => {
      const { body } = await read('GET', '/state', null, token.member);
      assert.equal(body.prayerEver, null);
    });

    /* --------------------------------------------------- the office answers */

    await t.test('only the office answers', async () => {
      const { status } = await read('POST', `/prayer/${mine}/approve`, {}, token.leader);
      assert.equal(status, 403);
    });

    await t.test('saying no without saying why is refused', async () => {
      const { status, body } = await read('POST', `/prayer/${mine}/decline`, {}, token.admin);
      assert.equal(status, 400);
      assert.match(body.message, /Say why, so they know where they stand/);
    });

    await t.test('saying yes confirms it and tells them', async () => {
      const { status, body } = await read('POST', `/prayer/${mine}/approve`,
        { note: 'The hall will be open from a quarter to six.' }, token.admin);
      assert.equal(status, 200);
      assert.equal(body.prayer.status, 'coming');
      assert.equal(body.prayer.ruledBy, 'Samuel Boateng');

      const [sent] = await sql`select subject, body from public.emails
                                where prayer_id = ${mine} order by id desc limit 1`;
      assert.match(sent.subject, /Confirmed/);
      assert.match(sent.body, /quarter to six/);
      /* Ruth: out. The Hub does not know that somebody will be there to meet
         them, and should not say so on the church's behalf. */
      assert.doesNotMatch(sent.body, /somebody will be there to meet you/);
      assert.doesNotMatch(sent.body, /nobody is waiting on you/);
      assert.match(sent.body, /take your name off in the Hub or let the office know\./,
        'what to do if they cannot come, and nothing after it');
    });

    await t.test('and now everybody can see that prayer is happening then', async () => {
      const { body } = await read('GET', '/state', null, token.leader);
      const theirs = body.prayer.find(p => p.id === mine);
      assert.ok(theirs, 'so somebody can decide to come and join');
      assert.equal(theirs.name, null, 'never a name');
      assert.equal(theirs.contact, null, 'never a way to reach them');
    });

    await t.test('answering twice is refused rather than done twice', async () => {
      const { status } = await read('POST', `/prayer/${mine}/approve`, {}, token.admin);
      assert.equal(status, 409);
    });

    await t.test('saying no says why, and they are told', async () => {
      const { body } = await read('POST', '/prayer',
        { on: sat, from: 840, to: 900, room: 'r2' }, token.leader);
      const no = await read('POST', `/prayer/${body.prayer.id}/decline`,
        { note: 'The hall is being rewired that afternoon. Try the Monday?' }, token.admin);
      assert.equal(no.status, 200);
      assert.equal(no.body.prayer.status, 'declined');

      const [sent] = await sql`select subject, body from public.emails
                                where prayer_id = ${body.prayer.id} order by id desc limit 1`;
      assert.match(sent.body, /rewired/);
      assert.match(sent.body, /Please do ask again/,
        'a no has to leave the door open');

      /* Ruth, 11 December, cutting the rest of it. What is left is the
         reason and the open door; everything after that was the Hub
         talking about itself. */
      assert.doesNotMatch(sent.body, /You would be very welcome/);
      assert.doesNotMatch(sent.body, /the Hub will show you when the building is open/);
      assert.doesNotMatch(sent.body, /talk it through, reply to this email/);
      assert.doesNotMatch(sent.body, /You are getting this because you book rooms/);
      assert.match(sent.body, /Spurgeons Hub, Kharis Ministries/,
        'a letter still says who it is from');
    });

    /* ---------------------------------------------- changing what you asked */

    await t.test('only the office writes a note on somebody’s booking', async () => {
      const { status } = await read('PATCH', `/prayer/${mine}`,
        { note: 'Rang her.' }, token.member);
      assert.equal(status, 403);
    });

    await t.test('the office writes a note and it is signed', async () => {
      const { status, body } = await read('PATCH', `/prayer/${mine}`,
        { note: 'Rang her — the heating will be on.' }, token.admin);
      assert.equal(status, 200);
      assert.equal(body.prayer.notedBy, 'Samuel Boateng');
    });

    await t.test('a note rubbed out takes the name off it too', async () => {
      const { body } = await read('PATCH', `/prayer/${mine}`, { note: '' }, token.admin);
      assert.equal(body.prayer.notedBy, null,
        'a name standing over an empty box says somebody wrote nothing');
    });

    await t.test('somebody may change their own time', async () => {
      const { status, body } = await read('PATCH', `/prayer/${mine}`,
        { from: 330, to: 420 }, token.member);
      assert.equal(status, 200);
      assert.equal(body.prayer.from, 330);
    });

    await t.test('and not somebody else’s', async () => {
      const { status } = await read('PATCH', `/prayer/${mine}`, { to: 999 }, token.leader);
      assert.equal(status, 403);
    });

    /* ------------------------------------------------------------ dropping out */

    await t.test('the office cannot cancel a confirmed one without saying why', async () => {
      const { status, body } = await read('POST', `/prayer/${mine}/cancel`, {}, token.admin);
      assert.equal(status, 400);
      assert.match(body.message, /locked building/,
        'they will have got up at five for it');
    });

    await t.test('the office’s own note is never sent or shown to the person', async () => {
      const PRIVATE = 'Rang twice, no answer.', WHY = 'The boiler has failed.';
      const made = await read('POST', '/prayer',
        { on: dayShift(today, 5), from: 540, to: 600, room: 'r5' }, token.other);
      const id = made.body.prayer.id;
      assert.equal((await read('PATCH', `/prayer/${id}`, { note: PRIVATE }, token.admin)).status, 200);

      const theirs = await read('GET', '/state', null, token.other);
      assert.equal(theirs.body.prayer.find(p => p.id === id).note, null, 'not on their own screen');

      const off = await read('POST', `/prayer/${id}/cancel`, { reason: WHY }, token.admin);
      assert.equal(off.status, 200);
      assert.equal(off.body.prayer.note, PRIVATE, 'the office still has its note');
      assert.equal(off.body.prayer.said, WHY, 'and what it told them is kept apart');

      const [sent] = await sql`select body from public.emails
                                where prayer_id = ${id} and subject like '%has been cancelled%'`;
      assert.match(sent.body, /The boiler has failed/);
      assert.doesNotMatch(sent.body, /Rang twice/);
    });

    await t.test('taking your own name off keeps the row', async () => {
      const { status, body } = await read('POST', `/prayer/${mine}/cancel`, {}, token.member);
      assert.equal(status, 200);
      assert.equal(body.prayer.status, 'cancelled');
      const [row] = await sql`select status from public.prayer_signups where id = ${mine}`;
      assert.equal(row.status, 'cancelled',
        'how many said they would come and did not is a question the office will ask');
    });

    await t.test('taking it off twice is refused rather than done twice', async () => {
      const { status } = await read('POST', `/prayer/${mine}/cancel`, {}, token.member);
      assert.equal(status, 409);
    });

    await t.test('somebody who is not signed in gets nothing', async () => {
      const { status } = await read('POST', '/prayer',
        { on: sat, from: 360, to: 420, room: 'r5' });
      assert.equal(status, 401);
    });

    await t.test('the state answer says Prayer is switched on', async () => {
      const { body } = await read('GET', '/state', null, token.member);
      assert.equal(body.prayerReady, true);
    });

    /* Last, because it takes the table away. The migration is run by hand in
       Supabase, so there is a window between deploying the Worker and
       running the file — and in that window the whole Hub used to fall over.
       One missing table must never take the bookings down with it. */
    await t.test('and without the table the rest of the Hub still works', async () => {
      await sql`drop table public.prayer_signups cascade`;
      const { status, body } = await read('GET', '/state', null, token.member);
      assert.equal(status, 200, 'a church with no Prayer table can still see its rooms');
      assert.equal(body.prayerReady, false);
      assert.deepEqual(body.prayer, []);
      assert.equal(body.rooms.length, 5, 'the building is still there');

      /* And a room can still be booked. Booking asks whether anybody is down
         to pray in that room, to warn the office — and that question must not
         be able to fail a booking on a church that has not run the prayer
         migration yet. It is asked after the booking is committed, so a throw
         would be a 500 over a booking already in the database. */
      const booked = await read('POST', '/bookings',
        { room: 'r2', on: dayShift(today, 9), from: 600, to: 720, dept: 'Youth' },
        token.admin);
      assert.equal(booked.status, 201, 'no prayer table is not a reason to refuse a room');
      assert.equal(booked.body.prayerWarning, undefined, 'and there is nothing to warn about');
    });
  } finally {
    await church.close();
  }
});
