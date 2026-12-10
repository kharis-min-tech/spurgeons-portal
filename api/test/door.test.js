/* The door code.
 *
 * It used to be worked out in the browser, from a string printed in the page
 * source — so anybody who opened the developer tools could produce any room's
 * code, for any minute, from anywhere. And the server never saw it: check-in
 * was refused in the browser, which is to say it could be skipped by calling
 * the endpoint directly.
 *
 * These are about the two halves of fixing that: the code is the server's,
 * and the server is what checks it.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import api from '../src/index.js';
import { startSession } from '../src/auth.js';
import { codeFor, isTheCode, slotNow, newCardToken, looksLikeCard } from '../src/door.js';
import { isoDay, minutesNow } from '../src/shape.js';
import { buildChurch, caller, skipWithoutPostgres, TEST_DOOR_SECRET, doorCode } from './fixture.js';

const DB = 'seats_door_' + process.pid;
const env = { DOOR_CODE_SECRET: TEST_DOOR_SECRET };

test('the code itself', async t => {
  await t.test('is six characters a person can read out loud', async () => {
    const c = await codeFor(env, 'r2');
    assert.match(c, /^[A-HJ-NP-Z2-9]{6}$/, 'no I, O, 0 or 1 — nobody should have to guess');
  });

  await t.test('is different for every room in the same minute', async () => {
    const slot = slotNow();
    const seen = new Set();
    for (const r of ['main', 'r2', 'r4', 'hb', 'r5']) seen.add(await codeFor(env, r, slot));
    assert.equal(seen.size, 5, 'or one screen would let you into the building');
  });

  await t.test('and different for the same room every minute', async () => {
    const slot = slotNow();
    assert.notEqual(await codeFor(env, 'r2', slot), await codeFor(env, 'r2', slot + 1));
  });

  await t.test('cannot be worked out without the secret', async () => {
    const theirs = await codeFor({ DOOR_CODE_SECRET: 'a-different-secret-of-the-same-sort!!' }, 'r2');
    const ours = await codeFor(env, 'r2');
    assert.notEqual(theirs, ours,
      'THE SECRET IS THE WHOLE OF IT — the room and the minute are public');
  });

  await t.test('and there is no code at all without one', async () => {
    await assert.rejects(() => codeFor({}, 'r2'), /DOOR_CODE_SECRET/,
      'refusing beats falling back to a secret kept in the source');
  });

  await t.test('this minute and the minute before are both accepted', async () => {
    const slot = slotNow();
    assert.equal(await isTheCode(env, 'r2', await codeFor(env, 'r2', slot)), true);
    assert.equal(await isTheCode(env, 'r2', await codeFor(env, 'r2', slot - 1)), true,
      'somebody scanning as the clock turns should not be told to try again');
    assert.equal(await isTheCode(env, 'r2', await codeFor(env, 'r2', slot - 2)), false);
    assert.equal(await isTheCode(env, 'r2', await codeFor(env, 'r2', slot + 1)), false);
  });

  await t.test('another room’s code is not this room’s', async () => {
    assert.equal(await isTheCode(env, 'r2', await codeFor(env, 'hb')), false);
  });

  await t.test('and nonsense is refused without being compared', async () => {
    for (const bad of ['', null, 'abc', 'ZZZZZZZ', 'AAAA1A', '<script>']) {
      assert.equal(await isTheCode(env, 'r2', bad), false);
    }
  });

  await t.test('a card token is real randomness, not a sum anybody can do', () => {
    const seen = new Set();
    for (let i = 0; i < 200; i++) seen.add(newCardToken());
    assert.equal(seen.size, 200);
    assert.ok(looksLikeCard([...seen][0]));
    assert.equal(looksLikeCard('card' + 'deadbeef'), false, 'and it is the full length or nothing');
  });
});

test('door codes over the wire', { skip: skipWithoutPostgres }, async t => {
  const church = await buildChurch(DB);
  const { sql, people } = church;
  const c = caller(DB);
  const read = async (m, p, b, tk) => { const r = await c(api, m, p, b, tk); return { status: r.status, body: await r.json() }; };

  const admin = (await startSession(sql, people.admin)).token;
  const member = (await startSession(sql, people.member)).token;

  try {
    await t.test('the office is told this minute’s codes', async () => {
      const { status, body } = await read('GET', '/door-codes', null, admin);
      assert.equal(status, 200);
      assert.equal(body.codes.r2, await doorCode('r2'));
      assert.ok(body.secondsLeft > 0 && body.secondsLeft <= 60);
    });

    await t.test('and a member is not', async () => {
      const { status, body } = await read('GET', '/door-codes', null, member);
      assert.equal(status, 403, 'OR THE SQUARE BY THE DOOR PROVES NOTHING');
      assert.match(body.message, /camera at the screen by the door/);
    });

    await t.test('nor is anybody signed out', async () => {
      assert.equal((await read('GET', '/door-codes')).status, 401);
    });

    await t.test('a printed card is shown once and kept as a hash', async () => {
      const { status, body } = await read('POST', '/rooms/r2/card', {}, admin);
      assert.equal(status, 200);
      assert.ok(looksLikeCard(body.token));
      const [row] = await sql`select token_hash from public.door_cards where revoked_at is null`;
      assert.notEqual(row.token_hash, body.token, 'THE TOKEN ITSELF IS NOT KEPT ANYWHERE');
      assert.match(row.token_hash, /^[0-9a-f]{64}$/);
    });

    await t.test('printing another one stops the first', async () => {
      const first = (await read('POST', '/rooms/r5/card', {}, admin)).body.token;
      const second = await read('POST', '/rooms/r5/card', {}, admin);
      assert.equal(second.body.replaced, true);
      assert.match(second.body.message, /stopped working/);
      assert.notEqual(second.body.token, first);
      const live = await sql`select id from public.door_cards
                              where revoked_at is null and room_id =
                                (select id from public.rooms where slug = 'r5')`;
      assert.equal(live.length, 1, 'one card per room at a time, and the database holds that');
    });

    await t.test('a card opens the door it belongs to', async () => {
      const token = (await read('POST', '/rooms/hb/card', {}, admin)).body.token;
      const now = minutesNow();
      const { body } = await read('POST', '/bookings',
        { room: 'hb', on: isoDay(new Date()), from: Math.max(0, now - 5),
          to: Math.min(1439, now + 40), dept: 'Youth' }, admin);
      const id = body.booking.id;

      const other = await read('POST', `/bookings/${id}/check-in`,
        { code: (await read('POST', '/rooms/r5/card', {}, admin)).body.token }, admin);
      assert.equal(other.status, 403, 'and not one it does not');

      const out = await read('POST', `/bookings/${id}/check-in`, { code: token }, admin);
      assert.equal(out.status, 200);
      const [row] = await sql`select checked_in_how from public.bookings where id = ${id}`;
      assert.equal(row.checked_in_how, 'card',
        'the register can tell a card from a scan from a wave-through');
    });

    await t.test('a card that has been stopped does not', async () => {
      const token = (await read('POST', '/rooms/r4/card', {}, admin)).body.token;
      assert.equal((await read('DELETE', '/rooms/r4/card', {}, admin)).status, 200);
      const now = minutesNow();
      const { body } = await read('POST', '/bookings',
        { room: 'r4', on: isoDay(new Date()), from: Math.max(0, now - 5),
          to: Math.min(1439, now + 40), dept: 'Music' }, admin);
      const out = await read('POST', `/bookings/${body.booking.id}/check-in`, { code: token }, admin);
      assert.equal(out.status, 403);
      assert.match(out.body.message, /not in use any more/);
    });

    await t.test('and only the office prints or stops one', async () => {
      assert.equal((await read('POST', '/rooms/r2/card', {}, member)).status, 403);
      assert.equal((await read('DELETE', '/rooms/r2/card', {}, member)).status, 403);
      assert.equal((await read('GET', '/door-cards', null, member)).status, 403);
    });

    await t.test('the office can see what is in circulation, without the tokens', async () => {
      const { body } = await read('GET', '/door-cards', null, admin);
      assert.ok(body.cards.length >= 1);
      assert.ok(body.cards.every(c => c.name && c.issuedAt), 'the room and when, so a card can be traced');
      assert.equal(/card[0-9a-f]{32}/.test(JSON.stringify(body)), false,
        'AND NO TOKEN IS EVER SHOWN AGAIN, not even to the office that printed it');
    });
  } finally {
    await church.close();
  }
});
