/* Spurgeons Hub — four roles: Viewer, User, Admin, Owner.
 *
 * Ruth, 26 December 2026: "make sure also a Viewer can see the bookings
 * calendar (the onsite team) and a User make and cancel bookings."
 *
 * What the church actually has is two kinds of person below the office, and
 * the old names did not say which was which. 'member' meant somebody who
 * books, and 'leader' meant the same thing again, because the check for it
 * was written and never called.
 *
 *   viewer  the onsite team. Sees the calendar and the rooms, and books
 *           nothing. There was no such role before, and the people who need
 *           it were being made members, which let them ask for rooms.
 *   user    makes and cancels their own bookings. This is what 'member' and
 *           'leader' both already were, under two names.
 *   admin   the office: answers asks, books without waiting, runs the rooms.
 *   owner   an admin who can also appoint admins.
 *
 * Nobody loses anything here. Every member and every group leader becomes a
 * user, which is what they could already do. Viewer is new and nobody is put
 * into it by this migration.
 */

begin;

/* Both old names stay allowed for the length of this migration, so the rows
   can be read before they are rewritten. The constraint is tightened at the
   end, once there is nothing left under the old names. */
alter table public.people
  drop constraint if exists people_role_check;
alter table public.people
  add constraint people_role_check
  check (role in ('viewer', 'user', 'member', 'leader', 'admin', 'owner'));

/* The role somebody held at the time is written onto every entry in the
   record, and that column has its own list. An entry written by a user has
   to be allowed to say so. 'member' and 'leader' stay allowed for good here:
   the record is history, and history does not get rewritten. */
alter table public.booking_events
  drop constraint if exists booking_events_actor_role_check;
alter table public.booking_events
  add constraint booking_events_actor_role_check
  check (actor_role in ('viewer', 'user', 'member', 'leader', 'admin', 'owner', 'system'));

/* Everybody who books becomes a user. */
update public.people
   set role = 'user'
 where role in ('member', 'leader');

/* And now nobody can be made one of the old ones again. */
alter table public.people
  drop constraint people_role_check;
alter table public.people
  add constraint people_role_check
  check (role in ('viewer', 'user', 'admin', 'owner'));

alter table public.people
  alter column role set default 'user';

/* The role iKharis last told us somebody held, kept beside our own so the two
   can be compared. It is written from the same word the door works out, so it
   has to accept the same list. */
alter table public.people
  drop constraint if exists people_ikharis_role_check;
alter table public.people
  add constraint people_ikharis_role_check
  check (ikharis_role is null
         or ikharis_role in ('viewer', 'user', 'member', 'leader', 'admin'));


/* The nightly tidy clears out an address that let itself in and never
   answered its code. It looked for role = 'member', which nobody is any
   more, so from today it would have cleared out nothing at all. Same
   function, one word different. */
/* The return type may be changing, so the old one has to go first. This was
   written as a plain 'create or replace', which works only on a database
   where 0026 has already run and the columns happen to match. Ruth,
   28 December 2026, running it on one where 0026 had not:
   "cannot change return type of existing function". */
drop function if exists public.tidy_old_records();

create or replace function public.tidy_old_records()
returns table (
  requests integer, bookings integer, codes integer,
  handshakes integer, sessions integer, half_signed_in integer,
  kept_requests integer, kept_register integer
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  keep_requests integer := coalesce(
    (select (value #>> '{}')::integer from public.settings where key = 'request_keep_days'), 14);
  keep_register integer := coalesce(
    (select (value #>> '{}')::integer from public.settings where key = 'register_keep_days'), 400);
  n_requests integer; n_bookings integer; n_codes integer;
  n_handshakes integer; n_sessions integer; n_half integer := 0;
  one record;
begin
  -- Guard rails the API cannot talk its way past. However the settings are
  -- written, this will not sweep away last week.
  if keep_requests < 1 then keep_requests := 1; end if;
  if keep_register < 30 then keep_register := 30; end if;

  with gone as (
    delete from public.requests
     where status in ('approved', 'declined')
       and ruled_at < now() - make_interval(days => keep_requests)
    returning 1)
  select count(*)::integer into n_requests from gone;

  with gone as (
    delete from public.bookings
     where on_date < current_date - make_interval(days => keep_register)
    returning 1)
  select count(*)::integer into n_bookings from gone;

  with gone as (
    delete from public.auth_codes where expires_at < now() - interval '7 days' returning 1)
  select count(*)::integer into n_codes from gone;

  with gone as (
    delete from public.sso_handshakes where expires_at < now() - interval '7 days' returning 1)
  select count(*)::integer into n_handshakes from gone;

  with gone as (
    delete from public.sessions where expires_at < now() - interval '30 days' returning 1)
  select count(*)::integer into n_sessions from gone;

  -- An address that let itself in and never answered its code.
  for one in
    select id from public.people
     where signed_up_at is not null
       and verified_at is null
       and signed_up_at < now() - interval '2 days'
       and role = 'user'
       and not is_demo
       and barred_at is null
  loop
    begin
      delete from public.people where id = one.id;
      n_half := n_half + 1;
    exception when foreign_key_violation then
      -- They left something behind, so they stay and somebody can look.
      null;
    end;
  end loop;

  return query select n_requests, n_bookings, n_codes, n_handshakes, n_sessions,
                      n_half, keep_requests, keep_register;
end;
$$;

-- Nobody but the API, and the API may only run it.
revoke all on function public.tidy_old_records() from public;
grant execute on function public.tidy_old_records() to seats_api;

commit;
