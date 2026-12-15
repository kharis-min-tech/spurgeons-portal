-- Turn on the letters the Hub sends when somebody's role changes.
--
-- Ruth, 15 December: "make this email owner please and announce that email
-- to akaadouruth and luke.mbanya@kharis.org."
--
-- Two things, and both have to be here before the Hub can send anything:
--
--   1. The emails table only accepts kinds it has been told about. Without
--      'role' the database refuses the letter and nobody is told.
--   2. Where a copy goes. Appointing an Owner is a decision the church
--      should have a record of somewhere other than the inbox of the person
--      it was about. Blank means no copy is sent at all.
--
-- Run this, then set Luke to Owner on Admin, People. The Hub emails him and
-- copies the address below. Changing him in SQL instead would work, but SQL
-- cannot post a letter, so nobody would be told.
--
-- Safe to run twice.

begin;

-- 1. the outbox will accept a letter about somebody's role
alter table public.emails drop constraint emails_kind_check;
alter table public.emails add constraint emails_kind_check check (kind in (
  'booked', 'reminder', 'checkin', 'request', 'warning',
  'released', 'change', 'approval', 'series', 'digest', 'sign-in', 'waiting',
  'prayer', 'role'));

-- 2. where the church's copy goes. Change the address here whenever you like;
--    delete the row and no copy is sent.
insert into public.settings (key, value)
values ('role_copy_to', to_jsonb('akaadouruth@gmail.com'::text))
on conflict (key) do update set value = excluded.value;

commit;

-- What you should see: the kind list with 'role' in it, and the address.
select value #>> '{}' as copies_go_to from public.settings where key = 'role_copy_to';
