/* A real test of the letter somebody gets when their room is taken away.
 *
 * Ruth, 28 December 2026: "senf me a test of the auto email on
 * akaadouruth@gmail.com."
 *
 * Nothing here sends an email. It cannot: email leaves from the Worker, not
 * from the database. What this does is set the scene, so that pressing one
 * button in the portal sends the real letter by the real path, rather than
 * anybody being shown a mock-up of one.
 *
 * HOW TO DO IT
 *   1. Run migration 0028 first, or the letter will be sent and not written
 *      down. It still arrives either way.
 *   2. Run PART ONE below. It makes a room called Upper Room with one
 *      booking in it, waiting for an answer, in the name of the account on
 *      akaadouruth@gmail.com.
 *   3. In the portal: Rooms, Upper Room, Remove. The box should say
 *      "1 still waiting for an answer".
 *   4. The letter arrives at akaadouruth@gmail.com within a minute.
 *   5. Run PART TWO to put the building back exactly as it was.
 *
 * It uses a room name nothing else uses and touches nothing already there.
 */

/* ============================== PART ONE ============================== */

begin;

insert into public.rooms (slug, name, seats, facilities, bookable_by, used_for, active)
values ('email-test', 'Upper Room', 24, '-', 'anyone',
        'Only here to test the letter. Remove it when you are done.', true);

insert into public.bookings (room_id, booked_by, department_id, on_date,
                             starts_at, ends_at, status)
select r.id, p.id, (select id from public.departments order by id limit 1),
       current_date + 4, '19:00', '21:00', 'pending'
  from public.rooms r, public.people p
 where r.slug = 'email-test'
   and lower(p.email) = 'akaadouruth@gmail.com';

/* Should be one row, and it should say pending. If it says nothing at all,
   there is no account on that address and the insert above found nobody. */
select r.name as room, p.name as "who asked", p.email, b.on_date, b.status
  from public.bookings b
  join public.rooms r on r.id = b.room_id
  join public.people p on p.id = b.booked_by
 where r.slug = 'email-test';

commit;

/* Now go and press Remove on Upper Room in the portal. */


/* ============================== PART TWO ==============================
   Afterwards. Takes away the room, the booking and the line in the record
   that the test made, and nothing else. Run it on its own.              */

-- begin;
--
-- delete from public.booking_events
--  where booking_id in (select b.id from public.bookings b
--                         join public.rooms r on r.id = b.room_id
--                        where r.slug = 'email-test');
-- delete from public.emails
--  where booking_id in (select b.id from public.bookings b
--                         join public.rooms r on r.id = b.room_id
--                        where r.slug = 'email-test');
-- delete from public.bookings
--  where room_id = (select id from public.rooms where slug = 'email-test');
-- delete from public.rooms where slug = 'email-test';
--
-- select slug, name, active from public.rooms order by id;
--
-- commit;
