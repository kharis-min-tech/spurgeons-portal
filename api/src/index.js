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
import { canSend, TURNED_OFF } from './mail.js';
import { LONDON, today as churchDay, zoneName, clockChange, minutesNow, hhmm } from './clock.js';
import { ssoReady, issuerOf } from './sso.js';
import * as auth from './routes_auth.js';
import { state } from './routes_state.js';
import * as bookings from './routes_bookings.js';
import * as requests from './routes_requests.js';
import * as prayer from './routes_prayer.js';
import * as series from './routes_recurring.js';
import * as admin from './routes_admin.js';
import * as utilities from './routes_utilities.js';
import { sweep } from './sweep.js';
import { serve as servePhoto, canStorePhotos } from './photos.js';
import * as share from './routes_share.js';
import * as door from './routes_door.js';
import { csv as registerCsv } from './register.js';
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

/* A shared link carries its own permission. The token is sixteen random
 * bytes the API made and wrote down, so having it is the whole of the
 * proof — there is nobody to be signed in as. */
const SHARED = /^\/shared\/([0-9a-f]{32})$/;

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

  /* A photograph of a room. The key is sixteen random bytes, and the key is
     the permission — whoever has the link can see the picture and nobody can
     go looking. No database, no sign-in, so it works in an <img> tag and the
     browser caches it for a year. */
  const picture = /^\/photos\/([0-9a-f]{32})$/.exec(route);
  if (picture && method === 'GET') return servePhoto(env, picture[1]);

  const shared = SHARED.exec(route);
  if (shared && method === 'GET') {
    return withDb(env, ctx, sql => share.open(sql, request, shared[1], env));
  }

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

      /* Door codes. The office only — see routes_door.js. */
      case 'GET /door-codes':     return door.doorCodes(sql, request, who, env);
      case 'GET /door-cards':     return door.cardsInUse(sql, request, who);
      case 'GET /state':            return state(sql, request, who, env);
      case 'GET /share/links':      return share.mine(sql, request, who, env);
      case 'POST /share/calendar':  return share.shareCalendar(sql, request, who, await bodyOf(request), env);
      case 'GET /emails':           return admin.emails(sql, request, who);
      case 'GET /logs':             return admin.logs(sql, request, who);

      /* The Utility log — the second app on the Hub. The office only, every
         route of it. See routes_utilities.js. */
      case 'GET /utilities':           return utilities.all(sql, request, who, env);
      case 'POST /utilities/kinds':     return utilities.addKind(sql, request, who, await bodyOf(request));
      case 'POST /utilities/suppliers': return utilities.addSupplier(sql, request, who, await bodyOf(request));
      case 'POST /utilities/meters':    return utilities.addMeter(sql, request, who, await bodyOf(request));
      case 'POST /utilities/readings':  return utilities.addReading(sql, request, who, await bodyOf(request), env);
      case 'POST /utilities/bills':     return utilities.addBill(sql, request, who, await bodyOf(request), env);
      case 'GET /logs/days':        return admin.logDays(sql, request, who);
      case 'GET /register.csv':     return registerCsv(sql, request, who);

      case 'POST /bookings':        return bookings.create(sql, request, who, await bodyOf(request), env);
      case 'POST /requests':        return requests.create(sql, request, who, await bodyOf(request), env);
      /* Coming in to pray. Not a booking — see routes_prayer.js. */
      case 'POST /prayer':          return prayer.create(sql, request, who, await bodyOf(request), env);
      case 'POST /requests/prune':  return requests.prune(sql, request, who);
      case 'POST /sweep': {
        if (who.role !== 'admin' && who.role !== 'owner') {
          return refuse('Only the church office can do that.', 403);
        }
        return json({ ok: true, ...(await sweep(env, ctx)) });
      }
      case 'POST /recurring':       return series.create(sql, request, who, await bodyOf(request), env);
      case 'POST /recurring/preview': return series.preview(sql, request, who, await bodyOf(request));

      case 'POST /rooms':           return admin.addRoom(sql, request, who, await bodyOf(request), env);
      case 'POST /people':          return admin.addPerson(sql, request, who, await bodyOf(request), env);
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
        case 'check-in': return bookings.checkIn(sql, request, who, id, body, env);
        case 'release':  return bookings.release(sql, request, who, id, body, env);
        case 'cancel':   return bookings.cancel(sql, request, who, id, body, env);
        case 'approve':  return bookings.rule(sql, request, who, id, 'approve', body, env);
        case 'decline':  return bookings.rule(sql, request, who, id, 'decline', body, env);
        case 'accept-invite': return bookings.acceptInvite(sql, request, who, id);
        case 'invite':   return share.shareInvite(sql, request, who, id, body, env);
      }
    }

    const ask = /^\/requests\/(\d+)(?:\/([a-z-]+))?$/.exec(route);
    if (ask) {
      const id = Number(ask[1]), what = ask[2] || '';
      if (method === 'PATCH' && !what) return requests.rule(sql, request, who, id, body, env);
      if (method === 'POST' && what === 'withdraw') return requests.withdraw(sql, request, who, id, body);
    }

    const pray = /^\/prayer\/(\d+)(?:\/([a-z-]+))?$/.exec(route);
    if (pray) {
      const id = Number(pray[1]), what = pray[2] || '';
      if (method === 'PATCH' && !what) return prayer.change(sql, request, who, id, body);
      if (method === 'POST') switch (what) {
        case 'cancel':  return prayer.cancel(sql, request, who, id, body, env);
        case 'approve': return prayer.rule(sql, request, who, id, 'approve', body, env);
        case 'decline': return prayer.rule(sql, request, who, id, 'decline', body, env);
      }
    }

    const term = /^\/recurring\/(\d+)(?:\/([a-z-]+))?$/.exec(route);
    if (term && method === 'POST' && term[2] === 'cancel') {
      return series.cancel(sql, request, who, Number(term[1]), body);
    }

    const opened = /^\/rooms\/([a-z0-9-]+)\/open$/.exec(route);
    if (opened && method === 'POST') {
      return bookings.openPlan(sql, request, who, opened[1], body, env);
    }

    const room = /^\/rooms\/([a-z0-9-]+)$/.exec(route);
    if (room && method === 'PATCH') return admin.editRoom(sql, request, who, room[1], body, env);
    if (room && method === 'DELETE') return admin.deleteRoom(sql, request, who, room[1], env);

    /* A printed card for one room. POST prints a new one, which stops the
       one before it; DELETE stops the live one without printing another. */
    const card = /^\/rooms\/([a-z0-9-]+)\/card$/.exec(route);
    if (card && method === 'POST')   return door.printCard(sql, request, who, card[1], env);
    if (card && method === 'DELETE') return door.stopCard(sql, request, who, card[1]);

    const pics = /^\/rooms\/([a-z0-9-]+)\/photos$/.exec(route);
    if (pics && method === 'POST') {
      return admin.addRoomPhotos(sql, request, who, pics[1], body, env);
    }
    const onePic = /^\/rooms\/([a-z0-9-]+)\/photos\/([0-9a-f]{32})$/.exec(route);
    if (onePic && method === 'DELETE') {
      return admin.removeRoomPhoto(sql, request, who, onePic[1], onePic[2], env);
    }

    const person = /^\/people\/(\d+)(?:\/([a-z-]+))?$/.exec(route);
    if (person) {
      const id = Number(person[1]), what = person[2] || '';
      if (method === 'PATCH' && !what) return admin.editPerson(sql, request, who, id, body, env);
      if (method === 'DELETE' && !what) return admin.removePerson(sql, request, who, id, env);
      if (method === 'POST' && what === 'password') return admin.setPassword(sql, request, who, id, body);
    }

    /* Accepting an invitation needs an account: being named on a booking is
       what lets somebody scan the room in at the door, and that cannot be
       handed to whoever forwarded the link. */
    const sharedIn = /^\/shared\/([0-9a-f]{32})\/(accept|revoke)$/.exec(route);
    if (sharedIn && method === 'POST') {
      if (sharedIn[2] === 'revoke') return share.revoke(sql, request, who, sharedIn[1], body);
      const got = await share.accept(sql, request, who, sharedIn[1]);
      if (!Number.isFinite(got)) return got;            // a refusal, not a booking
      return bookings.acceptInvite(sql, request, who, got);
    }

    /* A utility kind is named by its slug, not by a number. */
    const kind = /^\/utilities\/kinds\/([a-z0-9-]{1,30})$/.exec(route);
    if (kind && method === 'DELETE') return utilities.removeKind(sql, request, who, kind[1]);

    const util = /^\/utilities\/(suppliers|meters|readings|bills)\/(\d+)$/.exec(route);
    if (util && method === 'DELETE') {
      const id = Number(util[2]);
      if (util[1] === 'meters')    return utilities.removeMeter(sql, request, who, id);
      if (util[1] === 'suppliers') return utilities.removeSupplier(sql, request, who, id);
    }
    if (util && method === 'PATCH') {
      const id = Number(util[2]);
      switch (util[1]) {
        case 'suppliers': return utilities.editSupplier(sql, request, who, id, body);
        case 'meters':    return utilities.editMeter(sql, request, who, id, body);
        case 'readings':  return utilities.editReading(sql, request, who, id, body, env);
        case 'bills':     return utilities.editBill(sql, request, who, id, body, env);
      }
    }

    const dept = /^\/departments\/(\d+)$/.exec(route);
    if (dept && method === 'PATCH') return admin.editDepartment(sql, request, who, Number(dept[1]), body);

    return refuse('There is nothing at that address.', 404, { addresses: ['/health', '/auth/begin'] });
  });
}

/* Is the portal in a fit state to be used? */
async function health(env, ctx) {
  const warnings = [];
  // how the week's post went, filled in once the database has answered
  let emailWeek = null;
  if (!canStorePhotos(env)) {
    warnings.push('There is nowhere to keep photographs of the rooms, so no room ' +
                  'can be added. The Worker needs the PHOTOS bucket.');
  }
  if (!canSend(env)) {
    warnings.push('Email is not wired up, so sign-in codes cannot be delivered. ' +
                  'The Worker needs the EMAIL binding and SEATS_MAIL_FROM.');
  }
  if (env.SEATS_SHOW_CODES === 'yes') {
    warnings.push('SEATS_SHOW_CODES is on — sign-in codes are being handed back to the browser. ' +
                  'This is for working on the portal and must never be set on the live Worker.');
  }

  /* Without this there is no door code at all, and check-in refuses
     everybody. Better said here than found out at a door on a Sunday. */
  if (!env.DOOR_CODE_SECRET || String(env.DOOR_CODE_SECRET).length < 32) {
    warnings.push('DOOR_CODE_SECRET is not set, so no door code can be made and nobody ' +
                  'can check in. Set it with: npx wrangler secret put DOOR_CODE_SECRET');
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
                    'auth_codes', 'sessions', 'sso_handshakes', 'room_photos',
                    'share_links', 'door_cards', 'remembered_devices',
                    'prayer_signups',
                    /* The Utility log. All four arrive in one migration
                       inside one transaction, so either they are all here or
                       none of them is — which is why there are no utility
                       columns in the list below. */
                    'utility_kinds', 'utility_suppliers', 'utility_meters',
                    'utility_readings', 'utility_bills'];
    const missing = NEEDED.filter(t => !seen.tables.includes(t));

    /* Tables are not enough. A migration that adds a column to a table that
       already exists leaves every table present and the portal broken — and
       the health check said 'ok' while somebody could not sign in. So the
       columns the API actually reads are checked by name. */
    const NEEDED_COLUMNS = [
      ['people', 'password_hash'], ['people', 'verified_at'],
      ['people', 'barred_at'], ['people', 'is_demo'],
      ['people', 'ikharis_id'], ['people', 'signed_up_at'],
      ['bookings', 'ends_next_day'], ['bookings', 'checked_in_how'],
      ['room_photos', 'key'], ['room_photos', 'content_type'],
      ['prayer_signups', 'how_many'], ['prayer_signups', 'focus'],
      ['prayer_signups', 'decision_note'], ['prayer_signups', 'ruled_by'],
      ['emails', 'prayer_id'],
      ['rooms', 'bookable_by'], ['rooms', 'used_for'],
      /* Added 14 December, after Ruth signed in with Kharis and got
         'column "ikharis_grants" of relation "people" does not exist'.
         /health had said set_up: True all along, because this list is kept
         by hand and nobody had added that column to it — so a migration
         could be skipped, the Hub could say it was fine, and the fault only
         turned up when somebody tried to use the thing.
         These are every column a migration after 0001 adds, that still
         exists in the finished schema, and that the code actually reads. */
      ['people', 'ikharis_grants'], ['people', 'ikharis_linked_at'],
      ['people', 'ikharis_role'], ['people', 'ikharis_seen_at'],
      ['people', 'barred_by'], ['people', 'barred_reason'],
      ['people', 'password_set_at'],
      ['bookings', 'period'],
      ['requests', 'ends_next_day'], ['recurring_bookings', 'ends_next_day'],
      ['prayer_signups', 'ruled_at'], ['room_photos', 'bytes'],
    ];
    const missingColumns = missing.length ? [] : await withDb(env, ctx, async sql => {
      const have = await sql`
        select table_name, column_name from information_schema.columns
         where table_schema = 'public'`;
      const seenCols = new Set(have.map(r => r.table_name + '.' + r.column_name));
      return NEEDED_COLUMNS.filter(([t, c]) => !seenCols.has(t + '.' + c))
                           .map(([t, c]) => t + '.' + c);
    });
    if (missingColumns.length) {
      warnings.push('The database is not finished being set up. Still missing: ' +
                    missingColumns.join(', ') + '. A migration has been skipped — ' +
                    'see supabase/SETUP.md.');
    }

    /* Can the outbox take a prayer email at all?
     *
     * Ruth, 11 December: "the email for submission should work." The columns
     * above say the prayer table is there; this says the emails table will
     * accept a row about it. The kind is a check constraint, added in the same
     * migration — and if that half of it was skipped, every prayer email is
     * written, refused by the database, swallowed by the try/catch that stops
     * a failed email undoing a booking, and nobody is ever told. Which is
     * exactly what 'the email is not working' looked like.
     *
     * Asked of the constraint, not by inserting anything.
     */
    if (!missing.length && !missingColumns.length) {
      const [takes] = await withDb(env, ctx, sql => sql`
        select pg_get_constraintdef(oid) like '%prayer%' as takes_prayer,
               pg_get_constraintdef(oid) like '%role%'   as takes_role
          from pg_constraint
         where conrelid = 'public.emails'::regclass and conname = 'emails_kind_check'`);
      if (takes && takes.takes_prayer === false) {
        warnings.push('The outbox will not accept a prayer email: emails_kind_check ' +
                      'does not list prayer, so every confirmation is refused by the ' +
                      'database. Run supabase/migrations/0020_come_and_pray.sql.');
      }
      if (takes && takes.takes_role === false) {
        warnings.push('The outbox will not accept a role email: emails_kind_check ' +
                      'does not list role, so nobody made an admin is told. ' +
                      'Run supabase/migrations/0023_told_what_you_may_do.sql.');
      }
    }

    // Nothing reads the settings timezone row any more. Say so if it drifts.
    if (!missing.length) {
      const [zone] = await withDb(env, ctx, sql => sql`
        select value #>> '{}' as tz from public.settings where key = 'timezone'`);
      if (zone && zone.tz && zone.tz !== LONDON) {
        warnings.push('The settings table says the timezone is ' + zone.tz +
                      ', and nothing reads it. The Hub keeps one clock, ' +
                      LONDON + ' \u2014 GMT and BST. See api/src/clock.js.');
      }
    }

    /* Email that did not go out.
     *
     * Every failure is already written down with its reason, but nothing
     * looked at it, so 'the email is not working' was a thing somebody had
     * to report rather than something the portal said. The kind and the
     * reason only — never who it was to, because /health is open. */
    if (!missing.length) {
      /* An email somebody has turned off is not a failure. It is the Hub
         doing as it was told, and the demo people have every kind turned off
         — which used to make /health report that email was broken while
         sign-in codes were going out perfectly well. Crying wolf about it
         hides the real thing when it happens. */
      const [bad] = await withDb(env, ctx, sql => sql`
        select kind, suppressed_reason, created_at from public.emails
         where sent_at is null and suppressed_reason is not null
           and suppressed_reason <> ${TURNED_OFF}
           and created_at > now() - interval '7 days'
         order by id desc limit 1`);
      /* Broken down by kind, because 'email is failing' and 'the prayer
         confirmations are failing' are different problems with different
         fixes. The kind only — never who it went to; /health is open. */
      const counts = await withDb(env, ctx, sql => sql`
        select kind,
               count(*) filter (where sent_at is not null)::int as sent,
               count(*) filter (where sent_at is null
                                  and suppressed_reason <> ${TURNED_OFF})::int as failed,
               count(*) filter (where suppressed_reason = ${TURNED_OFF})::int as off
          from public.emails where created_at > now() - interval '7 days'
         group by kind order by kind`);
      if (bad) {
        warnings.push('Email is failing. The last one that did not go out was a ' +
                      bad.kind + ' email: ' + bad.suppressed_reason);
      }
      // not a warning on its own — a church with no bookings sends no email
      if (counts.length) {
        emailWeek = Object.fromEntries(counts.map(r => [r.kind,
          `${r.sent} sent` +
          (r.failed ? `, ${r.failed} failed` : '') +
          (r.off ? `, ${r.off} turned off` : '')]));
      }
    }

    /* A demo account signs in by typing the address. That is deliberate and
       it is still a hole, so it is never left on quietly. */
    if (!missing.length) {
      const open = await withDb(env, ctx, sql => sql`
        select email, role from public.people where is_demo and signs_in and barred_at is null`);
      for (const row of open) {
        const cost = row.role === 'admin' || row.role === 'owner'
          ? 'as an admin \u2014 so anybody who learns that address can approve or ' +
            'cancel a real booking'
          : 'as an ordinary member';
        warnings.push(row.email + ' signs in with no code at all, ' + cost +
                      '. Untick it on the People screen when the demonstration is over.');
      }
    }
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
      set_up: missing.length === 0 && missingColumns.length === 0,
      ...(missing.length ? { missing } : {}),
      ...(missingColumns.length ? { missingColumns } : {}),
      email: canSend(env) ? 'ready, from ' + env.SEATS_MAIL_FROM : 'not set up',
      ...(emailWeek ? { email_this_week: emailWeek } : {}),
      photographs: canStorePhotos(env) ? 'ready' : 'nowhere to keep them',
      ikharis: ssoReady(env) ? 'ready, ' + issuerOf(env) : 'not set up',
      clock: LONDON + ', now on ' + zoneName() + ' \u2014 ' +
             churchDay() + ' ' + hhmm(minutesNow()) +
             (clockChange(churchDay()) ? ', and the clocks go ' +
               clockChange(churchDay()) + ' today' : ''),
      // The difference between 'nobody got the email' and 'nobody has an account'.
      sign_in: env.SEATS_SIGN_IN_DOMAINS
        ? 'anybody at ' + env.SEATS_SIGN_IN_DOMAINS
        : 'anybody who can read their email',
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
