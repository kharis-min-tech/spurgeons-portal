-- Spurgeons Hub — what the database refuses.
--
-- One check per rule the schema claims to hold. Each is named after what would
-- go wrong in the building if the rule were undone, so that if somebody later
-- loosens a constraint the failure says which promise was broken.
--
--   psql -v ON_ERROR_STOP=1 -d <db> -f supabase/tests/schema_test.sql
--
-- Runs inside one transaction and rolls back, so it is safe against a database
-- that has real bookings in it.

\set ON_ERROR_STOP on
\pset pager off
begin;

create or replace function pg_temp.check_refused(stmt text, expect text, name text)
returns void language plpgsql as $$
declare refused boolean := false; got text;
begin
  begin
    execute stmt;
  exception when others then
    refused := true; got := sqlstate;
  end;
  if not refused then
    raise exception 'FAIL (% ) was allowed: %', name, stmt;
  end if;
  if expect is not null and got <> expect then
    raise exception 'FAIL (%) refused with %, expected %', name, got, expect;
  end if;
  raise notice 'pass  %', name;
end $$;

create or replace function pg_temp.check_allowed(stmt text, name text)
returns void language plpgsql as $$
begin
  execute stmt;
  raise notice 'pass  %', name;
exception when others then
  raise exception 'FAIL (%) was refused with %: %', name, sqlstate, sqlerrm;
end $$;

-- ------------------------------------------------------------- the fixtures
insert into public.departments (name, source) values ('Youth','church'), ('Kids','church');
insert into public.branches (name) values ('Croydon');
insert into public.rooms (slug, name, seats, facilities)
  values ('r2','Room 2',40,'screen'), ('main','Main Hall',300,'sound, screen');
insert into public.people (name, email, role, signs_in) values
  ('Demo Leader','a-test-address@example.invalid','leader',true),
  ('Samuel Boateng','samuel@kharis.org','admin',false),
  ('Demo Member','member@kharis.org','member',true);

-- =========================================================== rooms & people
select pg_temp.check_refused(
  $$insert into public.departments (name) values ('youth')$$, '23505',
  'the same department cannot be added twice in different letters');

select pg_temp.check_refused(
  $$insert into public.people (name, email, role) values ('Someone','DEMO@kharis.org','member')$$,
  '23505', 'one person, one account — the same email cannot sign in twice');

select pg_temp.check_refused(
  $$insert into public.people (name, email, role) values ('Someone','x@kharis.org','pastor')$$,
  '23514', 'a person cannot hold a role the church does not have');

select pg_temp.check_refused(
  $$insert into public.rooms (slug, name, seats) values ('R2','Room 2 again',10)$$,
  '23505', 'two rooms cannot share a slug the front end looks them up by');

select pg_temp.check_refused(
  $$insert into public.rooms (slug, name, seats) values ('r9','Broom cupboard',0)$$,
  '23514', 'a room with no seats in it is not a room');

select pg_temp.check_allowed(
  $$insert into public.people (name, email, role, branch_id)
    values ('Branch Leader','branch@kharis.org','leader',
            (select id from public.branches where name='Croydon'))$$,
  'a branch rides on a person, as a department does');

-- ============================================== a room is not booked twice
select pg_temp.check_allowed(
  $$insert into public.bookings (room_id, on_date, starts_at, ends_at, status, booked_by,
      department_id, approved_by, approved_at)
    values ((select id from public.rooms where slug='r2'), '2026-12-16','19:00','21:00','booked',
            (select id from public.people where email='a-test-address@example.invalid'),
            (select id from public.departments where name='Youth'),
            (select id from public.people where email='samuel@kharis.org'), now())$$,
  'a leader can book Room 2 for Wednesday evening');

select pg_temp.check_refused(
  $$insert into public.bookings (room_id, on_date, starts_at, ends_at, status, booked_by)
    values ((select id from public.rooms where slug='r2'), '2026-12-16','20:00','22:00','booked',
            (select id from public.people where email='samuel@kharis.org'))$$,
  '23P01', 'two groups cannot be given the same room at the same time');

select pg_temp.check_refused(
  $$insert into public.bookings (room_id, on_date, starts_at, ends_at, status, booked_by)
    values ((select id from public.rooms where slug='r2'), '2026-12-16','18:00','23:00','booked',
            (select id from public.people where email='samuel@kharis.org'))$$,
  '23P01', 'a booking cannot swallow one already in the diary');

select pg_temp.check_allowed(
  $$insert into public.bookings (room_id, on_date, starts_at, ends_at, status, booked_by)
    values ((select id from public.rooms where slug='r2'), '2026-12-16','21:00','22:00','booked',
            (select id from public.people where email='samuel@kharis.org'))$$,
  'a booking may start exactly when the one before it ends');

select pg_temp.check_allowed(
  $$insert into public.bookings (room_id, on_date, starts_at, ends_at, status, booked_by)
    values ((select id from public.rooms where slug='main'), '2026-12-16','19:00','21:00','booked',
            (select id from public.people where email='samuel@kharis.org'))$$,
  'the same hour in a different room is free');

select pg_temp.check_allowed(
  $$insert into public.bookings (room_id, on_date, starts_at, ends_at, status, booked_by)
    values ((select id from public.rooms where slug='r2'), '2026-12-23','19:00','21:00','booked',
            (select id from public.people where email='samuel@kharis.org'))$$,
  'the same hour the following week is free');

-- a pending ask does not hold the room: two people may ask, the office chooses
select pg_temp.check_allowed(
  $$insert into public.bookings (room_id, on_date, starts_at, ends_at, status, booked_by)
    values ((select id from public.rooms where slug='r2'), '2026-12-16','19:30','20:30','pending',
            (select id from public.people where email='member@kharis.org'))$$,
  'an unapproved ask does not hold a room somebody else has');

select pg_temp.check_allowed(
  $$insert into public.bookings (room_id, on_date, starts_at, ends_at, status, booked_by,
      released_at)
    values ((select id from public.rooms where slug='main'), '2026-12-16','19:30','20:30','released',
            (select id from public.people where email='member@kharis.org'), now())$$,
  'a released room stops holding the slot it was given');

select pg_temp.check_allowed(
  $$insert into public.bookings (room_id, on_date, starts_at, ends_at, status, booked_by,
      cancelled_at, cancel_reason)
    values ((select id from public.rooms where slug='main'), '2026-12-16','20:00','21:00','cancelled',
            (select id from public.people where email='member@kharis.org'), now(), 'clash')$$,
  'a cancelled booking stops holding the slot it was given');

-- ============================================ a booking makes sense in itself
select pg_temp.check_refused(
  $$insert into public.bookings (room_id, on_date, starts_at, ends_at, status, booked_by)
    values ((select id from public.rooms where slug='r2'), '2026-12-17','21:00','19:00','booked',
            (select id from public.people where email='a-test-address@example.invalid'))$$,
  '23514', 'a booking cannot end before it starts');

select pg_temp.check_refused(
  $$insert into public.bookings (room_id, on_date, starts_at, ends_at, status, booked_by)
    values ((select id from public.rooms where slug='r2'), '2026-12-17','19:00','19:00','booked',
            (select id from public.people where email='a-test-address@example.invalid'))$$,
  '23514', 'a booking cannot last no time at all');

select pg_temp.check_refused(
  $$insert into public.bookings (room_id, on_date, starts_at, ends_at, status, booked_by)
    values ((select id from public.rooms where slug='r2'), '2026-12-17','19:00','20:00','in-use',
            (select id from public.people where email='a-test-address@example.invalid'))$$,
  '23514', 'a room cannot be in use without somebody scanning at the door');

select pg_temp.check_refused(
  $$insert into public.bookings (room_id, on_date, starts_at, ends_at, status, booked_by,
      checked_in_at)
    values ((select id from public.rooms where slug='r2'), '2026-12-17','19:00','20:00','pending',
            (select id from public.people where email='a-test-address@example.invalid'), now())$$,
  '23514', 'a room nobody has approved yet cannot have been scanned into');

select pg_temp.check_refused(
  $$insert into public.bookings (room_id, on_date, starts_at, ends_at, status, booked_by,
      approved_by)
    values ((select id from public.rooms where slug='r2'), '2026-12-17','19:00','20:00','booked',
            (select id from public.people where email='a-test-address@example.invalid'),
            (select id from public.people where email='samuel@kharis.org'))$$,
  '23514', 'an approval without a date on it is not a record of anything');

select pg_temp.check_refused(
  $$insert into public.bookings (room_id, on_date, starts_at, ends_at, status, booked_by,
      series_week)
    values ((select id from public.rooms where slug='r2'), '2026-12-17','19:00','20:00','booked',
            (select id from public.people where email='a-test-address@example.invalid'), 3)$$,
  '23514', 'week three of nothing is not a week of a plan');

select pg_temp.check_refused(
  $$insert into public.bookings (room_id, on_date, starts_at, ends_at, status, booked_by)
    values (99999, '2026-12-17','19:00','20:00','booked',
            (select id from public.people where email='a-test-address@example.invalid'))$$,
  '23503', 'a booking cannot be made in a room that does not exist');

-- ============================================================ room deletion
select pg_temp.check_refused(
  $$delete from public.rooms where slug='r2'$$, '23503',
  'a room with bookings against it cannot be deleted out from under them');

select pg_temp.check_refused(
  $$delete from public.people where email='a-test-address@example.invalid'$$, '23503',
  'the person who made a booking cannot be deleted off the record');

-- ========================================================= scheduled plans
select pg_temp.check_allowed(
  $$insert into public.recurring_bookings (room_id, weekday, starts_at, ends_at,
      start_date, weeks, created_by, department_id)
    values ((select id from public.rooms where slug='main'), 3, '18:00','20:00',
            '2026-12-16', 8, (select id from public.people where email='a-test-address@example.invalid'),
            (select id from public.departments where name='Youth'))$$,
  'a term can be booked in one go');

select pg_temp.check_refused(
  $$insert into public.recurring_bookings (room_id, weekday, starts_at, ends_at,
      start_date, weeks, created_by)
    values ((select id from public.rooms where slug='main'), 5, '18:00','20:00',
            '2026-12-16', 8, (select id from public.people where email='a-test-address@example.invalid'))$$,
  '23514', 'a Friday plan cannot start on a Wednesday');

select pg_temp.check_refused(
  $$insert into public.recurring_bookings (room_id, weekday, starts_at, ends_at,
      start_date, weeks, created_by)
    values ((select id from public.rooms where slug='main'), 3, '18:00','20:00',
            '2026-12-16', 0, (select id from public.people where email='a-test-address@example.invalid'))$$,
  '23514', 'a plan that runs for no weeks is not a plan');

select pg_temp.check_refused(
  $$insert into public.recurring_bookings (room_id, weekday, starts_at, ends_at,
      start_date, weeks, created_by)
    values ((select id from public.rooms where slug='main'), 8, '18:00','20:00',
            '2026-12-16', 4, (select id from public.people where email='a-test-address@example.invalid'))$$,
  '23514', 'there is no eighth day of the week');

-- =============================================================== requests
select pg_temp.check_allowed(
  $$insert into public.requests (room_id, on_date, starts_at, ends_at, requested_by, detail)
    values ((select id from public.rooms where slug='main'), '2026-12-19','14:00','16:00',
            (select id from public.people where email='member@kharis.org'),
            'About fifteen of us, once a month.')$$,
  'a member can ask for a room in their own words');

select pg_temp.check_allowed(
  $$insert into public.requests (typed_room, on_date, starts_at, ends_at, requested_by)
    values ('the room next to the kitchen', '2026-12-19','14:00','16:00',
            (select id from public.people where email='member@kharis.org'))$$,
  'a member can name a room the portal does not know and let the office work it out');

select pg_temp.check_refused(
  $$insert into public.requests (on_date, starts_at, ends_at, requested_by)
    values ('2026-12-19','14:00','16:00',
            (select id from public.people where email='member@kharis.org'))$$,
  '23514', 'a request has to say which room it is asking for');

select pg_temp.check_refused(
  $$insert into public.requests (room_id, on_date, starts_at, ends_at, requested_by, status)
    values ((select id from public.rooms where slug='main'), '2026-12-19','14:00','16:00',
            (select id from public.people where email='member@kharis.org'), 'approved')$$,
  '23514', 'a request cannot be approved by nobody on no date');

select pg_temp.check_refused(
  $$insert into public.requests (room_id, on_date, starts_at, ends_at, requested_by, status)
    values ((select id from public.rooms where slug='main'), '2026-12-19','14:00','16:00',
            (select id from public.people where email='member@kharis.org'), 'maybe')$$,
  '23514', 'a request can only be in a state the member has been shown');

select pg_temp.check_allowed(
  $$insert into public.requests (room_id, on_date, starts_at, ends_at, requested_by, status,
      note, ruled_by, ruled_at)
    values ((select id from public.rooms where slug='main'), '2026-12-20','14:00','16:00',
            (select id from public.people where email='member@kharis.org'), 'waiting',
            'Main Hall is held for the service until the trustees decide.',
            (select id from public.people where email='samuel@kharis.org'), now())$$,
  'the office can put a request on the waiting list with a note explaining why');

-- ======================================================= the audit trail
select pg_temp.check_allowed(
  $$insert into public.booking_events (booking_id, action, actor_id, actor_role, note)
    values ((select id from public.bookings where on_date='2026-12-23' limit 1),
            'approved', (select id from public.people where email='samuel@kharis.org'),
            'admin', 'Yes, Room 2 is yours.')$$,
  'who approved a booking is written down');

select pg_temp.check_allowed(
  $$insert into public.booking_events (booking_id, action, actor_id, actor_role, changes)
    values ((select id from public.bookings where on_date='2026-12-23' limit 1),
            'changed', (select id from public.people where email='samuel@kharis.org'), 'admin',
            '{"starts_at":{"from":"19:00","to":"19:30"}}'::jsonb)$$,
  'what an admin changed about a booking is written down');

select pg_temp.check_allowed(
  $$insert into public.booking_events (booking_id, action, actor_role, note)
    values ((select id from public.bookings where on_date='2026-12-23' limit 1),
            'released', 'system', 'Grace period ran out.')$$,
  'the portal releasing a room on its own is written down with no person on it');

select pg_temp.check_refused(
  $$insert into public.booking_events (action, actor_role) values ('approved','admin')$$,
  '23514', 'an approval of nothing cannot be recorded');

select pg_temp.check_refused(
  $$insert into public.booking_events (booking_id, action)
    values ((select id from public.bookings where on_date='2026-12-23' limit 1), 'tidied-up')$$,
  '23514', 'only the things that can happen to a booking can be recorded');

-- deleting a booking must not leave its history orphaned, but must not
-- silently destroy the record of who did what either: the cascade is on
-- purpose and this proves it is what happens
do $$
declare b bigint; n integer;
begin
  select id into b from public.bookings where on_date='2026-12-23' limit 1;
  select count(*) into n from public.booking_events where booking_id = b;
  if n = 0 then raise exception 'FAIL: fixture has no events to cascade'; end if;
  delete from public.bookings where id = b;
  select count(*) into n from public.booking_events where booking_id = b;
  if n <> 0 then raise exception 'FAIL: events outlived the booking they describe'; end if;
  raise notice 'pass  deleting a booking takes its history with it, not leaves it dangling';
end $$;

-- ======================================================== invited guests
select pg_temp.check_allowed(
  $$insert into public.booking_guests (booking_id, person_id)
    values ((select id from public.bookings where status='booked' order by id limit 1),
            (select id from public.people where email='member@kharis.org'))$$,
  'somebody who accepts an invite is named on the booking');

select pg_temp.check_refused(
  $$insert into public.booking_guests (booking_id, person_id)
    values ((select id from public.bookings where status='booked' order by id limit 1),
            (select id from public.people where email='member@kharis.org'))$$,
  '23505', 'accepting the same invite twice does not name somebody twice');

-- ================================================================= emails
select pg_temp.check_refused(
  $$insert into public.emails (kind, to_email, subject, body)
    values ('newsletter','a@b.org','Hello','Hi')$$,
  '23514', 'the portal can only send one of the kinds of email it has templates for');

select pg_temp.check_allowed(
  $$insert into public.emails (kind, to_email, subject, body, suppressed_reason)
    values ('digest','a@kharis.org','Your week','…','turned off by the person')$$,
  'an email not sent because somebody turned it off is still on the record');

-- =============================================================== defaults
do $$
declare prefs jsonb;
begin
  select email_prefs into prefs from public.people where email='a-test-address@example.invalid';
  if prefs->>'booked' <> 'true' then
    raise exception 'FAIL: a new person does not get booking confirmations by default';
  end if;
  if prefs->>'digest' <> 'false' then
    raise exception 'FAIL: a new person is signed up to the weekly digest by default';
  end if;
  raise notice 'pass  a new person starts with the email settings the church expects';
end $$;

do $$
declare r text;
begin
  select role into r from public.people where email='samuel@kharis.org';
  if r <> 'admin' then raise exception 'FAIL: role did not stick'; end if;
  select signs_in::text into r from public.people where email='samuel@kharis.org';
  if r <> 'false' then
    raise exception 'FAIL: a person added to the directory can sign in before an Owner says so';
  end if;
  raise notice 'pass  a person added to the directory cannot sign in until an Owner says so';
end $$;

-- ================================================================= RLS on
do $$
declare t text; n integer := 0;
begin
  for t in select unnest(array['departments','branches','rooms','people',
                               'recurring_bookings','bookings','requests',
                               'booking_events','booking_guests','emails','settings'])
  loop
    if not (select relrowsecurity from pg_class
            where oid = ('public.' || t)::regclass) then
      raise exception 'FAIL: row level security is off on %', t;
    end if;
    n := n + 1;
  end loop;
  raise notice 'pass  all % tables refuse everything but the Hub API', n;
end $$;

rollback;
