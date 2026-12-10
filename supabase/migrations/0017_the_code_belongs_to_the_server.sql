-- Spurgeons Hub — the door code stops being a thing the browser knows.
--
-- Until now the six letters by the door were worked out in the browser, from
-- a string anybody could read in the page source:
--
--     'kharis-seats|' + roomId + '|' + minute
--
-- which means anybody who opened the developer tools could produce the code
-- for any room, for any minute, from anywhere in the world. The printed cards
-- were worse: the same trick with no expiry at all, so one look at the source
-- gave somebody a permanent key to every door.
--
-- And the API never saw the code. Check-in was refused in the browser and the
-- server only ever checked who was asking and whether the window was open —
-- so skipping the check was a matter of calling the endpoint directly.
--
-- Now: the code is an HMAC of the room and the minute under a secret the
-- Worker holds and nothing else ever sees, and check-in sends the code for
-- the server to verify. A code is good for the minute it belongs to and the
-- one before, so somebody scanning as the clock turns is not punished.
--
-- A printed card cannot carry a code that changes every minute, so it carries
-- a token of its own: real randomness, kept here as a SHA-256 hash and shown
-- in full once, at the moment it is printed. Printing a room's card again
-- stops the old one working, which is what a lost card needs.

begin;

create table public.door_cards (
  id          bigint generated always as identity primary key,
  room_id     bigint not null references public.rooms (id) on delete cascade,
  token_hash  text   not null unique,
  issued_at   timestamptz not null default now(),
  issued_by   bigint references public.people (id) on delete set null,
  revoked_at  timestamptz,
  revoked_by  bigint references public.people (id) on delete set null
);

-- One card per room at a time. A new one is printed, the old one stops.
create unique index door_cards_one_live_per_room
  on public.door_cards (room_id) where revoked_at is null;

create index door_cards_token_idx on public.door_cards (token_hash);

-- How a room was entered, so the register can tell a scan at the door from an
-- admin waving somebody through. It used to live only in the note.
alter table public.bookings
  add column checked_in_how text
    check (checked_in_how in ('code', 'card', 'by-hand'));

alter table public.door_cards enable row level security;
revoke all on public.door_cards from public;
grant select, insert, update on public.door_cards to seats_api;
grant usage, select on sequence public.door_cards_id_seq to seats_api;

create policy door_cards_api on public.door_cards
  for all to seats_api using (true) with check (true);

commit;
