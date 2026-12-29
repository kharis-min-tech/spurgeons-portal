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

/* Ruth, 11 December, on 'You are getting this because you book rooms.
   Change which emails you get on your People entry': remove that.
   The church's name stays — a letter should say who it is from. The line
   about preferences went: it is on every email the Hub has ever sent, it is
   the first thing the eye lands on under a short message, and somebody who
   asked to come and pray does not need telling why they were written to. */
const SIGN_OFF = '\n\nSpurgeons Hub, Kharis Ministries';

const at = t => String(t).slice(0, 5);

/* Everything the templates need, in one query. */
async function detailsOf(sql, bookingId) {
  const [row] = await sql`
    select b.id, b.on_date, b.starts_at, b.ends_at, b.status, b.holder, b.decision_note,
           b.cancel_reason, b.room_id, r.name as room_name, d.name as dept_name,
           p.id as person_id, p.name as person_name, p.email, p.email_prefs
      from public.bookings b
      join public.rooms r on r.id = b.room_id
      join public.people p on p.id = b.booked_by
      left join public.departments d on d.id = b.department_id
     where b.id = ${bookingId}`;
  return row || null;
}

/* 'Room 2, Thursday 10 December 2026, 19:00 to 21:00'. The year is in it: an
 * email in late December about 'Sunday 4 January' reads as this year. */
const whenLine = row =>
  `${row.room_name}, ${ukLongDay(dayOf(row.on_date))}, ` +
  `${at(row.starts_at)} to ${at(row.ends_at)}`;

/* Somewhere else to go, said in the letter rather than left to them.
 *
 * Named rather than hinted at: 'check the other rooms' is the answer to a
 * question they have not asked yet, and they would have to sign in, pick
 * the day and pick the hour again to find out what this already knows.
 *
 * It says 'were free' on purpose. Nothing is held for anybody by an email,
 * and a room that is free this minute can be gone by the time they read
 * it. Promising otherwise would be the second disappointment in one
 * letter. */
function elsewhere(row) {
  const free = row.other_rooms || [];
  if (!free.length) {
    return `Every other room was busy at that hour, so it is worth trying ` +
           `another time or another day.`;
  }
  const names = free.length === 1 ? free[0]
    : `${free.slice(0, -1).join(', ')} and ${free[free.length - 1]}`;
  return `${free.length === 1 ? 'One other room was' : 'These rooms were'} ` +
         `free at that hour: ${names}. Nothing is being held, so ask as soon ` +
         `as you can if you would like one of them.`;
}

/* Which rooms had nothing in them at that hour. Only rooms still in the
 * portal, so a room that was taken out alongside this one is never offered
 * as somewhere to go instead. */
async function roomsFreeAt(sql, row, exceptRoomId) {
  const rows = await sql`
    select r.name
      from public.rooms r
     where r.active
       and r.id <> ${exceptRoomId}
       and not exists (
         select 1 from public.bookings b
          where b.room_id = r.id
            and b.status in ('pending', 'booked', 'in-use')
            and b.on_date = ${row.on_date}
            and b.starts_at < ${row.ends_at} and b.ends_at > ${row.starts_at})
     order by r.seats desc, r.name
     limit 4`;
  return rows.map(r => r.name);
}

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
    /* The room itself has gone. 'released' is the wrong letter for this: it
     * says the room is free for anybody now and invites them to book it
     * again, and there is no room left to book. Ruth, 28 December 2026: "if
     * a room is deleted and people were requesting that room, make sure
     * theres an automatic email on rejection due to the fact that the room
     * was deleted/removed."
     *
     * And, the same day: "add an alternative potentially saying check other
     * rooms available." So it does better than pointing at the Rooms screen
     * and names the rooms that were actually free at their hour, which is
     * the question they were about to go and ask anyway. */
    case 'roomgone':
      /* The same closure reaches two different people. One was waiting to
         hear; the other had the room and is about to turn up at a locked
         door. "Nobody has said no to what you asked for" is a comfort to
         the first and a puzzle to the second, who was told yes. */
      return [`${row.room_name} is closed`,
        `${line}${what} cannot go ahead.\n\n` +
        `${row.room_name} has been closed, so there is no room left to hold ` +
        `for you. ` +
        (row.was_confirmed
          ? `This was booked and confirmed, and it is the room being shut ` +
            `that has ended it, nothing you did.`
          : `Nobody has said no to what you asked for.`) +
        ` The room itself is shut, and nothing else of yours is ` +
        `affected.\n\n` +
        elsewhere(row)];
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

/* The one letter about a room that has gone, for either kind of waiting.
 *
 * A booking waiting to be approved and an ask waiting to be answered are the
 * same disappointment and get the same letter, with the same list of
 * somewhere else to go. The alternative is looked up once, here, because
 * words() cannot reach the database and should not.
 */
export async function tellRoomGone(sql, env, { bookingId, requestId, confirmed }) {
  try {
    const row = bookingId
      ? await detailsOf(sql, bookingId)
      : await askDetailsOf(sql, requestId);
    if (!row) return;
    /* Told, not read: by the time this runs the booking says 'cancelled',
       so the row cannot remember whether it had been said yes to. */
    row.was_confirmed = confirmed === true;
    row.other_rooms = await roomsFreeAt(sql, row, row.room_id);
    const [subject, text] = words('roomgone', row);
    await sendAndRecord(sql, env, {
      kind: 'roomgone',
      person: { id: row.person_id, name: row.person_name, email: row.email,
                email_prefs: row.email_prefs },
      subject,
      text: text + SIGN_OFF,
      bookingId: bookingId ?? null,
      requestId: requestId ?? null,
    });
  } catch (e) {
    console.error('Hub API could not send a roomgone email:', e && (e.message || e));
  }
}

/* The same facts, off an ask rather than off a booking. */
async function askDetailsOf(sql, requestId) {
  const [row] = await sql`
    select q.id, q.on_date, q.starts_at, q.ends_at, q.room_id,
           coalesce(r.name, q.typed_room) as room_name, d.name as dept_name,
           p.id as person_id, p.name as person_name, p.email, p.email_prefs
      from public.requests q
      join public.people p on p.id = q.requested_by
      left join public.rooms r on r.id = q.room_id
      left join public.departments d on d.id = q.department_id
     where q.id = ${requestId}`;
  return row || null;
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

/* ---------------------------------------------------------------- prayer --
 *
 * Three letters, one for each thing that can happen to a prayer booking.
 * They are written to be read by somebody who has just filled in a form on a
 * phone and wants to know whether they are expected on Saturday morning. So:
 * what they asked for, where it stands, and what happens next. In that order,
 * every time.
 */

async function prayerDetails(sql, prayerId) {
  const [row] = await sql`
    select s.id, s.on_date, s.starts_at, s.ends_at, s.decision_note, s.how_many,
           coalesce(r.name, 'wherever there is room') as room_name,
           p.id as person_id, p.name as person_name, p.email, p.email_prefs,
           rb.name as ruled_by_name
      from public.prayer_signups s
      join public.people p on p.id = s.person_id
      left join public.rooms r on r.id = s.room_id
      left join public.people rb on rb.id = s.ruled_by
     where s.id = ${prayerId}`;
  return row || null;
}

/* The same thing as rows, for the top of the letter.
 *
 * Ruth, 11 December: "make sure the email has the email format." A booking is
 * three facts that have to be read against each other, and somebody skimming
 * on a phone should find the time without reading a paragraph to get to it. */
const prayerFacts = row => [
  ['Day', ukLongDay(dayOf(row.on_date))],
  ['Time', `${at(row.starts_at)} to ${at(row.ends_at)}`],
  ['Room', row.room_name],
  ...(row.how_many > 1 ? [['Coming', `${row.how_many} people`]] : []),
];

/* They have just asked. Nothing is settled yet, and the letter says so
 * rather than letting them read 'thank you' as 'yes'. */
export async function tellPrayer(sql, env, prayerId) {
  try {
    const row = await prayerDetails(sql, prayerId);
    if (!row) return { sent: false, why: 'gone' };
    /* The one email that is sent while somebody is still looking at the
       screen. What it did is handed back, so the screen can say 'we have
       emailed you' only when that is true — a confirmation nobody got is
       worse than no confirmation at all. */
    return await sendAndRecord(sql, env, {
      kind: 'prayer',
      person: { id: row.person_id, name: row.person_name, email: row.email,
                email_prefs: row.email_prefs },
      subject: 'We have your prayer booking request',
      details: prayerFacts(row),
      text:
        `Thank you for asking to come and pray at Spurgeons Road. ` +
        `This is what we have.\n\n` +
        `Nothing is confirmed yet. The church office will look at it and you ` +
        `will get an email either way.\n\n` +
        `Please wait for that email before making the journey.\n\n` +
        `If you need to change or withdraw this, you can do it yourself in the ` +
        `Hub, or reply to this email.` + SIGN_OFF,
      prayerId,
    });
  } catch (e) {
    console.error('Hub API could not send a prayer email:', e && (e.message || e));
    return { sent: false, why: 'failed', detail: String((e && e.message) || e) };
  }
}

/* The office has said yes. */
export async function tellPrayerYes(sql, env, prayerId) {
  try {
    const row = await prayerDetails(sql, prayerId);
    if (!row) return;
    await sendAndRecord(sql, env, {
      kind: 'prayer',
      person: { id: row.person_id, name: row.person_name, email: row.email,
                email_prefs: row.email_prefs },
      subject: 'Confirmed: your prayer booking at Spurgeons Road',
      details: prayerFacts(row),
      text:
        `The church office has confirmed your prayer booking. You are expected ` +
        `at the time above.\n\n` +
        (row.decision_note ? `From the office: ${row.decision_note}\n\n` : '') +
        `If you can no longer come, please take your name off in the Hub or let ` +
        `the office know.` + SIGN_OFF,
      prayerId,
    });
  } catch (e) {
    console.error('Hub API could not send a prayer approval email:', e && (e.message || e));
  }
}

/* The office has said no, and had to say why — the database insists on it. */
export async function tellPrayerNo(sql, env, prayerId) {
  try {
    const row = await prayerDetails(sql, prayerId);
    if (!row) return;
    await sendAndRecord(sql, env, {
      kind: 'prayer',
      person: { id: row.person_id, name: row.person_name, email: row.email,
                email_prefs: row.email_prefs },
      subject: 'About your prayer booking at Spurgeons Road',
      details: prayerFacts(row),
      text:
        `Thank you for asking to come and pray. We are sorry — we are not able ` +
        `to have you at that time.\n\n` +
        `${row.decision_note}\n\n` +
        /* Ruth, 11 December, cutting the rest of it. What is left is the one
           thing that matters: a no has to leave the door open. Everything
           after that was the Hub talking about itself. */
        `Please do ask again for another time.` + SIGN_OFF,
      prayerId,
    });
  } catch (e) {
    console.error('Hub API could not send a prayer decline email:', e && (e.message || e));
  }
}

/* The office has taken somebody off a booking it had already confirmed.
 *
 * Without this they turn up to a locked building at six in the morning and
 * nobody knows why they are cross. The office is made to say why, so there
 * is always something to put in it.
 */
export async function tellPrayerOff(sql, env, prayerId) {
  try {
    const row = await prayerDetails(sql, prayerId);
    if (!row) return;
    // what the office said to them, and never the note it keeps for itself
    const [said] = await sql`select decision_note from public.prayer_signups where id = ${prayerId}`;
    await sendAndRecord(sql, env, {
      kind: 'prayer',
      person: { id: row.person_id, name: row.person_name, email: row.email,
                email_prefs: row.email_prefs },
      subject: 'Your prayer booking has been cancelled',
      details: prayerFacts(row),
      text:
        `We are sorry — the church office has had to cancel your prayer ` +
        `booking.\n\n` +
        (said && said.decision_note ? `${said.decision_note}\n\n` : '') +
        `Please ask again for another time in the Hub, or ring the office and ` +
        `we will find you one.` + SIGN_OFF,
      prayerId,
    });
  } catch (e) {
    console.error('Hub API could not send a prayer cancellation email:', e && (e.message || e));
  }
}

/* ---------------------------------------------------------------- the keys */

/* Somebody has been made an admin, or an owner, or had it taken away again.
 *
 * Ruth, 14 December: "make Luke.Mbanya@kharis.org admin then send a short
 * email to say that email's admin to the email."
 *
 * Being given the office's own screens is not a small thing — it is the
 * difference between asking for a room and deciding who gets one — so the
 * person is told, rather than finding out the next time they sign in. A
 * refusal to send is swallowed: a letter that will not go must never undo a
 * change the church has already made.
 */
const ROLE_WORDS = {
  owner:  'an Owner',
  admin:  'an Admin',
  leader: 'a Group leader',
  member: 'a Member',
};

/* The same thing said two ways. It was one set of sentences with a regex
   turning 'you' into 'they', which caught the first pronoun and left the
   rest: "They can do everything an Admin can, and you are also the only one
   who can change what anybody else may do." Two plain maps instead. */
const WHAT_THEY_CAN_DO_ABOUT_THEM = {
  owner:
    'They can do everything an Admin can, and they are also the only one who ' +
    'can change what anybody else may do.',
  admin:
    'They answer the room requests that come in, they can book a room without ' +
    'waiting for anybody, and they can see the register for the whole building.',
  leader:
    'They book rooms for their group and see who turned up to their own bookings.',
  member:
    'They ask for a room and the office answers.',
};

const WHAT_THEY_CAN_DO = {
  owner:
    'As an Owner you can do everything an Admin can, and you are also the ' +
    'only one who can change what anybody else may do.',
  admin:
    'As an Admin you answer the room requests that come in, you can book a ' +
    'room without waiting for anybody, and you can see the register for the ' +
    'whole building.',
  leader:
    'As a Group leader you book rooms for your group and see who turned up ' +
    'to your own bookings.',
  member:
    'As a Member you ask for a room and the office answers.',
};

/* Their account has been closed.
 *
 * Sent after the row has gone, from what was read off it first, because
 * there is nothing left to read afterwards. Short: somebody who has just
 * been removed does not want a page about it, and the office is the place
 * to take it up.
 */
export async function tellRemoved(sql, env, person) {
  try {
    if (!person || !person.email) return { sent: false, why: 'no address' };
    return await sendAndRecord(sql, env, {
      kind: 'removed',
      to: person.email,
      subject: 'Your Spurgeons Hub account has been closed',
      text:
        `Your account on Spurgeons Hub has been closed by the church ` +
        `office.\n\n` +
        `You can no longer sign in or book a room.\n\n` +
        `If you think this is a mistake, please speak to the church ` +
        `office.` + SIGN_OFF,
    });
  } catch (e) {
    console.error('Hub API could not send a removal email:', e && (e.message || e));
    return { sent: false, why: 'failed' };
  }
}

export async function tellTheirRole(sql, env, personId, was) {
  try {
    const [row] = await sql`
      select id, name, email, role, email_prefs from public.people where id = ${personId}`;
    if (!row || !row.email) return { sent: false, why: 'gone' };

    /* Somebody else is told as well, if the church has said who.
     *
     * Appointing an Admin or an Owner is a decision the church should have a
     * written record of landing somewhere other than the inbox of the person
     * it was about. The address lives in settings, so it can be changed
     * without a deploy, and nothing is copied when it is blank. */
    const [copy] = await sql`
      select value #>> '{}' as who from public.settings where key = 'role_copy_to'`;
    const copyTo = copy && String(copy.who || '').trim();

    const now = ROLE_WORDS[row.role] || 'a Member';
    const before = ROLE_WORDS[was] || null;
    const raised = (row.role === 'admin' || row.role === 'owner');

    const out = await sendAndRecord(sql, env, {
      kind: 'role',
      person: { id: row.id, name: row.name, email: row.email, email_prefs: row.email_prefs },
      subject: raised
        ? `You are now ${now.replace(/^an? /, '')} on Spurgeons Hub`
        : `What you can do on Spurgeons Hub has changed`,
      details: [
        ['Your email', row.email],
        ['You are now', now.replace(/^an? /, '')],
        ...(before ? [['You were', before.replace(/^an? /, '')]] : []),
      ],
      text:
        `The church office has made you ${now} on Spurgeons Hub.\n\n` +
        (WHAT_THEY_CAN_DO[row.role] || '') + `\n\n` +
        `Sign in at ${env.SEATS_PORTAL_URL || 'the Hub'} with this email ` +
        `address and you will see it.` + SIGN_OFF,
    });

    if (copyTo && copyTo.toLowerCase() !== String(row.email).toLowerCase()) {
      /* Its own letter rather than a blind copy, so the person reading it is
         told plainly what it is and is not left working out why a letter
         addressed to somebody else has arrived. A copy that will not send
         must never be the reason the first one is reported as failed. */
      try {
        await sendAndRecord(sql, env, {
          kind: 'role',
          to: copyTo,
          subject: `${row.name} is now ${now.replace(/^an? /, '')} on Spurgeons Hub`,
          details: [
            ['Who', row.name],
            ['Their email', row.email],
            ['They are now', now.replace(/^an? /, '')],
            ...(before ? [['They were', before.replace(/^an? /, '')]] : []),
          ],
          text:
            `${row.name} has been made ${now} on Spurgeons Hub.\n\n` +
            (WHAT_THEY_CAN_DO_ABOUT_THEM[row.role] || '') +
            `\n\nThey have been emailed to say so. This note is for the ` +
            `church's record.` + SIGN_OFF,
        });
      } catch (e) {
        console.error('Hub API could not copy the role email:', e && (e.message || e));
      }
    }
    return out;
  } catch (e) {
    console.error('Hub API could not send a role email:', e && (e.message || e));
    return { sent: false, why: 'failed' };
  }
}
