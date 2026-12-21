-- Spurgeons Hub — a sign-in half done is not a person
--
-- An address nobody has makes itself an account when it asks for a code
-- (auth.js, admit()). That has to happen: the code is attached to a person,
-- so there has to be a person. The code is then the proof.
--
-- Except nothing ever went back for the ones that were never proved. They
-- sat in public.people for good, indistinguishable from the church's actual
-- members, and the office's directory listed them. Ruth, 21 December, on
-- somebody typing riirirj@gnail.com: "some emails are not even real emails".
--
-- Two days is the window. Long enough that somebody who asked for a code at
-- bedtime and answered it over breakfast keeps their place; short enough
-- that a mistyped address does not become a permanent entry.
--
-- Anyone who left a trace stays. The delete is per row inside its own block,
-- so a foreign key that says no simply skips that person rather than taking
-- the whole night's tidy down with it — including any new one added later.

begin;

-- The return type is changing, so the old one has to go first.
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
       and role = 'member'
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
