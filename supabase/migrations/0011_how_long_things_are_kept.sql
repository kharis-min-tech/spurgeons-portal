-- Spurgeons Hub — how long the church keeps things.
--
-- Two numbers, both the church's to set, both on the Door codes screen with
-- the rest.
--
--   request_keep_days  an answered request is the conversation that led to a
--                      booking. The booking is the record; nobody needs a
--                      year of the conversations. Fourteen days.
--
--   register_keep_days how far the register goes back. Four hundred days is
--                      a little over a year, so last Christmas and last
--                      Easter are both still there to compare against — and
--                      then it goes, because a church should not hold who
--                      was in which room for ever without deciding to.
--
-- Both are swept hourly by the Worker rather than by somebody remembering.

begin;

insert into public.settings (key, value) values
  ('register_keep_days', '400'::jsonb)
on conflict (key) do nothing;

-- The sweep deletes by date, so it needs to find them by date.
create index if not exists bookings_old_idx on public.bookings (on_date);

commit;
