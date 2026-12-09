-- Spurgeons Hub — signing in with iKharis.
--
-- iKharis is already an OpenID Connect provider: it has an authorization
-- endpoint, a token endpoint, signing keys and a consent screen. So the Hub
-- does not build sign-in again. It becomes a client of the identity the
-- church already has, which is what 0001 was anticipating when it put an
-- ikharis_id on people and said "one person, one account, one role".
--
-- Two things are added here.
--
--   sso_handshakes   the half-finished sign-in. A person is sent to iKharis
--                    with a one-time secret; when they come back, this is how
--                    the Hub knows it was the same journey and not somebody
--                    replaying a link they found. Rows die in minutes.
--
--   people.ikharis_* when the link was made, and what iKharis last said about
--                    them. Kept so that 'why is this person an admin' has an
--                    answer that is not 'somebody must have ticked it'.

begin;

-- ------------------------------------------------------------ sso_handshakes
-- One row per attempt to sign in. The code verifier is the PKCE secret: it is
-- kept here and never leaves this database, so an authorization code stolen
-- in transit is worth nothing without it.
create table public.sso_handshakes (
  id             bigint generated always as identity primary key,
  state          text        not null,
  code_verifier  text        not null,
  nonce          text        not null,
  -- where in the portal to land afterwards, so a shared link still works
  -- after a detour through iKharis
  return_to      text,
  created_at     timestamptz not null default now(),
  expires_at     timestamptz not null,
  used_at        timestamptz,
  -- why it failed, when it did. A sign-in that goes wrong silently is a
  -- support call nobody can answer.
  failed_reason  text,

  constraint sso_handshakes_state_key unique (state),
  constraint sso_handshakes_expires_after_making check (expires_at > created_at),
  constraint sso_handshakes_one_ending check (used_at is null or failed_reason is null)
);
create index sso_handshakes_expiry_idx on public.sso_handshakes (expires_at) where used_at is null;

-- -------------------------------------------------------------------- people
-- ikharis_id is already there from 0001, unique, and null until the link is
-- made. These say when it was made and what iKharis said at the time.
alter table public.people add column ikharis_linked_at timestamptz;
alter table public.people add column ikharis_seen_at   timestamptz;
-- The role the mapping worked out, kept beside the role the person actually
-- has. When an Owner overrules the mapping, both are on the record and the
-- difference is visible rather than mysterious.
alter table public.people add column ikharis_role text
  check (ikharis_role is null or ikharis_role in ('member', 'leader', 'admin'));

alter table public.people
  add constraint people_ikharis_linked_paired
  check ((ikharis_id is null) = (ikharis_linked_at is null));

-- ------------------------------------------------------------------- grants
grant select, insert, update on public.sso_handshakes to seats_api;
alter table public.sso_handshakes enable row level security;
create policy seats_api_all on public.sso_handshakes for all to seats_api using (true) with check (true);

-- ------------------------------------------------------------------ emails
-- One more kind: the note that somebody signed in with iKharis for the first
-- time and is waiting for the office to let them in.
alter table public.emails drop constraint emails_kind_check;
alter table public.emails add constraint emails_kind_check check (kind in (
  'booked', 'reminder', 'checkin', 'request', 'warning',
  'released', 'change', 'approval', 'series', 'digest', 'sign-in', 'waiting'));

commit;
