/* Take the demo accounts out of the Hub.
 *
 * Ruth, 16 December: "remove all demo accounts", and, asked what should
 * happen to the ones with history: delete the person and their bookings.
 *
 * That is what this does. It is not reversible, and it takes the register's
 * record of those rooms being used with it. The building's real people are
 * untouched.
 *
 * Run it whole. It prints what it is about to do, does it, and prints what
 * is left.
 */

begin;

/* ---------------------------------------------------------------- who goes */

create temporary table going on commit drop as
  select id, name, email, role
    from public.people
   where email ilike '%@demo.invalid'
      or email ilike '%.invalid'
      or email ilike '%.local'
      or email ilike '%.test'
      or email ilike '%@example.com'
      or email ilike '%@example.org'

      /* The Demo Account itself. It is on a real domain, so no pattern
         above catches it, and it is the account that signs in with no code
         at all, as an admin. Delete these three lines to keep it. */
      or lower(email) = 'demo@kharis.org'
  ;

/* Nobody real goes by accident. An Owner is never swept up in a pattern,
   and neither is anybody who has signed in this past month. */
delete from going
 where role = 'owner'
    or id in (select person_id from public.sessions
               where last_seen_at > now() - interval '30 days');

select 'about to remove' as what, count(*) as people from going;
select name, email, role,
       (select count(*) from public.bookings b where b.booked_by = g.id) as bookings,
       (select count(*) from public.requests r where r.requested_by = g.id) as requests,
       (select count(*) from public.prayer_signups p where p.person_id = g.id) as prayer
  from going g order by email;

/* ------------------------------------------- their things, in order of keys */

/* The five tables that point at a person with RESTRICT. They exist so the
   building cannot lose its record by accident; here they are being let go
   on purpose. */

delete from public.prayer_signups   where person_id    in (select id from going);
delete from public.share_links      where created_by   in (select id from going);
delete from public.requests         where requested_by in (select id from going);

/* Bookings before the plans that made them: a booking points at its plan.
   Deleting a booking carries its events, its guests and its door cards with
   it, and lets go of any email that mentions it. */
delete from public.bookings         where booked_by    in (select id from going);
delete from public.recurring_bookings where created_by in (select id from going);

/* And anything that is only about signing in. */
delete from public.sessions           where person_id in (select id from going);
delete from public.auth_codes         where person_id in (select id from going);
delete from public.remembered_devices where person_id in (select id from going);
delete from public.person_departments where person_id in (select id from going);

/* --------------------------------------------------------------- the people */

delete from public.people where id in (select id from going);

/* ------------------------------------------------------------- what is left */

select 'left behind' as what, count(*) as people from public.people;
select name, email, role from public.people order by role, name;

commit;
