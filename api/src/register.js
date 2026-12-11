/* Spurgeons Hub — the register, as a spreadsheet.
 *
 * The portal could already export the day it was showing. That is the common
 * case and it stays. This is the other one: a year of Sundays, a term of
 * Wednesdays, everything a department booked since Easter — ranges the
 * portal never has in front of it, because it only ever holds a few weeks.
 *
 * Built here rather than in the browser so the answer does not depend on
 * what happened to be loaded, and so the church can ask for all four hundred
 * days the register keeps without the portal fetching four hundred days to
 * do it.
 */

import { refuse, isAdmin } from './http.js';
import { minutesOf, dayOf, timeOf } from './shape.js';
import { LONDON, ukDay } from './clock.js';

const BOM = '\uFEFF';

/* A field, as a spreadsheet wants it.
 *
 * The leading apostrophe is not decoration. A cell beginning =, +, - or @ is
 * run as a formula by Excel and by Sheets, so a department called '=cmd' in
 * somebody's export becomes somebody else's bad afternoon. */
function cell(v) {
  const s = v == null ? '' : String(v);
  const safe = /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
  return /[",\n\r]/.test(safe) ? '"' + safe.replace(/"/g, '""') + '"' : safe;
}

/* What a mark means, worked out the same way the screens work it out. */
function markOf(row, grace) {
  if (row.status === 'pending') return 'Waiting for approval';
  if (row.status === 'cancelled') return 'Cancelled';
  if (row.status === 'released') return row.checked_in_at ? 'Late' : 'Absent';
  if (row.status === 'in-use') {
    const late = row.checked_in_minutes != null &&
      row.checked_in_minutes > minutesOf(row.starts_at) + grace;
    return late ? 'Late' : 'Attended';
  }
  return 'Scheduled';
}

export async function csv(sql, request, who) {
  if (!isAdmin(who)) return refuse('The register is the church office’s.', 403);

  const url = new URL(request.url);
  const good = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
  const [{ grace, keep }] = await sql`
    select coalesce((select (value #>> '{}')::int from public.settings where key = 'grace_minutes'), 15) as grace,
           coalesce((select (value #>> '{}')::int from public.settings where key = 'register_keep_days'), 400) as keep`;

  let from = good(url.searchParams.get('from')) ? url.searchParams.get('from') : null;
  let to = good(url.searchParams.get('to')) ? url.searchParams.get('to') : from;
  if (!from) return refuse('Which days? Give a from and a to, as 2026-12-09 \u2014 the way a computer writes it.');
  if (to < from) [from, to] = [to, from];

  const span = (Date.parse(to) - Date.parse(from)) / 86400000;
  if (span > keep) {
    return refuse(`The register keeps ${keep} days. Ask for a shorter stretch.`);
  }

  const rows = await sql`
    select b.on_date, b.starts_at, b.ends_at, b.ends_next_day, b.status, b.holder,
           b.cancel_reason, b.decision_note,
           (b.checked_in_at at time zone ${LONDON})::time as checked_in_local,
           extract(hour from (b.checked_in_at at time zone ${LONDON}))::int * 60
             + extract(minute from (b.checked_in_at at time zone ${LONDON}))::int as checked_in_minutes,
           b.checked_in_at,
           r.name as room_name, d.name as dept_name, br.name as branch_name,
           p.name as booked_by_name, a.name as approved_by_name,
           m.name as marked_by_name, s.id as series_id
      from public.bookings b
      join public.rooms r on r.id = b.room_id
      join public.people p on p.id = b.booked_by
      left join public.departments d on d.id = b.department_id
      left join public.branches br on br.id = b.branch_id
      left join public.people a on a.id = b.approved_by
      left join public.people m on m.id = b.checked_in_by
      left join public.recurring_bookings s on s.id = b.series_id
     where b.on_date between ${from}::date and ${to}::date
     order by b.on_date, b.starts_at, r.name`;

  /* dd/mm/yyyy, which is what a spreadsheet opened here reads back. A machine
     set to American dates would read it as 12 October; everything the Hub
     stores and sends stays ISO, and this file is for the church's office. */
  const head = ['Day', 'Room', 'What it is for', 'Branch', 'Booked by', 'Held for',
                'From', 'Until', 'Finishes next day', 'Mark', 'Checked in at',
                /* Was 'Marked by hand by', which only ever had a name in it when
                   an admin waved somebody through. It now holds whoever
                   actually scanned — which is the useful fact, because the
                   person who opens a room is often not the person who booked
                   it. How they got in is already in the Mark column. */
                'Minutes late', 'Checked in by', 'Approved by', 'Status',
                'Part of a plan', 'Note'];

  const body = rows.map(row => {
    const mark = markOf(row, grace);
    const late = row.checked_in_minutes != null
      ? Math.max(0, row.checked_in_minutes - minutesOf(row.starts_at) - grace) : '';
    return [
      ukDay(dayOf(row.on_date)), row.room_name, row.dept_name || '', row.branch_name || '',
      row.booked_by_name, row.holder || '',
      String(row.starts_at).slice(0, 5), String(row.ends_at).slice(0, 5),
      row.ends_next_day ? 'yes' : '',
      mark,
      row.checked_in_local ? String(row.checked_in_local).slice(0, 5) : '',
      late === 0 ? '' : late,
      row.marked_by_name || '',
      row.approved_by_name || '',
      row.status,
      row.series_id ? 'yes' : '',
      row.cancel_reason || row.decision_note || '',
    ].map(cell).join(',');
  });

  /* A byte order mark, so Excel opens it as UTF-8 rather than guessing and
     turning the apostrophe in "Children's Department" into mojibake.
     Written as an escape rather than as the character itself: a real one is
     invisible in an editor and the next person would delete it by accident
     and never see what they had done. */
  const text = BOM + [head.map(cell).join(','), ...body].join('\r\n') + '\r\n';

  return new Response(text, {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition':
        `attachment; filename="spurgeons-register-${from}-to-${to}.csv"`,
      'cache-control': 'no-store',
    },
  });
}
