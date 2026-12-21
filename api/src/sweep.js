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
    /* Addresses that let themselves in and never answered their code. The
       column arrives with migration 0026; until that is run it is simply
       not there, and nothing here should mind. */
    halfSignedIn: out.half_signed_in ?? 0,
    keptFor: { requests: out.kept_requests, register: out.kept_register },
  };
}

/* Let go of every booking whose grace period has run out with nobody in the
 * room. The minute timer calls this, and so does a scan, so a door does not
 * have to wait for the next minute to notice the room is free.
 *
 * `when` is for the checks only, and defaults to this moment. The sweep works
 * from where the clock is, so a test that wants a room forty minutes overdue
 * needs a day with forty minutes behind it — and at twenty past midnight there
 * is no such day. Rather than have the checks pass or fail by the hour they
 * are run at, they hand it a time. Nothing in the Worker passes one. */
export async function releaseUnscanned(sql, env, when) {
  const rows = await sql`select key, value from public.settings`;
  const settings = Object.fromEntries(rows.map(r => [r.key, r.value]));
  const grace = Number(settings.grace_minutes ?? 15);

  /* Wall clock against wall clock, so the week the clocks change needs
     nothing done to it. */
  const at = when || new Date();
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
      who: null,
      note: `Nobody scanned within ${grace} minutes of the start, ` +
            `so the room went back to free.`,
    });
    await tell(sql, env, 'released', row.id);
  }
  return { released: letGo.length, grace, today, now, rightNow };
}

/* When the building is awake.
 *
 * Nothing the sweep does can happen while the church is shut: a room cannot
 * be let go for not being scanned into at four in the morning, because
 * nothing starts then. Checking anyway meant opening a database connection
 * sixty times an hour, all night, to be told nothing. Ruth, 15 December:
 * "this will be an expensive thing as it will always be querying pulling
 * data, we could just pull and update as needed." */
const AWAKE_FROM = 6 * 60;         // 06:00
const AWAKE_UNTIL = 23 * 60;       // 23:00

export async function sweep(env, ctx, when) {
  const clock = minutesNow(when || new Date());
  if (clock < AWAKE_FROM || clock >= AWAKE_UNTIL) {
    return { released: 0, warned: 0, asleep: true };
  }
  return withDb(env, ctx, async sql => {
    const freed = await releaseUnscanned(sql, env, when);
    const { grace, today, now, rightNow } = freed;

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

    /* The housekeeping. Once a day, in the first run after the building
       wakes: these are about days passing, and a delete that finds nothing
       is the same answer however often it is asked for. It used to go on
       `now % 60 === 7`, which a sweep running every five minutes would land
       on only by luck. */
    const tidied = now < AWAKE_FROM + 5 ? await tidyUp(sql) : null;

    return { released: freed.released, warned: warn.length,
             ...(tidied ? { tidied } : {}), at: `${today} ${rightNow}` };
  });
}
