-- Spurgeons Hub — the real starting state.
--
-- Only data that is actually the church's goes in here. There are no sample
-- bookings, no sample requests, no sample scheduled plan and no invented
-- people: an empty building on day one is the honest starting state, and
-- every booking in the database from here on is one somebody really made.
--
-- What is seeded, and why each is real:
--   settings     — the numbers in the build plan: a 15 minute grace period,
--                  check-in opening 5 minutes early, a reminder an hour before,
--                  an answered request kept a fortnight.
--   departments  — the church's own list of 24, as data.js had it: "The real
--                  list, as the church keeps it."
--   people       — Ruth's Owner account only. Every other person is added on
--                  the People screen by an Owner, which is how the system is
--                  meant to work.
--
-- Not seeded, deliberately:
--   rooms        — the building's rooms are real but their seat counts and
--                  facilities in the prototype were never confirmed. Add them
--                  on the Rooms screen, or put the real list in a migration.
--   branches     — the real branch names are not ours to invent.
--   demo accounts — demo@ / member@ / admin@ carried fixed passwords in a
--                  public file. They do not belong in a real database.

-- Deliberately no psql meta-commands here. This file gets pasted into
-- Supabase's SQL Editor, which does not understand them. Stopping on the first
-- error is handled by the begin/commit around everything, and by psql's own
-- -v ON_ERROR_STOP=1 when the tests run it.
begin;

do $$
begin
  if exists (select 1 from public.departments) then
    raise exception
      'This database is already set up. seed.sql is for a new one — clear it '
      'deliberately before reseeding.';
  end if;
end $$;

-- ------------------------------------------------------------------ settings
insert into public.settings (key, value) values
  ('grace_minutes',      '15'::jsonb),   -- how long an unscanned room is held
  ('open_early_minutes', '5'::jsonb),    -- check-in opens this early, never earlier
  ('remind_minutes',     '60'::jsonb),   -- reminder before the start
  ('request_keep_days',  '14'::jsonb),   -- an answered request is kept a fortnight
  ('timezone',           '"Europe/London"'::jsonb);

-- --------------------------------------------------------------- departments
-- The church's own list. Anything somebody later writes into a booking form is
-- added alongside these with source = 'written-in'.
insert into public.departments (name, source) values
  ('Administration','church'),        ('Children''s Department','church'),
  ('Design','church'),                ('Drama','church'),
  ('Hospitality','church'),           ('Host Team','church'),
  ('Tech Team','church'),             ('Guest Relations Team','church'),
  ('Production','church'),            ('Music','church'),
  ('Follow Up','church'),             ('New Believers','church'),
  ('Evangelism','church'),            ('Sanctuary Keepers','church'),
  ('Set-up','church'),                ('Social Media','church'),
  ('Sound','church'),                 ('Uniform','church'),
  ('Ushers','church'),                ('Welfare','church'),
  ('Photography','church'),           ('K-Music','church'),
  ('Security','church'),              ('Spoken Word','church');

-- -------------------------------------------------------------------- people
-- The Owner account, so there is somebody who can appoint the admins who then
-- add the rooms and everybody else. Only an Owner can appoint an admin.
insert into public.people (name, email, role, signs_in) values
  ('Ruth Hilary', 'tech@kharis.org', 'owner', true);

commit;
