-- Spurgeons Hub — typing your address is enough to sign in.
--
-- Ruth, 10 Dec: "whenever someone is trying to use their email, it should
-- work". It did not. A code only ever went to an address already sitting in
-- this table, and because the portal must never say whether an address exists,
-- everybody else was shown the code box and sent nothing at all. Three real
-- addresses had accounts. Everyone else sat waiting for an email that was
-- never going to arrive, and it looked like broken email.
--
-- Nothing was wrong with the email. What was missing was the account.
--
-- This is 0005's decision carried the rest of the way. 0005 said: if iKharis
-- knows you, you can use the Hub, and took away the queue an Owner had to
-- work through. The same now goes for the code: if you can read the email at
-- the address you typed, the Hub knows you. The code is still the proof —
-- nobody gets in without reading that mailbox — so this is not a door left
-- open, it is the same door with nobody standing in front of it.
--
-- `signed_up_at` is when somebody made themselves known this way, and it is
-- here for two reasons. The office can tell at a glance who it put on the
-- People screen and who walked in off the sign-in box. And the API counts the
-- last hour of them, so somebody hammering the sign-in box with made-up
-- addresses cannot fill the church directory or spend the day's email
-- allowance — past that count the portal goes back to saying nothing, which
-- is what it always used to do.
--
-- Three things this deliberately does not touch:
--
--   barring      somebody an Owner has barred is already in this table, so
--                nothing is created and the silence stays. An Owner's no is
--                not undone by typing an address.
--   roles        a newcomer is a member. Nobody appoints themselves.
--   verifying    verified_at stays null until a code is actually redeemed, so
--                'has read their email' still means what it meant before.

begin;

alter table public.people add column signed_up_at timestamptz;

create index people_signed_up_idx on public.people (signed_up_at)
  where signed_up_at is not null;

commit;
