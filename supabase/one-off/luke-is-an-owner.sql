-- Luke Mbanya, an Owner.
--
-- Ruth, 15 December: "luke.mbanya@kharis.org make this email owner please."
--
-- An Owner is the top of the Hub. On top of everything an Admin can do, an
-- Owner is the only one who can change what anybody else may do, including
-- making another Owner and taking an Owner's rights away. Worth knowing
-- before running it.
--
-- NOT a migration, and deliberately not in supabase/migrations: that folder
-- is replayed into every scratch database the checks build, and a real
-- person's name and address have no business in a test fixture.
--
-- `signs_in` is what actually lets somebody through the door, so it is set
-- here too; a role on its own would leave him locked out.
--
-- `on conflict` on lower(email), because that is what the unique index is
-- built on. Safe to run twice.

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
