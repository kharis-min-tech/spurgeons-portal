/* Spurgeons Hub — turning database rows into what the screens already speak.
 *
 * The portal was built against arrays in a file, and it counts time in minutes
 * since midnight: 19:00 is 1140. The database keeps a date and two local times,
 * which is the right way to keep them — 19:00 in Room 2 is 19:00 whether or not
 * the clocks have gone back.
 *
 * Rather than change every screen, the translation happens here, in one place.
 */

/* Whatever shape a day arrives in, '2026-03-11' is what leaves. */
export const dayOf = v =>
  v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? '').slice(0, 10);

/* '19:00:00' -> 1140 */
export function minutesOf(time) {
  if (time == null) return null;
  const [h, m] = String(time).split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

/* 1140 -> '19:00' */
export function timeOf(minutes) {
  const n = Math.max(0, Math.min(24 * 60 - 1, Math.round(Number(minutes) || 0)));
  return String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0');
}

/* A Date -> '2026-12-09', in the church's own day rather than UTC's.
 * Without the timezone, a booking made at ten at night in March is filed
 * under tomorrow. */
export function isoDay(when, timezone = 'Europe/London') {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(when instanceof Date ? when : new Date(when));
}

/* Minutes since midnight, where the church is. */
export function minutesNow(when = new Date(), timezone = 'Europe/London') {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone, hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(when);
  const get = t => Number(parts.find(p => p.type === t)?.value || 0);
  return get('hour') * 60 + get('minute');
}

/* When a meeting actually finishes, counted from midnight on the day it
 * started. 23:00 to 01:00 is 1380 to 1500, not 1380 to 60. Every sum about
 * how long a room is held has to use this rather than the raw finish. */
export const endMinutes = b =>
  minutesOf(b.ends_at ?? b.to) + (b.ends_next_day || b.endsNextDay ? 24 * 60 : 0);

/* Is this person named on this booking?
 *
 * The house rule the whole of scan privacy hangs on: the booker, the person it
 * is being held for, and anybody who accepted an invite. Nobody else — invite
 * link or not. */
export function namedOn(row, who) {
  if (!row || !who) return false;
  if (row.booked_by === who.id) return true;
  if (row.holder && row.holder.trim().toLowerCase() === String(who.name).trim().toLowerCase()) return true;
  return Array.isArray(row.guest_ids) && row.guest_ids.includes(who.id);
}

export const isAdmin = who => !!who && (who.role === 'admin' || who.role === 'owner');

/* A booking, as a screen expects it — and only as much of it as this person
 * is allowed to be told.
 *
 * Whether somebody turned up is between them and the office. A group leader
 * sees the scan state of their own bookings and nobody else's. Everybody else
 * sees that the room is taken and until when, which is all they need to know
 * to find somewhere to meet.
 */
export function bookingFor(row, who) {
  const mine = isAdmin(who) || namedOn(row, who);
  return {
    id: row.id,
    on: dayOf(row.on_date),
    room: row.room_slug,
    from: minutesOf(row.starts_at),
    to: minutesOf(row.ends_at),
    // A meeting that runs past midnight finishes on the next day. The screens
    // need to know, or a watchnight service looks like a typo.
    ...(row.ends_next_day ? { endsNextDay: true } : {}),
    dept: row.dept_name || '',
    branch: row.branch_name || null,
    status: row.status,
    // Only the people entitled to it are told the name or the scan.
    by: mine ? row.booked_by_name : null,
    holder: mine ? (row.holder || null) : null,
    ...(mine && row.checked_in_at != null
        ? { checkInAt: minutesOf(row.checked_in_local) } : {}),
    ...(row.series_id ? { seriesId: row.series_id, seriesWeek: row.series_week } : {}),
    mine,
  };
}

export function requestFor(row) {
  return {
    id: row.id,
    on: dayOf(row.on_date),
    room: row.room_slug || null,
    typedRoom: row.typed_room || '',
    from: minutesOf(row.starts_at),
    to: minutesOf(row.ends_at),
    ...(row.ends_next_day ? { endsNextDay: true } : {}),
    dept: row.dept_name || '',
    by: row.requested_by_name,
    holder: row.holder || null,
    detail: row.detail || '',
    status: row.status,
    note: row.note || '',
    ruledBy: row.ruled_by_name || null,
    bookingId: row.booking_id || null,
  };
}

export function roomFor(row) {
  return {
    id: row.slug,
    name: row.name,
    seats: row.seats,
    facilities: row.facilities,
    photos: row.photos || [],
  };
}
