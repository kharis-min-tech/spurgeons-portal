/* The church's clock: GMT, BST, and the two hours a year in between.
 *
 * These need no database and no network. They are arithmetic about the United
 * Kingdom's clocks, checked against the days they actually change: forward on
 * the last Sunday in March, back on the last Sunday in October.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  LONDON, offsetMinutes, zoneName, today, minutesNow,
  wallClock, clockChange, missingHour, repeatedHour,
  clockTrouble, clockNote, addDays, ukDay, ukLongDay, hhmm,
} from '../src/clock.js';

const utc = s => new Date(s);

test('one clock, and it is the church’s', async t => {
  await t.test('GMT in the winter and BST in the summer', () => {
    assert.equal(LONDON, 'Europe/London');
    assert.equal(offsetMinutes(utc('2026-01-15T12:00:00Z')), 0);
    assert.equal(offsetMinutes(utc('2026-07-15T12:00:00Z')), 60);
    assert.equal(zoneName(utc('2026-01-15T12:00:00Z')), 'GMT');
    assert.equal(zoneName(utc('2026-07-15T12:00:00Z')), 'BST');
  });

  await t.test('the church’s day is not UTC’s day', () => {
    // Half past midnight on a July night in London is still the day before
    // in UTC. A booking made then belongs to that night, not to yesterday.
    assert.equal(today(utc('2026-07-15T23:30:00Z')), '2026-07-16');
    assert.equal(minutesNow(utc('2026-07-15T23:30:00Z')), 30);
    // In the winter the two agree.
    assert.equal(today(utc('2026-01-15T23:30:00Z')), '2026-01-15');
    assert.equal(minutesNow(utc('2026-01-15T23:30:00Z')), 23 * 60 + 30);
  });

  await t.test('a wall-clock time becomes the moment it happens', () => {
    assert.equal(wallClock('2026-12-10', 19 * 60).at.toISOString(), '2026-12-10T19:00:00.000Z');
    assert.equal(wallClock('2026-07-01', 19 * 60).at.toISOString(), '2026-07-01T18:00:00.000Z');
  });

  await t.test('and 19:00 stays 19:00 across the change, which is the whole point', () => {
    /* A term booked every Sunday at 19:00 runs straight through the Sunday
       the clocks go forward, because what is kept is a wall-clock time and
       not an instant. In real time those two Sundays are 167 hours apart,
       not 168 — and the church still turns up at seven. */
    const before = wallClock('2026-03-22', 19 * 60).at;
    const after = wallClock('2026-03-29', 19 * 60).at;
    assert.equal((after - before) / 3600000, 167);
    assert.equal(minutesNow(before), 19 * 60);
    assert.equal(minutesNow(after), 19 * 60);
  });
});

test('the clocks going forward — the hour that never happens', async t => {
  await t.test('it knows the day, without a table of dates', () => {
    assert.equal(clockChange('2026-03-29'), 'forward');
    assert.equal(clockChange('2027-03-28'), 'forward');
    assert.equal(clockChange('2026-03-28'), null, 'the Saturday before is an ordinary day');
    assert.equal(clockChange('2026-12-10'), null);
  });

  await t.test('01:00 to 02:00 is not there at all', () => {
    assert.deepEqual(missingHour('2026-03-29'), { from: 60, to: 120 });
    assert.deepEqual(missingHour('2027-03-28'), { from: 60, to: 120 });
    assert.equal(missingHour('2026-12-10'), null);

    assert.equal(wallClock('2026-03-29', 90).exists, false, 'there is no 01:30 that night');
    assert.equal(wallClock('2026-03-29', 90).at, null);
    assert.equal(wallClock('2026-03-29', 150).exists, true, 'but 02:30 is ordinary');
    assert.equal(wallClock('2026-03-29', 30).exists, true, 'and so is 00:30');
  });

  await t.test('a room cannot be asked for then, and is told why', () => {
    const said = clockTrouble('2026-03-29', 90, 150);
    assert.match(said, /clocks go forward on Sunday 29 March 2026/);
    assert.match(said, /no 01:30 that night/);
    assert.match(said, /before 01:00, or from 02:00/);
  });

  await t.test('the finish time counts too, on whichever day it falls', () => {
    assert.ok(clockTrouble('2026-03-29', 30, 90), 'finishing in the gap is refused');
    // 22:00 on the Saturday to 01:30 on the Sunday: the finish is the problem,
    // and it is the Sunday's gap that has to be named.
    const overnight = clockTrouble('2026-03-28', 22 * 60, 90, { overnight: true });
    assert.match(overnight, /Sunday 29 March 2026/);
    // The same night, finishing at 00:30, is fine.
    assert.equal(clockTrouble('2026-03-28', 22 * 60, 30, { overnight: true }), null);
  });

  await t.test('and every other evening of the year is left alone', () => {
    assert.equal(clockTrouble('2026-03-29', 19 * 60, 21 * 60), null);
    assert.equal(clockTrouble('2026-12-10', 19 * 60, 21 * 60), null);
    assert.equal(clockTrouble('2026-07-01', 60, 120), null);
  });
});

test('the clocks going back — the hour that happens twice', async t => {
  await t.test('it knows that day too', () => {
    assert.equal(clockChange('2026-10-25'), 'back');
    assert.equal(clockChange('2027-10-31'), 'back');
    assert.deepEqual(repeatedHour('2026-10-25'), { from: 60, to: 120 });
    assert.equal(repeatedHour('2026-03-29'), null);
    assert.equal(repeatedHour('2026-12-10'), null);
  });

  await t.test('01:30 comes round twice, and the room is held for the first', () => {
    const twice = wallClock('2026-10-25', 90);
    assert.equal(twice.twice, true);
    assert.equal(twice.exists, true);
    // The first one is BST, half past midnight in UTC. The second is GMT, an
    // hour later in real time.
    assert.equal(twice.at.toISOString(), '2026-10-25T00:30:00.000Z');
    assert.equal(offsetMinutes(twice.at), 60);
  });

  await t.test('nothing is refused, and nobody is left guessing which one', () => {
    assert.equal(clockTrouble('2026-10-25', 90, 150), null, 'it does happen — twice');
    const note = clockNote('2026-10-25', 90);
    assert.match(note, /clocks go back on Sunday 25 October 2026/);
    assert.match(note, /comes round twice/);
    assert.match(note, /01:30 BST/);
    assert.equal(clockNote('2026-10-25', 19 * 60), null, 'the evening needs no note');
    assert.equal(clockNote('2026-12-10', 90), null);
  });
});

test('dates and times, the way the church writes them', async t => {
  await t.test('dd/mm/yyyy, with the noughts', () => {
    assert.equal(ukDay('2026-12-10'), '10/12/2026');
    assert.equal(ukDay('2026-01-05'), '05/01/2026');
    assert.equal(ukDay(''), '');
  });

  await t.test('and the long way round, with the year on it', () => {
    assert.equal(ukLongDay('2026-12-10'), 'Thursday 10 December 2026');
    assert.equal(ukLongDay('2026-03-29'), 'Sunday 29 March 2026');
    assert.equal(ukLongDay('2026-12-10', { weekday: false }), '10 December 2026');
    assert.equal(ukLongDay('2026-12-10', { year: false }), 'Thursday 10 December');
  });

  await t.test('the 24-hour clock', () => {
    assert.equal(hhmm(0), '00:00');
    assert.equal(hhmm(1140), '19:00');
    assert.equal(hhmm(1439), '23:59');
  });

  await t.test('a day either side, even across the change', () => {
    assert.equal(addDays('2026-03-28', 1), '2026-03-29');
    assert.equal(addDays('2026-03-29', 1), '2026-03-30', 'the day the hour goes missing');
    assert.equal(addDays('2026-10-25', 1), '2026-10-26', 'and the day it comes back');
    assert.equal(addDays('2026-12-31', 1), '2027-01-01');
    assert.equal(addDays('2027-01-01', -1), '2026-12-31');
    assert.equal(addDays('2026-03-22', 7), '2026-03-29');
  });
});
