import { codeFor } from '../src/door.js';
/* A scratch building, for tests to work against.
 *
 * Builds a real database on this machine, puts the migrations and the seed on
 * it, and adds just enough of a church to be worth asking questions about.
 * Nothing here ever touches the church's own database.
 */

import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { hashPassword } from '../src/auth.js';
import { PLAIN_DAYS_AND_TIMES } from '../src/db.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const MIGRATIONS = readdirSync(root + 'supabase/migrations')
  .filter(f => f.endsWith('.sql')).sort().map(f => 'supabase/migrations/' + f);

const psql = (...a) => execFileSync('psql', a, { cwd: root, encoding: 'utf8', stdio: ['ignore','pipe','pipe'] });

export function havePostgres() {
  try { psql('-lqt', 'postgres'); return true; } catch { return false; }
}

export const skipWithoutPostgres = havePostgres() ? false : 'No Postgres on this machine.';

/* Today and the days around it, as the tests talk about them. */
export const dayShift = (iso, n) => {
  const d = new Date(iso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

export async function buildChurch(name) {
  execFileSync('dropdb', ['--if-exists', name]);
  execFileSync('createdb', [name]);
  for (const f of MIGRATIONS) psql('-q', '-v', 'ON_ERROR_STOP=1', '-d', name, '-f', f);
  psql('-q', '-v', 'ON_ERROR_STOP=1', '-d', name, '-f', 'supabase/seed.sql');

  const sql = postgres(`postgres:///${name}`,
    { max: 1, onnotice: () => {}, types: PLAIN_DAYS_AND_TIMES });

  // The rooms the prototype used, so the screens see names they know.
  const rooms = {};
  for (const [slug, label, seats] of [
    ['main', 'Main Hall', 300],
    ['r2', 'Room 2', 40],
    ['r4', 'Room 4', 30],
    ['hb', 'Hall B', 120],
    ['r5', 'Room 5', 15],
  ]) {
    const [r] = await sql`insert into public.rooms (slug, name, seats)
                          values (${slug}, ${label}, ${seats}) returning id`;
    // Every room has a picture of it, as the church now insists. The key is
    // what R2 holds it under; the picture itself is not in the database.
    const key = [...slug].map(c => c.charCodeAt(0).toString(16).padStart(2, '0'))
      .join('').padEnd(32, '0').slice(0, 32);
    await sql`insert into public.room_photos (room_id, key, content_type, bytes, position)
              values (${r.id}, ${key}, 'image/jpeg', 1024, 0)`;
    rooms[slug] = r.id;
  }

  const people = {};
  const [owner] = await sql`select id from public.people where email = 'tech@kharis.org'`;
  people.owner = owner.id;
  await sql`update public.people
               set password_hash = ${await hashPassword('the-owners-long-password')},
                   password_set_at = now(), verified_at = now()
             where id = ${owner.id}`;

  for (const [key, label, email, role] of [
    ['admin', 'Samuel Boateng', 'samuel@kharis.org', 'admin'],
    /* The keys are what the checks call them and have not changed; the
       roles are the four the church now has. Ruth, 26 December. */
    ['leader', 'Joy Mensah', 'joy@kharis.org', 'user'],
    ['other', 'Mary Thompson', 'mary@kharis.org', 'user'],
    ['member', 'Esther Nwosu', 'esther@kharis.org', 'user'],
  ]) {
    // Already verified: these are people who have used the Hub before. A
    // first-time arrival is exercised on purpose, in the SSO tests.
    const [p] = await sql`insert into public.people (name, email, role, signs_in, verified_at)
                          values (${label}, ${email}, ${role}, true, now()) returning id`;
    people[key] = p.id;
  }

  return { sql, rooms, people, close: async () => {
    await sql.end({ timeout: 5 });
    execFileSync('dropdb', ['--if-exists', name]);
  } };
}

/* Somewhere to put photographs that is not R2. Keeps what it is given in
   memory and hands it back, which is all the Worker asks of a bucket. */
export function fakeBucket() {
  const held = new Map();
  return {
    held,
    async put(key, bytes, opts) {
      held.set(key, { bytes, type: opts?.httpMetadata?.contentType });
      return { key };
    },
    async get(key) {
      const it = held.get(key);
      if (!it) return null;
      return {
        body: it.bytes,
        httpEtag: '"' + key + '"',
        writeHttpMetadata(headers) { headers.set('content-type', it.type || 'image/jpeg'); },
      };
    },
    async delete(key) { held.delete(key); },
  };
}

/* The door code secret the tests run under. Long enough to be accepted, and
   obviously not a real one. */
export const TEST_DOOR_SECRET =
  'a-door-secret-for-the-tests-only-not-a-real-one';

/* The code on the screen by a door, this minute, as the server would make it. */
export const doorCode = (roomSlug, env = { DOOR_CODE_SECRET: TEST_DOOR_SECRET }) =>
  codeFor(env, roomSlug);

/* A Worker-shaped caller for the real fetch handler. */
export function caller(dbName, extraEnv = {}) {
  const env = { SEATS_DATABASE_URL: `postgres:///${dbName}`, SEATS_SHOW_CODES: 'yes',
                SEATS_API_URL: 'https://api.test', PHOTOS: fakeBucket(),
                DOOR_CODE_SECRET: TEST_DOOR_SECRET, ...extraEnv };
  const ctx = {};   // no waitUntil, so each call closes its connection first
  return async (api, method, path, body, token) => api.fetch(new Request('http://api.test' + path, {
    method,
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: 'Bearer ' + token } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  }), env, ctx);
}
