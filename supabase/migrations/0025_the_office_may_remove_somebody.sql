-- Spurgeons Hub — the API may take a person out.
--
-- Ruth, 15 December, pressing Remove: "The portal is not allowed to do that
-- in the database yet. A permissions step is still to be run."
--
-- Exactly right, and the Hub said so rather than failing strangely. The API
-- role has had select, insert and update on people since 0002 and never
-- delete, because until today nothing removed a person.
--
-- The row policy already allows it (seats_api_all, for all, using true), so
-- the grant is the whole of what is missing.
--
-- Nothing else needs granting. The rows that go with a person — their
-- sessions, their codes, their remembered devices, their place on somebody
-- else's guest list — are removed by the foreign keys themselves, and
-- Postgres performs those as the table's owner rather than as the API.
--
-- What the API still cannot do is erase history: bookings, requests, prayer
-- sign-ups, term plans and share links all hold a person with RESTRICT, and
-- the API refuses in words before the database ever has to.

begin;

grant delete on public.people to seats_api;

commit;
