-- Spurgeons Hub — the database behind Spurgeons Portal.
--
-- Replaces the mutable arrays in assets/data.js and their localStorage snapshot.
-- Every rule that can be expressed as a constraint is expressed as one here, so
-- a bug in the API cannot put the building into a state the church would not
-- recognise. The rest of the rules live in the Hub API, never in a screen.
--
-- Times: a booking is a DATE plus two local TIMEs, not an instant. Room 2 at
-- 19:00 is 19:00 whether or not the clocks have gone back, and every clash
-- question the portal asks is asked inside one day. Real instants — a scan at
-- the door, an approval — are timestamptz, because those are moments.

begin;

create extension if not exists btree_gist;   -- for the no-double-booking constraint

-- ---------------------------------------------------------------- updated_at
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- --------------------------------------------------------------- departments
-- Both the church's own list and anything somebody wrote into a booking form.
-- allDepartments() in the prototype merged three sources; here there is one.
create table public.departments (
  id          bigint generated always as identity primary key,
  name        text        not null,
  source      text        not null default 'church'
                check (source in ('church', 'written-in')),
  active      boolean     not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index departments_name_key on public.departments (lower(name));
create index departments_active_idx on public.departments (name) where active;

-- ------------------------------------------------------------------ branches
-- Ruth, 9 Dec 2026: a branch is a group who travel to Spurgeons Road to meet.
-- It rides on the person and on the booking exactly as a department does.
-- Branches booking rooms in their own buildings is not Version 1.
create table public.branches (
  id          bigint generated always as identity primary key,
  name        text        not null,
  active      boolean     not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index branches_name_key on public.branches (lower(name));

-- --------------------------------------------------------------------- rooms
create table public.rooms (
  id          bigint generated always as identity primary key,
  -- the prototype's 'main', 'r2', 'hb' … the front end still speaks these
  slug        text        not null,
  name        text        not null,
  seats       integer     not null check (seats > 0),
  facilities  text        not null default '—',
  -- 'any' anybody may book it, 'admins' only the office, 'departments' only
  -- those listed in room_departments
  may_book    text        not null default 'any'
                check (may_book in ('any', 'admins', 'departments')),
  photo_url   text,
  active      boolean     not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index rooms_slug_key on public.rooms (lower(slug));

create table public.room_departments (
  room_id       bigint not null references public.rooms (id) on delete cascade,
  department_id bigint not null references public.departments (id) on delete cascade,
  primary key (room_id, department_id)
);
create index room_departments_department_idx on public.room_departments (department_id);

-- -------------------------------------------------------------------- people
create table public.people (
  id           bigint generated always as identity primary key,
  name         text        not null,
  email        text        not null,
  role         text        not null default 'member'
                 check (role in ('member', 'leader', 'admin', 'owner')),
  -- whether this person may sign in at all; real people are added by an Owner
  -- on the People screen and start unable to
  signs_in     boolean     not null default false,
  is_demo      boolean     not null default false,
  branch_id    bigint      references public.branches (id) on delete set null,
  -- iKharis already exists and is in use. One person, one account, one role
  -- across both — so Kharis Login will sit on the account iKharis already
  -- holds. Null until that link is confirmed; nothing here assumes it.
  ikharis_id   text,
  email_prefs  jsonb       not null default
                 '{"booked":true,"reminder":true,"checkin":true,"request":true,
                   "warning":true,"released":true,"change":true,"approval":true,
                   "series":true,"digest":false}'::jsonb,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create unique index people_email_key on public.people (lower(email));
create unique index people_ikharis_key on public.people (ikharis_id) where ikharis_id is not null;
create index people_role_idx on public.people (role);
create index people_branch_idx on public.people (branch_id);

create table public.person_departments (
  person_id     bigint not null references public.people (id) on delete cascade,
  department_id bigint not null references public.departments (id) on delete cascade,
  primary key (person_id, department_id)
);
create index person_departments_department_idx on public.person_departments (department_id);

-- -------------------------------------------------------- recurring bookings
-- A term booked in one go. The pattern lives here; the weeks it produces are
-- real rows in bookings, so a clash is caught by the same constraint that
-- catches any other clash, and a skipped week is a cancelled occurrence
-- rather than a number in a list that something else has to remember.
create table public.recurring_bookings (
  id            bigint generated always as identity primary key,
  room_id       bigint  not null references public.rooms (id) on delete restrict,
  department_id bigint  references public.departments (id) on delete set null,
  branch_id     bigint  references public.branches (id) on delete set null,
  -- ISO weekday: 1 Monday … 7 Sunday
  weekday       smallint not null check (weekday between 1 and 7),
  starts_at     time    not null,
  ends_at       time    not null,
  start_date    date    not null,
  weeks         integer not null check (weeks between 1 and 104),
  created_by    bigint  not null references public.people (id) on delete restrict,
  cancelled_at  timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint recurring_ends_after_start check (ends_at > starts_at),
  -- the first day must actually be the weekday it claims
  constraint recurring_start_matches_weekday
    check (extract(isodow from start_date)::smallint = weekday)
);
create index recurring_room_idx on public.recurring_bookings (room_id);
create index recurring_created_by_idx on public.recurring_bookings (created_by);
create index recurring_department_idx on public.recurring_bookings (department_id);
create index recurring_branch_idx on public.recurring_bookings (branch_id);

-- ------------------------------------------------------------------ bookings
-- The prototype kept today in BOOKINGS and every other day in LATER. One table.
create table public.bookings (
  id            bigint generated always as identity primary key,
  room_id       bigint  not null references public.rooms (id) on delete restrict,
  on_date       date    not null,
  starts_at     time    not null,
  ends_at       time    not null,
  department_id bigint  references public.departments (id) on delete set null,
  branch_id     bigint  references public.branches (id) on delete set null,
  booked_by     bigint  not null references public.people (id) on delete restrict,
  -- the room is booked by a leader but held for somebody else
  holder        text,
  status        text    not null default 'pending'
                  check (status in ('pending', 'booked', 'in-use', 'released', 'cancelled')),
  -- the scan at the door. Null means nobody has checked in.
  checked_in_at timestamptz,
  -- an admin can mark a room used when the code would not scan
  checked_in_by bigint  references public.people (id) on delete set null,
  released_at   timestamptz,
  approved_by   bigint  references public.people (id) on delete set null,
  approved_at   timestamptz,
  decision_note text,
  cancelled_at  timestamptz,
  cancel_reason text,
  series_id     bigint  references public.recurring_bookings (id) on delete set null,
  series_week   integer check (series_week is null or series_week >= 1),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),

  constraint bookings_ends_after_start check (ends_at > starts_at),
  -- a week of a series is numbered, and a numbered week belongs to a series
  constraint bookings_series_week_paired
    check ((series_id is null) = (series_week is null)),
  -- approved means somebody approved it, and said when
  constraint bookings_approval_paired
    check ((approved_by is null) = (approved_at is null)),
  -- nothing is in use without a scan, and nothing is pending with one
  constraint bookings_in_use_needs_checkin
    check (status <> 'in-use' or checked_in_at is not null),
  constraint bookings_pending_has_no_checkin
    check (status <> 'pending' or checked_in_at is null),
  -- the span the room is actually occupied for, kept by the database so the
  -- overlap constraint below has something immutable to index
  -- least/greatest look pointless beside bookings_ends_after_start, and they
  -- are for any row that gets stored. They are here for the row that does not:
  -- a generated column is computed before the check constraints are tested, so
  -- tsrange() on a backwards booking raised its own 'range lower bound must be
  -- less than or equal to range upper bound' and the API had no constraint name
  -- to turn into a sentence. Ordered first, the named check is what reports.
  period        tsrange generated always as
                  (tsrange(on_date + least(starts_at, ends_at),
                           on_date + greatest(starts_at, ends_at), '[)')) stored
);

-- The one rule the church would never forgive us for breaking: a room cannot
-- be given to two groups at once. Pending asks do not hold a room — two people
-- may ask for Hall B on the same Saturday and the office chooses. Released and
-- cancelled bookings do not hold it either.
alter table public.bookings
  add constraint bookings_no_double_booking
  exclude using gist (room_id with =, period with &&)
  where (status in ('booked', 'in-use'));

create index bookings_on_date_idx on public.bookings (on_date, starts_at);
create index bookings_room_date_idx on public.bookings (room_id, on_date);
create index bookings_booked_by_idx on public.bookings (booked_by, on_date desc);
create index bookings_department_idx on public.bookings (department_id);
create index bookings_branch_idx on public.bookings (branch_id);
create index bookings_series_idx on public.bookings (series_id, series_week);
create index bookings_approved_by_idx on public.bookings (approved_by);
create index bookings_checked_in_by_idx on public.bookings (checked_in_by);
-- the register's busiest question: what is live in the building right now
create index bookings_live_idx on public.bookings (on_date, room_id)
  where status in ('pending', 'booked', 'in-use');

-- ------------------------------------------------------------------ requests
-- A member cannot book a room. They ask, in their own words, and an admin
-- answers with a decision and a note.
create table public.requests (
  id            bigint generated always as identity primary key,
  room_id       bigint  references public.rooms (id) on delete set null,
  -- they may type a room the portal does not know; the office works it out
  typed_room    text,
  on_date       date    not null,
  starts_at     time    not null,
  ends_at       time    not null,
  department_id bigint  references public.departments (id) on delete set null,
  branch_id     bigint  references public.branches (id) on delete set null,
  requested_by  bigint  not null references public.people (id) on delete restrict,
  holder        text,
  detail        text    not null default '',
  status        text    not null default 'processing'
                  check (status in ('processing', 'waiting', 'approved', 'declined')),
  note          text    not null default '',
  ruled_by      bigint  references public.people (id) on delete set null,
  ruled_at      timestamptz,
  -- the booking an approval produced; the request is only the conversation
  booking_id    bigint  references public.bookings (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),

  constraint requests_ends_after_start check (ends_at > starts_at),
  constraint requests_names_a_room check (room_id is not null or typed_room is not null),
  -- an answer has an author and a date
  constraint requests_ruling_paired check ((ruled_by is null) = (ruled_at is null)),
  constraint requests_answered_has_ruling
    check (status in ('processing', 'waiting') or ruled_at is not null)
);
create index requests_status_idx on public.requests (status, on_date);
create index requests_requested_by_idx on public.requests (requested_by, on_date desc);
create index requests_room_idx on public.requests (room_id);
create index requests_ruled_by_idx on public.requests (ruled_by);
create index requests_department_idx on public.requests (department_id);
create index requests_branch_idx on public.requests (branch_id);
create index requests_booking_idx on public.requests (booking_id);
-- an answered request is kept a fortnight and then goes; this is the sweep
create index requests_prune_idx on public.requests (ruled_at)
  where status in ('approved', 'declined');

-- ------------------------------------------------------------ booking_guests
-- Anybody who accepted an invite link to a booking. They matter because the
-- house rule on scan state turns on being named on the booking: the booker,
-- the person it is held for, or somebody who accepted. Nobody else sees
-- whether a room was scanned into, invite link or not.
create table public.booking_guests (
  booking_id  bigint not null references public.bookings (id) on delete cascade,
  person_id   bigint not null references public.people (id) on delete cascade,
  accepted_at timestamptz not null default now(),
  primary key (booking_id, person_id)
);
create index booking_guests_person_idx on public.booking_guests (person_id);

-- ------------------------------------------------------------ booking_events
-- Who approved, changed or cancelled what, and when. Append-only: nothing in
-- the API updates or deletes a row here. actor_id null means the portal itself
-- acted — a grace period running out releases a room with nobody pressing it.
create table public.booking_events (
  id          bigint generated always as identity primary key,
  booking_id  bigint references public.bookings (id) on delete cascade,
  request_id  bigint references public.requests (id) on delete cascade,
  action      text        not null check (action in (
                'created', 'approved', 'declined', 'waitlisted', 'changed',
                'cancelled', 'checked-in', 'marked-used', 'released',
                'handed-back', 'series-created', 'series-cancelled')),
  actor_id    bigint      references public.people (id) on delete set null,
  -- the role the actor held at the time. Roles change; the record must not.
  actor_role  text        check (actor_role in ('member', 'leader', 'admin', 'owner', 'system')),
  note        text,
  -- what moved, for 'changed': {"starts_at": {"from": "19:00", "to": "19:30"}}
  changes     jsonb,
  at          timestamptz not null default now(),

  constraint booking_events_has_a_subject
    check (booking_id is not null or request_id is not null)
);
create index booking_events_booking_idx on public.booking_events (booking_id, at desc);
create index booking_events_request_idx on public.booking_events (request_id, at desc);
create index booking_events_actor_idx on public.booking_events (actor_id, at desc);
create index booking_events_at_idx on public.booking_events (at desc);

-- ------------------------------------------------------------------- emails
-- The outbox the Email screen reads. The prototype kept it in localStorage,
-- so it vanished with the tab; the church needs to be able to say what it sent.
create table public.emails (
  id          bigint generated always as identity primary key,
  kind        text not null check (kind in (
                'booked', 'reminder', 'checkin', 'request', 'warning',
                'released', 'change', 'approval', 'series', 'digest')),
  to_person   bigint references public.people (id) on delete set null,
  to_email    text not null,
  subject     text not null,
  body        text not null,
  booking_id  bigint references public.bookings (id) on delete set null,
  request_id  bigint references public.requests (id) on delete set null,
  sent_at     timestamptz,
  -- why it was not sent: the person turned this kind off
  suppressed_reason text,
  created_at  timestamptz not null default now()
);
create index emails_created_idx on public.emails (created_at desc);
create index emails_person_idx on public.emails (to_person, created_at desc);
create index emails_booking_idx on public.emails (booking_id);
create index emails_request_idx on public.emails (request_id);

-- ----------------------------------------------------------------- settings
-- The numbers an admin sets on Door codes: the grace period, how early
-- check-in opens, how long before the start the reminder goes out.
create table public.settings (
  key         text primary key,
  value       jsonb       not null,
  updated_by  bigint      references public.people (id) on delete set null,
  updated_at  timestamptz not null default now()
);

-- ------------------------------------------------------------------ triggers
create trigger departments_touch before update on public.departments
  for each row execute function public.set_updated_at();
create trigger branches_touch before update on public.branches
  for each row execute function public.set_updated_at();
create trigger rooms_touch before update on public.rooms
  for each row execute function public.set_updated_at();
create trigger people_touch before update on public.people
  for each row execute function public.set_updated_at();
create trigger recurring_touch before update on public.recurring_bookings
  for each row execute function public.set_updated_at();
create trigger bookings_touch before update on public.bookings
  for each row execute function public.set_updated_at();
create trigger requests_touch before update on public.requests
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------- RLS
-- Nothing reaches this database except the Hub API, which holds the service
-- role key in a Worker secret. RLS is on with no policies at all: the anon and
-- authenticated keys can therefore read nothing and write nothing, even if one
-- leaks into a screen. When Kharis Login lands on iKharis accounts, policies
-- go here — until then the deny-all is the honest state.
alter table public.departments        enable row level security;
alter table public.branches           enable row level security;
alter table public.rooms              enable row level security;
alter table public.room_departments   enable row level security;
alter table public.people             enable row level security;
alter table public.person_departments enable row level security;
alter table public.recurring_bookings enable row level security;
alter table public.bookings           enable row level security;
alter table public.requests           enable row level security;
alter table public.booking_events     enable row level security;
alter table public.booking_guests     enable row level security;
alter table public.emails             enable row level security;
alter table public.settings           enable row level security;

-- The anon and authenticated roles exist on Supabase but not on a bare
-- Postgres, so this is guarded — the migration has to apply to a scratch
-- database as well, which is how its tests are run.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on all tables in schema public from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on all tables in schema public from authenticated;
  end if;
end $$;

commit;
