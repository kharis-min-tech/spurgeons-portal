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
export { hhmm as timeOf } from './clock.js';

/* One clock, in clock.js. Passed through under the names the screens use. */
export { today as isoDay, minutesNow } from './clock.js';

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

/* The onsite team reads the building and books nothing. Ruth, 26 December.
   Kept here as well as in http.js so the route files can ask for it beside
   isAdmin, which is where every other 'who may' question is asked. */
export const mayBook = who => !!who && who.role !== 'viewer';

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
    // "in use" means somebody scanned. That is the office's to know, and the
    // people named on the booking. Everybody else is told the room is booked.
    status: !mine && row.status === 'in-use' ? 'booked' : row.status,
    // Only the people entitled to it are told the name or the scan.
    by: mine ? row.booked_by_name : null,
    /* Whether the person reading this is the one who made it. Their own
       business, so it is told to everybody about their own bookings and to
       nobody about anybody else's — it says nothing a viewer does not
       already know. Worked out from the id rather than the name, because two
       people called John Mensah are two people. Ruth, 21 December: "just put
       'made by you'". */
    byMe: row.booked_by === who.id,
    holder: mine ? (row.holder || null) : null,
    /* Who else is named on it. The same rule as the booker's name: the people
       on the booking, and the office. Everybody else is told the room is
       taken and no more. */
    guests: mine ? (row.guest_names || []) : [],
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
    /* Who may book it, and what the church actually uses it for. Both are the
       room's own, and both are told to everybody: somebody who can see that
       the hall is the office's to book stops asking for it, and somebody who
       can see Room 4 is the toddlers' room on Sunday stops booking over
       them. Neither is a secret. */
    bookableBy: row.bookable_by || 'anyone',
    usedFor: row.used_for || '',
    /* Open to the building, or closed. The Rooms screen draws this as a
       switch, so it has to come back as a plain yes or no rather than being
       guessed at from which list the room arrived in. */
    open: row.active !== false,
  };
}

/* A prayer sign-up, as a screen expects it — and only as much of it as this
 * person is allowed to be told.
 *
 * The same rule the scan state keeps. The office sees everything, and so does
 * the person who put their own name down. Everybody else is told that prayer
 * is happening, when, where, and how many are coming — enough to decide to
 * come and join — and never a name, never a way to contact anybody, and never
 * what somebody would like prayer for.
 */
export function prayerFor(row, who) {
  /* Two different questions, and the office makes them different. 'yours' is
     whose sign-up it is. 'mine' is whether this person may read what is
     written on it — which an admin may, on everybody's. Running the two
     together put the whole church's sign-ups under 'You are coming' on an
     admin's screen. */
  const yours = !!who && row.person_id === who.id;
  const mine = isAdmin(who) || yours;
  return {
    id: row.id,
    on: dayOf(row.on_date),
    from: minutesOf(row.starts_at),
    to: minutesOf(row.ends_at),
    room: row.room_slug || null,
    howMany: row.how_many,
    status: row.status,
    firstTime: !!row.first_time,
    at: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at,
    /* Whether the church's own diary has since taken that room at that time.
       Not private: that a room is booked is something everybody is told
       anyway, and somebody who is about to make the journey needs it most. */
    roomInUse: !!row.room_in_use,
    // Only the people entitled to it are told who, how to reach them, or why.
    name: mine ? row.name : null,
    contact: mine ? (row.contact || '') : null,
    focus: mine ? (row.focus || '') : null,
    // the office's note to itself: not even the person it is about
    note: isAdmin(who) ? (row.office_note || '') : null,
    notedBy: isAdmin(who) ? (row.noted_by_name || null) : null,
    // what the office said when it answered, and who answered
    said: mine ? (row.decision_note || '') : null,
    ruledBy: mine ? (row.ruled_by_name || null) : null,
    yours,
    mine,
  };
}
