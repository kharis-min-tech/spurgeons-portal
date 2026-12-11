/* Sending the church's email — and the one thing that must never be sent to
 * the database: a live sign-in code.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { canSend, sendCode, sendAndRecord, explainSendFailure } from '../src/mail.js';

test('a refusal from Cloudflare is turned into something a person can act on', () => {
  const said = code => explainSendFailure(Object.assign(new Error('raw'), { code }));
  assert.match(said('E_SENDER_DOMAIN_NOT_AVAILABLE'), /not set up for email/);
  assert.match(said('E_DAILY_LIMIT_EXCEEDED'), /allowance has run out/);
  assert.match(said('E_RECIPIENT_SUPPRESSED'), /bounced or was reported/);
  // Something nobody has seen before still reaches a person who can look it up.
  assert.match(said('E_SOMETHING_NEW'), /E_SOMETHING_NEW/);
});

test('with no binding there is nothing to send with', () => {
  assert.equal(canSend({}), false);
  assert.equal(canSend({ EMAIL: {} }), false, 'a binding with no from address is no use');
  assert.equal(canSend({ SEATS_MAIL_FROM: 'a@b.c' }), false);
  assert.equal(canSend({ EMAIL: {}, SEATS_MAIL_FROM: 'a@b.c' }), true);
});

const root = fileURLToPath(new URL('../../', import.meta.url));
const MIGRATIONS = readdirSync(root + 'supabase/migrations')
  .filter(f => f.endsWith('.sql')).sort().map(f => 'supabase/migrations/' + f);
const DB = 'seats_mail_' + process.pid;
const psql = (...a) => execFileSync('psql', a, { cwd: root, encoding: 'utf8', stdio: ['ignore','pipe','pipe'] });
const havePostgres = () => { try { psql('-lqt', 'postgres'); return true; } catch { return false; } };

test('what goes out, and what gets written down',
  { skip: havePostgres() ? false : 'No Postgres on this machine.' }, async t => {

  execFileSync('dropdb', ['--if-exists', DB]);
  execFileSync('createdb', [DB]);
  for (const f of MIGRATIONS) psql('-q', '-v', 'ON_ERROR_STOP=1', '-d', DB, '-f', f);
  psql('-q', '-v', 'ON_ERROR_STOP=1', '-d', DB, '-f', 'supabase/seed.sql');

  const sql = postgres(`postgres:///${DB}`, { max: 1, onnotice: () => {} });

  // A stand-in for the Cloudflare binding that keeps what it was handed.
  const sent = [];
  const env = {
    SEATS_MAIL_FROM: 'noreply@kharis.org',
    SEATS_MAIL_NAME: 'Spurgeons Hub',
    EMAIL: { send: async m => { sent.push(m); return { messageId: 'test-' + sent.length }; } },
  };

  try {
    const [person] = await sql`select id, name, email, email_prefs from public.people
                                where email = 'tech@kharis.org'`;

    await t.test('the code is never in the subject line', async () => {
      await sendCode(sql, env, person, '314159');
      const m = sent.at(-1);
      assert.ok(!m.subject.includes('314159'),
        'A SUBJECT SHOWS ON A LOCK SCREEN \u2014 the code does not go there');
      assert.equal(m.subject, 'Your Spurgeons Hub sign-in code');
    });

    await t.test('the letter is dressed, and readable as plain text too', async () => {
      await sendCode(sql, env, person, '271828');
      const m = sent.at(-1);
      assert.ok(m.html, 'there is an HTML version');
      assert.ok(m.text, 'and a plain one, for people who read their post that way');
      assert.match(m.html, /630ED4/, 'in the church\u2019s own violet');
      assert.match(m.html, /Kharis Ministries/);
      assert.ok(!/Kharis Church Ministries/.test(m.html), 'the official name, not the long one');
      assert.ok(!/You are getting this because/.test(m.html),
        'no footer \u2014 the church is named at the top, where it was already read');
      assert.ok(!/border-radius:12px/.test(m.html), 'and no tinted box round the code');
      assert.match(m.html, /kharis-logo\.png/, 'with the dove on it');
      assert.match(m.html, /271828/, 'and the code in the middle');
      assert.match(m.text, /271828/);
      assert.match(m.html, /This code expires in 3 minutes, and works once/);
      assert.match(m.html, /Kharis will never ask you for it/);
      assert.match(m.text, /Kharis will never ask you for it/);
      assert.ok(!/monospace/.test(m.html),
        'the code is set in the letter\u2019s own face, not whatever mono the client has');
    });

    await t.test('a sign-in code is sent, and never written to the outbox', async () => {
      const out = await sendCode(sql, env, person, '314159');
      assert.equal(out.sent, true);
      assert.equal(out.code, undefined, 'the code must not come back unless asked for');

      assert.match(sent.at(-1).text, /314159/, 'the code has to be in the email itself');
      assert.deepEqual(sent.at(-1).from, { email: 'noreply@kharis.org', name: 'Spurgeons Hub' },
        'the sender column should say who it is, not just an address');

      const [row] = await sql`select kind, subject, body from public.emails
                               where kind = 'sign-in' order by id desc limit 1`;
      assert.ok(row, 'there should still be a record that a code went out');
      assert.ok(!row.body.includes('314159'), 'THE CODE MUST NOT BE IN THE DATABASE');
      assert.ok(!row.subject.includes('314159'), 'nor in the subject line');
    });

    await t.test('the code comes back only when the portal is asked to show it', async () => {
      const out = await sendCode(sql, { ...env, SEATS_SHOW_CODES: 'yes' }, person, '271828');
      assert.equal(out.code, '271828');
      const [row] = await sql`select body from public.emails where kind = 'sign-in'
                               order by id desc limit 1`;
      assert.ok(!row.body.includes('271828'), 'showing it on screen must not write it down either');
    });

    await t.test('an ordinary email is sent and kept', async () => {
      const out = await sendAndRecord(sql, env, {
        kind: 'booked', person,
        subject: 'Room 2 is yours on Wednesday',
        text: 'Room 2, Wednesday, 19:00 to 21:00.',
      });
      assert.equal(out.sent, true);
      const [row] = await sql`select kind, body, sent_at, suppressed_reason from public.emails
                               where kind = 'booked' order by id desc limit 1`;
      assert.match(row.body, /19:00 to 21:00/);
      assert.ok(row.sent_at, 'a sent email says when it went');
      assert.equal(row.suppressed_reason, null);
    });

    await t.test('somebody who turned a kind off is not sent it, and the record says why', async () => {
      await sql`update public.people
                   set email_prefs = email_prefs || '{"reminder": false}'::jsonb
                 where id = ${person.id}`;
      const [quiet] = await sql`select id, name, email, email_prefs from public.people
                                 where id = ${person.id}`;
      const before = sent.length;

      const out = await sendAndRecord(sql, env, {
        kind: 'reminder', person: quiet,
        subject: 'Room 2 in an hour', text: 'Room 2, 19:00.',
      });

      assert.equal(out.sent, false);
      assert.equal(sent.length, before, 'nothing should have gone out');
      const [row] = await sql`select sent_at, suppressed_reason from public.emails
                               where kind = 'reminder' order by id desc limit 1`;
      assert.equal(row.sent_at, null);
      assert.match(row.suppressed_reason, /turned this kind of email off/);
    });

    await t.test('an email that was refused is kept with the reason, not lost', async () => {
      const angry = {
        SEATS_MAIL_FROM: env.SEATS_MAIL_FROM,
        EMAIL: { send: async () => { throw Object.assign(new Error('nope'), { code: 'E_DELIVERY_FAILED' }); } },
      };
      const out = await sendAndRecord(sql, angry, {
        kind: 'booked', person, subject: 'Will not arrive', text: 'Nor this.',
      });
      assert.equal(out.sent, false);
      const [row] = await sql`select sent_at, suppressed_reason from public.emails
                               where subject = 'Will not arrive'`;
      assert.equal(row.sent_at, null);
      assert.match(row.suppressed_reason, /refused it/);
    });

    await t.test('with no email set up the portal still keeps the record', async () => {
      const out = await sendAndRecord(sql, {}, {
        kind: 'booked', person, subject: 'Nowhere to go', text: 'Still written down.',
      });
      assert.equal(out.sent, false);
      const [row] = await sql`select suppressed_reason from public.emails
                               where subject = 'Nowhere to go'`;
      assert.match(row.suppressed_reason, /nowhere to send email from/);
    });

  } finally {
    await sql.end({ timeout: 5 });
    execFileSync('dropdb', ['--if-exists', DB]);
  }
});

/* What a booking email looks like.
 *
 * Ruth, 11 December: "make sure the email has the email format." A booking is
 * three facts that have to be read against each other — the day, the time and
 * the room — and somebody skimming on a phone should find the time without
 * reading a paragraph to get to it. So they are rows at the top of the letter,
 * above the prose, and the plain-text part carries the same rows in the same
 * order, because some people read their post that way.
 */
test('a booking email leads with the booking', async () => {
  const { letter, plainly } = await import('../src/letter.js');
  const details = [['Day', 'Saturday 13 December 2026'],
                   ['Time', '06:00 to 07:30'],
                   ['Room', 'Main Hall']];
  const html = letter({}, {
    heading: 'We have your prayer booking request',
    lines: ['Thank you for asking to come and pray.', 'Nothing is confirmed yet.'],
    details,
  });

  for (const [label, value] of details) {
    assert.ok(html.includes(label), label + ' should be in the letter');
    assert.ok(html.includes(value), value + ' should be in the letter');
  }
  assert.ok(html.indexOf('Saturday 13 December') < html.indexOf('Nothing is confirmed yet'),
    'the booking comes before what happens next, which is the order it is read in');
  assert.ok(html.indexOf('Thank you for asking') < html.indexOf('Saturday 13 December'),
    'but after the first line, so it is not a wall of facts with no greeting');
  assert.ok(!/<style|<script|flexbox|display:flex/.test(html),
    'Outlook renders with Word, which has never heard of any of them');

  const text = plainly({ heading: 'We have your prayer booking request',
                         lines: ['Thank you for asking to come and pray.'], details });
  assert.match(text, /Day: Saturday 13 December 2026/);
  assert.match(text, /Time: 06:00 to 07:30/);
  assert.match(text, /Room: Main Hall/);
});

test('and a letter with no facts is unchanged', async () => {
  const { letter } = await import('../src/letter.js');
  const html = letter({}, { heading: 'Here is your sign-in code',
                            lines: ['Type this in.'], panel: '417 206' });
  assert.ok(html.includes('417 206'), 'the code still gets the big panel');
  assert.ok(html.includes('Type this in.'));
});
