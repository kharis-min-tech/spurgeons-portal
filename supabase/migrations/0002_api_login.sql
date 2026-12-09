-- Spurgeons Hub — the login the API uses, and the little it is allowed to do.
--
-- 0001 turned row level security on with no policies at all: nothing can read
-- or write anything. That is the honest starting state, but the Hub API has
-- to be able to work. This gives it exactly as much as it needs and no more.
--
-- Two roles, not one:
--
--   seats_api       a group. It cannot sign in. It holds the permissions, and
--                   it is what this file — which is public — describes.
--   seats_api_user  the account that actually signs in, created by hand with a
--                   password that is never written down anywhere but Supabase
--                   and the Worker's secret store.
--
-- Keeping them apart is what lets the permissions live in the repository where
-- they can be read and argued with, while the password does not.
--
-- The point of all this: if the API is ever broken into, the damage is bounded
-- by this file. It cannot drop a table. It cannot delete a booking. And it
-- cannot rewrite the record of who approved what — see booking_events below.

begin;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'seats_api') then
    create role seats_api nologin;
  end if;
end $$;

grant usage on schema public to seats_api;

-- ------------------------------------------------------------ what it may do
-- Nothing has delete. A booking is never deleted — it is cancelled, and the
-- cancelling is itself a row in booking_events. The church must be able to
-- answer 'what happened to our room' a year later.

grant select, insert, update on public.departments        to seats_api;
grant select, insert, update on public.branches           to seats_api;
grant select, insert, update on public.rooms              to seats_api;
grant select, insert, update on public.people             to seats_api;
grant select, insert, update on public.recurring_bookings to seats_api;
grant select, insert, update on public.bookings           to seats_api;
grant select, insert, update on public.requests           to seats_api;
grant select, insert, update on public.emails             to seats_api;
grant select, insert, update on public.settings           to seats_api;

-- The tick-box tables. Unticking a department really is removing the row, so
-- these three get delete and the others do not.
grant select, insert, delete on public.room_departments   to seats_api;
grant select, insert, delete on public.person_departments to seats_api;
grant select, insert, delete on public.booking_guests     to seats_api;

-- The record of who approved, changed or cancelled what. Write once, and then
-- it stands. No update and no delete, for the API or anyone reaching it:
-- a record that can be quietly edited is not a record.
grant select, insert on public.booking_events to seats_api;

-- Identity columns carry their own sequences and need no separate grant, which
-- is why there is no 'grant usage on all sequences' here. If one ever appears
-- that is not an identity column, it will need adding by name.

-- ------------------------------------------------------------- the policies
-- Row level security is on, so a grant alone still returns nothing. These say
-- the rules do not narrow what the API sees — the API is the thing that works
-- out who may see what, because that depends on who is signed in to the
-- portal, which the database has no way of knowing.
--
-- Every other role, including Supabase's anon and authenticated keys, still
-- has no policy and therefore still sees nothing at all.

do $$
declare t text;
begin
  foreach t in array array[
    'departments','branches','rooms','room_departments','people',
    'person_departments','recurring_bookings','bookings','requests',
    'booking_events','booking_guests','emails','settings']
  loop
    execute format(
      'create policy seats_api_all on public.%I for all to seats_api using (true) with check (true)', t);
  end loop;
end $$;

commit;
