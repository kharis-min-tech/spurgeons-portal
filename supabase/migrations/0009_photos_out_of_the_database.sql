-- Spurgeons Hub — photographs belong in storage, not in table rows.
--
-- 0007 gave room photographs a table and kept each one as a data URL in a
-- text column. That worked, and it was the wrong place. A photograph is a
-- file: it should be written once, served by something built to serve files,
-- and cached by the browser. In a row it is read out of Postgres on every
-- page, carried through the API, and counted against a 500 MB database that
-- is meant to hold bookings.
--
-- They live in R2 now — the bucket spurgeons-hub-photos. This table keeps
-- the key, the kind of picture and the size, which is all anybody needs to
-- find one, and nothing anybody has to stream.
--
-- The key is random and unguessable, and that is deliberate: it is also how
-- the picture is allowed to be looked at. A photograph of Room 4 is not a
-- secret, but it is not something to leave sitting at a guessable address
-- either.

begin;

alter table public.room_photos add column key text;
alter table public.room_photos add column content_type text;
alter table public.room_photos add column bytes integer;

-- Nothing is in here yet — the building has no rooms. If it ever did, the
-- data URLs would have to be written out to R2 before this ran.
delete from public.room_photos where image is not null;

alter table public.room_photos drop constraint room_photos_is_a_picture;
alter table public.room_photos drop column image;

alter table public.room_photos alter column key set not null;
alter table public.room_photos alter column content_type set not null;

alter table public.room_photos
  add constraint room_photos_key_is_unguessable check (key ~ '^[0-9a-f]{32}$');
alter table public.room_photos
  add constraint room_photos_is_a_picture
  check (content_type in ('image/jpeg', 'image/png', 'image/webp'));
alter table public.room_photos
  add constraint room_photos_a_sensible_size
  check (bytes is null or (bytes > 0 and bytes <= 2 * 1024 * 1024));
alter table public.room_photos
  add constraint room_photos_key_unique unique (key);

commit;
