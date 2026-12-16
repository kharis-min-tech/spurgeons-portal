/* Take the demo accounts out of the Hub.
 *
 * Ruth, 16 December: "remove all demo accounts", and, asked what should
 * happen to the ones with history: delete the person and their bookings.
 *
 * It is not reversible, and it takes the register's record of those rooms
 * being used with it. The building's real people are untouched.
 *
 * The first go at this named public.person_departments, which is in the
 * migrations but not in the database. The whole thing is one transaction,
 * so nothing happened. Rather than guess which other tables have drifted,
 * every delete now checks the table is there and says so when it is not.
 *
 * Run it whole, then read the NOTICE lines underneath.
 */

begin;

/* ---------------------------------------------------------------- who goes */

/* Two kinds, and they are not judged the same way.
 *
 * is_demo is the real thing. auth.js: `if (person.is_demo) return { method:
 * 'open' }` — an account marked demo signs in with no code at all. There is
 * no ambiguity about those, so they go whatever else is true of them.
 *
 * The fake domains are a guess, and a guess can be wrong about a real
 * person, so those are held to the guards below. */

create temporary table going on commit drop as
  select id, name, email, role, is_demo,
         (is_demo
            or lower(email) = 'demo@kharis.org') as certain
    from public.people
   where is_demo
      or lower(email) = 'demo@kharis.org'
      or email ilike '%.invalid'
      or email ilike '%.local'
      or email ilike '%.test'
      or email ilike '%@example.com'
      or email ilike '%@example.org'
  ;

/* No Owner is ever taken by this, marked demo or not: the church must not
   be able to lock itself out by running a tidy-up. */
delete from going where role = 'owner';

/* And nobody real goes to a guess. Somebody who has signed in this past
   month stays, unless they are marked demo, in which case the marking is
   what signed them in. */
delete from going
 where not certain
   and id in (select person_id from public.sessions
               where last_seen_at > now() - interval '30 days');

select 'about to remove' as what, count(*) as people from going;

select name, email, role,
       case when is_demo then 'marked demo, signs in with no code'
            else 'a fake domain' end as why,
       (select count(*) from public.bookings b where b.booked_by = g.id) as bookings,
       (select count(*) from public.requests r where r.requested_by = g.id) as requests
  from going g order by is_demo desc, email;

/* ------------------------------------------- their things, in order of keys */

do $$
declare
  t    record;
  n    bigint;
  gone text[] := '{}';
  skip text[] := '{}';
begin
  for t in
    /* Order matters. The five RESTRICT tables first, and bookings before
       the plans that made them, because a booking points at its plan. */
    select * from (values
      (1, 'prayer_signups',     'person_id'),
      (2, 'share_links',        'created_by'),
      (3, 'requests',           'requested_by'),
      (4, 'bookings',           'booked_by'),
      (5, 'recurring_bookings', 'created_by'),
      (6, 'sessions',           'person_id'),
      (7, 'auth_codes',         'person_id'),
      (8, 'remembered_devices', 'person_id'),
      (9, 'person_departments', 'person_id')
    ) as v(ord, tbl, col) order by ord
  loop
    if to_regclass('public.' || t.tbl) is null then
      skip := skip || t.tbl;
      continue;
    end if;
    execute format('delete from public.%I where %I in (select id from going)',
                   t.tbl, t.col);
    get diagnostics n = row_count;
    if n > 0 then gone := gone || format('%s: %s', t.tbl, n); end if;
  end loop;

  raise notice 'removed  %', coalesce(array_to_string(gone, ', '), 'nothing');
  if array_length(skip, 1) is not null then
    raise notice 'not in this database, skipped: %', array_to_string(skip, ', ');
  end if;
end $$;

/* --------------------------------------------------------------- the people */

delete from public.people where id in (select id from going);

/* ------------------------------------------------------------- what is left */

select 'left behind' as what, count(*) as people from public.people;
select name, email, role from public.people order by role, name;

commit;
