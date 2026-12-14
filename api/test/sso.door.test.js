/* One button that goes nowhere is a locked door.
 *
 * Ruth, 14 December: "tried to sign in through kharis — not functioning."
 *
 * iKharis was set up correctly and healthy in every part the Hub could check
 * — discovery, token, userinfo, signing keys. The one thing it did not have
 * was the page a person actually signs in on: its own discovery pointed at
 * /oauth/authorize, and that answered 200 with a Next.js "This page could not
 * be found" inside it. So the Hub offered one button, the button led to a
 * dead end, and nothing anywhere said so.
 *
 * sso.js already said what should happen — "the church should not be shut out
 * of its own room booking because another system is having a bad morning" —
 * but it only ever checked that iKharis was configured. These check that it
 * tries the door.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { authorizeOpens, authorizeUrl } from '../src/sso.js';
import { ready } from '../src/routes_sso.js';

const ISSUER = 'https://ikharis.test/api/oauth';

const DISCOVERY = {
  issuer: ISSUER,
  authorization_endpoint: 'https://ikharis.test/oauth/authorize',
  token_endpoint: ISSUER + '/token',
  userinfo_endpoint: ISSUER + '/userinfo',
  jwks_uri: ISSUER + '/jwks',
};

/* A stand-in for the internet. Each case says what the authorize page does. */
function pretendIKharis(authorize) {
  const real = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    const u = String(url);
    if (u.includes('.well-known/openid-configuration')) {
      return new Response(JSON.stringify(DISCOVERY), { status: 200 });
    }
    if (u.startsWith(DISCOVERY.authorization_endpoint)) return authorize(u, opts);
    return new Response('no', { status: 404 });
  };
  return () => { globalThis.fetch = real; };
}

const env = { IKHARIS_ISSUER: ISSUER, IKHARIS_CLIENT_ID: 'kc_test' };

test('the Hub tries the Kharis door before offering it', async t => {
  await t.test('a sign-in page that loads is an open door', async () => {
    const stop = pretendIKharis(() =>
      new Response('<html><title>iKharis</title><form>Sign in</form></html>', { status: 200 }));
    try {
      const door = await authorizeOpens(env, { force: true });
      assert.equal(door.open, true);
    } finally { stop(); }
  });

  await t.test('a redirect is an open door too', async () => {
    const stop = pretendIKharis(() =>
      new Response(null, { status: 302, headers: { location: 'https://ikharis.test/login' } }));
    try {
      assert.equal((await authorizeOpens(env, { force: true })).open, true,
        'sending somebody somewhere is a working door');
    } finally { stop(); }
  });

  await t.test('A PAGE THAT ANSWERS IS AN OPEN DOOR, whatever is in it', async () => {
    /* This check used to assert the opposite, and it was wrong in the way
       that matters most.
       
       It read the page body and called the door shut if it found "this page
       could not be found" in it. That phrase ships inside the Next.js error
       template on every page of a Next.js site, rendered or not — so
       iKharis's perfectly healthy sign-in page was read as a 404, and the Hub
       locked the church out of its own identity system for an evening. Ruth:
       "before it was working then somehow its not working."
       
       Guessing wrong in that direction stops everybody. Guessing wrong the
       other way costs one press and a message. So only a refusal from the
       server counts. */
    const stop = pretendIKharis(() => new Response(
      '<!DOCTYPE html><html><head><title>iKharis</title></head><body>' +
      '<div>iKharis DAILY VERSE</div>' +
      '<script>self.__next_f.push("This page could not be found")</script>' +
      '</body></html>',
      { status: 200, headers: { 'content-type': 'text/html' } }));
    try {
      const door = await authorizeOpens(env, { force: true });
      assert.equal(door.open, true,
        'A HEALTHY PAGE MUST NOT BE CALLED SHUT BECAUSE OF WHAT IS IN ITS SCRIPTS');
    } finally { stop(); }
  });

  await t.test('an honest 404 is a shut door', async () => {
    const stop = pretendIKharis(() => new Response('nope', { status: 404 }));
    try {
      const door = await authorizeOpens(env, { force: true });
      assert.equal(door.open, false);
      assert.match(door.why, /404/);
    } finally { stop(); }
  });

  await t.test('so is iKharis falling over', async () => {
    const stop = pretendIKharis(() => new Response('sorry', { status: 503 }));
    try {
      assert.equal((await authorizeOpens(env, { force: true })).open, false);
    } finally { stop(); }
  });

  await t.test('and so is not being able to reach it at all', async () => {
    const real = globalThis.fetch;
    globalThis.fetch = async () => { throw new Error('offline'); };
    try {
      const door = await authorizeOpens(env, { force: true });
      assert.equal(door.open, false);
      assert.match(door.why, /could not be reached/);
    } finally { globalThis.fetch = real; }
  });

  await t.test('with no iKharis set up at all, there is no door to try', async () => {
    const door = await authorizeOpens({}, { force: true });
    assert.equal(door.open, false);
    assert.match(door.why, /not set up/);
  });

  await t.test('a bad morning at iKharis is not the same as not having it', async () => {
    /* Ruth, 14 December: "why did you remove link to ikharis it needs to be
       connected." It never was removed. The portal keeps the button whenever
       the church HAS iKharis, and uses the door only to decide whether
       pressing it goes anywhere. Two separate answers, so the screen can tell
       those apart. */
    const stop = pretendIKharis(() => new Response('gone', { status: 404 }));
    try {
      const full = { ...env, IKHARIS_CLIENT_SECRET: 'shh',
                     IKHARIS_REDIRECT_URI: 'https://api.test/auth/sso/callback' };
      await authorizeOpens(full, { force: true });   // ask again, not the last answer
      const shut = await (await ready(full)).json();
      assert.equal(shut.configured, true, 'THE CHURCH STILL HAS IKHARIS');
      assert.equal(shut.ikharis, false, 'it just is not answering today');
      assert.match(shut.why, /answered 404/);
    } finally { stop(); }

    const none = await (await ready({})).json();
    assert.equal(none.configured, false, 'a church with no iKharis at all');
    assert.equal(none.ikharis, false);
  });

  await t.test('a provider that advertises a page it has not deployed can be overridden', async () => {
    /* iKharis's staging advertised /oauth/authorize and served a 404 there.
       The church should not wait for a code change to be unblocked, so
       IKHARIS_AUTHORIZE_URL points the Hub somewhere else. */
    assert.equal(authorizeUrl({}, DISCOVERY), DISCOVERY.authorization_endpoint,
      'with nothing set, discovery decides');
    assert.equal(
      authorizeUrl({ IKHARIS_AUTHORIZE_URL: 'https://ikharis.test/real/authorize' }, DISCOVERY),
      'https://ikharis.test/real/authorize',
      'and the override wins when it is set');
    assert.equal(authorizeUrl({ IKHARIS_AUTHORIZE_URL: '   ' }, DISCOVERY),
      DISCOVERY.authorization_endpoint, 'an empty setting is no setting');

    // And the door check follows it, rather than testing the dead page.
    let askedFor = '';
    const real = globalThis.fetch;
    globalThis.fetch = async (url) => {
      const u = String(url);
      if (u.includes('.well-known')) return new Response(JSON.stringify(DISCOVERY), { status: 200 });
      askedFor = u;
      return new Response('<form>Sign in</form>', { status: 200 });
    };
    try {
      const door = await authorizeOpens(
        { ...env, IKHARIS_AUTHORIZE_URL: 'https://ikharis.test/real/authorize' },
        { force: true });
      assert.equal(door.open, true);
      assert.match(askedFor, /\/real\/authorize/, 'the door it tries is the one it will use');
    } finally { globalThis.fetch = real; }
  });

  await t.test('the answer is kept for a few minutes, not asked every time', async () => {
    let asked = 0;
    const stop = pretendIKharis(() => { asked++; return new Response('<form>Sign in</form>', { status: 200 }); });
    try {
      await authorizeOpens(env, { force: true });
      await authorizeOpens(env);
      await authorizeOpens(env);
      assert.equal(asked, 1, 'a sign-in screen must not hammer iKharis');
    } finally { stop(); }
  });
});
