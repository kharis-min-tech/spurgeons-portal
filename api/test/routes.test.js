/* An address a person plainly meant is the address they get.
 *
 * '/health/' with a slash on the end is not a different place from '/health',
 * and nobody should lose ten minutes to the difference. This keeps that true.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { routeOf } from '../src/index.js';

test('the same address written differently is the same address', () => {
  for (const written of [
    'http://localhost:8787/health',
    'http://localhost:8787/health/',
    'http://localhost:8787/health//',
    'http://localhost:8787/Health',
    'http://localhost:8787/HEALTH/',
    'https://kharis-seats-api.workers.dev/health?v=1',
  ]) {
    assert.equal(routeOf(written), '/health', written + ' should reach the health check');
  }
});

test('the front page is still the front page', () => {
  assert.equal(routeOf('http://localhost:8787/'), '/');
  assert.equal(routeOf('http://localhost:8787'), '/');
});

test('a different address is still a different address', () => {
  assert.equal(routeOf('http://localhost:8787/bookings'), '/bookings');
  assert.notEqual(routeOf('http://localhost:8787/healthy'), '/health');
});

test('the front door answers instead of looking broken', async () => {
  const { default: api } = await import('../src/index.js');
  const res = await api.fetch(new Request('http://localhost:8787/'), {}, {});
  assert.equal(res.status, 200, 'arriving at / should not look like an error');
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.ok(body.addresses['/health'], 'it should say where the health check is');
});

test('nothing the API says is ever cached', async () => {
  const { default: api } = await import('../src/index.js');
  const res = await api.fetch(new Request('http://localhost:8787/'), {}, {});
  const cc = res.headers.get('cache-control') || '';
  assert.match(cc, /no-store/,
    'a cached answer is somebody booking a room that is already taken');
});

/* What /health says about the week's post.
 *
 * Ruth, 11 December: "the email for submission should work." Two things had to
 * be true for that to be answerable. The health check must not call an email
 * somebody turned off a failure — the demo people have every kind turned off,
 * and that was making the Hub report that its email was broken while sign-in
 * codes were going out perfectly well. And it must notice if the outbox cannot
 * take a prayer email at all, which is the one failure that hides itself: the
 * row is refused by the database and swallowed by the catch that stops a
 * failed email undoing a booking.
 */
test('a turned-off email is not a failing one', async () => {
  const { havePostgres, buildChurch, caller } = await import('./fixture.js');
  if (!havePostgres()) return;
  const name = 'seats_health_' + process.pid;
  const church = await buildChurch(name);
  const { default: api } = await import('../src/index.js');
  const call = caller(name);
  try {
    const { sql, people } = church;
    // one the person turned off, and one the provider refused
    await sql`
      insert into public.emails (kind, to_person, to_email, subject, body, suppressed_reason)
      values ('booked', ${people.member}, 'esther@kharis.org', 'Booked', 'x',
              'They have turned this kind of email off.')`;
    let res = await call(api, 'GET', '/health');
    let body = await res.json();
    assert.ok(!(body.warnings || []).some(w => /Email is failing/.test(w)),
      'doing as it was told is not a failure');
    assert.match(body.email_this_week.booked, /1 turned off/,
      'it is still on the record, said as what it is');

    await sql`
      insert into public.emails (kind, to_person, to_email, subject, body, suppressed_reason)
      values ('booked', ${people.member}, 'esther@kharis.org', 'Booked', 'x',
              'Their email server refused it.')`;
    res = await call(api, 'GET', '/health');
    body = await res.json();
    assert.ok((body.warnings || []).some(w => /Email is failing/.test(w)),
      'and a real refusal is still said out loud');
    assert.match(body.email_this_week.booked, /1 failed, 1 turned off/);

    /* And the one that hid itself. Take 'prayer' back out of the outbox's
       kind constraint, as a church that ran only half of migration 0020
       would have it, and /health has to say so. */
    await sql`alter table public.emails drop constraint emails_kind_check`;
    await sql`alter table public.emails add constraint emails_kind_check
                check (kind in ('booked', 'request', 'approval', 'change',
                                'released', 'warning', 'sign-in'))`;
    res = await call(api, 'GET', '/health');
    body = await res.json();
    assert.ok((body.warnings || []).some(w => /will not accept a prayer email/.test(w)),
      'otherwise every confirmation is refused and nobody is ever told');
  } finally {
    await church.close();
  }
});
