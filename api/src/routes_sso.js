/* Spurgeons Hub — the two addresses the iKharis sign-in uses.
 *
 *   /auth/sso/start      sends somebody to iKharis
 *   /auth/sso/callback   is where iKharis sends them back
 *
 * The callback is a browser redirect, not a request the portal's JavaScript
 * makes, so it cannot answer with JSON. It answers by sending the person back
 * to the portal with the pass in the part of the address after the # — which
 * browsers do not send to any server and which the portal wipes the instant
 * it has read it. A pass in the ordinary part of an address ends up in logs,
 * in proxies, and in whatever somebody pastes into a chat window.
 */

import { json, refuse, bodyOf } from './http.js';
import { ssoReady, begin, finish, authorizeOpens } from './sso.js';

const portalUrl = env => (env.SEATS_PORTAL_URL || 'http://localhost:8777').replace(/\/+$/, '');

const backTo = (env, hash) => new Response(null, {
  status: 302,
  headers: { location: portalUrl(env) + '/' + hash, 'cache-control': 'no-store' },
});

/* Somebody pressed 'Sign in with Kharis'. */
export async function start(sql, env, request) {
  if (!ssoReady(env)) {
    return refuse('Signing in with iKharis is not set up yet. Use your email address and a code.', 503);
  }
  const url = new URL(request.url);
  const returnTo = url.searchParams.get('return_to');

  try {
    const out = await begin(sql, env, { returnTo });
    // A browser following a link wants to be sent there; the portal's own
    // JavaScript would rather be told where to go.
    if (url.searchParams.get('as') === 'json') return json({ ok: true, url: out.url });
    return new Response(null, { status: 302, headers: { location: out.url, 'cache-control': 'no-store' } });
  } catch (e) {
    return refuse(e.message, 503);
  }
}

/* iKharis sending them back. */
export async function callback(sql, env, request) {
  const url = new URL(request.url);
  const problem = url.searchParams.get('error');
  if (problem) {
    // They pressed 'no' on the consent screen, most likely. Not an error to
    // shout about — send them back to the sign-in page with a plain word.
    const said = problem === 'access_denied'
      ? 'You did not give the Hub permission, so you are not signed in.'
      : 'iKharis could not complete that sign-in.';
    return backTo(env, '#kharis-failed=' + encodeURIComponent(said));
  }

  let out;
  try {
    out = await finish(sql, env, {
      code: url.searchParams.get('code'),
      state: url.searchParams.get('state'),
    });
  } catch (e) {
    return backTo(env, '#kharis-failed=' + encodeURIComponent(e.message || 'That sign-in did not work.'));
  }

  if (!out.ok && out.verify) {
    // First time here. Send them to the code boxes with the address filled in.
    return backTo(env, '#kharis-verify=' + encodeURIComponent(out.email) +
                       '&why=' + encodeURIComponent(out.why) +
                       (out.code ? '&code=' + encodeURIComponent(out.code) : ''));
  }
  if (!out.ok) {
    const tag = out.barred ? '#kharis-barred=' : '#kharis-failed=';
    return backTo(env, tag + encodeURIComponent(out.why));
  }

  const hash = '#kharis-pass=' + out.token +
               (out.returnTo ? '&to=' + encodeURIComponent(out.returnTo) : '');
  return backTo(env, hash);
}

/* Whether the portal should offer the button at all. Asked before anybody is
 * signed in, so it says nothing about anybody.
 *
 * It used to answer 'yes' whenever iKharis was configured. Being configured
 * is not the same as working: on 14 December iKharis was set up correctly and
 * its sign-in page was a 404, so the Hub offered one button that led to a
 * dead end. Now the door is tried before it is offered, and when it will not
 * open the portal shows the email-and-code box instead and says why. */
export async function ready(env) {
  /* Two different questions, and the portal needs both.
   *
   * `configured` is whether the church has iKharis at all. `ikharis` is
   * whether its sign-in page is answering this minute. The Hub keeps the
   * Kharis button in front of people whenever the church has iKharis — taking
   * it away made it look as though the connection had been pulled out, which
   * is not what a bad morning at iKharis means — and uses `ikharis` only to
   * decide whether pressing it goes anywhere or says why not. */
  const configured = ssoReady(env);
  if (!configured) return json({ ok: true, ikharis: false, configured: false });
  const door = await authorizeOpens(env);
  return json({ ok: true, ikharis: door.open === true, configured: true,
                ...(door.open ? {} : { why: door.why }) });
}
