/* Spurgeons Hub — telling people what happened to their room.
 *
 * One place that writes the church's emails, so they read like one church
 * rather than like whichever part of the code happened to send them.
 *
 * Every one of these is sent and recorded by mail.js, which means the Email
 * screen can answer 'did they ever get told' a year later. A person who has
 * turned a kind off is not sent it, and the record says so rather than the
 * email simply never existing.
 */

import { sendAndRecord } from './mail.js';
import { minutesOf, dayOf } from './shape.js';
import { ukLongDay } from './clock.js';

const SIGN_OFF =
  '\n\n— Spurgeons Hub, Kharis Ministries\n' +
  'You are getting this because you book rooms. ' +
  'Change which emails you get on your People entry.';

const at = t => String(t).slice(0, 5);

/* Everything the templates need, in one query. */
async function detailsOf(sql, bookingId) {
  const [row] = await sql`
    select b.id, b.on_date, b.starts_at, b.ends_at, b.status, b.holder, b.decision_note,
           b.cancel_reason, r.name as room_name, d.name as dept_name,
           p.id as person_id, p.name as person_name, p.email, p.email_prefs
      from public.bookings b
      join public.rooms r on r.id = b.room_id
      join public.people p on p.id = b.booked_by
      left join public.departments d on d.id = b.department_id
     where b.id = ${bookingId}`;
  return row || null;
}

/* 'Room 2, Thursday 10 December 2026, 19:00 to 21:00'.
 *
 * The year is in it on purpose. An email in late December about 'Sunday 4
 * January' has had people turn up a year early. The times are the church's
 * own clock — GMT or BST, the only one the Hub keeps. */
const whenLine = row =>
  `${row.room_name}, ${ukLongDay(dayOf(row.on_date))}, ` +
  `${at(row.starts_at)} to ${at(row.ends_at)}`;

/* What to say, for each thing that can happen. */
function words(kind, row) {
  const line = whenLine(row);
  const what = row.dept_name ? ` for ${row.dept_name}` : '';
  switch (kind) {
    case 'request':
      return [`Asked for: ${row.room_name}`,
        `Your ask has gone to the church office.\n\n${line}${what}.\n\n` +
        `Nothing is booked until they answer. You will get an email either way.`];
    case 'approval':
      return [`Yes: ${row.room_name} is yours`,
        `The office has said yes.\n\n${line}${what}.\n\n` +
        (row.decision_note ? `They said: ${row.decision_note}\n\n` : '') +
        `Scan the code by the door when you get there, or the room frees itself for somebody else.`];
    case 'booked':
      return [`Booked: ${row.room_name}`,
        `${line}${what}.\n\n` +
        (row.holder ? `Being held for ${row.holder}.\n\n` : '') +
        `Scan the code by the door when you arrive.`];
    case 'change':
      return [`Changed: ${row.room_name}`,
        `Your booking has moved.\n\n${line}${what}.`];
    case 'released':
      return [`Released: ${row.room_name}`,
        `${line}${what} has been given back, and is free for anybody now.\n\n` +
        (row.cancel_reason ? `${row.cancel_reason}\n\n` : '') +
        `If that is wrong, book it again — nobody else has taken it yet.`];
    case 'warning':
      return [`${row.room_name} frees itself shortly`,
        `Nobody has scanned into ${line}${what}.\n\n` +
        `If nobody does, the room goes back to free for somebody else.`];
    default:
      return [`${row.room_name}`, line + what + '.'];
  }
}

/* Send one. Never throws: an email that did not go out must not undo a
 * booking that did. The failure is on the record either way. */
export async function tell(sql, env, kind, bookingId) {
  try {
    const row = await detailsOf(sql, bookingId);
    if (!row) return;
    const [subject, text] = words(kind, row);
    await sendAndRecord(sql, env, {
      kind,
      person: { id: row.person_id, name: row.person_name, email: row.email,
                email_prefs: row.email_prefs },
      subject,
      text: text + SIGN_OFF,
      bookingId,
    });
  } catch (e) {
    console.error('Hub API could not send a', kind, 'email:', e && (e.message || e));
  }
}

/* Telling somebody the office said no. There is no booking to point at, so
 * this one takes the request. */
export async function tellDeclined(sql, env, requestId) {
  try {
    const [row] = await sql`
      select q.id, q.on_date, q.starts_at, q.ends_at, q.note, q.typed_room,
             coalesce(r.name, q.typed_room) as room_name, d.name as dept_name,
             p.id as person_id, p.name as person_name, p.email, p.email_prefs
        from public.requests q
        join public.people p on p.id = q.requested_by
        left join public.rooms r on r.id = q.room_id
        left join public.departments d on d.id = q.department_id
       where q.id = ${requestId}`;
    if (!row) return;
    await sendAndRecord(sql, env, {
      kind: 'request',
      person: { id: row.person_id, name: row.person_name, email: row.email,
                email_prefs: row.email_prefs },
      subject: `About ${row.room_name}`,
      text: `The office has answered your ask for ${whenLine(row)}` +
            (row.dept_name ? ` for ${row.dept_name}` : '') + `.\n\n` +
            `${row.note}\n\nIf you would like to talk it through, reply to this ` +
            `or catch somebody in the office.` + SIGN_OFF,
      requestId,
    });
  } catch (e) {
    console.error('Hub API could not send a decline email:', e && (e.message || e));
  }
}
