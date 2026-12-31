/* The Utility log — what the building costs to run.
 *
 * Ruth, 29 December 2026: "utility log for the church, this is for admin
 * only, admin can only have access to see this."
 *
 * So the first thing these checks do, and the thing they do for every single
 * address the app has, is ask as somebody who is not the office and insist on
 * being turned away. An app that is admin-only because the tile is hidden is
 * not admin-only; it is admin-only when the API says no.
 *
 * After that, the two sums the log exists for: how much was used between two
 * readings, and what the church was charged for it.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import api from '../src/index.js';
import { startSession } from '../src/auth.js';
import { isoDay } from '../src/shape.js';
import { buildChurch, caller, skipWithoutPostgres, dayShift } from './fixture.js';

const DB = 'seats_utils_' + process.pid;

/* A one-pixel JPEG, as a browser would hand one over. */
const PICTURE = 'data:image/jpeg;base64,' + Buffer.from([
  0xff, 0xd8, 0xff, 0xdb, 0x00, 0x43, 0x00, 0xff, 0xd9,
]).toString('base64');

test('the utility log', { skip: skipWithoutPostgres }, async t => {
  const church = await buildChurch(DB);
  const { sql, people } = church;
  const c = caller(DB);
  const read = async (m, p, b, tk) => {
    const r = await c(api, m, p, b, tk);
    return { status: r.status, body: await r.json() };
  };

  const token = {};
  for (const k of ['owner', 'admin', 'leader', 'member']) {
    token[k] = (await startSession(sql, people[k])).token;
  }

  const today = isoDay(new Date());
  let supplier, meter, firstReading, bill;

  try {
    /* The list of utilities starts empty — the church says what it is
       billed for. So the first thing anybody does is add the ones they
       have, and everything below works against those. */
    await t.test('the log starts with no utilities at all', async () => {
      const { body } = await read('GET', '/utilities', null, token.admin);
      assert.deepEqual(body.kinds, [],
        'a list that arrives already full is one somebody has to tidy first');
    });

    await t.test('so the office says what the church is billed for', async () => {
      for (const name of ['Gas', 'Water', 'Electricity']) {
        const { status } = await read('POST', '/utilities/kinds', { name }, token.admin);
        assert.equal(status, 201, name);
      }
      const { body } = await read('GET', '/utilities', null, token.admin);
      assert.deepEqual(body.kinds.map(k => k.slug).sort(), ['electricity', 'gas', 'water']);
    });

    await t.test('and nothing can be written against one it has not named', async () => {
      const { status, body } = await read('POST', '/utilities/suppliers',
        { name: 'Somebody', utility: 'heating-oil' }, token.admin);
      assert.equal(status, 400);
      assert.match(body.message, /Which utility/);
    });

    await t.test('nobody outside the office can reach any of it', async () => {
      const shut = [
        ['GET', '/utilities', null],
        ['POST', '/utilities/suppliers', { name: 'Anybody', utility: 'gas' }],
        ['POST', '/utilities/meters', { name: 'Anybody', utility: 'gas' }],
        ['POST', '/utilities/readings', { meter: 1, value: 10 }],
        ['POST', '/utilities/bills', { utility: 'gas', supplier: 1, from: today, to: today, amount: 10 }],
        ['PATCH', '/utilities/suppliers/1', { name: 'No' }],
        ['PATCH', '/utilities/meters/1', { name: 'No' }],
        ['PATCH', '/utilities/readings/1', { value: 1 }],
        ['PATCH', '/utilities/bills/1', { paid: true }],
      ];
      for (const [method, path, body] of shut) {
        for (const whom of ['leader', 'member']) {
          const { status } = await read(method, path, body, token[whom]);
          assert.equal(status, 403, `${method} ${path} answered a ${whom}`);
        }
        const { status } = await read(method, path, body);
        assert.equal(status, 401, `${method} ${path} answered nobody at all`);
      }
    });

    await t.test('the office writes down who sends the gas bill', async () => {
      const { status, body } = await read('POST', '/utilities/suppliers', {
        name: 'British Gas', utility: 'gas', account: '8842 1190',
        phone: '0333 202 9802', note: 'Business account, Spurgeons Road',
      }, token.admin);
      assert.equal(status, 201);
      assert.equal(body.supplier.name, 'British Gas');
      assert.equal(body.supplier.account, '8842 1190');
      supplier = body.supplier.id;
    });

    await t.test('and where the meter actually is', async () => {
      const { status, body } = await read('POST', '/utilities/meters', {
        name: 'Gas — main', utility: 'gas', unit: 'm³', serial: 'G4 889201',
        where: 'Boiler room, left of the door', supplier,
      }, token.admin);
      assert.equal(status, 201);
      assert.equal(body.meter.where, 'Boiler room, left of the door');
      assert.equal(body.meter.supplierName, 'British Gas');
      meter = body.meter.id;
    });

    await t.test('a meter cannot be put on the wrong supplier', async () => {
      const { body: water } = await read('POST', '/utilities/suppliers',
        { name: 'Thames Water', utility: 'water' }, token.admin);
      const { status, body } = await read('POST', '/utilities/meters',
        { name: 'Gas — kitchen', utility: 'gas', supplier: water.supplier.id }, token.admin);
      assert.equal(status, 400);
      assert.match(body.message, /supplies water, not gas/);
    });

    await t.test('a reading is a number and a day, with a photograph of the dial', async () => {
      const { status, body } = await read('POST', '/utilities/readings', {
        meter, on: dayShift(today, -60), value: '12,000.5', photo: PICTURE,
        note: 'Behind the blue door',
      }, token.admin);
      assert.equal(status, 201);
      assert.equal(body.reading.value, 12000.5, 'a number written with a comma is still a number');
      assert.match(body.reading.photo, /^https:\/\/api\.test\/photos\/[0-9a-f]{32}$/);
      assert.equal(body.reading.by, 'Samuel Boateng', 'who read it is part of the reading');
      firstReading = body.reading.id;
    });

    await t.test('the same meter is not read twice on one day', async () => {
      const { status, body } = await read('POST', '/utilities/readings',
        { meter, on: dayShift(today, -60), value: 12001 }, token.admin);
      assert.equal(status, 400);
      assert.match(body.message, /already has a reading for that day/);
    });

    await t.test('a reading from tomorrow is not a reading', async () => {
      const { status } = await read('POST', '/utilities/readings',
        { meter, on: dayShift(today, 1), value: 12100 }, token.admin);
      assert.equal(status, 400);
    });

    await t.test('the log works out what was used, and how much a day', async () => {
      await read('POST', '/utilities/readings',
        { meter, on: dayShift(today, -30), value: 12300.5 }, token.admin);

      const { body } = await read('GET', '/utilities', null, token.admin);
      const mine = body.readings.filter(r => r.meter === meter).sort((a, b) => a.on < b.on ? -1 : 1);
      assert.equal(mine[0].used, null, 'there is nothing to compare the first one with');
      assert.equal(mine[1].used, 300, '12,300.5 less 12,000.5');
      assert.equal(mine[1].days, 30);
      assert.equal(mine[1].perDay, 10);

      const m = body.meters.find(x => x.id === meter);
      assert.equal(m.last.value, 12300.5, 'the meters screen leads with the newest reading');
      assert.equal(m.lastDaysAgo, 30, 'and says how long ago somebody took it');
    });

    await t.test('a meter that has gone backwards is flagged, never refused', async () => {
      const { status, body } = await read('POST', '/utilities/readings',
        { meter, on: dayShift(today, -1), value: 900 }, token.admin);
      assert.equal(status, 201, 'a new meter starts at nought and the office knows that');
      assert.match(body.odd, /lower than the reading before/);

      const { body: all } = await read('GET', '/utilities', null, token.admin);
      const odd = all.readings.find(r => r.id === body.reading.id);
      assert.match(odd.odd, /lower than the reading before/);
    });

    await t.test('a reading taken out keeps its row, and stops counting', async () => {
      const { body: made } = await read('POST', '/utilities/readings',
        { meter, on: today, value: 99999 }, token.admin);

      const { status, body } = await read('PATCH', '/utilities/readings/' + made.reading.id,
        { remove: true, why: 'Read the wrong meter' }, token.admin);
      assert.equal(status, 200);
      assert.equal(body.reading.status, 'removed');
      assert.equal(body.reading.removedWhy, 'Read the wrong meter');

      const { body: all } = await read('GET', '/utilities', null, token.admin);
      const still = all.readings.find(r => r.id === made.reading.id);
      assert.ok(still, 'it is still there to be seen');
      assert.equal(still.used, null, 'and it moves no sums');
      const m = all.meters.find(x => x.id === meter);
      assert.notEqual(m.last.value, 99999, 'the meters screen is not led by a removed reading');
    });

    await t.test('taking one out needs a reason', async () => {
      const { status, body } = await read('PATCH', '/utilities/readings/' + firstReading,
        { remove: true }, token.admin);
      assert.equal(status, 400);
      assert.match(body.message, /Why/);
    });

    await t.test('a bill is kept in whole pence', async () => {
      const { status, body } = await read('POST', '/utilities/bills', {
        utility: 'gas', supplier, meter, reference: 'INV-20991',
        from: dayShift(today, -60), to: dayShift(today, -30),
        amount: '1,204.37', used: 300, due: dayShift(today, 14),
      }, token.admin);
      assert.equal(status, 201);
      assert.equal(body.bill.pence, 120437, '£1,204.37 and not a penny either way');
      assert.equal(body.bill.paid, null);
      assert.equal(body.bill.supplierName, 'British Gas');
      bill = body.bill.id;
    });

    await t.test('a bill cannot end before it starts', async () => {
      const { status } = await read('POST', '/utilities/bills', {
        utility: 'gas', supplier, from: today, to: dayShift(today, -5), amount: 10,
      }, token.admin);
      assert.equal(status, 400);
    });

    await t.test('and cannot be from a supplier of something else', async () => {
      const { status, body } = await read('POST', '/utilities/bills', {
        utility: 'electricity', supplier, from: today, to: today, amount: 10,
      }, token.admin);
      assert.equal(status, 400);
      assert.match(body.message, /supplies gas, not electricity/);
    });

    await t.test('marking one paid is one word', async () => {
      const { status, body } = await read('PATCH', '/utilities/bills/' + bill,
        { paid: true }, token.admin);
      assert.equal(status, 200);
      assert.equal(body.bill.paid, today);
      assert.equal(body.bill.pence, 120437, 'and changes nothing else');
    });

    await t.test('an Owner has the office’s run of it too', async () => {
      const { status } = await read('GET', '/utilities', null, token.owner);
      assert.equal(status, 200);
    });

    await t.test('the office can add a utility of its own', async () => {
      const { status, body } = await read('POST', '/utilities/kinds',
        { name: 'Alarm monitoring' }, token.admin);
      assert.equal(status, 201);
      assert.equal(body.kind.slug, 'alarm-monitoring');
      assert.equal(body.kind.name, 'Alarm monitoring');

      const { body: all } = await read('GET', '/utilities', null, token.admin);
      assert.ok(all.kinds.some(k => k.slug === 'alarm-monitoring'),
        'and it is on every dropdown from then on');
    });

    await t.test('and then use it like any other', async () => {
      const { status, body } = await read('POST', '/utilities/suppliers',
        { name: 'Banham', utility: 'alarm-monitoring' }, token.admin);
      assert.equal(status, 201);
      assert.equal(body.supplier.utility, 'alarm-monitoring');
    });

    await t.test('adding it twice hands back the one that is there', async () => {
      const { status, body } = await read('POST', '/utilities/kinds',
        { name: 'alarm MONITORING' }, token.admin);
      assert.equal(status, 200);
      assert.equal(body.already, true);
      assert.equal(body.kind.slug, 'alarm-monitoring',
        'a second row would not help somebody who could not see the first');
    });

    await t.test('one added by mistake can be taken off again', async () => {
      await read('POST', '/utilities/kinds', { name: 'Typpo' }, token.admin);
      const { status, body } = await read('DELETE', '/utilities/kinds/typpo', null, token.admin);
      assert.equal(status, 200);
      assert.equal(body.gone, 'typpo');

      const { body: all } = await read('GET', '/utilities', null, token.admin);
      assert.ok(!all.kinds.some(k => k.slug === 'typpo'));
    });

    await t.test('but one the church is using does not go, and is told why', async () => {
      const { status, body } = await read('DELETE', '/utilities/kinds/gas', null, token.admin);
      assert.equal(status, 400);
      assert.match(body.message, /cannot go/);
      assert.match(body.message, /supplier|meter|bill/,
        'it names what is in the way, not a constraint');

      const { body: all } = await read('GET', '/utilities', null, token.admin);
      assert.ok(all.kinds.some(k => k.slug === 'gas'), 'and it is still there');
    });

    await t.test('and nobody outside the office can take one off', async () => {
      for (const whom of ['leader', 'member']) {
        const { status } = await read('DELETE', '/utilities/kinds/water', null, token[whom]);
        assert.equal(status, 403);
      }
    });

    await t.test('a utility with no letters in it is not a utility', async () => {
      const { status } = await read('POST', '/utilities/kinds', { name: '!!!' }, token.admin);
      assert.equal(status, 400);
    });

    await t.test('and nobody outside the office can add one', async () => {
      for (const whom of ['leader', 'member']) {
        const { status } = await read('POST', '/utilities/kinds',
          { name: 'Sneaking in' }, token[whom]);
        assert.equal(status, 403);
      }
    });

    await t.test('a meter typed in wrong can be taken off', async () => {
      const { body: made } = await read('POST', '/utilities/meters',
        { name: 'Typo meter', utility: 'water' }, token.admin);
      const { status, body } = await read('DELETE', '/utilities/meters/' + made.meter.id,
        null, token.admin);
      assert.equal(status, 200);
      assert.equal(body.gone, made.meter.id);
    });

    await t.test('but one that has been read is kept, and is told why', async () => {
      const { status, body } = await read('DELETE', '/utilities/meters/' + meter, null, token.admin);
      assert.equal(status, 400);
      assert.match(body.message, /cannot go/);
      assert.match(body.message, /readings? (and \d+ bills? )?belong to it/);
      assert.match(body.message, /mark it gone instead/,
        'the other way of doing it is named, because it keeps what the meter said');
    });

    await t.test('a supplier nothing points at can go too', async () => {
      const { body: made } = await read('POST', '/utilities/suppliers',
        { name: 'Wrong Energy', utility: 'water' }, token.admin);
      const { status } = await read('DELETE', '/utilities/suppliers/' + made.supplier.id,
        null, token.admin);
      assert.equal(status, 200);
    });

    await t.test('and one with a meter against it does not', async () => {
      const { status, body } = await read('DELETE', '/utilities/suppliers/' + supplier,
        null, token.admin);
      assert.equal(status, 400);
      assert.match(body.message, /cannot go/);
      assert.match(body.message, /mark them ended instead/);
    });

    await t.test('nobody outside the office can take either off', async () => {
      for (const whom of ['leader', 'member']) {
        assert.equal((await read('DELETE', '/utilities/meters/' + meter, null, token[whom])).status, 403);
        assert.equal((await read('DELETE', '/utilities/suppliers/' + supplier, null, token[whom])).status, 403);
      }
    });

    await t.test('one utility at a time, for the screen that asks', async () => {
      const { body } = await read('GET', '/utilities?kind=water', null, token.admin);
      assert.equal(body.meters.length, 0, 'the church has no water meter written down yet');
      assert.equal(body.suppliers.length, 1, 'but it knows who the water company is');
      assert.equal(body.suppliers[0].name, 'Thames Water');
    });

    await t.test('a utility nobody has named is not one', async () => {
      const { status } = await read('GET', '/utilities?kind=unicorns', null, token.admin);
      assert.equal(status, 400);
    });

    await t.test('a utility the church does not have is not an address', async () => {
      const { status } = await read('GET', '/utilities?kind=unicorns', null, token.admin);
      assert.equal(status, 400);
    });
  } finally {
    await church.close();
  }
});
