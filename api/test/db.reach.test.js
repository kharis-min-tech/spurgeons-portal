/* When the database will not answer.
 *
 * Ruth, 28 December 2026: "cant log in anymore", over a screen that said
 * "Something went wrong at our end."
 *
 * Nothing was wrong with the code. Supabase's pooler was refusing roughly
 * one connection in six, and the socket never opened at all. Signing in
 * worked five times out of six, which reads as broken rather than as
 * flaky, because the sixth is the one you remember. And the words on the
 * screen said the portal had made a mistake, which sent everybody looking
 * in the wrong place.
 *
 * The connection is made before any of the work now, and tried again if it
 * will not open. That is what makes trying again safe: nothing has run, so
 * there is nothing to run twice.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withDb, explainRefusal, isReachProblem } from '../src/db.js';

const reach = code => Object.assign(new Error('write ' + code), { code });

test('a database that will not answer', async t => {

  await t.test('a socket that never opened is not the portal going wrong', () => {
    const out = explainRefusal(reach('CONNECT_TIMEOUT'));
    assert.equal(out.status, 503, 'not 500: nothing here is our mistake');
    assert.match(out.message, /could not reach its database/);
    assert.match(out.message, /Try again in a moment/,
      'THE ONE THING THEY CAN DO, AND THE OLD WORDS NEVER SAID IT');
    assert.ok(!/went wrong at our end/.test(out.message));
  });

  await t.test('and the same for the other ways a connection dies', () => {
    for (const code of ['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND',
                        'CONNECTION_CLOSED', 'CONNECTION_ENDED', 'CONNECTION_DESTROYED']) {
      assert.ok(isReachProblem(reach(code)), code + ' should count as not reaching it');
      assert.equal(explainRefusal(reach(code)).status, 503, code);
    }
  });

  await t.test('something that really is our fault still says so', () => {
    assert.ok(!isReachProblem(new Error('something else')));
    assert.equal(explainRefusal(new Error('something else')).status, 500);
    const broken = Object.assign(new Error('nope'), { code: '42P01' });
    assert.equal(explainRefusal(broken).status, 503, 'a missing table is still a setting-up job');
    assert.ok(explainRefusal(broken).setup);
  });

  /* A stand-in for postgres.js: the first go refuses to connect, the second
     opens. Every query runs through the same tagged-template shape. */
  const fakeDb = (failFirst) => {
    let made = 0, ended = 0;
    const opened = [];
    const open = () => {
      const mine = ++made;
      const sql = async () => {
        if (mine <= failFirst) throw reach('CONNECT_TIMEOUT');
        opened.push(mine);
        return [{ '?column?': 1 }];
      };
      sql.end = async () => { ended++; };
      sql.which = mine;
      return sql;
    };
    return { open, count: () => ({ made, ended, opened }) };
  };

  await t.test('a connection that will not open is tried again', async () => {
    const db = fakeDb(1);
    const ran = [];
    const out = await withDb({}, null, async sql => {
      await sql`select something`;
      ran.push(sql.which);
      return 'done';
    }, db.open);

    assert.equal(out, 'done', 'THIS IS THE SIGN-IN THAT USED TO FAIL ONE TIME IN SIX');
    assert.equal(db.count().made, 2, 'a fresh connection for the second go');
    assert.deepEqual(ran, [2], 'and the work ran once, on the one that opened');
  });

  await t.test('the work never runs twice, however many goes it takes', async () => {
    const db = fakeDb(2);
    let times = 0;
    await withDb({}, null, async () => { times++; }, db.open);
    assert.equal(times, 1, 'NOTHING MAY BE WRITTEN TWICE BY A RETRY');
    assert.equal(db.count().made, 3);
  });

  await t.test('it gives up rather than trying for ever', async () => {
    const db = fakeDb(99);
    await assert.rejects(() => withDb({}, null, async () => 'never', db.open),
      e => isReachProblem(e));
    assert.equal(db.count().made, 3, 'three goes, not three hundred');
  });

  await t.test('every connection it opens is closed again', async () => {
    const db = fakeDb(2);
    await withDb({}, null, async () => 'fine', db.open);
    const { made, ended } = db.count();
    assert.equal(ended, made, 'A RETRY THAT LEAKS CONNECTIONS MAKES THE POOLER WORSE');
  });

  await t.test('a failure that is not about reaching it is not retried', async () => {
    let made = 0;
    const open = () => {
      made++;
      const sql = async () => { throw Object.assign(new Error('no'), { code: '42501' }); };
      sql.end = async () => {};
      return sql;
    };
    await assert.rejects(() => withDb({}, null, async () => 'never', open));
    assert.equal(made, 1, 'trying again would only ask the same question again');
  });
});
