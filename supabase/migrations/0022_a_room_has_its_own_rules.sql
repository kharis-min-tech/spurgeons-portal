-- Spurgeons Hub — a room has its own rules, and says what it is for.
--
-- Ruth, 11 December, looking at the Add a room form: "put a anyone section and
-- make it work !! dont just write it."
--
-- She was right, and it was worse than she knew. The form had a 'Who may book'
-- box with three answers in it, the screen sent the answer to the API, and the
-- API threw it away. Every room was bookable by anybody who could sign in,
-- whatever the box said. A rule that is written down and not kept is worse
-- than no rule: the office believed the hall was theirs alone and it never was.
--
-- So the answer gets a column, and the API starts refusing. Two answers only,
-- because that is what she asked for and because 'certain departments' was the
-- third and was never enforced either:
--
--   anyone   anybody signed in may ask for it. The office still answers, the
--            same as every other booking — asking is not having.
--
--   admins   only the church office may put anything in it at all. A group
--            leader is told to ring the office rather than left to find out
--            when nobody answers their request.
--
-- 'anyone' is the default, because that is what every existing room has been
-- in practice since the day it was made, and a migration must not quietly
-- lock doors that were open yesterday.
--
-- And `used_for`: what the room is actually for, in the church's own words —
-- 'Kids' church on Sunday mornings. Midweek youth.' Somebody choosing a room
-- is choosing a space, and the seat count does not tell them whether they are
-- about to book the room the toddlers use.

begin;

alter table public.rooms
  add column bookable_by text not null default 'anyone';

alter table public.rooms
  add constraint rooms_bookable_by_is_one_of_two
  check (bookable_by in ('anyone', 'admins'));

alter table public.rooms
  add column used_for text not null default '';

commit;

-- How you know it worked:
--
--   select slug, name, bookable_by, used_for from public.rooms order by name;
--
-- Every room should say 'anyone', which is what they all were before this ran.
