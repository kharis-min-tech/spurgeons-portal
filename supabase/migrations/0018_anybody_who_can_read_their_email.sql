-- Anybody who can read their email can sign in.
--
-- A code only ever went to an address already in this table, and because the
-- portal must not say whether an address exists, everybody else got the code
-- box and no email. It read as broken email; it was a missing account.
--
-- signed_up_at marks somebody who came in that way rather than being added by
-- the office, and the API counts the last hour of them so made-up addresses
-- cannot fill the directory or spend the day's email allowance.
--
-- Untouched: barring (the row already exists, so nothing is created), roles
-- (a newcomer is a member) and verified_at (set only when a code is redeemed).

begin;

alter table public.people add column signed_up_at timestamptz;

create index people_signed_up_idx on public.people (signed_up_at)
  where signed_up_at is not null;

commit;
