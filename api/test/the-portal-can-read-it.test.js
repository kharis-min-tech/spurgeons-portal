/* The join between the two suites.
 *
 * The API's checks prove the API answers correctly. The portal's checks prove
 * the screens work — against a sample building written in JavaScript, by hand,
 * in test.js. Both passed for weeks while the Hub was broken in front of Ruth,
 * because the one thing neither could see was the wire between them: the API
 * sent ids as strings, the sample building used numbers, and every screen
 * compares an id with ===.
 *
 * So this check runs a real request against a real database and feeds the
 * answer, untouched, to the real screens.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import api from '../src/index.js';
import { startSession } from '../src/auth.js';
import { isoDay } from '../src/shape.js';
import { buildChurch, caller, skipWithoutPostgres } from './fixture.js';

const DB = 'seats_wire_' + process.pid;
const ASSETS = join(process.cwd(), '..', 'assets');

/* Enough of a browser for the screens to build their HTML in. */
function openThePortal() {
  const noop = () => {};
  const element = () => new Proxy({
    value: '', textContent: '', innerHTML: '', checked: false, hidden: false,
    dataset: {}, style: {}, files: [],
    classList: { add: noop, remove: noop, contains: () => false, toggle: noop },
  }, { get: (t, k) => (k in t ? t[k] : noop), set: (t, k, v) => { t[k] = v; return true; } });
  const store = {};
  const ctx = {
    console, Date, Math, JSON, Intl, URL, URLSearchParams, Promise, Error, TypeError, RegExp,
    String, Number, Boolean, Array, Object, Set, Map, Proxy, Reflect,
    encodeURIComponent, decodeURIComponent, btoa, atob, isNaN, parseInt, parseFloat,
    setTimeout: f => { if (typeof f === 'function') f(); return 0; },
    clearTimeout: noop, setInterval: () => 0, clearInterval: noop,
    requestAnimationFrame: noop, scrollTo: noop, alert: noop,
    matchMedia: () => ({ matches: false, addEventListener: noop, addListener: noop }),
    localStorage: {
      getItem: k => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: k => { delete store[k]; },
    },
    document: {
      readyState: 'complete', documentElement: element(), body: element(),
      getElementById: () => element(), querySelector: () => element(),
      querySelectorAll: () => [], createElement: () => element(),
      addEventListener: noop, removeEventListener: noop,
    },
    location: { origin: 'http://localhost:8777', pathname: '/', search: '', hostname: 'localhost', hash: '' },
    history: { replaceState: noop, pushState: noop },
    navigator: { userAgent: 'checks', clipboard: { writeText: async () => {} } },
    fetch: async () => { throw new Error('the checks do not reach the network'); },
  };
  ctx.window = ctx; ctx.globalThis = ctx; ctx.addEventListener = noop;
  vm.createContext(ctx);
  const src = ['api.js', 'data.js', 'views.js', 'app.js']
    .map(f => readFileSync(join(ASSETS, f), 'utf8')).join('\n;\n');
  vm.runInContext(src, ctx, { filename: 'the portal' });
  return { ctx, run: s => vm.runInContext(s, ctx) };
}

test('the screens can read what the API really sends', { skip: skipWithoutPostgres }, async t => {
  const church = await buildChurch(DB);
  const { sql, people } = church;
  const c = caller(DB);
  const read = async (m, p, b, tk) => {
    const r = await c(api, m, p, b, tk);
    return { status: r.status, body: await r.json() };
  };

  const token = (await startSession(sql, people.admin)).token;
  const today = isoDay(new Date());

  try {
    // a booking on today, so the Register has a row to open
    const [dept] = await sql`
      insert into public.departments (name) values ('Youth') returning id`;
    const [made] = await sql`
      insert into public.bookings
        (room_id, on_date, starts_at, ends_at, booked_by, department_id,
         status, approved_by, approved_at)
      values ((select id from public.rooms where slug = 'r2'), ${today}::date,
              '09:00', '10:00', ${people.leader}, ${dept.id},
              'booked', ${people.admin}, now())
      returning id`;

    const { status, body } = await read('GET', '/state', null, token);
    assert.equal(status, 200);

    const { run, ctx } = openThePortal();
    ctx.__state = JSON.parse(JSON.stringify(body));   // exactly what the wire carried
    run('takeBuilding(__state)');
    run(`S.user = { id: ${people.admin}, name: 'Samuel Boateng', email: 'samuel@kharis.org', role: 'admin' }`);

    await t.test('the building arrives', () => {
      assert.ok(run('ROOMS.length') > 0, 'rooms');
      assert.ok(run('BOOKINGS.length') > 0, 'today has a booking on it');
    });

    await t.test('and a booking can be found by the id it was given', () => {
      const found = run(`BOOKINGS.some(b => b.id === ${made.id})`);
      assert.equal(found, true,
        'THE WIRE: === has to match, or no row opens and nothing says why');
    });

    await t.test('so pressing a register row opens its details', () => {
      run(`S.regDay = TODAY_ISO; S.page = 'register'; S.regOpen = ${made.id}`);
      const html = run('viewRegister()');
      assert.match(html, /regdetail/, 'the panel is there');
      assert.match(html, /What it is for/, 'and it is the real panel');
      assert.match(html, /Booked by/);
    });

    await t.test('and the row carries the id a press will send back', () => {
      run('S.regOpen = null');
      assert.match(run('viewRegister()'),
        new RegExp('data-rowopen="' + made.id + '"'),
        'what the screen writes is what the handler reads');
    });

    await t.test('every screen the office uses builds from it', () => {
      for (const page of ['calendar', 'register', 'requests', 'rooms', 'schedule', 'scan', 'mine']) {
        run(`S.page = '${page}'`);
        assert.doesNotThrow(() => run('(VIEWS[S.page] || viewRooms)()'), page);
      }
    });
  } finally {
    await church.close();
  }
});
