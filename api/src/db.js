/* Spurgeons Hub — the way in to the database.
 *
 * One place that knows how to open a connection, and one place that turns a
 * refusal from Postgres into a sentence a person can read. Nothing else in the
 * API talks to postgres.js directly.
 */

import postgres from 'postgres';

/* A booking is a date and two local times, not an instant: Room 2 at 19:00 is
 * 19:00 whether or not the clocks have gone back. Left alone, the driver turns
 * a DATE into a JavaScript Date, which is an instant, and then the answer
 * depends on where the reader is standing. Kept as text, '2026-03-11' stays
 * '2026-03-11' from the database to the screen.
 *
 * Exported so that anything else opening a connection — the tests — sees the
 * same shapes the portal does. Two different ideas of what a date is, in one
 * codebase, is how a booking ends up on the wrong day. */
export const PLAIN_DAYS_AND_TIMES = {
  date: { to: 1082, from: [1082], serialize: x => x, parse: x => x },
  time: { to: 1083, from: [1083], serialize: x => x, parse: x => x },
  /* An id is a number, and arrives as one.
   *
   * Every id in this database is `bigint generated always as identity`, and
   * the driver hands a bigint back as a *string* — which is right in general,
   * because a bigint can hold numbers JavaScript cannot. Ours never will: the
   * church would need nine thousand million million bookings.
   *
   * Left as strings they went out over the wire as "77", and every screen that
   * compares an id with === quietly stopped matching. Nothing threw. Pressing
   * a booking in the Register did nothing at all, and so did approving a room
   * from Approvals, because both find a row by id. The checks never saw it:
   * their sample building is written here, in JavaScript, with real numbers.
   *
   * Found 12 December, after Ruth said three times that pressing a booking did
   * nothing and I kept looking at the screens.
   */
  bigint: { to: 20, from: [20], serialize: x => String(x), parse: x => Number(x) },
};

/* Open a connection for one request.
 *
 * Supabase puts a pooler in front of Postgres, and we go through it rather
 * than straight at the database. A Worker can be running in dozens of places
 * at once; without the pooler those would be dozens of real connections and
 * the database would fall over long before the church noticed.
 *
 * Two settings are not optional in front of that pooler:
 *
 *   prepare: false  — the pooler hands a different connection to the next
 *                     query, so a statement prepared on one is missing on the
 *                     next. Leaving this on gives 'prepared statement does not
 *                     exist' under load and never in testing.
 *   max: 1          — one connection per request. The pooler does the sharing;
 *                     a pool inside a pool only wastes connections.
 *
 * The caller must close it. `withDb` below does that, so use that instead.
 */
export function openDb(env) {
  const url = env.SEATS_DATABASE_URL;
  if (!url) throw new Error('SEATS_DATABASE_URL is not set on this Worker.');

  return postgres(url, {
    prepare: false,
    max: 1,
    idle_timeout: 20,
    /* Short on purpose. A pooler that is going to answer answers in well
       under a second, so waiting ten is only ever waiting on one that will
       not. withDb tries three times, and three short goes must not add up
       to longer than the one long go they replaced: Ruth, 28 December,
       "openong a room is so long and hard to do, idk why, it should be
       fast." That was me, tripling the worst case. */
    connect_timeout: 3,
    // Dates stay dates. See PLAIN_DAYS_AND_TIMES above.
    types: PLAIN_DAYS_AND_TIMES,
    onnotice: () => {},
  });
}

/* Run some work against the database and always close afterwards.
 *
 * `ctx` is the Worker's execution context. Closing is handed to it so the
 * answer goes back to the screen without waiting for the socket to shut.
 */
/* The pooler not answering. Not a fault in anything the portal did, and not
 * a reason to tell somebody signing in that something went wrong at our
 * end. */
export const isReachProblem = err => {
  const code = String(err?.code || '');
  return code === 'CONNECT_TIMEOUT' || code === 'ECONNREFUSED' ||
         code === 'ECONNRESET' || code === 'ETIMEDOUT' ||
         code === 'ENOTFOUND' || code === 'CONNECTION_CLOSED' ||
         code === 'CONNECTION_ENDED' || code === 'CONNECTION_DESTROYED';
};

const HOW_MANY_GOES = 3;

/* `open` is how a connection is made, and is only ever passed in by the
   checks: a pooler that drops one connection in six cannot be asked to do
   it on demand, so the checks hand in one that does. */
export async function withDb(env, ctx, work, open = openDb) {
  const shut = sql => {
    if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(sql.end({ timeout: 5 }));
    else return sql.end({ timeout: 5 });
  };

  /* Supabase's pooler drops perhaps one connection in six, and when it does
   * the socket never opens at all. Ruth, 28 December 2026: "cant log in
   * anymore." Signing in was working five times out of six and failing the
   * sixth, which reads as broken rather than as flaky, because the sixth is
   * the one you remember.
   *
   * The connection is made here, before any of the work, and tried again if
   * it will not open. That is what makes trying again safe: nothing has run
   * yet, so there is nothing to run twice. A connection that drops later, in
   * the middle of the work, is not retried and must not be, because by then
   * something may already have been written.
   */
  let sql = null, last = null;
  for (let go = 0; go < HOW_MANY_GOES; go++) {
    const tryThis = open(env);
    try {
      await tryThis`select 1`;
      sql = tryThis;
      break;
    } catch (err) {
      last = err;
      await shut(tryThis);
      if (!isReachProblem(err)) break;
      // A moment, growing, rather than three goes at the same bad second.
      if (go < HOW_MANY_GOES - 1) {
        await new Promise(go2 => setTimeout(go2, 120 * (go + 1)));
      }
    }
  }
  if (!sql) throw last;

  try {
    return await work(sql);
  } finally {
    await shut(sql);
  }
}

/* What the database refused, in the church's own words.
 *
 * Every rule worth stating lives in the schema as a named constraint. When one
 * fires, the person booking should be told what happened in the building, not
 * shown the name of a constraint. Anything not named here is a fault in the
 * API, not something the person did, and is reported as one.
 */
const REFUSALS = {
  door_cards_one_live_per_room:
    'There is already a card out for that room. Printing a new one stops the old one, ' +
    'so print again rather than making a second.',

  bookings_no_double_booking:
    'That room is already taken for part of that time.',
  bookings_ends_after_start:
    'The finish time has to be after the start time, unless the meeting runs past midnight.',
  bookings_not_longer_than_a_day:
    'A booking cannot run for more than a day.',
  requests_ends_after_start:
    'The finish time has to be after the start time.',
  recurring_ends_after_start:
    'The finish time has to be after the start time.',
  recurring_start_matches_weekday:
    'The first date is not the weekday the plan is for.',
  bookings_in_use_needs_checkin:
    'A room cannot be in use until somebody has checked in.',
  bookings_pending_has_no_checkin:
    'A booking still waiting for an answer cannot be checked into.',
  bookings_series_week_paired:
    'A week of a plan has to belong to a plan.',
  bookings_approval_paired:
    'An approval has to say who gave it and when.',
  requests_names_a_room:
    'The request has to name a room.',
  requests_ruling_paired:
    'An answer has to say who gave it and when.',
  requests_answered_has_ruling:
    'An answered request has to say who answered it.',
  booking_events_has_a_subject:
    'Something happened, but not to any booking or request.',
  people_role_check:
    'A person is a viewer, a user, an admin or an owner.',
  people_ikharis_role_check:
    'iKharis sent a role the Hub does not know what to do with.',
  booking_events_actor_role_check:
    'The record cannot say somebody held a role the church does not have.',
  departments_name_key:
    'There is already a department with that name.',
  branches_name_key:
    'There is already a branch with that name.',
  rooms_slug_key:
    'There is already a room with that short name.',
  people_email_key:
    'Somebody is already using that email address.',
  people_ikharis_key:
    'That iKharis account is already linked to somebody else.',
  booking_guests_pkey:
    'They are already named on that booking.',

  // Signing in.
  people_password_is_for_admins:
    'Only an admin or an owner has a password. Everybody else signs in with a code.',
  people_password_paired:
    'A password has to say when it was set.',
  auth_codes_expires_after_making:
    'A code has to last longer than no time at all.',
  sessions_ending_paired:
    'A sign-in that ended has to say why.',
  sessions_expires_after_making:
    'A sign-in has to last longer than no time at all.',
  sessions_token_hash_key:
    'That sign-in already exists.',
  remembered_devices_forgetting_paired:
    'A device the Hub has forgotten has to say why.',
  remembered_devices_expires_after_making:
    'A remembered device has to be remembered for longer than no time at all.',
  remembered_devices_token_hash_key:
    'That device is already remembered.',
  emails_kind_check:
    'The portal has no template for that kind of email.',

  // Signing in with iKharis.
  people_ikharis_linked_paired:
    'A link to iKharis has to say when it was made.',
  sso_handshakes_state_key:
    'That sign-in has already been started.',
  sso_handshakes_expires_after_making:
    'A sign-in has to last longer than no time at all.',
  sso_handshakes_one_ending:
    'A sign-in either worked or it did not, never both.',
  room_photos_is_a_picture:
    'A room photograph has to be a JPEG, a PNG or a WebP.',
  room_photos_key_is_unguessable:
    'That is not a photograph this portal wrote.',
  room_photos_a_sensible_size:
    'That photograph is too big. Two megabytes is the limit.',
  room_photos_key_unique:
    'That photograph has already been stored.',
  share_links_token_key:
    'That link already exists.',
  share_links_token_is_unguessable:
    'That is not a link this portal made.',
  share_links_revoking_paired:
    'Taking a link back has to say who did it.',
  share_links_expires_after_making:
    'A link has to last longer than no time at all.',

  // The Utility log.
  utility_kinds_name_key:
    'There is already a utility with that name.',
  utility_readings_one_a_day:
    'That meter already has a reading for that day. Change that one rather than adding a second.',
  utility_reading_photo_whole:
    'A photograph of a meter has to say what kind of picture it is.',
  utility_reading_removed_paired:
    'A reading taken out has to say who took it out and when.',
  utility_bill_period:
    'A bill cannot end before it starts.',
  utility_bill_photo_whole:
    'A photograph of a bill has to say what kind of picture it is.',
  utility_bill_removed_paired:
    'A bill taken out has to say who took it out and when.',
  share_links_points_somewhere:
    'A link has to point at something.',
  people_demo_is_never_an_owner:
    'A demo account signs in by typing the address, so it can never be an Owner.',
  people_demo_has_no_password:
    'A demo account has nothing to prove, so it has no password.',
  people_barring_paired:
    'Barring somebody has to say who did it.',
  people_barred_cannot_sign_in:
    'Somebody who has been barred cannot be signed in at the same time.',

  // Coming in to pray.
  prayer_ends_after_start:
    'The finish time has to be after the start time.',
  prayer_note_paired:
    'A note from the office has to say who wrote it and when.',
  prayer_status_is_one_of_four:
    'A prayer booking is waiting, coming, declined or cancelled, and nothing else.',
  prayer_ruling_paired:
    'An answer has to say who gave it and when.',
  prayer_declined_says_why:
    'Say why, so they know where they stand.',

  rooms_bookable_by_is_one_of_two:
    'A room is bookable by anyone or by the office only, and nothing else.',
};

/* Turn a postgres.js error into something to send back.
 *
 * Returns { status, message } — 409 when the church's own rules refused it,
 * 500 when the API asked for something impossible.
 */
export function explainRefusal(err) {
  const name = err && (err.constraint_name || err.constraint);

  /* A table that is not there means a migration has not been run. That is a
     setting-up job, not a fault in the portal, and saying 'something went
     wrong at our end' sends whoever is looking at it hunting in the wrong
     place. Say which piece is missing. */
  /* 42P01 is a table that is not there, 42703 a column. Both mean the same
     thing in practice: a migration has not been run. They are different codes
     because a half-applied set of migrations usually trips the column one
     first — the table exists, but something newer added a field to it. */
  if (err && (err.code === '42P01' || err.code === '42703')) {
    const m = /relation "([a-z_.]+)" does not exist/i.exec(String(err.message || ''))
           || /column ([a-z_.]+) does not exist/i.exec(String(err.message || ''))
           || /column "([a-z_.]+)"/i.exec(String(err.message || ''));
    return {
      status: 503,
      message: 'The portal is not finished being set up. A database step is ' +
               'still to be run' + (m ? ` — nothing has made "${m[1]}" yet` : '') + '.',
      setup: true,
    };
  }
  if (err && err.code === '42501') {
    return { status: 503,
             message: 'The portal is not allowed to do that in the database yet. ' +
                      'A permissions step is still to be run.',
             setup: true };
  }
  if (name && REFUSALS[name]) {
    return { status: 409, message: REFUSALS[name], rule: name };
  }
  // 23xxx is Postgres saying 'that breaks a rule'. If we get one we have not
  // named, the schema has a rule the API never learned to explain.
  if (err && typeof err.code === 'string' && err.code.startsWith('23')) {
    return {
      status: 409,
      message: 'The portal cannot do that.',
      rule: name || err.code,
      unnamed: true,
    };
  }
  /* The database could not be reached at all, after trying more than once.
     Nothing the person did caused it and nothing they can do will fix it,
     but trying again in a moment usually works, so say that rather than
     leaving them staring at a wall. */
  if (isReachProblem(err)) {
    return {
      status: 503,
      message: 'The portal could not reach its database just then. ' +
               'Try again in a moment.',
      reach: true,
    };
  }
  return { status: 500, message: 'Something went wrong at our end.' };
}

export { REFUSALS };
