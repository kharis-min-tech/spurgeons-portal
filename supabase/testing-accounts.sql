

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


