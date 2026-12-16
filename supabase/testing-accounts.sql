

begin;

insert into public.people (name, email, role, signs_in) values
  ('Demo Group Leader', 'demo@kharis.org',   'leader', true),
  ('Demo Member',       'member@kharis.org', 'member', true)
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
