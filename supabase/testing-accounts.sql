-- Spurgeons Hub — accounts for showing the portal to somebody.
--
-- NOT a migration, and deliberately not in supabase/migrations/. Migrations
-- are the shape of the church's database; this is three people who do not
-- really exist, and it should be possible to remove them without a hole in
-- the numbering.
--
-- The difference from the prototype's demo accounts, which this replaces:
--
--   they are real rows      an Owner can see them on the People screen, change
--                           them, and switch them off in one tick
--   no password anywhere    they sign in with a 6-digit code like any member
--                           or leader. The prototype had `password: 'demo'`
--                           sitting in a public file
--   nothing advertises them the sign-in screen does not list them. Somebody
--                           has to be told the address
--
-- One honest limitation: a code is emailed. demo@kharis.org and member@kharis.org
-- need to be real mailboxes — or aliases to one — for anybody to sign in with
-- them on the live portal. On your own machine the code is shown on screen
-- (SEATS_SHOW_CODES in api/.dev.vars), so they work there without any mailbox.
--
-- To run:  paste into the Supabase SQL Editor.
-- To take them away afterwards: the last statement in this file, on its own.

begin;

insert into public.people (name, email, role, signs_in) values
  ('Demo Group Leader', 'demo@kharis.org',   'leader', true),
  ('Demo Member',       'member@kharis.org', 'member', true)
on conflict do nothing;

-- The leader runs a few departments, so the Rooms screen has something to say
-- about what they may and may not ask for.
insert into public.person_departments (person_id, department_id)
select p.id, d.id
  from public.people p, public.departments d
 where p.email = 'demo@kharis.org'
   and d.name in ('Youth', 'Music', 'Administration')
on conflict do nothing;

commit;

-- Who can sign in, and how. Neither has a password, which is the point.
select name, email, role, signs_in,
       (password_hash is not null) as has_password
  from public.people
 order by role, name;


-- ---------------------------------------------------------------------------
-- WHEN THE CHURCH GOES LIVE, run this and nothing else:
--
--   update public.people set signs_in = false
--    where email in ('demo@kharis.org', 'member@kharis.org');
--
-- That locks them out that second — every pass they are holding ends with it.
-- The rows stay, so anything they booked while you were showing people round
-- still has a name against it. Deleting them would leave the record pointing
-- at nobody, which is the one thing the database will not allow.
-- ---------------------------------------------------------------------------
