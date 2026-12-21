/* A fresh start: everything the building has done, cleared out.
 *
 * Ruth, 21 December 2026, looking at December's testing on the calendar and
 * in the log: "remove the fake data old data now in the logs section and
 * calendar ... i need a fresh start."
 *
 * WHAT THIS CLEARS
 *   every booking, and with it the log and the guest list that hang off it
 *   every scheduled plan
 *   every request, answered or still waiting
 *   every prayer sign-up
 *   every line of the log, including ones whose booking has already gone
 *   the record of emails the portal has sent
 *
 * WHAT THIS KEEPS
 *   people, and who is an admin or an owner
 *   rooms, their photographs, their door cards and their rules
 *   departments and branches
 *   every setting: the grace period, when check-in opens, how long things
 *   are kept
 *
 * It cannot be undone. There is no copy of a deleted booking anywhere.
 *
 * HOW TO RUN IT
 *   Supabase, SQL editor, paste the whole file, Run. It counts what is there
 *   first and what is left afterwards, so the two tables it prints are the
 *   proof it did what it said.
 *
 * It runs as the owner, not as the API's login. The API has never been
 * allowed to delete a booking (0002_api_login.sql) and still is not: that
 * promise is about the running portal, not about the church's own hand on
 * its own database.
 */

begin;

/* What is there now. */
create temporary table before_this on commit drop as
  select 'bookings'        as what, count(*)::bigint as rows from public.bookings
  union all select 'scheduled plans', count(*) from public.recurring_bookings
  union all select 'requests',        count(*) from public.requests
  union all select 'prayer sign-ups', count(*) from public.prayer_signups
  union all select 'log entries',     count(*) from public.booking_events
  union all select 'emails sent',     count(*) from public.emails
  union all select 'people (kept)',   count(*) from public.people
  union all select 'rooms (kept)',    count(*) from public.rooms;

select what as "before", rows from before_this order by what;

/* The log first, by its own hand.
 *
 * Deleting the bookings would take most of it with them, because every entry
 * hangs off a booking or a request and both cascade. Most, not all: an entry
 * can outlive nothing, but one written against a request that has already
 * been swept away is gone from the chain. Clearing the table outright is the
 * only way to be sure the Logs screen comes up empty. */
delete from public.booking_events;

/* The record of what was sent. Emails point at bookings and requests with
   'on delete set null', so they would otherwise survive the clear-out as a
   list of messages about meetings that no longer exist. */
delete from public.emails;

/* Prayer sign-ups are their own thing, not bookings, and nothing cascades
   them. */
delete from public.prayer_signups;

/* Requests, answered and unanswered alike. */
delete from public.requests;

/* Bookings, and with them booking_guests, which cascades. */
delete from public.bookings;

/* And the scheduled plans. After the bookings, because a booking points at
   its plan and the plan would otherwise be held by it. */
delete from public.recurring_bookings;

/* What is left. Every count above should be nought except the two marked
   (kept), which must not have moved at all. */
select 'bookings'        as "after", count(*)::bigint as rows from public.bookings
union all select 'scheduled plans', count(*) from public.recurring_bookings
union all select 'requests',        count(*) from public.requests
union all select 'prayer sign-ups', count(*) from public.prayer_signups
union all select 'log entries',     count(*) from public.booking_events
union all select 'emails sent',     count(*) from public.emails
union all select 'people (kept)',   count(*) from public.people
union all select 'rooms (kept)',    count(*) from public.rooms
order by 1;

/* Nothing has been written yet. Read the two tables above, and only then: */
commit;

/* If anything looks wrong, run `rollback;` instead and nothing will have
   happened. */
