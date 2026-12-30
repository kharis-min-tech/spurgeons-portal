-- Spurgeons Hub — the Utility log.
--
-- Ruth, 29 December 2026: the second app on the Hub. "utility log for the
-- church, this is for admin only, admin can only have access to see this."
--
-- What it is for, from the portal roadmap: meter readings and bills over
-- time, so the centre can see what the building costs and notice when
-- something changes. A church hall is heated, lit and watered whether or not
-- anybody is watching the numbers, and the first anybody knows about a leak
-- or a tariff change is usually a bill three months later.
--
-- Four tables, and they are deliberately boring:
--
--   utility_kinds      what the church is billed for. Empty to begin with:
--                      the office puts its own in.
--   utility_suppliers  who sends the bill, and the account number to quote
--                      when you ring them.
--   utility_meters     the physical meters in the building. Where each one
--                      is, what it counts, and what its serial number is —
--                      so somebody who has never found the gas meter can.
--   utility_readings   a number off a meter on a day, with a photograph of
--                      the dial. The usage between two readings is worked
--                      out when it is asked for, never stored: stored sums
--                      go wrong the first time a reading is corrected.
--   utility_bills      what was actually charged, for what period. Money is
--                      kept in pence as a whole number, because a bill of
--                      £1,204.37 adding up wrong by a penny a hundred times
--                      is how a church loses faith in a system.
--
-- Nothing here is ever deleted, the same house rule as the rest of the Hub.
-- A reading typed in wrong is corrected, and a reading that should never
-- have been there at all is marked removed, with who removed it and why. The
-- question 'what did we think the meter said in March' has to stay
-- answerable.
--
-- Who may see any of it: the office. That is enforced in the API, in
-- routes_utilities.js, not here and not in a screen.
--
-- HOW TO RUN IT
--   Supabase, SQL editor, paste the whole file, Run.

begin;

-- The kinds of thing a building is billed for.
--
-- This was a fixed list of eight words until Ruth saw the dropdown: "let
-- them create their own utility section by a + symbol", and then, looking at
-- the eight it came with: "this should be empty, for them to put it
-- themselves." Both are right, for the same ordinary reason — a church is
-- billed for things nobody writing this would think of. Alarm monitoring.
-- The lift.
--
-- So it is a table, and it starts empty. The office adds what the church is
-- actually billed for from the + beside any utility box. Everything that
-- names a utility points at this table by its slug, so a kind cannot be used
-- that does not exist, and renaming one carries everywhere at once.
create table public.utility_kinds (
  slug        text primary key check (slug ~ '^[a-z0-9-]{1,30}$'),
  name        text not null,
  -- what order they come in a dropdown. The office's own go after the ones
  -- the Hub started with, and 'Something else' stays at the bottom.
  position    integer not null default 500,
  added_by    bigint references public.people (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index utility_kinds_name_key on public.utility_kinds (lower(name));

-- Nothing in it to begin with. Ruth, 30 December, looking at the eight this
-- started with: "this should be empty, for them to put it themselves." Which
-- is right for the same reason the list is a table at all — the church knows
-- what it is billed for and nobody else does, and a list that arrives
-- already full is a list somebody has to tidy before they can use it.

-- ---------------------------------------------------------------- suppliers

create table public.utility_suppliers (
  id              bigint generated always as identity primary key,
  name            text not null,
  utility         text not null references public.utility_kinds (slug) on update cascade,
  -- what to quote on the phone. Not a secret, and the whole point of writing
  -- it down is that the person ringing is not the person who set it up.
  account_number  text not null default '',
  phone           text not null default '',
  email           text not null default '',
  note            text not null default '',
  status          text not null default 'current'
                    check (status in ('current', 'ended')),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index utility_suppliers_kind_idx on public.utility_suppliers (utility, name);

-- ------------------------------------------------------------------- meters

create table public.utility_meters (
  id           bigint generated always as identity primary key,
  name         text not null,
  utility      text not null references public.utility_kinds (slug) on update cascade,
  -- kWh, m³, litres. The meter's own unit, written as the screen should show
  -- it, because a gas meter in hundreds of cubic feet is a real thing.
  unit         text not null default '',
  -- MPAN, MPRN or whatever is stamped on the front of it
  serial       text not null default '',
  -- 'boiler room, left of the door'. The reason half of this app exists.
  whereabouts  text not null default '',
  supplier_id  bigint references public.utility_suppliers (id) on delete set null,
  status       text not null default 'in-use'
                 check (status in ('in-use', 'gone')),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index utility_meters_kind_idx on public.utility_meters (utility, name);
create index utility_meters_live_idx on public.utility_meters (name) where status = 'in-use';

-- ----------------------------------------------------------------- readings

create table public.utility_readings (
  id          bigint generated always as identity primary key,
  meter_id    bigint not null references public.utility_meters (id) on delete restrict,
  read_on     date not null,
  -- what the dial said. Not the usage — the usage is the difference between
  -- two of these, worked out when somebody looks.
  value       numeric(14,3) not null check (value >= 0),
  note        text not null default '',

  -- the photograph of the dial, in R2. The key is the permission, exactly as
  -- it is for a photograph of a room: see api/src/photos.js.
  photo_key   text,
  photo_type  text,
  photo_bytes integer,

  read_by     bigint references public.people (id) on delete set null,

  status      text not null default 'ok' check (status in ('ok', 'removed')),
  removed_by  bigint references public.people (id) on delete set null,
  removed_at  timestamptz,
  removed_why text not null default '',

  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),

  constraint utility_reading_photo_whole
    check ((photo_key is null) = (photo_type is null)),
  constraint utility_reading_removed_paired
    check ((removed_by is null) = (removed_at is null))
);
create index utility_readings_meter_idx on public.utility_readings (meter_id, read_on desc);
-- One reading per meter per day. Two people walking round with a clipboard on
-- the same morning is the normal way a log fills up with contradictions.
create unique index utility_readings_one_a_day
  on public.utility_readings (meter_id, read_on) where status = 'ok';

-- -------------------------------------------------------------------- bills

create table public.utility_bills (
  id            bigint generated always as identity primary key,
  utility       text not null references public.utility_kinds (slug) on update cascade,
  supplier_id   bigint not null references public.utility_suppliers (id) on delete restrict,
  -- which meter it is for, where the church has more than one of a thing. A
  -- standing charge for the whole site has none, and that is allowed.
  meter_id      bigint references public.utility_meters (id) on delete set null,
  reference     text not null default '',

  period_from   date not null,
  period_to     date not null,

  -- pence. Whole numbers only. See the note at the top.
  amount_pence  integer not null check (amount_pence >= 0),
  -- what the bill says was used, in the meter's unit, if it says
  used          numeric(14,3) check (used is null or used >= 0),

  due_on        date,
  paid_on       date,
  note          text not null default '',

  photo_key     text,
  photo_type    text,
  photo_bytes   integer,

  added_by      bigint references public.people (id) on delete set null,

  status        text not null default 'ok' check (status in ('ok', 'removed')),
  removed_by    bigint references public.people (id) on delete set null,
  removed_at    timestamptz,
  removed_why   text not null default '',

  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),

  constraint utility_bill_period check (period_to >= period_from),
  constraint utility_bill_photo_whole
    check ((photo_key is null) = (photo_type is null)),
  constraint utility_bill_removed_paired
    check ((removed_by is null) = (removed_at is null))
);
create index utility_bills_period_idx  on public.utility_bills (period_from desc);
create index utility_bills_kind_idx    on public.utility_bills (utility, period_from desc);
create index utility_bills_unpaid_idx  on public.utility_bills (due_on)
  where status = 'ok' and paid_on is null;

-- --------------------------------------------------------------- keeping up

create trigger utility_kinds_touch before update on public.utility_kinds
  for each row execute function public.set_updated_at();
create trigger utility_suppliers_touch before update on public.utility_suppliers
  for each row execute function public.set_updated_at();
create trigger utility_meters_touch before update on public.utility_meters
  for each row execute function public.set_updated_at();
create trigger utility_readings_touch before update on public.utility_readings
  for each row execute function public.set_updated_at();
create trigger utility_bills_touch before update on public.utility_bills
  for each row execute function public.set_updated_at();

-- ------------------------------------------------------------------- grants
-- Select, insert and update. No delete on any of the four, the same as every
-- other record in this database of something somebody did. Removing a reading
-- is a status and it keeps the row.

grant select, insert, update on public.utility_kinds     to seats_api;
grant select, insert, update on public.utility_suppliers to seats_api;
grant select, insert, update on public.utility_meters    to seats_api;
grant select, insert, update on public.utility_readings  to seats_api;
grant select, insert, update on public.utility_bills     to seats_api;

alter table public.utility_kinds     enable row level security;
alter table public.utility_suppliers enable row level security;
alter table public.utility_meters    enable row level security;
alter table public.utility_readings  enable row level security;
alter table public.utility_bills     enable row level security;

-- As everywhere else: the API decides who may see what, because that depends
-- on who is signed in to the portal and the database has no way of knowing.
-- Supabase's anon and authenticated keys still have no policy and still see
-- nothing at all.
create policy seats_api_all on public.utility_kinds for all to seats_api
  using (true) with check (true);
create policy seats_api_all on public.utility_suppliers for all to seats_api
  using (true) with check (true);
create policy seats_api_all on public.utility_meters for all to seats_api
  using (true) with check (true);
create policy seats_api_all on public.utility_readings for all to seats_api
  using (true) with check (true);
create policy seats_api_all on public.utility_bills for all to seats_api
  using (true) with check (true);

commit;
