/* Spurgeons Hub — what the church's email looks like.
 *
 * One shell, used by everything the Hub sends, so a booking confirmation and
 * a sign-in code plainly come from the same church.
 *
 * The restraint is deliberate. This is a room booking, not a newsletter.
 * A violet rule across the top — the same one the portal's sign-in card
 * carries — the dove, and the thing you came for. No card inside a card, no
 * tinted boxes, nothing centred that should be read, and no footer: the
 * church's name is at the top, where it was already read.
 * The colours are the church's own, taken from kharis-main rather than
 * guessed at: violet #630ED4, near-black text, a hairline in pale lilac.
 *
 * Written the way email has to be written, not the way a web page is:
 * tables, widths as attributes, every style inline. Outlook renders with
 * Word, and Word has never heard of flexbox. Every message also carries a
 * plain-text version, because some people read their post that way and
 * because a message with no text part looks like spam to a filter.
 */

const BRAND = '#630ED4';
const INK = '#1C1C1F';
const MUTED = '#4A4A52';
const LINE = '#EBE6F2';

const esc = s => String(s ?? '').replace(/[&<>"]/g,
  c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/* The logo is the church's own artwork, white, so it sits on the violet band
 * rather than needing a filter no email client would honour. */
const logoUrl = env =>
  (env.SEATS_PORTAL_URL || 'https://spurgeons-portal.itadmin-a94.workers.dev')
    .replace(/\/+$/, '') + '/kharis-logo.png';

/* Build the letter.
 *
 *   heading   the one line that says what this is
 *   lines     paragraphs, in order
 *   panel     the thing being delivered — a code, a time, a room
 *   footnote  small print under the panel
 *   details   label-and-value rows — the day, the time, the room
 *
 * `panel` and `details` do the same job for different things. A sign-in code
 * is one short string and wants to be big. A booking is three facts that have
 * to be read against each other, and a person skimming on a phone should be
 * able to find the time without reading a paragraph to get to it.
 */
export function letter(env, { heading, lines = [], panel, footnote, details }) {
  const para = t =>
    `<p style="margin:0 0 13px;font-size:15px;line-height:1.6;color:${INK}">${esc(t)}</p>`;
  /* With facts to show, the first paragraph goes above them and the rest
     below: 'here is what we have', the booking, then what happens next. That
     is the order somebody reads it in. Without facts it is simply the body,
     as it always was. */
  const hasFacts = !!(details && details.length);
  const intro = (hasFacts ? lines.slice(0, 1) : lines).map(para).join('');
  const rest = (hasFacts ? lines.slice(1) : []).map(para).join('');

  /* The code sits between two hairlines rather than in a coloured box, and in
     the same face as the rest of the letter. Monospace at wide tracking fell
     back to Menlo or Consolas on most mail clients, which looked nothing like
     the church. Tabular figures so the digits sit on an even rhythm. */
  const middle = panel ? `
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0"
                 style="margin:20px 0 4px;border-top:1px solid ${LINE};border-bottom:1px solid ${LINE}">
            <tr><td style="padding:20px 0 18px">
              <div style="font-size:34px;font-weight:600;letter-spacing:.04em;color:${INK};
                          line-height:1.15;font-variant-numeric:tabular-nums">${esc(panel)}</div>
              ${footnote ? `<div style="margin-top:10px;font-size:13px;color:${MUTED}">${esc(footnote)}</div>` : ''}
            </td></tr>
          </table>` : '';

  /* The facts of a booking, as rows. Tables and inline styles, like
     everything else here, because Outlook renders with Word. */
  const facts = details && details.length ? `
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0"
                 style="margin:18px 0 6px;border-top:1px solid ${LINE};border-bottom:1px solid ${LINE}">
            ${details.map(([label, value]) => `
            <tr>
              <td style="padding:11px 12px 11px 0;font-size:13px;color:${MUTED};
                         white-space:nowrap;vertical-align:top;width:92px">${esc(label)}</td>
              <td style="padding:11px 0;font-size:16px;font-weight:600;color:${INK};
                         line-height:1.4;font-variant-numeric:tabular-nums">${esc(value)}</td>
            </tr>`).join('')}
          </table>` : '';

  return `<!doctype html>
<html lang="en-GB"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(heading)}</title></head>
<body style="margin:0;padding:0;background:#FFFFFF">
  <!-- Shown in the inbox list beside the subject, and nowhere else. -->
  <div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(lines[0] || heading)}</div>

  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"
         style="background:#FFFFFF;padding:36px 16px">
    <tr><td align="center">
      <table role="presentation" width="520" cellpadding="0" cellspacing="0"
             style="width:100%;max-width:520px;text-align:left;
                    font-family:'IBM Plex Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif">

        <!-- The portal puts a violet rule across the top of its sign-in card.
             The same rule here, and for the same reason. -->
        <tr><td style="font-size:0;line-height:0;height:3px;background:${BRAND}">&nbsp;</td></tr>

        <tr><td style="padding:22px 0 18px;border-bottom:1px solid ${LINE}">
          <table role="presentation" cellpadding="0" cellspacing="0"><tr>
            <td width="32" valign="middle"
                style="background:${BRAND};border-radius:6px;padding:5px;width:32px">
              <img src="${logoUrl(env)}" width="22" height="22" alt=""
                   style="display:block;width:22px;height:22px;border:0">
            </td>
            <td style="padding-left:11px" valign="middle">
              <div style="font-size:15px;font-weight:600;color:${INK};line-height:1.25">Spurgeons Hub</div>
              <div style="font-size:12px;color:${MUTED};line-height:1.3">Kharis Ministries</div>
            </td>
          </tr></table>
        </td></tr>

        <tr><td style="padding:26px 0 0">
          <h1 style="margin:0 0 14px;font-size:17px;line-height:1.4;font-weight:600;color:${INK}">${esc(heading)}</h1>
          ${intro}
          ${facts}
          ${rest}
          ${middle}
        </td></tr>

      </table>
    </td></tr>
  </table>
</body></html>`;
}

/* The same letter, for anybody reading their post as plain text. */
export function plainly({ heading, lines = [], panel, footnote, details }) {
  return [
    'Spurgeons Hub — Kharis Ministries', '',
    heading, '',
    ...(details && details.length
      ? [...details.map(([label, value]) => label + ': ' + value), ''] : []),
    ...lines.flatMap(t => [t, '']),
    ...(panel ? [panel, ...(footnote ? [footnote] : []), ''] : []),
  ].join('\n').replace(/\n+$/, '\n');
}
