-- Spurgeons Hub — a code the first time, and only the first time.
--
-- Signing in with iKharis is enough on its own after that. But the very first
-- time somebody arrives, the Hub sends a 6-digit code to the address iKharis
-- gave for them and waits for it.
--
-- Why, when iKharis has already signed them in: this is the moment the two
-- accounts are tied together for good. Everything afterwards — every booking,
-- every approval, every line in the record — hangs off that link. Proving the
-- person is actually reading that mailbox, once, is a cheap thing to do at
-- the one moment it is worth doing.
--
-- It is also the moment a mistake would be hardest to spot: an address typed
-- wrongly into iKharis would otherwise quietly become somebody's Hub account.

begin;

alter table public.people add column verified_at timestamptz;

-- Everybody already here got in by code, so they have already proved it.
update public.people set verified_at = now() where signs_in;

commit;
