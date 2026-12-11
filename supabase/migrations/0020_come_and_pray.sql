-- Spurgeons Hub — people coming in to pray.
--
-- Ruth, 10 December 2026: the Hub needs a Prayer section, and a way for
-- somebody to say "I am coming in to pray" so the office knows to expect
-- them. Her call on the shape of it: people pick their own day and time,
-- rather than joining prayer times the office has set out.
--
-- This is not a room booking and must not become one.
--
--   A booking holds a room against everybody else, has to be approved, has a
--   code by the door and frees itself if nobody scans. Prayer is none of
--   that. Two people praying in the same room at the same hour is the point,
--   not a clash, so nothing here checks for one and nothing here refuses
--   anybody. The room is where they expect to be, not a room they are given.
--
-- What the office actually wants from it is the number: who is coming, when,
-- and how many of them, so the building is open, warm and lit and somebody
-- is there. That is why how_many is on the row.
--
-- Privacy, the same house rule the rest of the Hub keeps. What somebody
-- would like prayer for is between them and the office. Everybody else sees
-- that prayer is happening at a time, in a room, with a number of people —
-- enough to decide to come and join — and never a name and never the focus.
-- That stripping happens in the API, in shape.js, not in a screen.
--
-- Nothing is ever deleted. Somebody who cannot come now cancels, and the row
-- stays cancelled, because 'how many said they would come and did not' is a
-- question the office will ask.

begin;

create table public.prayer_signups (
  id          bigint generated always as identity primary key,

  on_date     date    not null,
  starts_at   time    not null,
  ends_at     time    not null,
  -- where they expect to be. Null is honest: 'wherever there is room'.
  room_id     bigint  references public.rooms (id) on delete set null,

  -- the account that registered. The name is kept beside it as it was given,
  -- because somebody registers on behalf of a group and signs it with the
  -- group's name.
  person_id   bigint  not null references public.people (id) on delete restrict,
  name        text    not null,
  -- a phone number or an address the office can reach them on, if the one on
  -- the account is not the one they want used
  contact     text    not null default '',

  how_many    integer not null default 1 check (how_many between 1 and 500),
  first_time  boolean not null default false,
  -- what they would like prayer for. The office only.
  focus       text    not null default '',

  status      text    not null default 'coming'
                check (status in ('coming', 'cancelled')),

  -- the office writing back on it
  office_note text    not null default '',
  noted_by    bigint  references public.people (id) on delete set null,
  noted_at    timestamptz,

  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),

  constraint prayer_ends_after_start check (ends_at > starts_at),
  constraint prayer_note_paired check ((noted_by is null) = (noted_at is null))
);

create index prayer_signups_day_idx    on public.prayer_signups (on_date, starts_at);
create index prayer_signups_person_idx on public.prayer_signups (person_id, on_date desc);
create index prayer_signups_room_idx   on public.prayer_signups (room_id);
create index prayer_signups_coming_idx on public.prayer_signups (on_date)
  where status = 'coming';

create trigger prayer_signups_touch before update on public.prayer_signups
  for each row execute function public.set_updated_at();

-- ------------------------------------------------------------------- grants
-- No delete, the same as everything else that is a record of something
-- somebody did. Cancelling is a status, not a disappearance.
grant select, insert, update on public.prayer_signups to seats_api;
alter table public.prayer_signups enable row level security;
create policy seats_api_all on public.prayer_signups for all to seats_api
  using (true) with check (true);

-- ------------------------------------------------------------------ emails
-- One more kind: 'this is what you put down, and the office has it'.
alter table public.emails drop constraint emails_kind_check;
alter table public.emails add constraint emails_kind_check check (kind in (
  'booked', 'reminder', 'checkin', 'request', 'warning',
  'released', 'change', 'approval', 'series', 'digest', 'sign-in', 'waiting',
  'prayer'));

-- The email a prayer sign-up produces points at the sign-up, not at a
-- booking, so the outbox needs somewhere to put that.
alter table public.emails
  add column prayer_id bigint references public.prayer_signups (id) on delete set null;
create index emails_prayer_idx on public.emails (prayer_id);

commit;
