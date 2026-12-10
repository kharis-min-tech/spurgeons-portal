/* One clock: Europe/London. GMT and BST only.
 *
 * Bookings are kept as a date and two wall-clock times, never an instant, so
 * 19:00 stays 19:00 across a clock change. The two hours a year with no
 * straight answer are handled here: the hour March skips (refused — a room
 * held then can never be checked into) and the hour October repeats (taken,
 * held for the first of the two). */

export const LONDON = 'Europe/London';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
                'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday',
                  'Friday', 'Saturday'];

const pad2 = n => String(n).padStart(2, '0');

/* Minutes ahead of UTC: 0 or 60. Asked of Intl rather than kept in a table,
 * so it stays right whatever Parliament does to the rule. */
export function offsetMinutes(at = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: LONDON, hour12: false,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit',
  }).formatToParts(at instanceof Date ? at : new Date(at));

  const p = {};
  for (const part of parts) p[part.type] = part.value;
  const asIfUtc = Date.UTC(+p.year, +p.month - 1, +p.day, (+p.hour) % 24, +p.minute);
  return Math.round((asIfUtc - (at instanceof Date ? at.getTime() : +at)) / 60000);
}

export const zoneName = (at = new Date()) => (offsetMinutes(at) === 60 ? 'BST' : 'GMT');

export function today(at = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: LONDON, year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(at instanceof Date ? at : new Date(at));
}

export function minutesNow(at = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: LONDON, hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(at instanceof Date ? at : new Date(at));
  const get = t => Number(parts.find(p => p.type === t)?.value || 0);
  return (get('hour') % 24) * 60 + get('minute');
}

/* A date and a wall-clock time as a moment: { at, exists, twice }. `at` is the
 * FIRST of two when the hour repeats. Both offsets are tried and checked by
 * converting back, which is what catches a time London never shows. */
export function wallClock(day, minutes) {
  const [y, m, d] = String(day).split('-').map(Number);
  if (!y || !m || !d) return { at: null, exists: false, twice: false };

  const asIfUtc = Date.UTC(y, m - 1, d, 0, Number(minutes) || 0);
  const hits = [];
  for (const offset of [60, 0]) {
    const at = new Date(asIfUtc - offset * 60000);
    if (offsetMinutes(at) === offset) hits.push(at);
  }
  return { at: hits[0] || null, exists: hits.length > 0, twice: hits.length > 1 };
}

export function clockChange(day) {
  const [y, m, d] = String(day).split('-').map(Number);
  if (!y || !m || !d) return null;
  const dawn = offsetMinutes(new Date(Date.UTC(y, m - 1, d, 0, 0)));
  const dusk = offsetMinutes(new Date(Date.UTC(y, m - 1, d, 23, 59)));
  if (dawn === dusk) return null;
  return dusk > dawn ? 'forward' : 'back';
}

/* The hour with no times in it, as minutes since midnight. UK: 01:00 to 02:00. */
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

/* Anchored at noon, so adding a day is never undone by an hour's difference. */
export function addDays(day, n) {
  const [y, m, d] = String(day).split('-').map(Number);
  const at = new Date(Date.UTC(y, m - 1, d, 12));
  at.setUTCDate(at.getUTCDate() + Number(n || 0));
  return at.toISOString().slice(0, 10);
}

/* Why a room cannot be held at this time, or null. An overnight meeting
 * finishes on the next day, so that is the day its finish is checked against. */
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

/* Which of the two 01:30s a booking got. Goes on the booking's record. */
export function clockNote(day, from) {
  const twice = repeatedHour(day);
  if (!twice || from < twice.from || from >= twice.to) return null;
  return `The clocks go back on ${ukLongDay(day)}, so ${hhmm(from)} comes ` +
         `round twice that night. The room is held for the first one, at ` +
         `${hhmm(from)} BST.`;
}

/* '2026-12-10' -> '10/12/2026'. For people. Everything stored, sent as JSON or
 * taken in a query string stays ISO. */
export function ukDay(day) {
  const [y, m, d] = String(day).split('-');
  return y && m && d ? `${pad2(+d)}/${pad2(+m)}/${y}` : '';
}

export function ukLongDay(day, { weekday = true, year = true } = {}) {
  const [y, m, d] = String(day).split('-').map(Number);
  if (!y || !m || !d) return '';
  const name = WEEKDAYS[new Date(Date.UTC(y, m - 1, d, 12)).getUTCDay()];
  return (weekday ? name + ' ' : '') + d + ' ' + MONTHS[m - 1] + (year ? ' ' + y : '');
}

export function hhmm(minutes) {
  const n = Math.max(0, Math.min(24 * 60 - 1, Math.round(Number(minutes) || 0)));
  return pad2(Math.floor(n / 60)) + ':' + pad2(n % 60);
}
