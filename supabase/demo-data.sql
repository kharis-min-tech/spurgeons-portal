-- Spurgeons Hub — a building to show somebody.
--
-- NOT a migration, and deliberately not in supabase/migrations/. A migration
-- is the shape of the church's database. This is a Wednesday that never
-- happened, and it has to be possible to sweep it away without leaving a
-- hole in the numbering.
--
-- Everything here is dated from today, so the demonstration is always this
-- week: rooms running now, rooms booked for tonight, one nobody turned up
-- to, a few weeks of history for the register, two requests waiting for an
-- answer, and a term booked in one go.
--
-- The people in it are names on bookings, not accounts. None of them can
-- sign in — signs_in is false and is_demo is false, so none of them walks in
-- the way demo@kharis.org does. The only account that signs in is the one
-- 0013 made.
--
-- The rooms have no photographs. The portal draws a floor plan for a room
-- that has none, which is honest: these are not real rooms and there is no
-- real picture of them. A room added properly, through the Rooms screen,
-- still needs one.
--
-- To take it all away again, run the last statement in this file on its own.

-- No psql meta-commands here. This file gets pasted into Supabase's SQL
-- Editor, which does not understand them, and it fails on the first line.
-- Stopping at the first error is handled by the begin/commit around it all.
begin;

-- ------------------------------------------------------------- departments
-- Three the church's own list does not have but a demonstration needs. They
-- go in as written-in, the same way they would if somebody typed them into a
-- booking form, so nothing here pretends to be the church's own list.
insert into public.departments (name, source) values
  ('Youth', 'written-in'), ('Prayer', 'written-in'), ('Alpha', 'written-in')
on conflict do nothing;

-- ------------------------------------------------------------------- rooms
insert into public.rooms (slug, name, seats, facilities) values
  ('main', 'Main Hall', 300, 'sound, screen, loop'),
  ('r2',   'Room 2',     40, 'screen'),
  ('r4',   'Room 4',     30, 'kitchen next door'),
  ('hb',   'Hall B',    120, 'sound'),
  ('r5',   'Room 5',     15, 'quiet, no window')
on conflict do nothing;

-- ------------------------------------------------------------------ people
-- Names on bookings. None of them is an account: signs_in is false, so
-- nobody can sign in as them, and is_demo is false, so none of them walks in.
insert into public.people (name, email, role, signs_in, is_demo) values
  ('Samuel Boateng', 'samuel@demo.invalid', 'admin',  false, false),
  ('Daniel Okoro',   'daniel@demo.invalid', 'member', false, false),
  ('Mary Thompson',  'mary@demo.invalid',   'member', false, false),
  ('Joy Mensah',     'joy@demo.invalid',    'member', false, false),
  ('Esther Nwosu',   'esther@demo.invalid', 'member', false, false)
on conflict do nothing;

-- No post for any of them, ever.
--
-- '.invalid' is a reserved ending that can never receive mail, so every
-- reminder and every release notice to these five bounced — and a provider
-- that sees an address bounce stops sending to it and counts it against the
-- church's name. Six failures a week, all of them invented people, burying
-- the one failure that would have mattered.
update public.people set email_prefs = '{"booked":false,"reminder":false,"checkin":false,"request":false,
                 "warning":false,"released":false,"change":false,"approval":false,
                 "series":false,"digest":false,"prayer":false,"waiting":false}'::jsonb
 where email like '%@demo.invalid';


-- -------------------------------------------------------------- today
-- A building in the middle of its day. Times are built around the hour so
-- the demonstration looks the same whenever it is given.
with who as (
  select email, id from public.people where email like '%@demo.invalid'
     or email = 'demo@kharis.org'),
room as (select slug, id from public.rooms),
dept as (select name, id from public.departments)
insert into public.bookings
  (room_id, on_date, starts_at, ends_at, department_id, booked_by, status,
   checked_in_at, approved_by, approved_at, holder)
select r.id, current_date, b.starts, b.ends, d.id, w.id, b.status,
       case when b.scanned then (current_date + b.starts) at time zone 'Europe/London'
                                  + make_interval(mins => b.late) end,
       (select id from public.people where email = 'samuel@demo.invalid'), now(),
       b.holder
  from (values
    -- running now, scanned in on time
    ('r5',  'Prayer',                  time '09:30', time '11:00', 'in-use',   true,  2, null),
    ('main','Set-up',                  time '09:00', time '12:00', 'in-use',   true,  1, null),
    -- running now, scanned in late
    ('hb',  'Youth',                   time '10:00', time '13:00', 'in-use',   true, 22, null),
    -- nobody came
    ('r4',  'Children''s Department',  time '09:00', time '10:30', 'released', false, 0, null),
    -- tonight, not yet due
    ('r2',  'Music',                   time '19:00', time '21:00', 'booked',   false, 0, null),
    ('hb',  'Youth',                   time '18:00', time '20:00', 'booked',   false, 0, 'Joy Mensah'),
    ('main','Prayer',                  time '19:00', time '20:30', 'booked',   false, 0, null)
  ) as b(room, dept, starts, ends, status, scanned, late, holder)
  join room r on r.slug = b.room
  join dept d on d.name = b.dept
  cross join lateral (select id from who order by random() limit 1) w;

-- ------------------------------------------------- the rest of this week
with room as (select slug, id from public.rooms),
dept as (select name, id from public.departments),
who as (select id from public.people where email like '%@demo.invalid')
insert into public.bookings
  (room_id, on_date, starts_at, ends_at, department_id, booked_by, status,
   approved_by, approved_at)
select r.id, current_date + b.days, b.starts, b.ends, d.id,
       (select id from who order by random() limit 1), 'booked',
       (select id from public.people where email = 'samuel@demo.invalid'), now()
  from (values
    (1, 'r2',   'Alpha',                  time '19:00', time '21:00'),
    (1, 'r4',   'Children''s Department', time '10:00', time '11:30'),
    (2, 'hb',   'Drama',                  time '18:30', time '20:30'),
    (3, 'main', 'Music',                  time '19:00', time '21:00'),
    (3, 'r5',   'Prayer',                 time '07:00', time '08:00'),
    (4, 'hb',   'Hospitality',            time '14:00', time '17:00'),
    (5, 'main', 'Ushers',                 time '09:00', time '13:00'),
    (6, 'r2',   'New Believers',          time '12:30', time '14:00')
  ) as b(days, room, dept, starts, ends)
  join room r on r.slug = b.room
  join dept d on d.name = b.dept;

-- A watchnight service, so the thing that runs past midnight is visible.
insert into public.bookings
  (room_id, on_date, starts_at, ends_at, ends_next_day, department_id, booked_by,
   status, approved_by, approved_at)
select r.id, current_date + 9, time '22:00', time '01:00', true, d.id, p.id,
       'booked', p.id, now()
  from public.rooms r, public.departments d, public.people p
 where r.slug = 'main' and d.name = 'Prayer' and p.email = 'samuel@demo.invalid';

-- ------------------------------------------------------------- the register
-- A few weeks behind us, so the register has something to look back at and
-- the reports have something to count. Some scanned, some late, some absent.
with room as (select slug, id from public.rooms),
dept as (select name, id from public.departments),
who as (select id from public.people where email like '%@demo.invalid')
insert into public.bookings
  (room_id, on_date, starts_at, ends_at, department_id, booked_by, status,
   checked_in_at, approved_by, approved_at)
select r.id, (current_date - (n || ' days')::interval)::date,
       b.starts, b.ends, d.id,
       (select id from who order by random() limit 1),
       case when (n + b.seed) % 9 = 0 then 'released' else 'in-use' end,
       case when (n + b.seed) % 9 <> 0
            then ((current_date - (n || ' days')::interval)::date + b.starts)
                   at time zone 'Europe/London'
                 + make_interval(mins => ((n * 7 + b.seed) % 25)) end,
       (select id from public.people where email = 'samuel@demo.invalid'), now()
  from generate_series(1, 56) as n
  cross join (values
    ('r2',   'Music',                  time '19:00', time '21:00', 1),
    ('hb',   'Youth',                  time '18:00', time '20:00', 3),
    ('r5',   'Prayer',                 time '07:00', time '08:00', 5),
    ('main', 'Ushers',                 time '09:30', time '12:30', 7),
    ('r4',   'Children''s Department', time '10:00', time '11:30', 2)
  ) as b(room, dept, starts, ends, seed)
  join room r on r.slug = b.room
  join dept d on d.name = b.dept
 where (n + b.seed) % 3 = 0;

-- ----------------------------------------------------------------- requests
-- Two waiting for the office, so the Approvals screen has something on it.
insert into public.requests
  (room_id, on_date, starts_at, ends_at, department_id, requested_by, detail, status)
select r.id, current_date + 5, time '14:00', time '17:00', d.id, p.id,
       'About fifteen of us, once a month. We bring our own food and clear up after.',
       'processing'
  from public.rooms r, public.departments d, public.people p
 where r.slug = 'hb' and d.name = 'Hospitality' and p.email = 'demo@kharis.org';

insert into public.requests
  (room_id, on_date, starts_at, ends_at, department_id, requested_by, detail, status,
   note, ruled_by, ruled_at)
select r.id, current_date + 12, time '14:00', time '16:00', d.id, p.id,
       'For my daughter, about forty people.',
       'waiting',
       'Main Hall is held for the service until the trustees decide. I will come back to you on Monday.',
       (select id from public.people where email = 'samuel@demo.invalid'), now()
  from public.rooms r, public.departments d, public.people p
 where r.slug = 'main' and d.name = 'Hospitality' and p.email = 'esther@demo.invalid';

-- ------------------------------------------------------------------ prayer
-- People who have said they are coming in to pray, so the Prayer screen has
-- a week on it rather than an empty list. Built around today, the same as
-- everything else here.
--
-- Deliberately a mixed week: an early morning with several coming, a lunch
-- hour on her own, somebody's first time, one who put their name down and
-- then could not come, and one with nothing written in the prayer box —
-- which is somebody's right, and the screen has to look right when it is
-- empty.
with who as (
  select email, id from public.people where email like '%@demo.invalid'
     or email = 'demo@kharis.org'),
room as (select slug, id from public.rooms)
insert into public.prayer_signups
  (on_date, starts_at, ends_at, room_id, person_id, name, contact,
   how_many, first_time, focus, status)
select current_date + p.days, p.starts, p.ends,
       (select id from room where slug = p.room),
       w.id, p.who_name, p.contact, p.many, p.first, p.focus, p.state
  from (values
    (0, time '06:00', time '07:00', 'r5',   'esther@demo.invalid', 'Esther Nwosu',
     '07700 900118', 3, false,
     'For my mother, who is having an operation next week.', 'coming'),
    (0, time '12:30', time '13:30', null,   'mary@demo.invalid',   'Mary Thompson',
     '', 1, false, 'Quiet half hour before the afternoon.', 'coming'),
    (0, time '19:00', time '20:30', 'main', 'daniel@demo.invalid', 'Daniel Okoro',
     'daniel.okoro@example.com', 12, false,
     'Midweek prayer for the building fund and for the families who have asked.', 'coming'),
    (1, time '06:30', time '07:30', 'r5',   'joy@demo.invalid',    'Joy Mensah',
     '07700 900142', 2, true,
     'First time coming to the early prayer. Is there parking before seven?', 'coming'),
    (2, time '06:00', time '07:00', 'r5',   'demo@kharis.org',     'Youth leaders',
     '', 6, false, '', 'coming'),
    (2, time '21:00', time '22:00', 'r2',   'mary@demo.invalid',   'Mary Thompson',
     '', 1, false, 'Late one, for the Sunday service.', 'cancelled'),
    (4, time '06:00', time '07:30', 'main', 'daniel@demo.invalid', 'Daniel Okoro',
     'daniel.okoro@example.com', 24, false,
     'Saturday morning prayer. We will need the heating on and the chairs out in a circle.', 'coming')
  ) as p(days, starts, ends, room, who_email, who_name, contact, many, first, focus, state)
  join who w on w.email = p.who_email;

-- ------------------------------------------------------------------- a term
-- Eight Wednesdays of youth group, booked in one go.
with wed as (
  select (current_date + ((3 - extract(isodow from current_date)::int + 7) % 7))::date as d)
insert into public.recurring_bookings
  (room_id, department_id, weekday, starts_at, ends_at, start_date, weeks, created_by)
select r.id, d.id, 3, time '18:30', time '20:30', wed.d, 8, p.id
  from public.rooms r, public.departments d, public.people p, wed
 where r.slug = 'r5' and d.name = 'Youth' and p.email = 'joy@demo.invalid';

commit;

select 'rooms' as thing, count(*) from public.rooms
union all select 'people', count(*) from public.people
union all select 'bookings', count(*) from public.bookings
union all select 'requests', count(*) from public.requests
union all select 'terms', count(*) from public.recurring_bookings
union all select 'prayer sign-ups', count(*) from public.prayer_signups;


-- ---------------------------------------------------------------------------
-- TO TAKE IT ALL AWAY AGAIN, run this on its own:
--
--   begin;
--   delete from public.bookings where booked_by in
--     (select id from public.people where email like '%@demo.invalid'
--                                      or email = 'demo@kharis.org');
--   delete from public.requests where requested_by in
--     (select id from public.people where email like '%@demo.invalid'
--                                      or email = 'demo@kharis.org');
--   delete from public.recurring_bookings where created_by in
--     (select id from public.people where email like '%@demo.invalid');
--   delete from public.prayer_signups where person_id in
--     (select id from public.people where email like '%@demo.invalid'
--                                      or email = 'demo@kharis.org');
--   delete from public.people where email like '%@demo.invalid';
--   delete from public.rooms where slug in ('main','r2','r4','hb','r5');
--   commit;
--
-- The demo account itself (demo@kharis.org) is left alone: it came from a
-- migration, not from here. Untick it on the People screen to shut it.
-- ---------------------------------------------------------------------------
