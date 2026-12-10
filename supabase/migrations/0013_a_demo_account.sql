-- Spurgeons Hub — an account for showing somebody round.
--
-- Ruth's decision, 10 Dec: one account that gets in by typing the address,
-- with no code. For demonstrations — a trustees' meeting, a new volunteer,
-- somebody being shown what the thing does.
--
-- It is a hole in the sign-in and it is meant to be. So it is a hole with
-- sides on it:
--
--   it is never an admin or an owner. Whoever knows the address is in, so
--   the most they can be is somebody who asks for a room and waits. That is
--   a check constraint, not a habit.
--
--   it is marked. is_demo has been on people since the first migration and
--   was never used; it is what the API looks at, so a demo account cannot
--   happen by accident — somebody has to set the flag.
--
--   it is visible. The health check says out loud that one is open, so it
--   cannot be left on quietly after a demonstration.
--
-- Switch it off the way anything else is switched off: untick it on the
-- People screen, which bars it.

begin;

-- Whoever has the address is signed in, so the address must not be able to
-- approve a booking, see the register or read the directory.
alter table public.people
  add constraint people_demo_is_never_the_office
  check (not is_demo or role in ('member', 'leader'));

-- A demo account has nothing to prove: there is no code and no mailbox.
alter table public.people
  add constraint people_demo_has_no_password
  check (not is_demo or password_hash is null);

create index people_demo_idx on public.people (is_demo) where is_demo;

insert into public.people (name, email, role, signs_in, is_demo, verified_at)
values ('Demo Account', 'demo@kharis.org', 'member', true, true, now())
on conflict do nothing;

commit;
