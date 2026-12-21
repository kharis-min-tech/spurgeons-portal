/* Spurgeons Hub — is this an address a letter could reach?
 *
 * Nothing in this file can prove an address is real. Only a code that
 * arrives does that, and the Hub already sends one: six digits, three
 * minutes, three tries. What this catches is the two things the code
 * cannot.
 *
 * The first is an address that is not an address — a name, a phone number,
 * a word with no @ in it. The sign-in box asked for 'Email or mobile' and
 * took whatever it was given, so those went in whole.
 *
 * The second is the one Ruth found, and it is the quiet one: a slip in the
 * domain. riirirj@gnail.com is a perfectly well-formed address. The code
 * goes out, nothing comes back, and nobody can tell whether the person
 * mistyped it or simply never got round to signing in. One letter wrong,
 * and the person is stuck with no way of knowing why. So a domain that is
 * one slip away from a common one is handed back with the question: did
 * you mean gmail.com?
 *
 * It is a question, never a correction. 'gnail.com' is a real domain that
 * somebody owns, and a church is exactly the sort of place that has one
 * member on a provider nobody else has heard of.
 */

export const tidyEmail = s => String(s || '').trim().toLowerCase();

/* The domains a church's address book is actually full of, plus the
 * church's own. Only used to ask a question, so the list being incomplete
 * costs nothing. */
const COMMON = [
  'gmail.com', 'googlemail.com',
  'outlook.com', 'outlook.co.uk', 'hotmail.com', 'hotmail.co.uk',
  'live.com', 'live.co.uk', 'msn.com',
  'yahoo.com', 'yahoo.co.uk', 'ymail.com',
  'icloud.com', 'me.com', 'mac.com',
  'aol.com', 'protonmail.com', 'proton.me', 'gmx.com', 'zoho.com', 'mail.com',
  'btinternet.com', 'sky.com', 'virginmedia.com', 'talktalk.net',
  'ntlworld.com', 'blueyonder.co.uk', 'tiscali.co.uk',
  'kharis.org',
];

/* How many slips turn one word into the other, giving up once it is more
 * than `most`. Two letters the wrong way round counts as one slip, not two:
 * gmial for gmail is the commonest typing mistake there is, and plain
 * counting calls it two changes and lets it through. */
function slipsBetween(a, b, most) {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > most) return most + 1;

  const d = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = 0; i <= a.length; i++) d[i][0] = i;
  for (let j = 0; j <= b.length; j++) d[0][j] = j;

  for (let i = 1; i <= a.length; i++) {
    let best = Infinity;
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + same);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
      if (d[i][j] < best) best = d[i][j];
    }
    if (best > most) return most + 1;
  }
  return d[a.length][b.length];
}

/* The domain somebody probably meant, or null to take them at their word.
 *
 * A short domain gets one slip, a longer one two: 'gmai.com' and 'gmial.com'
 * are both plainly gmail, but one slip in a five-letter domain could just as
 * easily be a different company. */
export function domainMeant(domain) {
  if (!domain || COMMON.includes(domain)) return null;
  let found = null, fewest = Infinity;
  for (const known of COMMON) {
    const allowed = known.length > 9 ? 2 : 1;
    const slips = slipsBetween(domain, known, allowed);
    if (slips <= allowed && slips < fewest) { fewest = slips; found = known; }
  }
  return found;
}

const LOCAL_OK = /^[a-z0-9!#$%&'*+/=?^_`{|}~.-]+$/;
const LABEL_OK = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/;

/* Nothing but digits, spaces and the punctuation a phone number is written
 * with. The box used to say 'Email or mobile' and a mobile never worked, so
 * this says so rather than calling it a malformed address. */
const LOOKS_LIKE_A_PHONE = /^[+()\s.-]*\d[\d()\s.-]*$/;

/* { ok: true, email } or { ok: false, why, meant? } */
export function judgeEmail(raw) {
  const email = tidyEmail(raw);
  if (!email) return { ok: false, why: 'Type your email address.' };

  if (LOOKS_LIKE_A_PHONE.test(email)) {
    return { ok: false, why: 'That is a phone number. The Hub signs in by email.' };
  }

  const at = email.indexOf('@');
  if (at < 0 || email.indexOf('@', at + 1) !== -1) {
    return { ok: false, why: 'An email address has one @ in it, like rose@gmail.com.' };
  }

  const local = email.slice(0, at);
  const domain = email.slice(at + 1);

  if (!local || local.length > 64 || !LOCAL_OK.test(local) ||
      local.startsWith('.') || local.endsWith('.') || local.includes('..')) {
    return { ok: false, why: 'Check the part before the @.' };
  }

  if (!domain || domain.length > 255) {
    return { ok: false, why: 'Check the part after the @.' };
  }

  const labels = domain.split('.');
  if (labels.length < 2) {
    return { ok: false, why: 'The part after the @ needs a dot in it, like gmail.com.' };
  }
  if (!labels.every(l => l.length <= 63 && LABEL_OK.test(l))) {
    return { ok: false, why: 'Check the part after the @.' };
  }
  if (!/^[a-z]{2,}$/.test(labels[labels.length - 1])) {
    return { ok: false, why: 'That does not end in anything an email address ends in.' };
  }

  const meant = domainMeant(domain);
  if (meant) {
    return { ok: false, why: 'Did you mean ' + local + '@' + meant + '?', meant: local + '@' + meant };
  }

  return { ok: true, email };
}

/* For the places that only want a yes or a no. */
export const looksLikeEmail = raw => judgeEmail(raw).ok || Boolean(judgeEmail(raw).meant);
