-- A code the first time, and not again on that device.
--
-- A pass lasts twelve hours, so the morning after, the Hub had nothing left to
-- recognise anybody by and asked for a code again. Every day, for ever.
--
-- What is remembered is the DEVICE, never the address: this table holds the
-- hash of a random token the browser keeps. A known address must never be
-- enough on its own — everybody's address is on the church's website, so that
-- would make an address a password.
--
--   six months       rolling, so a computer in daily use is never asked again
--                    and one left in a drawer stops working
--   an Owner's no    barring or switching somebody off forgets every device
--   signed out       'everywhere' forgets them, for a lost phone. An ordinary
--                    sign-out does not, or tomorrow morning is a code again
--   an admin         still gives their password. This takes away the code
--
-- Not deleted when it stops being used, the same rule as sessions and codes.
-- The nightly tidy takes the long-dead ones.

begin;

create table public.remembered_devices (
  id            bigint      generated always as identity primary key,
  person_id     bigint      not null references public.people (id) on delete cascade,
  token_hash    text        not null,
  -- 'Safari on an iPhone'. For the person to recognise, never to check.
  looks_like    text,
  made_at       timestamptz not null default now(),
  last_used_at  timestamptz not null default now(),
  expires_at    timestamptz not null,
  forgotten_at  timestamptz,
  forgotten_reason text check (forgotten_reason in
                     ('signed-out-everywhere', 'access-removed', 'role-changed')),

  constraint remembered_devices_token_hash_key unique (token_hash),
  constraint remembered_devices_forgetting_paired
    check ((forgotten_at is null) = (forgotten_reason is null)),
  constraint remembered_devices_expires_after_making check (expires_at > made_at)
);

create index remembered_devices_person_idx
  on public.remembered_devices (person_id, made_at desc);
create index remembered_devices_live_idx
  on public.remembered_devices (expires_at) where forgotten_at is null;

-- The API may remember, use and forget a device. It may not delete one.
grant select, insert, update on public.remembered_devices to seats_api;
grant usage, select on sequence public.remembered_devices_id_seq to seats_api;

alter table public.remembered_devices enable row level security;
revoke all on public.remembered_devices from public;
create policy seats_api_all on public.remembered_devices
  for all to seats_api using (true) with check (true);

-- Dropped and made again rather than replaced, because it answers with one
-- more column. Both inside this transaction, so the sweep never finds no
-- function at all.
drop function if exists public.tidy_old_records();

create function public.tidy_old_records()
returns table (
  requests integer, bookings integer, codes integer,
  handshakes integer, sessions integer, devices integer,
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
  n_handshakes integer; n_sessions integer; n_devices integer;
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

  -- A month past its six months, it is not a record of anything.
  with gone as (
    delete from public.remembered_devices
     where expires_at < now() - interval '30 days' returning 1)
  select count(*)::integer into n_devices from gone;

  return query select n_requests, n_bookings, n_codes, n_handshakes, n_sessions,
                      n_devices, keep_requests, keep_register;
end;
$$;

revoke all on function public.tidy_old_records() from public;
grant execute on function public.tidy_old_records() to seats_api;

commit;
