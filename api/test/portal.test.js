/* The portal's own scripts, loaded the way a browser loads them.
 *
 * This catches the thing that is otherwise only found by somebody opening the
 * page: a function that was taken out and is still being called, a name that
 * was renamed in one file and not another. The scripts are run in order
 * against a stand-in for a browser, and anything that throws on the way up is
 * a portal that would have shown a blank screen.
 *
 * It does not test what the screens look like. It tests that they load, and
 * that every name they reach for exists.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const portal = fileURLToPath(new URL('../../', import.meta.url));
const ORDER = ['assets/api.js', 'assets/data.js', 'assets/views.js', 'assets/app.js'];

/* Just enough of a browser for the scripts to get to the bottom of
   themselves. Anything they actually do to the page is a no-op. */
function fakeBrowser() {
  const noop = () => {};
  const element = () => new Proxy({
    value: '', textContent: '', innerHTML: '', checked: false, hidden: false,
    dataset: {}, style: {}, classList: { add: noop, remove: noop, contains: () => false, toggle: noop },
    files: [], children: [],
  }, {
    get: (t, k) => (k in t ? t[k] :
      ['focus','blur','click','remove','append','appendChild','setAttribute','getAttribute',
       'addEventListener','removeEventListener','scrollIntoView','closest','select','play']
        .includes(String(k)) ? noop : undefined),
    set: (t, k, v) => { t[k] = v; return true; },
  });

  const document = {
    readyState: 'complete',
    documentElement: element(),
    body: element(),
    getElementById: () => element(),
    querySelector: () => element(),
    querySelectorAll: () => [],
    createElement: () => element(),
    addEventListener: noop,
    removeEventListener: noop,
  };

  const store = new Map();
  const localStorage = {
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => void store.set(k, String(v)),
    removeItem: k => void store.delete(k),
  };

  const sandbox = {
    document, localStorage,
    location: { origin: 'http://localhost:8777', pathname: '/', search: '', hostname: 'localhost', hash: '' },
    history: { replaceState: noop, pushState: noop },
    navigator: { userAgent: 'test', share: undefined, clipboard: { writeText: async () => {} } },
    // Nothing reaches the network here. A portal that cannot sign in draws the
    // sign-in screen, which is exactly what should happen.
    fetch: async () => { throw new Error('offline in tests'); },
    setTimeout: () => 0, clearTimeout: noop, setInterval: () => 0, clearInterval: noop,
    scrollTo: noop, scrollBy: noop, alert: noop, confirm: () => false, open: noop,
    requestAnimationFrame: () => 0,
    matchMedia: () => ({ matches: false, addEventListener: noop, addListener: noop }),
    console, Date, Math, JSON, Intl, URL, URLSearchParams, Promise, Error, TypeError,
    encodeURIComponent, decodeURIComponent, btoa, atob, isNaN, parseInt, parseFloat,
    Array, Object, String, Number, Boolean, Set, Map, RegExp, Proxy, Reflect,
    AbortController, TextEncoder, TextDecoder, crypto,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.window.addEventListener = noop;
  return sandbox;
}

test('every script the page loads is there', () => {
  const have = readdirSync(portal + 'assets');
  for (const f of ORDER) {
    assert.ok(have.includes(f.replace('assets/', '')), f + ' is missing');
  }
  const html = readFileSync(portal + 'index.html', 'utf8');
  for (const f of ORDER) {
    assert.ok(html.includes('src="' + f + '"'), 'index.html does not load ' + f);
  }
  assert.ok(html.indexOf('assets/api.js') < html.indexOf('assets/data.js'),
    'api.js has to load before data.js, which uses it');
});

test('the portal loads without reaching for anything that is not there', () => {
  const sandbox = vm.createContext(fakeBrowser());

  /* Run as one, the way a browser runs four script tags: a `const` at the top
     of one file is visible to the next. Running them separately would give
     each its own scope and miss exactly the mistake this is here to catch. */
  const pieces = ORDER.map(f => ({ f, code: readFileSync(portal + f, 'utf8') }));
  /* The questions go on the end of the same load, for the same reason: a
     separate run would get a fresh scope and see none of it. */
  const PROBE = `
;globalThis.__probe = {
  api: typeof API,
  refresh: typeof refreshBuilding,
  saveView: typeof saveView,
  takeBuilding: typeof takeBuilding,
  accountFor: typeof accountFor,
  deleteBookings: typeof deleteBookings,
  bookings: BOOKINGS.length, rooms: ROOMS.length,
  people: PEOPLE.length, requests: REQUESTS.length,
  today: TODAY_ISO,
};`;
  const joined = pieces.map(x => x.code).join('\n;\n') + PROBE;

  try {
    vm.runInContext(joined, sandbox, { filename: 'the portal' });
  } catch (e) {
    // Work out which file the line landed in, so the message is useful.
    const line = Number((/<anonymous>:(\d+)|the portal:(\d+)/.exec(String(e.stack)) || [])
                   .slice(1).find(Boolean) || 0);
    let at = 0, which = 'one of the portal scripts';
    for (const x of pieces) {
      const n = x.code.split('\n').length + 1;
      if (line > at && line <= at + n) { which = x.f + ' line ' + (line - at); break; }
      at += n;
    }
    assert.fail('The portal would not load in a browser.\n  ' +
                which + '\n  ' + (e && e.message));
  }
  /* It got to the bottom, which means every name it reaches for on the way up
     exists. Now a few questions about the wiring, answered by the probe that
     ran as part of the same load — a `const` at the top of a script is not a
     property of window in a browser either, so reading them off the sandbox
     from out here would prove nothing. */
  const probe = sandbox.__probe;
  assert.ok(probe, 'the portal did not get to the bottom of itself');

  assert.equal(probe.api, 'object', 'the API client should be there');
  assert.equal(probe.refresh, 'function', 'the portal should fetch the building');
  assert.equal(probe.takeBuilding, 'function', 'and have somewhere to put it');
  assert.equal(probe.saveView, 'function');
  assert.equal(probe.accountFor, 'undefined',
    'the list of accounts in a public file should be gone');
  assert.equal(probe.deleteBookings, 'undefined',
    'nothing deletes a booking any more \u2014 it is cancelled');

  assert.equal(probe.bookings, 0, 'THE PORTAL MUST START WITH NO BUILDING OF ITS OWN');
  assert.equal(probe.rooms, 0);
  assert.equal(probe.people, 0);
  assert.equal(probe.requests, 0);
  assert.equal(probe.today, '', 'and no idea what day it is until the API says');
});

test('no sample building is left anywhere in the portal', () => {
  const all = ORDER.map(f => readFileSync(portal + f, 'utf8')).join('\n');
  for (const ghost of ['Demo Leader', 'Demo Member', 'Demo Admin', "password:'demo'",
                       'demo@kharis.org', '2026-03-11']) {
    assert.ok(!all.includes(ghost),
      'the prototype’s sample building is still in the code: ' + ghost);
  }
});

test('which way in the sign-in screen offers', async () => {
  /* Normally one: Kharis. But a screen with a single button that goes nowhere
     is a locked door, so if the Hub cannot reach iKharis the email and code
     box has to come back on its own. The church must not be shut out of its
     own room booking because another system is having a bad morning. */
  const sandbox = vm.createContext(fakeBrowser());

  const shown = {};
  sandbox.document.getElementById = id => {
    const el = { value: '', textContent: '', innerHTML: '', dataset: {}, style: {},
                 classList: { add(){}, remove(){}, contains: () => false, toggle(){} },
                 focus(){}, addEventListener(){} };
    Object.defineProperty(el, 'hidden', {
      get(){ return shown[id] !== false; },
      set(v){ shown[id] = v; },
    });
    return el;
  };

  const pieces = ORDER.map(f => readFileSync(portal + f, 'utf8')).join('\n;\n');
  vm.runInContext(pieces + '\n;globalThis.__offer = offerKharis;\n;globalThis.showCodeWayIn = showCodeWayIn;', sandbox, { filename: 'the portal' });

  sandbox.fetch = async () => new Response(JSON.stringify({ ok: true, ikharis: true }),
    { headers: { 'content-type': 'application/json' } });
  await sandbox.__offer();
  assert.equal(shown['btn-kharis'], false, 'with iKharis working, the Kharis button shows');
  assert.equal(shown['by-code'], true, 'and the email box does not');

  assert.equal(shown['btn-usecode'], false,
    'the other way in is offered, so nobody is stuck \u2014 but not opened');

  // Somebody asks for it.
  vm.runInContext('showCodeWayIn()', sandbox, { filename: 'the portal' });
  assert.equal(shown['by-code'], false, 'asking for it opens the email box');
  assert.equal(shown['btn-usecode'], true, 'and the link that opened it goes away');

  /* A bad morning at iKharis is not the same as not having iKharis.
   *
   * This used to assert that the Kharis button was put away when iKharis
   * could not be reached. Ruth, 14 December, looking at a sign-in screen with
   * no Kharis on it: "why did you remove link to ikharis it needs to be
   * connected." Taking the button off the screen made a provider having a bad
   * morning look like the church had been unplugged from its own identity
   * system.
   *
   * So the button stays wherever the church has iKharis at all. What a bad
   * morning changes is what pressing it does: it says why, with the email box
   * already open underneath, instead of sending somebody to a dead page. */
  sandbox.fetch = async () => { throw new Error('iKharis is having a bad morning'); };
  await sandbox.__offer();
  assert.equal(shown['by-code'], false,
    'WITH IKHARIS UNREACHABLE THE EMAIL BOX MUST COME BACK');
  assert.equal(shown['btn-kharis'], false,
    'AND THE KHARIS BUTTON STAYS WHERE PEOPLE EXPECT IT');
  assert.equal(shown['btn-usecode'], true,
    'with the email box already open, there is nothing left to offer');
});

test('the building is asked for one query at a time', () => {
  /* It used to ask with Promise.all. Against a plain Postgres that is faster
     and works, which is why every test here passed. Against Supabase's
     pooler it hung: the Worker holds one connection, the driver pipelines
     the lot down it, and the pooler never answers. Somebody signed in
     successfully and then sat on a blank screen until it gave up.

     This is here because the fix looks like something worth undoing. */
  const src = readFileSync(portal + 'api/src/routes_state.js', 'utf8')
    // The comment above the fix says 'Promise.all' on purpose. Look at the
    // code, not at what the code says about itself.
    .replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  assert.ok(!/Promise\.all/.test(src),
    'DO NOT PUT Promise.all BACK — it hangs behind the pooler');
  assert.match(src, /for \(const q of queries\) /,
    'the queries go one after another, on purpose');
});
