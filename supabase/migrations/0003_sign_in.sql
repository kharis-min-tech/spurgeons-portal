-- Spurgeons Hub — signing in.
--
-- From the build plan: members and group leaders get a 6-digit code sent to
-- them, because a password nobody can remember is the single biggest cause of
-- support calls. Admins get a password AND a code, because they can change
-- anybody's booking.
--
-- This is Kharis Login's job eventually — one account across every Kharis app.
-- Until that exists, the Hub does it for itself, and does it in the shape Kharis
-- Login will take over: a person proves who they are, and gets a pass with a
-- short life. When Login lands, the proving moves and the pass stays.
--
-- Nothing here stores a password or a code as it was typed. A password is kept
-- as a slow one-way hash; a code is kept as a plain one, because it dies in ten
-- minutes and three wrong guesses. Neither can be read back out.

begin;

-- ------------------------------------------------------------------ people
-- Only admins and owners have one. A member with a password is a mistake, not
-- a feature: the whole point of the code is that they have nothing to forget.
alter table public.people add column password_hash text;
alter table public.people add column password_set_at timestamptz;

alter table public.people
  add constraint people_password_is_for_admins
  check (password_hash is null or role in ('admin', 'owner'));
alter table public.people
  add constraint people_password_paired
  check ((password_hash is null) = (password_set_at is null));

-- -------------------------------------------------------------- auth_codes
-- The 6-digit code. Short-lived, single-use, and it gives up after three wrong
-- guesses — six digits is a million tries for a patient machine and twenty
-- minutes for a determined one, so the limit is what makes it safe, not the
-- length.
create table public.auth_codes (
  id          bigint generated always as identity primary key,
  person_id   bigint      not null references public.people (id) on delete cascade,
  code_hash   text        not null,
  -- 'sign-in' for a member or leader, 'second-step' for an admin who has
  -- already given their password
  purpose     text        not null default 'sign-in'
                check (purpose in ('sign-in', 'second-step')),
  expires_at  timestamptz not null,
  used_at     timestamptz,
  attempts    smallint    not null default 0 check (attempts >= 0),
  created_at  timestamptz not null default now(),

  constraint auth_codes_expires_after_making check (expires_at > created_at)
);
create index auth_codes_person_idx on public.auth_codes (person_id, created_at desc);
-- the sweep for codes nobody used
create index auth_codes_expiry_idx on public.auth_codes (expires_at) where used_at is null;

-- ---------------------------------------------------------------- sessions
-- The pass. The portal holds the token; the database holds only a hash of it,
-- so a copy of this table is not a drawer full of working keys.
create table public.sessions (
  id            bigint generated always as identity primary key,
  person_id     bigint      not null references public.people (id) on delete cascade,
  token_hash    text        not null,
  expires_at    timestamptz not null,
  -- signing out everywhere, and an Owner turning somebody off, both end a
  -- session that has not run out on its own
  ended_at      timestamptz,
  ended_reason  text check (ended_reason in ('signed-out', 'signed-out-everywhere',
                                             'access-removed', 'role-changed')),
  created_at    timestamptz not null default now(),
  last_seen_at  timestamptz not null default now(),

  -- one pass, one row. Named rather than left to Postgres so the API has a
  -- name to turn into a sentence.
  constraint sessions_token_hash_key unique (token_hash),
  constraint sessions_ending_paired check ((ended_at is null) = (ended_reason is null)),
  constraint sessions_expires_after_making check (expires_at > created_at)
);
create index sessions_person_idx on public.sessions (person_id, created_at desc);
create index sessions_live_idx on public.sessions (expires_at) where ended_at is null;

-- ------------------------------------------------------------------- grants
-- The API may make and end sessions and codes. It may not delete either: a
-- session that ended and a code that was refused are both worth being able to
-- look back at, and neither is big enough to be worth tidying away by hand.
grant select, insert, update on public.auth_codes to seats_api;
grant select, insert, update on public.sessions   to seats_api;

alter table public.auth_codes enable row level security;
alter table public.sessions   enable row level security;

create policy seats_api_all on public.auth_codes for all to seats_api using (true) with check (true);
create policy seats_api_all on public.sessions   for all to seats_api using (true) with check (true);

-- ------------------------------------------------------------------ emails
-- The outbox gains one kind: the note that a sign-in code went out.
--
-- The code itself is never written here. The Email screen is a record of what
-- the church sent, and a drawer full of working sign-in codes is not a record,
-- it is a key cupboard. The row says a code was sent, to whom and when, and
-- that is all anybody needs to answer 'did it reach them'.
alter table public.emails drop constraint emails_kind_check;
alter table public.emails add constraint emails_kind_check check (kind in (
  'booked', 'reminder', 'checkin', 'request', 'warning',
  'released', 'change', 'approval', 'series', 'digest', 'sign-in'));

commit;
