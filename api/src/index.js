/* The Hub API.
 *
 * The portal's screens ask this Worker; this Worker asks the database. The
 * database key is a Worker secret and never leaves here, which is why the
 * screens can be a public folder of files and the church's bookings still be
 * safe.
 *
 * Every rule about who may do what lives here. Not in a screen — a screen can
 * be read, edited and re-run by anybody who can open it.
 */

import { withDb, explainRefusal } from './db.js';
import { json, refuse, corsHeaders, routeOf, tokenFrom } from './http.js';
import { canSend } from './mail.js';
import { ssoReady, issuerOf } from './sso.js';
import * as auth from './routes_auth.js';
import { state } from './routes_state.js';
import * as bookings from './routes_bookings.js';
import * as requests from './routes_requests.js';
import * as series from './routes_recurring.js';
import * as admin from './routes_admin.js';
import { sweep } from './sweep.js';
import * as sso from './routes_sso.js';
import { bodyOf } from './http.js';

export { routeOf } from './http.js';

/* Which routes may be asked without being signed in. Everything else needs a
 * pass, and the router refuses before the route ever runs — so a route added
 * later is shut by default rather than open by default. */
const OPEN = new Set([
  'GET /',
  'GET /health',
  'GET /auth/ways',
  'GET /auth/sso/start',
  'GET /auth/sso/callback',
  'POST /auth/begin',
  'POST /auth/password',
  'POST /auth/again',
  'POST /auth/verify',
]);

async function handle(request, env, ctx) {
  const route = routeOf(request.url);
  const method = request.method.toUpperCase();
  const at = `${method} ${route}`;

  if (at === 'GET /') {
    return json({
      ok: true,
      service: 'Spurgeons Hub API',
      addresses: {
        '/health': 'whether the database is answering',
        '/auth/begin': 'start signing in with a code',
        '/auth/sso/start': 'sign in with iKharis',
      },
    });
  }

  if (at === 'GET /health') return health(env, ctx);

  return withDb(env, ctx, async sql => {
    const who = OPEN.has(at) ? null : await auth.signedInAs(sql, request);
    if (!OPEN.has(at) && !who) {
      return refuse(tokenFrom(request) ? 'That sign-in has ended. Sign in again.'
                                       : 'You are not signed in.', 401);
    }

    switch (at) {
      case 'GET /auth/ways':        return sso.ready(env);
      case 'GET /auth/sso/start':   return sso.start(sql, env, request);
      case 'GET /auth/sso/callback': return sso.callback(sql, env, request);

      case 'POST /auth/begin':    return auth.begin(sql, env, request);
      case 'POST /auth/password': return auth.password(sql, env, request);
      case 'POST /auth/again':    return auth.again(sql, env, request);
      case 'POST /auth/verify':   return auth.verify(sql, env, request);
      case 'GET /auth/me':        return auth.me(sql, request, who);
      case 'POST /auth/signout':  return auth.signOut(sql, request, who);
      case 'GET /state':            return state(sql, request, who);
      case 'GET /emails':           return admin.emails(sql, request, who);

      case 'POST /bookings':        return bookings.create(sql, request, who, await bodyOf(request), env);
      case 'POST /requests':        return requests.create(sql, request, who, await bodyOf(request), env);
      case 'POST /requests/prune':  return requests.prune(sql, request, who);
      case 'POST /sweep': {
        if (who.role !== 'admin' && who.role !== 'owner') {
          return refuse('Only the church office can do that.', 403);
        }
        return json({ ok: true, ...(await sweep(env, ctx)) });
      }
      case 'POST /recurring':       return series.create(sql, request, who, await bodyOf(request), env);
      case 'POST /recurring/preview': return series.preview(sql, request, who, await bodyOf(request));

      case 'POST /rooms':           return admin.addRoom(sql, request, who, await bodyOf(request));
      case 'POST /people':          return admin.addPerson(sql, request, who, await bodyOf(request));
      case 'POST /departments':     return admin.addDepartment(sql, request, who, await bodyOf(request));
      case 'PATCH /settings':       return admin.editSettings(sql, request, who, await bodyOf(request));
    }

    /* Everything that happens to one thing. What comes after the slash is a
       number, or a short name in the case of a room, and anything else is not
       an address this portal has. */
    const body = method === 'GET' ? {} : await bodyOf(request);

    const booking = /^\/bookings\/(\d+)(?:\/([a-z-]+))?$/.exec(route);
    if (booking) {
      const id = Number(booking[1]), what = booking[2] || '';
      if (method === 'PATCH' && !what) return bookings.change(sql, request, who, id, body, env);
      if (method === 'GET' && what === 'history') return bookings.history(sql, request, who, id);
      if (method === 'POST') switch (what) {
        case 'check-in': return bookings.checkIn(sql, request, who, id, body);
        case 'release':  return bookings.release(sql, request, who, id, body, env);
        case 'cancel':   return bookings.cancel(sql, request, who, id, body, env);
        case 'approve':  return bookings.rule(sql, request, who, id, 'approve', body, env);
        case 'decline':  return bookings.rule(sql, request, who, id, 'decline', body, env);
        case 'accept-invite': return bookings.acceptInvite(sql, request, who, id);
      }
    }

    const ask = /^\/requests\/(\d+)(?:\/([a-z-]+))?$/.exec(route);
    if (ask) {
      const id = Number(ask[1]), what = ask[2] || '';
      if (method === 'PATCH' && !what) return requests.rule(sql, request, who, id, body, env);
      if (method === 'POST' && what === 'withdraw') return requests.withdraw(sql, request, who, id, body);
    }

    const term = /^\/recurring\/(\d+)(?:\/([a-z-]+))?$/.exec(route);
    if (term && method === 'POST' && term[2] === 'cancel') {
      return series.cancel(sql, request, who, Number(term[1]), body);
    }

    const room = /^\/rooms\/([a-z0-9-]+)$/.exec(route);
    if (room && method === 'PATCH') return admin.editRoom(sql, request, who, room[1], body);

    const person = /^\/people\/(\d+)(?:\/([a-z-]+))?$/.exec(route);
    if (person) {
      const id = Number(person[1]), what = person[2] || '';
      if (method === 'PATCH' && !what) return admin.editPerson(sql, request, who, id, body);
      if (method === 'POST' && what === 'password') return admin.setPassword(sql, request, who, id, body);
    }

    const dept = /^\/departments\/(\d+)$/.exec(route);
    if (dept && method === 'PATCH') return admin.editDepartment(sql, request, who, Number(dept[1]), body);

    return refuse('There is nothing at that address.', 404, { addresses: ['/health', '/auth/begin'] });
  });
}

/* Is the portal in a fit state to be used? */
async function health(env, ctx) {
  const warnings = [];
  if (!canSend(env)) {
    warnings.push('Email is not wired up, so sign-in codes cannot be delivered. ' +
                  'The Worker needs the EMAIL binding and SEATS_MAIL_FROM.');
  }
  if (env.SEATS_SHOW_CODES === 'yes') {
    warnings.push('SEATS_SHOW_CODES is on — sign-in codes are being handed back to the browser. ' +
                  'This is for working on the portal and must never be set on the live Worker.');
  }

  try {
    const seen = await withDb(env, ctx, async sql => {
      const [{ now }] = await sql`select now() as now`;
      const tables = await sql`
        select table_name from information_schema.tables
         where table_schema = 'public' order by table_name`;
      return { now, tables: tables.map(t => t.table_name) };
    });
    /* Every table the portal needs. Missing one means a migration has not
       been run, and the health check should be where that is found out —
       not somebody failing to sign in. */
    const NEEDED = ['rooms', 'departments', 'branches', 'people', 'bookings',
                    'recurring_bookings', 'requests', 'booking_guests',
                    'booking_events', 'emails', 'settings',
                    'auth_codes', 'sessions', 'sso_handshakes', 'room_photos'];
    const missing = NEEDED.filter(t => !seen.tables.includes(t));
    if (missing.length) {
      warnings.push('The database is not finished being set up. Still to run: ' +
                    'whichever migration makes ' + missing.join(', ') + '. ' +
                    'See supabase/SETUP.md.');
    }

    return json({
      ok: warnings.length === 0,
      database: 'answering',
      at: seen.now,
      tables: seen.tables.length,
      set_up: missing.length === 0,
      ...(missing.length ? { missing } : {}),
      email: canSend(env) ? 'ready, from ' + env.SEATS_MAIL_FROM : 'not set up',
      ikharis: ssoReady(env) ? 'ready, ' + issuerOf(env) : 'not set up',
      ...(warnings.length ? { warnings } : {}),
    });
  } catch (err) {
    const { status, message } = explainRefusal(err);
    return json({
      ok: false, database: 'not answering', message,
      detail: String(err.message || err),
      ...(warnings.length ? { warnings } : {}),
    }, status === 409 ? 500 : status);
  }
}

export default {
  /* The grace period, every minute, whether or not anybody has the portal
     open. See sweep.js for why this is not left to a browser. */
  async scheduled(event, env, ctx) {
    const out = await sweep(env, ctx);
    if (out.released || out.warned) console.log('Seats sweep:', JSON.stringify(out));
  },

  async fetch(request, env, ctx) {
    const cors = corsHeaders(request);

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

    let res;
    try {
      res = await handle(request, env, ctx);
    } catch (err) {
      // Anything unexpected is ours, not theirs. The detail goes to the log,
      // never to the screen — an error message is a map of the inside.
      console.error('Hub API:', err && (err.stack || err.message || err));
      const { status, message, rule } = explainRefusal(err);
      res = json({ ok: false, message, ...(rule ? { rule } : {}) }, status);
    }

    const out = new Response(res.body, res);
    for (const [k, v] of Object.entries(cors)) out.headers.set(k, v);
    return out;
  },
};
