-- Spurgeons Hub — people say which department they are in.
--
-- Ruth, 10 Dec: somebody who arrives with no department should be asked,
-- rather than quietly having none for ever. iKharis knows for its own
-- people, and the Hub cannot read it — iKharis signs its OAuth tokens one
-- way and its own API checks another, so the department grants arrive as
-- internal ids with no names on them. Asking is what works today.
--
-- Which raises the obvious thing: if somebody can say which department they
-- are in, they can say Music and let themselves into Room 4.
--
-- So a department is either confirmed or it is not. Both count for every
-- other purpose — the office wants to know who is in what, and a person
-- saying so is better information than a blank. Only a room kept for a
-- department asks for a confirmed one, and that is the office's tick on the
-- People screen.
--
-- Anything set by the office is confirmed as it is set. Anything somebody
-- said about themselves is not, and the People screen shows which is which,
-- so confirming is a glance and a tick rather than an investigation.

begin;

alter table public.person_departments
  add column confirmed boolean not null default false;
alter table public.person_departments
  add column added_by bigint references public.people (id) on delete set null;
alter table public.person_departments
  add column added_at timestamptz not null default now();

-- Everything already here was put there by the office or by the seed.
update public.person_departments set confirmed = true;

create index person_departments_unconfirmed_idx
  on public.person_departments (person_id) where not confirmed;

-- What iKharis said, kept even though the Hub cannot yet read the names.
-- When iKharis puts names on its grants, this is what gets matched up, and
-- nothing will have been lost in the meantime.
alter table public.people add column ikharis_grants jsonb;

commit;
