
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
    (0, time '12:30', time '13:30', 'r4',   'mary@demo.invalid',   'Mary Thompson',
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

