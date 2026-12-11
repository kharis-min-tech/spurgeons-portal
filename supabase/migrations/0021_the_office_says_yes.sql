-- Spurgeons Hub — a prayer booking is asked for, and the office answers.
--
-- Ruth, 10 December 2026: "they will get sent an automatic email saying thank
-- you for submitting, please wait till we approve it."
--
-- So prayer is no longer somebody simply writing themselves into the diary.
-- It is a request, the same shape as asking for a room: it arrives waiting,
-- the office says yes or no, and the person is emailed at both ends. Nobody
-- is left wondering, and nobody turns up to a building that was never going
-- to be open.
--
-- Four states now, and each one is a real thing that happened:
--
--   waiting    they have asked, the office has not answered
--   coming     the office said yes, and they are expected
--   declined   the office said no, and had to say why
--   cancelled  they took their own name off
--
-- 'coming' stays the word for an approved one, so everything already in the
-- table keeps the meaning it had — those were all written straight in as
-- approved, which is what they were under the old rule.

begin;

-- The old rule allowed two states. Dropped by the name Postgres gave it when
-- the table was made, and replaced with one of our own so there is somewhere
-- to hang a sentence for it. See REFUSALS in api/src/db.js.
alter table public.prayer_signups drop constraint prayer_signups_status_check;
alter table public.prayer_signups
  add constraint prayer_status_is_one_of_four
  check (status in ('waiting', 'coming', 'declined', 'cancelled'));

-- From here on, asking is the first step. Everything already in the table
-- was written in as 'coming' and stays that way.
alter table public.prayer_signups alter column status set default 'waiting';

-- Who answered, when, and what they said. The same three the requests table
-- keeps, for the same reason: an answer with nobody's name on it is not an
-- answer anybody can be asked about later.
alter table public.prayer_signups
  add column ruled_by bigint references public.people (id) on delete set null;
alter table public.prayer_signups add column ruled_at timestamptz;
alter table public.prayer_signups add column decision_note text not null default '';

alter table public.prayer_signups
  add constraint prayer_ruling_paired check ((ruled_by is null) = (ruled_at is null));

-- Saying no without a word of explanation is the thing people complain about.
-- The API insists, and so does the database.
alter table public.prayer_signups
  add constraint prayer_declined_says_why
  check (status <> 'declined' or decision_note <> '');

-- Everything that was in the table before today was approved by the old rule,
-- so it is marked as answered by nobody rather than left looking unanswered.
update public.prayer_signups set status = 'coming' where status not in
  ('waiting', 'coming', 'declined', 'cancelled');

create index prayer_signups_waiting_idx on public.prayer_signups (on_date)
  where status = 'waiting';

commit;
