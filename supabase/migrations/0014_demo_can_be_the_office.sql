-- Spurgeons Hub — the demo account can show the office screens.
--
-- 0013 said a demo account could never be an admin, on the grounds that
-- whoever knows the address is in. Ruth, 10 Dec: a demonstration that cannot
-- show the Approvals screen, the Register or Door codes is not a
-- demonstration of this portal — those screens are most of the work.
--
-- So an admin it is, and the sides of the hole move rather than disappear.
--
--   it can be an admin. It approves bookings, reads the register, sees the
--   directory and sets the grace period — everything the office does.
--
--   it can never be an Owner. An Owner appoints admins, bars people and
--   changes what anybody may do. Whoever has the address is signed in, and
--   that is not a thing to hand to an address.
--
--   it still has no password, because there is nothing to prove.
--
-- What this costs, said plainly so nobody has to work it out later: anybody
-- who learns demo@kharis.org can cancel a real booking. The portal says so
-- on the health check every time it is asked, and the account is shut by
-- unticking it on the People screen.

begin;

alter table public.people drop constraint people_demo_is_never_the_office;

alter table public.people
  add constraint people_demo_is_never_an_owner
  check (not is_demo or role <> 'owner');

update public.people set role = 'admin' where is_demo and role <> 'owner';

commit;
