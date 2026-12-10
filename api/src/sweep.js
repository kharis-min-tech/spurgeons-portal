/* Spurgeons Hub — the grace period, run by the church rather than by a browser.
 *
 * A room booked and not scanned into goes back to free after the grace period.
 * In the prototype that was done by whichever browser happened to be open,
 * which meant two things, both bad: the answer depended on who had the portal
 * up, and a Sunday morning with nobody's laptop open meant the room never
 * freed at all.
 *
 * So it is done here, on a timer the Worker runs, every minute. Nobody has to
 * be watching. The entry in booking_events has no actor, which the schema
 * allows on purpose: the portal itself acted, and nobody pressed anything.
 */

import { withDb } from './db.js';
import { record } from './record.js';
import { tell } from './notify.js';
import { timeOf } from './shape.js';
import { today as churchDay, minutesNow } from './clock.js';

/* What the church has decided not to keep.
 *
 * An answered request is the conversation that led to a booking. The booking
 * is the record; nobody needs a year of the conversations, so they go after
 * the fortnight the church set.
 *
 * The register goes back four hundred days — a little over a year, so last
 * Christmas and last Easter are both still there to compare against — and
 * then it goes too. A church should not hold who was in which room for ever
 * without having decided to.
 *
 * Both numbers are the church's, on the Door codes screen.
 */
async function tidyUp(sql) {
  /* One call, no arguments. The deleting is done by a function in the
     database that runs with the owner's rights and reads the church's own
     settings — see 0012. The API's own login still cannot delete a booking,
     which is the promise 0002 made and this keeps.

     A sweep that cannot be aimed cannot be aimed at today. */
  const [out] = await sql`select * from public.tidy_old_records()`;
  return {
    requests: out.requests, bookings: out.bookings,
    codes: out.codes, handshakes: out.handshakes, sessions: out.sessions,
    devices: out.devices,
    keptFor: { requests: out.kept_requests, register: out.kept_register },
  };
}

export async function sweep(env, ctx) {
  return withDb(env, ctx, async sql => {
    const rows = await sql`select key, value from public.settings`;
    const settings = Object.fromEntries(rows.map(r => [r.key, r.value]));
    const grace = Number(settings.grace_minutes ?? 15);

    /* The church's clock, which is GMT or BST and nothing else. The sweep
       compares wall clock with wall clock — 19:00 against 19:00 — so the
       week the clocks change needs nothing done to it. See clock.js. */
    const at = new Date();
    const today = churchDay(at);
    const now = minutesNow(at);

    /* A booking is let go when the grace period has run out and nobody has
       scanned — but not once it has finished, because releasing a meeting
       that is already over helps nobody and clutters the record. */
    const late = timeOf(Math.max(0, now - grace));
    const rightNow = timeOf(now);

    const letGo = await sql`
      update public.bookings
         set status = 'released', released_at = now()
       where on_date = ${today}
         and status = 'booked'
         and checked_in_at is null
         and starts_at <= ${late}
         and ends_at > ${rightNow}
      returning id`;

    for (const row of letGo) {
      await record(sql, {
        bookingId: row.id,
        action: 'released',
        who: null,                                   // the portal itself
        note: `Nobody scanned within ${grace} minutes of the start, ` +
              `so the room went back to free.`,
      });
      await tell(sql, env, 'released', row.id);
    }

    /* The warning, a few minutes before. Sent once — the record of having
       sent it is what stops it going again, so there is no flag to keep. */
    const warnAt = Math.max(1, Math.min(5, Math.round(grace / 3)));
    const soon = timeOf(Math.max(0, now - (grace - warnAt)));
    const warn = await sql`
      select b.id from public.bookings b
       where b.on_date = ${today}
         and b.status = 'booked'
         and b.checked_in_at is null
         and b.starts_at <= ${soon}
         and b.ends_at > ${rightNow}
         and not exists (
           select 1 from public.emails e
            where e.booking_id = b.id and e.kind = 'warning')`;

    for (const row of warn) await tell(sql, env, 'warning', row.id);

    /* The housekeeping. Once an hour rather than once a minute: these are
       about days passing, and running a delete sixty times an hour to find
       nothing is sixty times the work for the same answer. */
    const tidied = now % 60 === 7 ? await tidyUp(sql) : null;

    return { released: letGo.length, warned: warn.length,
             ...(tidied ? { tidied } : {}), at: `${today} ${rightNow}` };
  });
}
