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
import { bookingFor, requestFor, roomFor, isAdmin, isoDay, minutesNow, dayOf } from './shape.js';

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

export async function state(sql, request, who) {
  const url = new URL(request.url);

  const settingRows = await sql`select key, value from public.settings`;
  const settings = Object.fromEntries(settingRows.map(r => [r.key, r.value]));
  const timezone = settings.timezone || 'Europe/London';

  const today = isoDay(new Date(), timezone);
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
      select r.id, r.slug, r.name, r.seats, r.facilities, r.may_book,
             coalesce(array_agg(distinct d.name) filter (where d.name is not null), '{}') as departments,
             coalesce((select array_agg(ph.image order by ph.position, ph.id)
                         from public.room_photos ph where ph.room_id = r.id), '{}') as photos
        from public.rooms r
        left join public.room_departments rd on rd.room_id = r.id
        left join public.departments d on d.id = rd.department_id
       where r.active
       group by r.id
       order by r.name`,

    sql`select name from public.departments where active order by name`,

    sql`select id, name from public.branches where active order by name`,

    sql`
      select b.id, b.on_date, b.starts_at, b.ends_at, b.status, b.holder,
             b.booked_by, b.series_id, b.series_week, b.checked_in_at,
             (b.checked_in_at at time zone ${timezone})::time as checked_in_local,
             r.slug as room_slug, d.name as dept_name, br.name as branch_name,
             p.name as booked_by_name,
             coalesce(array_agg(g.person_id) filter (where g.person_id is not null), '{}') as guest_ids
        from public.bookings b
        join public.rooms r on r.id = b.room_id
        join public.people p on p.id = b.booked_by
        left join public.departments d on d.id = b.department_id
        left join public.branches br on br.id = b.branch_id
        left join public.booking_guests g on g.booking_id = b.id
       where b.on_date between ${from}::date and ${to}::date
         and b.status <> 'cancelled'
         -- a booking nobody has approved is not a booking, and is nobody
         -- else's business until it is
         and (b.status <> 'pending' or ${admin} or b.booked_by = ${who.id}
              or exists (select 1 from public.booking_guests gg
                          where gg.booking_id = b.id and gg.person_id = ${who.id}))
       group by b.id, r.slug, d.name, br.name, p.name
       order by b.on_date, b.starts_at, r.slug`,

    sql`
      select q.id, q.on_date, q.starts_at, q.ends_at, q.status, q.holder, q.detail,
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
                 (p.password_hash is not null) as has_password,
                 coalesce(array_agg(d.name order by d.name) filter (where d.name is not null), '{}') as departments
            from public.people p
            left join public.person_departments pd on pd.person_id = p.id
            left join public.departments d on d.id = pd.department_id
           group by p.id
           order by p.name`
      : null,
  ]);

  const answered = [];
  for (const q of queries) answered.push(q ? await q : []);
  const [rooms, departments, branches, bookings, requests, recurring, people] = answered;

  return json({
    ok: true,
    today,
    now: minutesNow(new Date(), timezone),
    settings: {
      graceMin: Number(settings.grace_minutes ?? 15),
      openEarlyMin: Number(settings.open_early_minutes ?? 5),
      remindMin: Number(settings.remind_minutes ?? 60),
      requestKeepDays: Number(settings.request_keep_days ?? 14),
      timezone,
    },
    window: { from, to },
    me: { id: who.id, name: who.name, email: who.email, role: who.role },
    rooms: rooms.map(roomFor),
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
      dept: p.departments.length ? p.departments.join(', ') : '—',
    })),
  });
}
