-- Spurgeons Hub — a room has to show itself.
--
-- Ruth, 9 Dec: no room is added without a picture of it. Somebody choosing
-- between Room 4 and Hall B is choosing a space, and a name and a seat count
-- do not tell them whether it has windows, where the chairs are, or whether
-- their group of eight will rattle around in it.
--
-- The prototype could take photographs, but they lived in the browser and
-- went with the tab. They have a table now.
--
-- They are kept as data URLs — the picture itself, shrunk to something
-- sensible before it is sent. For a building with a few dozen rooms that is
-- a few megabytes and no moving parts. If the church ever wants galleries,
-- this is the point at which the picture moves to R2 and this column holds
-- a link instead; nothing else would have to change.

begin;

create table public.room_photos (
  id         bigint generated always as identity primary key,
  room_id    bigint  not null references public.rooms (id) on delete cascade,
  image      text    not null,
  caption    text,
  -- what order they are shown in; the first is the one on the Rooms list
  position   integer not null default 0,
  added_by   bigint  references public.people (id) on delete set null,
  added_at   timestamptz not null default now(),

  constraint room_photos_is_a_picture
    check (image like 'data:image/%' or image like 'https://%')
);
create index room_photos_room_idx on public.room_photos (room_id, position, id);

-- Whatever single picture a room already had becomes its first.
insert into public.room_photos (room_id, image, position)
select id, photo_url, 0 from public.rooms where photo_url is not null;

alter table public.rooms drop column photo_url;

grant select, insert, update, delete on public.room_photos to seats_api;
alter table public.room_photos enable row level security;
create policy seats_api_all on public.room_photos for all to seats_api using (true) with check (true);

commit;
