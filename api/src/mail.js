/* Spurgeons Hub — sending the church's email.
 *
 * Everything the portal sends goes through here, so there is one place that
 * knows how, and one place to change if the church ever moves provider.
 *
 * It goes out through Cloudflare's own Email Service, using a binding rather
 * than an API key. That matters: there is no secret to store, rotate or leak.
 * The Worker is simply allowed to send, by the account it belongs to.
 *
 * It sends as noreply@kharis.org — the church's own domain, Ruth's decision.
 *
 * Worth knowing, since it is not the usual choice for automated mail. The
 * church's own post runs on Microsoft 365 from the same domain, so the Hub's
 * sending reputation and the church's are now one and the same: a burst of
 * reminders somebody marks as junk lands on kharis.org, not on a subdomain
 * kept aside for it. A subdomain was offered and turned down; recognisable
 * beats isolated, and that is a fair call for a church.
 *
 * One consequence to know about. The root SPF record ends in -all and does
 * not list Cloudflare, so these fail SPF. They still arrive, because DMARC
 * passes on the DKIM signature alone and that is aligned. To make SPF pass
 * too, add include:_spf.mx.cloudflare.net to the kharis.org TXT record — it
 * takes the lookup count from 3 to 4, well inside the limit of 10.
 *
 * Two kinds of email, kept apart on purpose:
 *
 *   the outbox     booking confirmations, reminders, the warning before a room
 *                  is released. Written to the emails table, which is what the
 *                  Email screen shows, so the church can say what it sent.
 *
 *   sign-in codes  NOT written down. A table of live sign-in codes is a key
 *                  cupboard, not a record. The outbox gets a row saying a code
 *                  went out, to whom and when, and nothing more.
 */

import { letter, plainly } from './letter.js';
import { CODE_LIFE_MINUTES } from './auth.js';

/* Is there anything to send with? */
export const canSend = env => Boolean(env.EMAIL && env.SEATS_MAIL_FROM);

/* Why an email in the outbox never went.
 *
 * TURNED_OFF is somebody's own choice and is not a failure — /health reads
 * this very constant to decide whether to say email is broken, so the two
 * cannot drift into disagreeing. The demo people have every kind turned off,
 * which used to make the Hub report that its email was failing when it was
 * doing exactly as it was told.
 */
export const TURNED_OFF = 'They have turned this kind of email off.';
export const NO_PROVIDER = 'The portal has nowhere to send email from yet.';

/* Who the email is from, as it appears in somebody's inbox.
 *
 * A name as well as an address, because 'Spurgeons Hub' in the sender column
 * is recognisable and 'no-reply@hub.kharis.org' is not. Cloudflare wants both
 * fields when a name is given, so a missing name falls back to the bare
 * address rather than sending something it will refuse. */
const sender = env => env.SEATS_MAIL_NAME
  ? { email: env.SEATS_MAIL_FROM, name: env.SEATS_MAIL_NAME }
  : env.SEATS_MAIL_FROM;

/* Hand the message over.
 *
 * Cloudflare throws rather than returning a failure, and the error carries a
 * code. Those codes are turned into something a person can act on here, because
 * 'E_DAILY_LIMIT_EXCEEDED' on a screen helps nobody, and a church that thinks
 * it sent a reminder and did not is worse off than one that knows it failed.
 */
async function handOver(env, { to, subject, text, html }) {
  if (!canSend(env)) return { sent: false, why: 'no-provider' };

  try {
    const out = await env.EMAIL.send({
      to,
      from: sender(env),
      subject,
      text,
      // Both, always. Some people read their post as text, and a message
      // with no text part looks like spam to a filter.
      ...(html ? { html } : {}),
    });
    return { sent: true, id: out?.messageId };
  } catch (err) {
    return { sent: false, why: 'refused', code: err?.code, detail: explainSendFailure(err) };
  }
}

/* What Cloudflare refused, in words. Anything not listed is reported as it
 * came, so a code nobody has seen before still reaches somebody who can look
 * it up rather than disappearing into 'something went wrong'. */
export function explainSendFailure(err) {
  const code = err?.code;
  switch (code) {
    case 'E_SENDER_DOMAIN_NOT_AVAILABLE':
    case 'E_SENDER_DOMAIN_NOT_CONFIGURED':
      return 'The sending domain is not set up for email yet.';
    case 'E_EMAIL_SENDING_NOT_READY':
      return 'Email sending is still being set up. It should work shortly.';
    case 'E_SENDER_NOT_VERIFIED':
      return 'The Worker is not allowed to send from that address.';
    case 'E_RECIPIENT_NOT_ALLOWED':
    case 'E_RECIPIENT_PLAN_RESTRICTED':
      return 'That address is not one this account may send to yet.';
    case 'E_RECIPIENT_SUPPRESSED':
      return 'Email to that address has been stopped — it bounced or was reported before.';
    case 'E_RATE_LIMIT_EXCEEDED':
      return 'Too many emails at once. It will go out shortly.';
    case 'E_DAILY_LIMIT_EXCEEDED':
      return 'The day’s email allowance has run out.';
    case 'E_ACCOUNT_SUSPENDED':
      return 'Cloudflare has paused sending for this account.';
    case 'E_DELIVERY_FAILED':
      return 'Their email server refused it.';
    default:
      return (code ? code + ': ' : '') + String(err?.message || err).slice(0, 200);
  }
}

/* An ordinary email: sent, and written down.
 *
 * `kind` has to be one the schema knows. A person who has turned that kind off
 * is not sent it, and the row says so rather than vanishing — 'we did not send
 * it, and here is why' is the answer somebody will want.
 */
export async function sendAndRecord(sql, env, { kind, person, to, subject, text, details,
                                                bookingId, requestId, prayerId }) {
  const address = to || (person && person.email);
  if (!address) throw new Error('An email needs somebody to go to.');

  const wanted = !person || person.email_prefs?.[kind] !== false;
  /* `details` are the facts of the thing — the day, the time, the room. Given
     them, the letter sets them out as rows above the body, so somebody
     skimming on a phone finds the time without reading a paragraph to get to
     it. The plain-text part gets the same rows, in the same order. */
  const dressed = letter(env, {
    heading: subject, lines: String(text).split(/\n{2,}/), details });
  /* What goes out as the plain-text part, and what is written down, are the
     same thing — so 'what did we send them' a year later is answerable. */
  const recorded = details && details.length
    ? details.map(([label, value]) => label + ': ' + value).join('\n') + '\n\n' + text
    : text;
  const out = wanted
    ? await handOver(env, { to: address, subject, text: recorded, html: dressed })
    : { sent: false, why: 'turned-off' };

  await sql`
    insert into public.emails (kind, to_person, to_email, subject, body,
                               booking_id, request_id, prayer_id, sent_at, suppressed_reason)
    values (${kind}, ${person?.id ?? null}, ${address}, ${subject}, ${recorded},
            ${bookingId ?? null}, ${requestId ?? null}, ${prayerId ?? null},
            ${out.sent ? new Date() : null},
            ${out.sent ? null : (out.why === 'turned-off' ? TURNED_OFF
               : out.why === 'no-provider' ? NO_PROVIDER
               : out.detail || 'The email was refused.')})`;

  return out;
}

/* A sign-in code. Sent, and deliberately not written down.
 *
 * Returns { sent, code? }. The code comes back only when the portal is running
 * on somebody's own machine with SEATS_SHOW_CODES turned on, so the thing can
 * be worked on without waiting for email. That setting lives in api/.dev.vars
 * and must never be set on the live Worker — /health says so out loud if it is.
 */
export async function sendCode(sql, env, person, code) {
  /* The code is not in the subject line.
   *
   * A subject shows on a lock screen, in a notification, over somebody's
   * shoulder on a train. Putting the code there hands it to anybody who can
   * see the phone without unlocking it. It goes in the letter. */
  const subject = 'Your Spurgeons Hub sign-in code';
  const minutes = CODE_LIFE_MINUTES === 1 ? 'a minute' : CODE_LIFE_MINUTES + ' minutes';
  const after = [
    `This code expires in ${minutes}, and works once.`,
    'Do not reply to this email or share this code with anybody. ' +
    'Kharis will never ask you for it.',
  ];
  const parts = {
    heading: 'Here is your sign-in code',
    lines: ['Type this into Spurgeons Hub to finish signing in.'],
    panel: code,
    footnote: after[0],
  };
  const text = plainly(parts) + '\n\n' + after[1] +
    '\n\nIf you did not ask to sign in you can ignore this.';

  const out = await handOver(env, {
    to: person.email,
    subject,
    text,
    html: letter(env, {
      ...parts,
      lines: parts.lines.concat([
        after[1],
        'If you did not ask to sign in you can ignore this.',
      ]),
    }),
  });

  // The record says a code went out. It does not say which code.
  await sql`
    insert into public.emails (kind, to_person, to_email, subject, body, sent_at, suppressed_reason)
    values ('sign-in', ${person.id}, ${person.email},
            ${subject},
            ${'The code itself is deliberately not kept. It lasts ' +
              CODE_LIFE_MINUTES + ' minutes and one use.'},
            ${out.sent ? new Date() : null},
            ${out.sent ? null : (out.why === 'no-provider' ? NO_PROVIDER
               : out.detail || 'The email was refused.')})`;

  const showing = env.SEATS_SHOW_CODES === 'yes';
  return { sent: out.sent, ...(showing ? { code } : {}) };
}
