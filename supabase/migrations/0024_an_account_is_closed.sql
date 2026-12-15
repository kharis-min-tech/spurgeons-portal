-- Spurgeons Hub — somebody is told when their account is closed.
--
-- Ruth, 15 December: "give admin the ability to delete user, put an are you
-- sure button first, then if deleted send an email to the user."
--
-- The emails table only accepts kinds it has been told about, so without
-- this one the database refuses the letter and somebody is removed from the
-- church's Hub without ever being told.

begin;

alter table public.emails drop constraint emails_kind_check;
alter table public.emails add constraint emails_kind_check check (kind in (
  'booked', 'reminder', 'checkin', 'request', 'warning',
  'released', 'change', 'approval', 'series', 'digest', 'sign-in', 'waiting',
  'prayer', 'role', 'removed'));

commit;
