-- Spurgeons Hub — links that work without an account.
--
-- Two of them. A calendar somebody can put on a noticeboard or send to a
-- visiting speaker, and an invite that names somebody onto a booking.
--
-- The prototype had both, and neither was safe. The token was worked out in
-- the browser from the booking's number by a hash function sitting in a
-- public file — so anybody could compute the link to any booking, and the
-- calendar link for any person, without being given one. It looked like a
-- secret and was arithmetic.
--
-- A token is now sixteen random bytes made by the API, written down here,
-- and checkable. Which means it can also be taken back, which the old one
-- never could: the only way to stop a computed link was to change the
-- arithmetic for everybody.
--
-- What a shared calendar shows is set by the house rules, not by this table:
-- the room, the time and what the room is for. Never a name, never whether
-- anybody scanned, never a booking the office has not answered.

begin;

create table public.share_links (
  id          bigint generated always as identity primary key,
  token       text        not null,
  kind        text        not null check (kind in ('calendar', 'invite')),

  -- a calendar: whose. Null means the whole building, which only the office
  -- may share.
  person_id   bigint      references public.people (id) on delete cascade,
  -- an invite: to what
  booking_id  bigint      references public.bookings (id) on delete cascade,

  created_by  bigint      not null references public.people (id) on delete restrict,
  created_at  timestamptz not null default now(),
  -- a link with no end date is a link somebody forgets they made
  expires_at  timestamptz,
  revoked_at  timestamptz,
  revoked_by  bigint      references public.people (id) on delete set null,

  last_used_at timestamptz,
  uses        integer     not null default 0,

  constraint share_links_token_key unique (token),
  constraint share_links_token_is_unguessable check (token ~ '^[0-9a-f]{32}$'),
  constraint share_links_revoking_paired check ((revoked_at is null) = (revoked_by is null)),
  constraint share_links_expires_after_making check (expires_at is null or expires_at > created_at),
  -- a calendar link points at a person or at nothing; an invite at a booking
  constraint share_links_points_somewhere check (
    (kind = 'calendar' and booking_id is null) or
    (kind = 'invite' and booking_id is not null and person_id is null))
);
create index share_links_live_idx on public.share_links (kind, person_id, booking_id)
  where revoked_at is null;
create index share_links_booking_idx on public.share_links (booking_id);

grant select, insert, update on public.share_links to seats_api;
alter table public.share_links enable row level security;
create policy seats_api_all on public.share_links for all to seats_api using (true) with check (true);

commit;
