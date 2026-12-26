/* Spurgeons Hub — a term booked in one go.
 *
 * The pattern is kept in recurring_bookings; the weeks it produces are real
 * rows in bookings. That is deliberate. It means a clash in week nine is
 * caught by exactly the same rule that catches any other clash, and a week
 * somebody skips is a cancelled booking rather than a number in a list that
 * something else has to remember.
 *
 * Nothing is created quietly. If any week clashes, the portal says which ones
 * and does nothing, unless it is asked again and told to skip them — at which
 * point the weeks it skipped are written into the record.
 */

import { json, refuse } from './http.js';
import { record } from './record.js';
import { timeOf, minutesOf, dayOf, isAdmin, mayBook } from './shape.js';
import { clockTrouble, ukLongDay, addDays } from './clock.js';
import { roomRefusal } from './routes_bookings.js';


const isDay = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
/* How many weeks a plan may run for.
 *
 * Ruth, 15 December: "can the limit for check in bookings be up to 4 weeks
 * so people dont take advantage" — and, seeing an office dropdown offering
 * eleven: "i said max one can book is 4 weeks."
 *
 * Four, for everybody, the office included. I had let the office past it on
 * my own reckoning and she had not asked for that. Asking again is a
 * renewal, and a renewal is also how the office finds out a group has
 * stopped coming. */
const MAX_WEEKS = 4;

function asTime(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'string' && /^\d{1,2}:\d{2}$/.test(v)) return timeOf(minutesOf(v));
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 && n < 24 * 60 ? timeOf(n) : null;
}

/* Monday is 1, Sunday is 7 — the way the rest of the world counts, and the
 * way the database's check constraint counts. JavaScript puts Sunday at 0. */
const isoWeekday = iso => {
  const d = new Date(iso + 'T12:00:00Z').getUTCDay();
  return d === 0 ? 7 : d;
};

/* Work out what was asked for, and say plainly what is wrong with it. */
async function readPlan(sql, body, who) {
  const startDate = isDay(body.startDate) ? body.startDate : null;
  const from = asTime(body.from);
  const to = asTime(body.to);
  const weeks = Number(body.weeks);

  if (!startDate) return { bad: 'Which day does it start?' };
  if (!from || !to) return { bad: 'What time does it start and finish?' };
  if (to <= from) return { bad: 'The finish time has to be after the start time.' };
  if (!Number.isInteger(weeks) || weeks < 1 || weeks > MAX_WEEKS) {
    return { bad: `How many weeks? Between 1 and ${MAX_WEEKS}. ` +
                  `Book the next four when these are done.` };
  }

  const weekday = isoWeekday(startDate);
  if (body.weekday != null && Number(body.weekday) !== weekday) {
    return { bad: 'The first date is not the weekday the plan is for.' };
  }

  /* A term runs straight through a clock change on its own — wall-clock
     times, not instants. A week whose time does not exist cannot be held, so
     the plan is refused rather than booked with a hole in it. */
  for (let i = 0; i < weeks; i++) {
    const trouble = clockTrouble(addDays(startDate, i * 7), minutesOf(from), minutesOf(to));
    if (trouble) return { bad: trouble };
  }

  const [room] = await sql`
    select r.id, r.slug, r.name, r.active,
           to_jsonb(r) ->> 'bookable_by' as bookable_by
      from public.rooms r
     where lower(r.slug) = lower(${String(body.room || '')})`;
  if (!room || !room.active) return { bad: 'That is not one of our rooms.' };

  const days = [];
  for (let n = 0; n < weeks; n++) days.push(addDays(startDate, n * 7));

  return { room, startDate, from, to, weeks, weekday, days };
}

/* Which of these weeks is already somebody else's? */
async function clashesIn(sql, roomId, days, from, to) {
  const rows = await sql`
    select b.on_date, b.starts_at, b.ends_at, b.status, d.name as dept_name
      from public.bookings b
      left join public.departments d on d.id = b.department_id
     where b.room_id = ${roomId}
       -- 'pending' belongs here as of 12 December. A term of Tuesdays used to
       -- be laid straight over hours somebody had asked for and not been
       -- answered on, and the ask then could never be approved.
       and b.status in ('pending', 'booked', 'in-use')
       and b.on_date = any(${days}::date[])
       and b.starts_at < ${to} and b.ends_at > ${from}
     order by b.on_date`;
  return rows.map(r => ({
    on: dayOf(r.on_date),
    from: r.starts_at.slice(0, 5),
    to: r.ends_at.slice(0, 5),
    /* A booked room says what it is for, as it does on every other screen.
       A room somebody has merely asked for says nothing: an ask reaches the
       office and the person who made it, and this preview is read by whoever
       is planning the term. */
    dept: r.status === 'pending' ? '' : (r.dept_name || ''),
    asked: r.status === 'pending',
  }));
}

/* Before committing to a term, see what it would do. */
export async function preview(sql, request, who, body) {
  const plan = await readPlan(sql, body, who);
  if (plan.bad) return refuse(plan.bad, plan.status || 400);
  const clashes = await clashesIn(sql, plan.room.id, plan.days, plan.from, plan.to);
  return json({
    ok: true,
    room: plan.room.slug,
    weekday: plan.weekday,
    weeks: plan.days.map((on, i) => ({
      week: i + 1, on,
      clash: clashes.find(c => c.on === on) || null,
    })),
    clashes,
  });
}

export async function create(sql, request, who, body, env) {
  /* The onsite team reads the building and books nothing. Ruth,
     26 December: a Viewer "can see the bookings calendar". */
  if (!mayBook(who)) return refuse('Only somebody who books rooms can do that.', 403);
  const plan = await readPlan(sql, body, who);
  if (plan.bad) return refuse(plan.bad, plan.status || 400);

  /* A room the office keeps for itself, for a whole term at a time, is the
     case where getting it wrong costs the most. */
  const kept = roomRefusal(plan.room, who);
  if (kept) return refuse(kept, 403);

  const clashes = await clashesIn(sql, plan.room.id, plan.days, plan.from, plan.to);
  const skipping = body.skipClashes === true;
  if (clashes.length && !skipping) {
    // 'asked for' when every week in the way is an unanswered ask, because
    // 'taken' would say the office had decided something it has not.
    const how = clashes.every(c => c.asked) ? 'already asked for' : 'already taken';
    return refuse(
      clashes.length === 1
        ? `${plan.room.name} is ${how} on ${ukLongDay(clashes[0].on)}.`
        : `${plan.room.name} is ${how} on ${clashes.length} of those weeks.`,
      409, { clashes, hint: 'Send it again with skipClashes to book the rest.' });
  }

  const skipped = new Set(clashes.map(c => c.on));
  const office = isAdmin(who);

  const made = await sql.begin(async sql => {
    const dept = String(body.dept || '').trim();
    let deptId = null;
    if (dept) {
      const [found] = await sql`select id from public.departments where lower(name) = lower(${dept})`;
      deptId = found ? found.id
        : (await sql`insert into public.departments (name, source) values (${dept}, 'written-in')
                     returning id`)[0].id;
    }

    const [series] = await sql`
      insert into public.recurring_bookings
        (room_id, department_id, weekday, starts_at, ends_at, start_date, weeks, created_by)
      values (${plan.room.id}, ${deptId}, ${plan.weekday}, ${plan.from}, ${plan.to},
              ${plan.startDate}, ${plan.weeks}, ${who.id})
      returning id`;

    const booked = [];
    for (let i = 0; i < plan.days.length; i++) {
      const on = plan.days[i];
      if (skipped.has(on)) continue;
      const [row] = await sql`
        insert into public.bookings
          (room_id, on_date, starts_at, ends_at, department_id, booked_by, holder,
           status, approved_by, approved_at, series_id, series_week)
        values (${plan.room.id}, ${on}, ${plan.from}, ${plan.to}, ${deptId}, ${who.id},
                ${String(body.holder || '').trim() || null},
                ${office ? 'booked' : 'pending'},
                ${office ? who.id : null}, ${office ? new Date() : null},
                ${series.id}, ${i + 1})
        returning id`;
      booked.push(row.id);
    }

    await record(sql, {
      bookingId: booked[0] ?? null, action: 'series-created', who,
      note: `${booked.length} of ${plan.weeks} weeks in ${plan.room.name}` +
            (skipped.size ? `, skipping ${skipped.size} already taken` : '') + '.',
      changes: { weeks: plan.days.map((on, i) => ({ week: i + 1, on, skipped: skipped.has(on) })) },
    });

    return { seriesId: series.id, booked, skipped: [...skipped] };
  });

  return json({
    ok: true,
    seriesId: made.seriesId,
    booked: made.booked.length,
    skipped: made.skipped,
    waiting: !office,
  }, 201);
}

/* Calling off the rest of a term. Weeks that have already happened are left
 * alone — they are the record of what the building did. */
export async function cancel(sql, request, who, id, body) {
  const [series] = await sql`
    select s.*, r.name as room_name from public.recurring_bookings s
      join public.rooms r on r.id = s.room_id where s.id = ${id}`;
  if (!series) return refuse('That plan is not there any more.', 404);
  if (!isAdmin(who) && series.created_by !== who.id) {
    return refuse('That is not your plan to cancel.', 403);
  }

  const why = String(body.reason || '').trim() || null;
  const out = await sql.begin(async sql => {
    const gone = await sql`
      update public.bookings
         set status = 'cancelled', cancelled_at = now(),
             cancel_reason = ${why || 'The whole plan was called off.'}
       where series_id = ${id}
         and status in ('pending', 'booked')
         and on_date >= current_date
      returning id`;
    await sql`update public.recurring_bookings set cancelled_at = now() where id = ${id}`;
    await record(sql, {
      bookingId: gone[0]?.id ?? null, action: 'series-cancelled', who,
      note: (why ? why + ' ' : '') + `${gone.length} weeks still to come were called off.`,
    });
    return gone.length;
  });

  return json({ ok: true, cancelled: out });
}
