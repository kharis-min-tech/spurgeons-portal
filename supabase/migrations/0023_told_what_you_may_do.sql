-- Spurgeons Hub — somebody is told when the church gives them the keys.
--
-- Ruth, 14 December: "make Luke.Mbanya@kharis.org admin then send a short
-- email to say that email's admin to the email."
--
-- Being made an Admin is the difference between asking for a room and
-- deciding who gets one, so the person is now emailed when it happens —
-- whether they were promoted on the People screen or added straight into the
-- office. This migration is what lets that letter exist: the emails table
-- only accepts kinds it has been told about, and without this one the
-- database refuses it and nobody is told anything.
--
-- Luke himself is not in here. Making somebody an admin is data, not shape,
-- and this folder is replayed into every scratch database the checks build —
-- a real person's name and address have no business in that. Do it on the
-- People screen instead, where it also sends the letter by itself. There is a
-- one-off script beside this folder for the other way round.
--
-- Run this in the Supabase SQL editor, as with every other migration here.

begin;

-- One more kind: 'the church has changed what you may do'.
alter table public.emails drop constraint emails_kind_check;
alter table public.emails add constraint emails_kind_check check (kind in (
  'booked', 'reminder', 'checkin', 'request', 'warning',
  'released', 'change', 'approval', 'series', 'digest', 'sign-in', 'waiting',
  'prayer', 'role'));

commit;
