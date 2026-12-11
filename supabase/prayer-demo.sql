-- Spurgeons Hub — a week of prayer sign-ups to look at.
--
-- NOT a migration, and deliberately not in supabase/migrations/. A migration
-- is the shape of the church's database. This is seven sign-ups that never
-- happened, and it has to be possible to sweep them away without leaving a
-- hole in the numbering.
--
-- This is the prayer part of demo-data.sql on its own. That file is the whole
-- demonstration building — a hundred and ten bookings, requests, a term — and
-- putting all of that into the church's real database is a much bigger thing
-- than looking at the Prayer screen with something on it.
--
-- Everything is dated from today, so it is always this week: an early morning
-- with several coming, a lunch hour on her own, somebody's first time, a
-- midweek evening, one who put her name down and then could not come, and one
-- with nothing written in the prayer box — which is somebody's right, and the
-- screen has to look right when it is empty.
--
-- The people in it are names on sign-ups, not accounts. signs_in is false and
-- is_demo is false, so none of them can sign in and none of them walks in.
--
-- The rooms are matched by their short name if the church has them. Anything
-- it does not have comes out as 'wherever there is room', which is a real
-- answer rather than a broken one.
--
-- To take it away again, run the last statement in this file on its own.

-- No psql meta-commands here. This file gets pasted into Supabase's SQL
-- Editor, which does not understand them, and it fails on the first line.
begin;

insert into public.people (name, email, role, signs_in, is_demo) values
  ('Daniel Okoro',  'daniel@demo.invalid', 'member', false, false),
  ('Mary Thompson', 'mary@demo.invalid',   'member', false, false),
  ('Joy Mensah',    'joy@demo.invalid',    'member', false, false),
  ('Esther Nwosu',  'esther@demo.invalid', 'member', false, false)
on conflict do nothing;

-- No post for any of them, ever. '.invalid' is a reserved ending that can
-- never receive mail, so anything sent to these bounces — and a provider that
-- sees an address bounce stops sending to it and counts it against the
-- church's name.
update public.people set email_prefs = '{"booked":false,"reminder":false,"checkin":false,"request":false,
                 "warning":false,"released":false,"change":false,"approval":false,
                 "series":false,"digest":false,"prayer":false,"waiting":false}'::jsonb
 where email like '%@demo.invalid';

with who as (select email, id from public.people where email like '%@demo.invalid')
insert into public.prayer_signups
  (on_date, starts_at, ends_at, room_id, person_id, name, contact,
   how_many, first_time, focus, status)
select current_date + p.days, p.starts, p.ends,
       (select id from public.rooms where slug = p.room and active),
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
    (2, time '06:00', time '07:00', 'r5',   'daniel@demo.invalid', 'Youth leaders',
     '', 6, false, '', 'coming'),
    (2, time '21:00', time '22:00', 'r2',   'mary@demo.invalid',   'Mary Thompson',
     '', 1, false, 'Late one, for the Sunday service.', 'cancelled'),
    (4, time '06:00', time '07:30', 'main', 'daniel@demo.invalid', 'Daniel Okoro',
     'daniel.okoro@example.com', 24, false,
     'Saturday morning prayer. We will need the heating on and the chairs out in a circle.', 'coming')
  ) as p(days, starts, ends, room, who_email, who_name, contact, many, first, focus, state)
  join who w on w.email = p.who_email;

commit;

select count(*) as "prayer sign-ups",
       sum(how_many) filter (where status = 'coming') as "people coming"
  from public.prayer_signups;


-- ---------------------------------------------------------------------------
-- TO TAKE IT AWAY AGAIN, run this on its own:
--
--   begin;
--   delete from public.prayer_signups where person_id in
--     (select id from public.people where email like '%@demo.invalid');
--   delete from public.people where email like '%@demo.invalid'
--     and not exists (select 1 from public.bookings b where b.booked_by = people.id);
--   commit;
--
-- The second line leaves a demo person alone if the full demonstration data
-- is also loaded and has bookings against them — nothing here breaks that.
-- ---------------------------------------------------------------------------
