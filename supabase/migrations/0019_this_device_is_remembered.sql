-- Spurgeons Hub — a code the first time, and not again on that device.
--
-- Ruth, 10 Dec: "i have already signed in more than 5 times, but its still
-- telling me to give a code... once is fine if its their first time entering
-- a new email, but twice and more its not needed."
--
-- She is right, and the reason it kept happening is that a pass lasts twelve
-- hours. Come back tomorrow morning and the Hub has nothing left to recognise
-- you by, so it does the only thing it can and asks for a code again. For the
-- church office, that is a code every single morning for ever.
--
-- What the code is actually for is proving that the person reading the screen
-- reads that mailbox. Worth doing once. Worth doing again on a phone nobody
-- has seen before. Not worth doing every morning on the same computer in the
-- same office.
--
-- So the proof is remembered — on the device, not on the address.
--
-- That distinction is the whole design, and it is deliberate. A code is not
-- asked for again because THIS BROWSER already answered one; it is not
-- skipped because the address is known to the church. If knowing an address
-- were enough, then an address would be a password, and everybody's address
-- is written on the church's own website. Anybody who knew the office
-- manager's email could approve bookings as her. The Hub already says out
-- loud that the one account allowed to work that way — the demo account — is
-- a hole (see /health), and this is the same hole for everybody.
--
-- What is kept here is a hash of a random token the browser holds. The row
-- cannot be used to sign in as anybody: it proves a token, and the token is
-- only in the browser that earned it.
--
--   six months        and rolling, so a device in daily use is never asked
--                     again, and one left in a drawer stops working
--   an Owner's no     barring somebody, or switching them off, forgets every
--                     device they had. Signing in does not argue with that
--   signing out       'everywhere' forgets them too, which is what a lost
--                     phone needs. An ordinary sign-out does not: the point
--                     of this is not having to type a code tomorrow
--   an admin          still gives their password. A remembered device takes
--                     away the code, not the password — they can change
--                     anybody's booking, so two things is the rule
--
-- Not deleted when it stops being used, for the same reason a session is not:
-- 'this device was trusted on 10 December and forgotten on 2 January' is
-- something the church may want to look back at. They are small and they
-- expire themselves, and the nightly tidy takes the long-dead ones.

begin;

create table public.remembered_devices (
  id            bigint      generated always as identity primary key,
  person_id     bigint      not null references public.people (id) on delete cascade,
  token_hash    text        not null,
  -- 'Safari on an iPhone', worked out from what the browser says about
  -- itself. For the person to recognise, never to check — it is not proof of
  -- anything and nothing here treats it as such.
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

-- The API may remember a device, use one and forget one. It may not delete
-- one, the same rule sessions and codes are held to.
grant select, insert, update on public.remembered_devices to seats_api;
grant usage, select on sequence public.remembered_devices_id_seq to seats_api;

alter table public.remembered_devices enable row level security;
revoke all on public.remembered_devices from public;
create policy seats_api_all on public.remembered_devices
  for all to seats_api using (true) with check (true);

-- ------------------------------------------------------------- the tidying
-- The nightly tidy learns one more thing to sweep. Dropped and made again
-- rather than replaced, because it answers with one more column — and both
-- happen inside this transaction, so there is no moment where the sweep
-- would find no function at all.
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

  -- A device nobody has used for a month past its six months is not a record
  -- of anything any more.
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
