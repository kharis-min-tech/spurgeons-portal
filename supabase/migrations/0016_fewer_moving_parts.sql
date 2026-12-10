-- Spurgeons Hub — taking out what was not earning its place.
--
-- Ruth, 10 Dec: the People screen goes, and so does 'Who may ask' on the
-- Rooms screen. Three things that only existed to feed each other:
--
--   rooms.may_book + room_departments   a room kept for particular
--     departments, or for the office only.
--   person_departments                  which departments somebody is in,
--     which was what that rule read.
--   the question on the Book screen     asked of anybody who had none, so
--     the rule would have something to read.
--
-- None of them decided anything the office did not already decide. Nothing
-- is booked until the office says yes — a member's room, a group leader's, a
-- pastor's — so a rule about who may *ask* was a second gate in front of the
-- one that actually matters, and all it did was turn somebody away before
-- the office had seen the request.
--
-- Anybody may now ask for any room. The office answers. That is the whole of
-- it, and it is the rule the build plan had in the first place.
--
-- What is lost, said plainly: a room cannot be reserved for one department
-- any more, and the Main Hall is no longer admins-only. Both are now the
-- office declining a request instead of the portal refusing one.

begin;

drop table if exists public.person_departments;
drop table if exists public.room_departments;

alter table public.rooms drop column may_book;

commit;
