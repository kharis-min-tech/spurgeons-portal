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
