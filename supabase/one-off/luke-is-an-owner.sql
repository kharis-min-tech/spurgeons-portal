
begin;

insert into public.people (name, email, role, signs_in)
values ('Luke Mbanya', 'luke.mbanya@kharis.org', 'owner', true)
on conflict (lower(email)) do update
   set role = 'owner',
       signs_in = true,
       updated_at = now();

-- What it did, so you can see it worked.
select id, name, email, role, signs_in
  from public.people
 where lower(email) = 'luke.mbanya@kharis.org';

-- And who the Owners are now.
select name, email from public.people where role = 'owner' order by name;

commit;
