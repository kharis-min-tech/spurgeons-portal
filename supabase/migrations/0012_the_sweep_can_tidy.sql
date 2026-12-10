-- Spurgeons Hub — the one deletion the portal is allowed to make.
--
-- 0002 gave the API's database login no DELETE on bookings, on purpose: a
-- booking is cancelled, never deleted, because the church has to be able to
-- answer 'what happened to our room' a year later. That promise still holds.
--
-- But the church has also decided how long a year is: four hundred days for
-- the register, a fortnight for an answered request. Something has to do the
-- deleting, and handing the API a general DELETE would quietly undo the
-- promise — an API that can delete old bookings can delete today's.
--
-- So it is a function instead, owned by the database owner and running with
-- the owner's rights. The API may ask for it and may not do anything else.
-- It takes no arguments: there is no row to name, no date to pass, nothing
-- to get wrong. It reads the church's own settings and deletes what is past
-- them. A sweep that cannot be aimed cannot be aimed at today.

begin;

create or replace function public.tidy_old_records()
returns table (
  requests integer, bookings integer, codes integer,
  handshakes integer, sessions integer,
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
  n_handshakes integer; n_sessions integer;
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

  return query select n_requests, n_bookings, n_codes, n_handshakes, n_sessions,
                      keep_requests, keep_register;
end;
$$;

-- Nobody but the API, and the API may only run it.
revoke all on function public.tidy_old_records() from public;
grant execute on function public.tidy_old_records() to seats_api;

commit;
