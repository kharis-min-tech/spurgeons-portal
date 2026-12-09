-- Spurgeons Hub — anybody the church knows may book a room.
--
-- Until now a person signing in with iKharis was added to the People screen
-- and left waiting for an Owner to switch them on. Ruth's decision, 9 Dec:
-- that queue goes. If iKharis knows you, you can use the Hub.
--
-- Which leaves one thing that has to keep working. An Owner must still be
-- able to bar somebody — a volunteer who has left, somebody who has misused
-- it. With the queue gone, `signs_in = false` can no longer mean that on its
-- own: the next sign-in would simply set it back to true.
--
-- So the two are told apart. `signs_in` is whether they can sign in right
-- now. `barred_at` is an Owner saying no, and signing in does not undo it.

begin;

alter table public.people add column barred_at timestamptz;
alter table public.people add column barred_by bigint references public.people (id) on delete set null;
alter table public.people add column barred_reason text;

alter table public.people
  add constraint people_barring_paired
  check ((barred_at is null) = (barred_by is null));

-- Somebody barred cannot be signed in, whatever any other part of this says.
alter table public.people
  add constraint people_barred_cannot_sign_in
  check (barred_at is null or signs_in = false);

create index people_barred_idx on public.people (barred_at) where barred_at is not null;

commit;
