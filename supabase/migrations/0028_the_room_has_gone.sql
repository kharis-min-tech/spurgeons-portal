/* Spurgeons Hub — a letter for a room that is no longer there.
 *
 * Ruth, 28 December 2026: "if a room is deleted and people were requesting
 * that room, make sure theres an automatic email on rejection due to the
 * fact that the room was deleted/removed."
 *
 * Taking a room out now answers everything still waiting on it, and the
 * people waiting are told why. The letter they get cannot be the 'released'
 * one, because that says the room is free for anybody now and invites them
 * to book it again, and there is no room left to book. So it is its own
 * kind, and the outbox has to be allowed to record it.
 *
 * Nothing else changes. Every kind that was allowed before is still allowed:
 * the outbox is a record, and a record does not get rewritten.
 *
 * HOW TO RUN IT
 *   Supabase, SQL editor, paste the whole file, Run.
 */

begin;

alter table public.emails drop constraint emails_kind_check;
alter table public.emails add constraint emails_kind_check check (kind in (
  'booked', 'reminder', 'checkin', 'request', 'warning',
  'released', 'change', 'approval', 'series', 'digest', 'sign-in', 'waiting',
  'prayer', 'role', 'removed', 'roomgone'));

commit;
