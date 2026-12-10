-- Spurgeons Hub — a meeting that runs past midnight.
--
-- Until now the database said a booking must finish after it starts, which
-- quietly meant no booking could cross midnight. A watchnight service, a
-- New Year's Eve prayer meeting, a youth lock-in — all refused, with a
-- message about the finish time being wrong.
--
-- A booking is still a date and two local times. What is added is whether
-- the finish is on the next day. That is said out loud in a column rather
-- than inferred from the end being earlier than the start, because inferring
-- it would make 19:00–18:00 a twenty-three hour booking instead of the typo
-- it almost certainly is.
--
-- The span the room is actually occupied for is worked out from all three,
-- so the no-double-booking rule catches a clash at half past midnight exactly
-- as it catches one at noon.

begin;

alter table public.bookings add column ends_next_day boolean not null default false;
alter table public.requests add column ends_next_day boolean not null default false;
alter table public.recurring_bookings add column ends_next_day boolean not null default false;

-- The old rule: the finish is after the start. The new one: unless it is
-- tomorrow, in which case any time of day will do.
alter table public.bookings drop constraint bookings_ends_after_start;
alter table public.bookings add constraint bookings_ends_after_start
  check (ends_next_day or ends_at > starts_at);

alter table public.requests drop constraint requests_ends_after_start;
alter table public.requests add constraint requests_ends_after_start
  check (ends_next_day or ends_at > starts_at);

alter table public.recurring_bookings drop constraint recurring_ends_after_start;
alter table public.recurring_bookings add constraint recurring_ends_after_start
  check (ends_next_day or ends_at > starts_at);

-- A booking that runs past midnight and on past the following evening is not
-- a booking, it is a mistake. Twenty-four hours is the limit.
alter table public.bookings add constraint bookings_not_longer_than_a_day
  check (not ends_next_day or ends_at <= starts_at);

-- The occupied span has to learn about the extra day. A generated column
-- cannot simply be altered, so it goes and comes back — taking the exclusion
-- constraint that reads it with it, and bringing it back afterwards.
alter table public.bookings drop constraint bookings_no_double_booking;
alter table public.bookings drop column period;

-- least/greatest are only for the booking that does not get stored: a
-- generated column is computed before the check constraints are tested, so a
-- backwards 19:00-18:00 would raise tsrange's own 'range lower bound must be
-- less than or equal to range upper bound' and the API would have no
-- constraint name to turn into a sentence. Ordered this way, the named check
-- is what reports. A booking that crosses midnight needs neither, because
-- the extra day already puts the end after the start.
alter table public.bookings add column period tsrange
  generated always as (
    tsrange(
      on_date + (case when ends_next_day then starts_at
                      else least(starts_at, ends_at) end),
      case when ends_next_day then on_date + interval '1 day' + ends_at
           else on_date + greatest(starts_at, ends_at) end,
      '[)')
  ) stored;

alter table public.bookings
  add constraint bookings_no_double_booking
  exclude using gist (room_id with =, period with &&)
  where (status in ('booked', 'in-use'));

commit;
