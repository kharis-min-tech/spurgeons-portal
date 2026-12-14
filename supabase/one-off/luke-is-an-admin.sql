-- Luke Mbanya, an Admin.
--
-- Ruth, 14 December: "make Luke.Mbanya@kharis.org admin."
--
-- NOT a migration, and deliberately not in supabase/migrations. That folder
-- is replayed into every scratch database the checks build, and a real
-- person's name and address have no business being in a test fixture. This
-- is a one-off, run by hand, and then it has done its job.
--
-- The better way is the People screen, where an Owner sets the role in two
-- clicks AND the Hub emails Luke to say so. This script cannot send that
-- letter, because SQL cannot post one — so if you run this, tell him
-- yourself, or change him to Member and back on the People screen and let
-- the Hub do it.
--
-- `signs_in` is what actually lets somebody through the door, so it is set
-- here too; a role on its own would leave him locked out.
--
-- `on conflict` on lower(email), because that is what the unique index is
-- built on — `on conflict (email)` would simply error. Safe to run twice.

begin;

insert into public.people (name, email, role, signs_in)
values ('Luke Mbanya', 'luke.mbanya@kharis.org', 'admin', true)
on conflict (lower(email)) do update
   set role = 'admin',
       signs_in = true,
       updated_at = now();

-- What it did, so you can see it worked.
select id, name, email, role, signs_in
  from public.people
 where lower(email) = 'luke.mbanya@kharis.org';

commit;
