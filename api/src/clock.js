/* Spurgeons Hub — the church's clock.
 *
 * One timezone: Europe/London. Ruth, 10 Dec — GMT and BST and nothing else
 * for now. That is a decision worth writing down rather than a limitation to
 * apologise for: a church in one building keeps one clock, and every date on
 * every screen, in every email and in the register means the time on the wall
 * at Spurgeons Centre.
 *
 * Which is why this file exists. 'Europe/London' used to be spelled out in six
 * places, each with its own fallback, and a seventh place read it from the
 * settings table where somebody could have put anything at all. Now it is
 * here, once.
 *
 * The clock does not behave for two hours a year, and both of them are
 * Sundays:
 *
 *   the hour that never happens   Last Sunday in March, 01:00 GMT becomes
 *                                 02:00 BST. There is no 01:30 that night.
 *                                 A room booked for 01:30 can never be
 *                                 checked into, because that minute does not
 *                                 arrive — so asking for it is refused, with
 *                                 the reason in words.
 *
 *   the hour that happens twice   Last Sunday in October, 02:00 BST becomes
 *                                 01:00 GMT. 01:30 comes round twice, an hour
 *                                 apart. A booking for it is held for the
 *                                 first one, and said to be BST so nobody has
 *                                 to guess which.
 *
 * Everything else about the Hub is already safe from the clocks, and that is
 * not luck. A booking is kept as a date and two wall-clock times — not as an
 * instant — so Wednesday at 19:00 is 19:00 in March and 19:00 in July, and
 * the week after the clocks change needs no adjusting. Only the two hours
 * above have no honest wall-clock answer, and only they are handled here.
 *
 * Nothing in this file reads the machine it is running on. A Worker runs in
 * UTC and a laptop runs whatever the person set it to, and neither of those
 * is the church.
 */

export const LONDON = 'Europe/London';

/* The months and days, as they are said here. */
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
                'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday',
                  'Friday', 'Saturday'];

const pad2 = n => String(n).padStart(2, '0');

/* ------------------------------------------------------------ what is now */

/* How far ahead of UTC London is at a given instant, in minutes: 0 in winter,
 * 60 in summer. Worked out by asking what the clock there says and comparing
 * it with the clock in UTC, which needs no table of dates and is right for
 * every year, including the ones where Parliament changes the rule. */
export function offsetMinutes(at = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: LONDON, hour12: false,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit',
  }).formatToParts(at instanceof Date ? at : new Date(at));

  const p = {};
  for (const part of parts) p[part.type] = part.value;
  // Some versions of ICU say '24' for midnight rather than '00'.
  const asIfUtc = Date.UTC(+p.year, +p.month - 1, +p.day, (+p.hour) % 24, +p.minute);
  return Math.round((asIfUtc - (at instanceof Date ? at.getTime() : +at)) / 60000);
}

/* GMT or BST, for saying out loud. */
export const zoneName = (at = new Date()) => (offsetMinutes(at) === 60 ? 'BST' : 'GMT');

/* The church's day, as '2026-12-10'. A booking made at ten at night in
 * July belongs to that day, not to tomorrow in UTC. */
export function today(at = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: LONDON, year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(at instanceof Date ? at : new Date(at));
}

/* Minutes since midnight on the church's clock: 19:00 is 1140. */
export function minutesNow(at = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: LONDON, hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(at instanceof Date ? at : new Date(at));
  const get = t => Number(parts.find(p => p.type === t)?.value || 0);
  return (get('hour') % 24) * 60 + get('minute');
}

/* ------------------------------------------- a wall clock, and whether it is */

/* What a date and a wall-clock time mean as a moment in time.
 *
 * Returns { at, exists, twice }:
 *   at      the instant it happens — the FIRST of them if it happens twice,
 *           which is the one a room is held for. Null if it never happens.
 *   exists  false only in the hour the clocks skip in March.
 *   twice   true only in the hour that comes round again in October.
 *
 * Both offsets are tried and each is checked by converting back. That is what
 * makes this right without a table: a wall clock that London never shows
 * matches neither, and one it shows twice matches both.
 */
export function wallClock(day, minutes) {
  const [y, m, d] = String(day).split('-').map(Number);
  if (!y || !m || !d) return { at: null, exists: false, twice: false };

  const asIfUtc = Date.UTC(y, m - 1, d, 0, Number(minutes) || 0);
  const hits = [];
  // 60 first, so the first of a repeated hour is the one returned.
  for (const offset of [60, 0]) {
    const at = new Date(asIfUtc - offset * 60000);
    if (offsetMinutes(at) === offset) hits.push(at);
  }
  return { at: hits[0] || null, exists: hits.length > 0, twice: hits.length > 1 };
}

/* Does the clock change on this day, and which way? 'forward', 'back', or
 * null for the other 363 days. Worked out by comparing the offset at the
 * start of the day with the offset at the end of it. */
export function clockChange(day) {
  const [y, m, d] = String(day).split('-').map(Number);
  if (!y || !m || !d) return null;
  const dawn = offsetMinutes(new Date(Date.UTC(y, m - 1, d, 0, 0)));
  const dusk = offsetMinutes(new Date(Date.UTC(y, m - 1, d, 23, 59)));
  if (dawn === dusk) return null;
  return dusk > dawn ? 'forward' : 'back';
}

/* The hour with no times in it, on the day the clocks go forward: [60, 120)
 * in the UK, which is to say 01:00 up to but not including 02:00. Returned as
 * minutes since midnight so the booking rules can compare numbers, and null
 * on every other day. */
export function missingHour(day) {
  if (clockChange(day) !== 'forward') return null;
  for (let minute = 0; minute < 24 * 60; minute++) {
    if (!wallClock(day, minute).exists) {
      let end = minute;
      while (end < 24 * 60 && !wallClock(day, end).exists) end++;
      return { from: minute, to: end };
    }
  }
  return null;
}

/* The hour that comes round twice, on the day the clocks go back. */
export function repeatedHour(day) {
  if (clockChange(day) !== 'back') return null;
  for (let minute = 0; minute < 24 * 60; minute++) {
    if (wallClock(day, minute).twice) {
      let end = minute;
      while (end < 24 * 60 && wallClock(day, end).twice) end++;
      return { from: minute, to: end };
    }
  }
  return null;
}

/* The day after, and the day before. Anchored at noon so adding a day is
 * never undone by an hour's difference. */
export function addDays(day, n) {
  const [y, m, d] = String(day).split('-').map(Number);
  const at = new Date(Date.UTC(y, m - 1, d, 12));
  at.setUTCDate(at.getUTCDate() + Number(n || 0));
  return at.toISOString().slice(0, 10);
}

/* ------------------------------------------- the two hours a year it matters */

/* Is there anything wrong with holding a room at this wall-clock time on this
 * day? A sentence to say to the person if so, and null the rest of the year.
 *
 * `from` and `to` are minutes since midnight. An overnight meeting finishes on
 * the following day, so that is the day its finish is checked against.
 *
 * Only the hour the clocks skip is refused, and refusing it is kinder than
 * taking it: a room booked for a time that never arrives can never be checked
 * into, so the Hub would hold it, warn about it, and release it as absent for
 * a meeting nobody could have been late for.
 */
export function clockTrouble(day, from, to, { overnight = false } = {}) {
  const inside = (hour, minute) => hour && minute >= hour.from && minute < hour.to;
  const words = (onDay, hour, asked) =>
    `The clocks go forward on ${ukLongDay(onDay)}, so there is no ` +
    `${hhmm(asked)} that night — the hour from ${hhmm(hour.from)} to ` +
    `${hhmm(hour.to)} does not happen at all. Ask for a time before ` +
    `${hhmm(hour.from)}, or from ${hhmm(hour.to)}.`;

  const gap = missingHour(day);
  if (inside(gap, from)) return words(day, gap, from);
  if (!overnight && inside(gap, to)) return words(day, gap, to);

  if (overnight) {
    const morning = addDays(day, 1);
    const next = missingHour(morning);
    if (inside(next, to)) return words(morning, next, to);
  }
  return null;
}

/* The other one: the hour that comes round twice. Nothing is refused — 01:30
 * does happen, it happens twice — but which one is meant should not be left
 * for somebody to guess, so it is said, and it goes on the booking's record.
 * Returns a sentence, or null. */
export function clockNote(day, from) {
  const twice = repeatedHour(day);
  if (!twice || from < twice.from || from >= twice.to) return null;
  return `The clocks go back on ${ukLongDay(day)}, so ${hhmm(from)} comes ` +
         `round twice that night. The room is held for the first one, at ` +
         `${hhmm(from)} BST.`;
}

/* ------------------------------------------------------- how a date is written */

/* '2026-12-10' -> '10/12/2026'. The way the church writes a date, and the way
 * a spreadsheet opened in this country reads one back. Everything the API
 * stores, sends as JSON or takes in a query string stays as '2026-12-10',
 * which sorts properly and cannot be read two ways; this is for the places a
 * person looks. */
export function ukDay(day) {
  const [y, m, d] = String(day).split('-');
  return y && m && d ? `${pad2(+d)}/${pad2(+m)}/${y}` : '';
}

/* 'Thursday 10 December 2026', for a letter or a screen. The year is there on
 * purpose: an email about 'Sunday 4 January' in late December has had people
 * turn up a year early. */
export function ukLongDay(day, { weekday = true, year = true } = {}) {
  const [y, m, d] = String(day).split('-').map(Number);
  if (!y || !m || !d) return '';
  const name = WEEKDAYS[new Date(Date.UTC(y, m - 1, d, 12)).getUTCDay()];
  return (weekday ? name + ' ' : '') + d + ' ' + MONTHS[m - 1] + (year ? ' ' + y : '');
}

/* 1140 -> '19:00'. The 24-hour clock, which is what the church uses. */
export function hhmm(minutes) {
  const n = Math.max(0, Math.min(24 * 60 - 1, Math.round(Number(minutes) || 0)));
  return pad2(Math.floor(n / 60)) + ':' + pad2(n % 60);
}
