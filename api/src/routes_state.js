/* Spurgeons Hub — everything a screen needs, in one answer.
 *
 * The portal renders from arrays held in memory. Rather than make every screen
 * wait on its own request, it asks for the building once and draws from what
 * comes back. One round trip, and no screen half-drawn while another loads.
 *
 * What comes back depends on who is asking. That decision is made here, in the
 * API, and never in a screen — a screen can be read, edited and re-run by
 * anybody who can open it.
 */

import { json } from './http.js';
import { bookingFor, requestFor, roomFor, prayerFor, isAdmin, dayOf } from './shape.js';
import { LONDON, today as churchDay, minutesNow, zoneName } from './clock.js';
import { photoUrl } from './photos.js';
import { PRAYER_MIN_MINUTES, PRAYER_MAX_DEFAULT } from './routes_prayer.js';

/* How far either side of today the portal asks for by default. The register
 * can ask for any day there has ever been one; it says so when it does. */
const DAYS_BACK = 7;
const DAYS_ON = 35;
const MAX_SPAN_DAYS = 400;

const dayShift = (iso, days) => {
  const d = new Date(iso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

export async function state(sql, request, who, env) {
  const url = new URL(request.url);

  const settingRows = await sql`select key, value from public.settings`;
  const settings = Object.fromEntries(settingRows.map(r => [r.key, r.value]));

  // One clock, in clock.js. Not read from the settings table.
  const now = new Date();
  const today = churchDay(now);
  const asked = {
    from: url.searchParams.get('from'),
    to: url.searchParams.get('to'),
  };
  const good = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
  let from = good(asked.from) ? asked.from : dayShift(today, -DAYS_BACK);
  let to = good(asked.to) ? asked.to : dayShift(today, DAYS_ON);
  if (to < from) [from, to] = [to, from];
  // A window nobody meant to ask for would read the whole building's history
  // into one answer. Trim it rather than refuse — the screen still works.
  if ((new Date(to) - new Date(from)) / 86400000 > MAX_SPAN_DAYS) {
    to = dayShift(from, MAX_SPAN_DAYS);
  }

  const admin = isAdmin(who);

  /* Is Prayer switched on yet?
   *
   * Its table and columns arrive in migrations run by hand in Supabase, so
   * between deploying this Worker and running them there is a window — and
   * without this check every screen in the Hub falls over in it. One missing
   * column and nobody can see a booking.
   *
   * So the columns this file actually reads are asked for by name, not just
   * the table: a half-run set of migrations is the case that would otherwise
   * get through. Prayer is then asked for only if it is all there, and the
   * screens are told which it is rather than being left to show an empty
   * week as though nobody had asked.
   *
   * Nothing is hidden by this: /health still says out loud that a migration
   * has been skipped. */
  const [{ ready: prayerReady }] = await sql`
    select to_regclass('public.prayer_signups') is not null
       and (select count(*) from information_schema.columns
             where table_schema = 'public' and table_name = 'prayer_signups'
               and column_name in ('decision_note', 'ruled_by', 'office_note')) = 3
      as ready`;

  /* One after another, not all at once.
   *
   * These used to go out together with Promise.all. Against a plain Postgres
   * that is faster and works. Against Supabase's pooler it hangs: the Worker
   * holds one connection, postgres.js pipelines the lot down it, and the
   * pooler — which hands out a server connection per transaction — does not
   * answer. The portal then sat on a sign-in that had already succeeded.
   *
   * Seven short queries in a row is a few milliseconds. Correct beats clever.
   */
  const queries = ([
    sql`
      select r.id, r.slug, r.name, r.seats, r.facilities,
             /* Read out of the row as JSON rather than named as columns.
                Migration 0022 is run by hand in Supabase like every other, so
                between deploying this Worker and running it the columns are
                not there — and naming them would fail this query, which is
                the one every screen in the Hub is built on. As JSON a missing
                key is simply null, and roomFor turns that into 'anyone',
                which is what every room was before 0022 anyway. /health still
                says out loud that the migration has been skipped. */
             to_jsonb(r) ->> 'bookable_by' as bookable_by,
             to_jsonb(r) ->> 'used_for'    as used_for,
             coalesce((select array_agg(ph.key order by ph.position, ph.id)
                         from public.room_photos ph where ph.room_id = r.id), '{}') as photo_keys
        from public.rooms r
       where r.active
       order by r.name`,

    sql`select name from public.departments where active order by name`,

    sql`select id, name from public.branches where active order by name`,

    sql`
      select b.id, b.on_date, b.starts_at, b.ends_at, b.ends_next_day, b.status, b.holder,
             b.booked_by, b.series_id, b.series_week, b.checked_in_at,
             (b.checked_in_at at time zone ${LONDON})::time as checked_in_local,
             r.slug as room_slug, d.name as dept_name, br.name as branch_name,
             p.name as booked_by_name,
             coalesce(array_agg(g.person_id) filter (where g.person_id is not null), '{}') as guest_ids,
             /* And their names, not only their numbers.
                Without these the screens could not tell that somebody was
                invited onto a booking — so an invited person's own calendar
                missed it, and the check-in button never appeared for them
                even though the API would have let them in. */
             coalesce(array_agg(distinct gp.name) filter (where gp.name is not null), '{}')
               as guest_names
        from public.bookings b
        join public.rooms r on r.id = b.room_id
        join public.people p on p.id = b.booked_by
        left join public.departments d on d.id = b.department_id
        left join public.branches br on br.id = b.branch_id
        left join public.booking_guests g on g.booking_id = b.id
        left join public.people gp on gp.id = g.person_id
       where b.on_date between ${from}::date and ${to}::date
         and (b.status <> 'cancelled' or b.series_id is not null)
         -- a booking nobody has approved is not a booking, and is nobody
         -- else's business until it is
         and (b.status <> 'pending' or ${admin} or b.booked_by = ${who.id}
              or exists (select 1 from public.booking_guests gg
                          where gg.booking_id = b.id and gg.person_id = ${who.id}))
       group by b.id, r.slug, d.name, br.name, p.name
       order by b.on_date, b.starts_at, r.slug`,

    sql`
      select q.id, q.on_date, q.starts_at, q.ends_at, q.ends_next_day, q.status, q.holder, q.detail,
             q.note, q.typed_room, q.booking_id,
             r.slug as room_slug, d.name as dept_name,
             p.name as requested_by_name, rb.name as ruled_by_name
        from public.requests q
        join public.people p on p.id = q.requested_by
        left join public.rooms r on r.id = q.room_id
        left join public.departments d on d.id = q.department_id
        left join public.people rb on rb.id = q.ruled_by
       where (${admin} or q.requested_by = ${who.id})
       order by q.on_date, q.starts_at`,

    sql`
      select s.id, s.weekday, s.starts_at, s.ends_at, s.start_date, s.weeks,
             s.cancelled_at, r.slug as room_slug, d.name as dept_name,
             p.name as created_by_name, s.created_by
        from public.recurring_bookings s
        join public.rooms r on r.id = s.room_id
        join public.people p on p.id = s.created_by
        left join public.departments d on d.id = s.department_id
       where s.cancelled_at is null
         and (${admin} or s.created_by = ${who.id})
       order by s.start_date`,

    admin
      ? sql`
          select p.id, p.name, p.email, p.role, p.signs_in, p.barred_at,
                 (p.password_hash is not null) as has_password
            from public.people p
           /* Somebody who typed an address at the front door and never
              answered the code is not a member of anything. The row has to
              exist for the code to be attached to it, but it is a sign-in
              half done, not a person, and it used to show up in the church's
              directory as one. Ruth, 21 December: "some emails are not even
              real emails". The sweep clears them out after two days. */
           where p.verified_at is not null or p.signed_up_at is null
           order by p.name`
      : null,

    /* Coming in to pray. Everybody gets the whole list for the window, and
       shape.js takes the name, the contact and the focus off the ones that
       are not theirs — so somebody can see that prayer is happening at six
       on Saturday and decide to come, without being told who is there or
       what they are carrying. */
    !prayerReady ? null : sql`
      select s.id, s.on_date, s.starts_at, s.ends_at, s.how_many, s.first_time,
             s.focus, s.status, s.name, s.contact, s.office_note, s.person_id,
             s.decision_note, s.created_at, r.slug as room_slug,
             nb.name as noted_by_name, rb.name as ruled_by_name,
             /* Has the church's own diary since taken that room?
                A sign-up is checked against the diary when it is made, but a
                meeting booked afterwards lands on top of it — and somebody
                who was told yes would turn up to a room full of the youth
                group. So every row carries whether that has happened, and
                both screens say so. Read through the bookings' own period
                column, so a meeting past midnight counts the same way it
                does everywhere else. */
             exists (select 1 from public.bookings b
                      where b.room_id = s.room_id
                        and b.status in ('booked', 'in-use')
                        and b.period && tsrange(s.on_date + s.starts_at,
                                                s.on_date + s.ends_at, '[)'))
               as room_in_use
        from public.prayer_signups s
        left join public.rooms r on r.id = s.room_id
        left join public.people nb on nb.id = s.noted_by
        left join public.people rb on rb.id = s.ruled_by
       where s.on_date between ${from}::date and ${to}::date
         -- one nobody has answered yet is nobody else's business, the same
         -- rule a booking waiting for the office keeps
         and (s.status <> 'waiting' or ${admin} or s.person_id = ${who.id})
       order by s.on_date, s.starts_at, s.id`,

    /* The office's running total, over everything there has ever been —
       which the window above cannot answer. */
    admin && prayerReady
      ? sql`
          select count(*)::int as signups,
                 coalesce(sum(how_many), 0)::int as people
            from public.prayer_signups where status = 'coming'`
      : null,

    /* The rooms that are no longer in the building.
     *
     * Retiring one keeps everything booked into it, so those bookings are
     * still on the calendar and in the register long after the room has gone
     * from every list. The portal had no name for them and fell back to
     * printing the slug: Ruth, 21 December, looking at a prayer meeting in a
     * retired room, "r5". The name, and nothing else — a retired room is not
     * a room anybody can book, and must never be mistaken for one.
     */
    sql`select slug, name from public.rooms where not active order by name`,

    /* And, for the office alone, the closed rooms in full.
     *
     * Ruth, 28 December 2026: "add a toogle instead of giving admin to
     * remove it and create another one." A switch needs something to switch
     * back on, and a closed room used to leave the portal altogether: the
     * only way back was to make the room again by its old short name and
     * hope. These are the same rooms, whole, so the Rooms screen can list
     * them and turn one back on.
     *
     * Kept apart from `rooms` on purpose. Everything in the portal that
     * offers a room to book reads that list, and a closed room must not
     * appear in any of them. */
    admin
      ? sql`
          select r.id, r.slug, r.name, r.seats, r.facilities, r.active,
                 to_jsonb(r) ->> 'bookable_by' as bookable_by,
                 to_jsonb(r) ->> 'used_for'    as used_for,
                 coalesce((select array_agg(ph.key order by ph.position, ph.id)
                             from public.room_photos ph where ph.room_id = r.id), '{}') as photo_keys
            from public.rooms r
           where not r.active
           order by r.name`
      : null,
  ]);

  const answered = [];
  for (const q of queries) answered.push(q ? await q : []);
  const [rooms, departments, branches, bookings, requests, recurring, people,
         prayer, prayerEver, retired, closed] = answered;

  return json({
    ok: true,
    today,
    now: minutesNow(now),
    settings: {
      graceMin: Number(settings.grace_minutes ?? 15),
      openEarlyMin: Number(settings.open_early_minutes ?? 5),
      remindMin: Number(settings.remind_minutes ?? 60),
      requestKeepDays: Number(settings.request_keep_days ?? 14),
      registerKeepDays: Number(settings.register_keep_days ?? 400),
      /* The longest one time of prayer may be. No limit until the office sets
         one — Ruth, 11 December: "one can pray for more than four hours so
         dont restrict it." The form uses it to stop offering finish times it
         would only be refused for; the API refuses them too, because a screen
         is not where a rule lives. */
      prayerMaxMin: (() => {
        const n = Number(settings.prayer_max_minutes);
        return Number.isInteger(n) && n >= PRAYER_MIN_MINUTES && n <= 24 * 60
          ? n : PRAYER_MAX_DEFAULT;
      })(),
      // How to reach the office, once the office has said. Empty until then.
      officeEmail: String(settings.office_email ?? ''),
      officePhone: String(settings.office_phone ?? ''),
      // So no screen has to guess which clock a time is on.
      timezone: LONDON,
      zone: zoneName(now),
    },
    window: { from, to },
    me: { id: who.id, name: who.name, email: who.email, role: who.role },
    rooms: rooms.map(r => roomFor({ ...r,
      photos: (r.photo_keys || []).map(k => photoUrl(env, k)) })),
    /* Names for rooms that have been retired, so the record can say what the
       room was called. Not rooms: names. */
    retiredRooms: retired.map(r => ({ id: r.slug, name: r.name })),
    /* The office only, and never offered anywhere a room can be booked. */
    closedRooms: admin
      ? closed.map(r => roomFor({ ...r,
          photos: (r.photo_keys || []).map(k => photoUrl(env, k)) }))
      : [],
    departments: departments.map(d => d.name),
    branches: branches.map(b => ({ id: b.id, name: b.name })),
    bookings: bookings.map(b => bookingFor(b, who)),
    requests: requests.map(requestFor),
    recurring: recurring.map(s => ({
      id: s.id, room: s.room_slug, dept: s.dept_name || '',
      weekday: s.weekday, from: s.starts_at.slice(0, 5), to: s.ends_at.slice(0, 5),
      startDate: dayOf(s.start_date), weeks: s.weeks, by: s.created_by_name,
    })),
    people: people.map(p => ({
      id: p.id, name: p.name, email: p.email, role: p.role,
      signsIn: p.signs_in, barred: p.barred_at != null, hasPassword: p.has_password,
    })),
    prayerReady,
    prayer: prayer.map(s => prayerFor(s, who)),
    prayerEver: prayerEver.length
      ? { signups: prayerEver[0].signups, people: prayerEver[0].people }
      : null,
  });
}
