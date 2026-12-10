/* The register, as a spreadsheet.
 *
 * The one that matters here is the formula injection check. A cell that
 * begins with =, + or @ is run as a formula by Excel and by Sheets, so a
 * department somebody typed in becomes somebody else's bad afternoon.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import api from '../src/index.js';
import { startSession } from '../src/auth.js';
import { isoDay } from '../src/shape.js';
import { buildChurch, caller, skipWithoutPostgres, dayShift } from './fixture.js';

const DB = 'seats_csv_' + process.pid;

test('exporting the register', { skip: skipWithoutPostgres }, async t => {
  const church = await buildChurch(DB);
  const { sql, rooms, people } = church;
  const c = caller(DB);
  const admin = (await startSession(sql, people.admin)).token;
  const member = (await startSession(sql, people.member)).token;
  const today = isoDay(new Date());

  const get = (q, tk) => c(api, 'GET', '/register.csv?' + q, null, tk);

  try {
    await sql`insert into public.bookings
                (room_id, on_date, starts_at, ends_at, booked_by, status, checked_in_at, department_id)
              values (${rooms.r2}, (current_date - 200), '19:00', '21:00', ${people.leader},
                      'in-use', (current_date - 200 + time '19:02') at time zone 'Europe/London',
                      (select id from public.departments where name = 'Music'))`;
    await sql`insert into public.bookings
                (room_id, on_date, starts_at, ends_at, ends_next_day, booked_by, status)
              values (${rooms.hb}, (current_date - 100), '22:00', '01:00', true,
                      ${people.admin}, 'booked')`;

    await t.test('the register is the office’s', async () => {
      assert.equal((await get('from=' + today, member)).status, 403);
      assert.equal((await get('from=' + today)).status, 401);
    });

    await t.test('it reaches back further than the portal ever holds', async () => {
      const res = await get(`from=${dayShift(today, -365)}&to=${today}`, admin);
      assert.equal(res.status, 200);
      assert.match(res.headers.get('content-type'), /text\/csv/);
      assert.match(res.headers.get('content-disposition'), /attachment; filename=/);

      /* Read as bytes, not as text. Decoding a UTF-8 stream strips a leading
         byte order mark, so res.text() would quietly eat the thing being
         tested — while Excel, which reads bytes, would still see it. */
      const bytes = new Uint8Array(await res.clone().arrayBuffer());
      assert.deepEqual([...bytes.slice(0, 3)], [0xEF, 0xBB, 0xBF],
        'with a byte order mark so Excel reads it as UTF-8 rather than guessing');

      const text = await res.text();
      const lines = text.trim().split('\r\n');
      assert.equal(lines.length, 3, 'a heading and the two bookings');
      assert.match(lines[0], /^Day,Room/);
      assert.ok(text.includes('Room 2'));
      assert.ok(text.includes('Hall B'));

      /* The way the church writes a date, and the way a spreadsheet opened
         here reads one back. */
      for (const line of lines.slice(1)) {
        assert.match(line, /^\d{2}\/\d{2}\/\d{4},/,
          'every day is dd/mm/yyyy, not an ISO date for a machine');
      }
      assert.ok(!/\d{4}-\d{2}-\d{2}/.test(text),
        'and no ISO date is left in beside it');
    });

    await t.test('a meeting past midnight says so rather than looking backwards', async () => {
      const text = await (await get(`from=${dayShift(today, -101)}&to=${dayShift(today, -99)}`, admin)).text();
      const row = text.trim().split('\r\n')[1];
      assert.match(row, /22:00,01:00,yes/, 'the finish, and that it is the next day');
    });

    await t.test('a scan on time reads as Attended, with no minutes late', async () => {
      const text = await (await get(`from=${dayShift(today, -201)}&to=${dayShift(today, -199)}`, admin)).text();
      const row = text.trim().split('\r\n')[1];
      assert.match(row, /Attended/);
      assert.match(row, /19:02/);
    });

    await t.test('a department somebody typed cannot run as a formula', async () => {
      await sql`insert into public.departments (name, source) values ('=cmd|calc', 'written-in')`;
      await sql`insert into public.bookings (room_id, on_date, starts_at, ends_at, booked_by, status, department_id)
                values (${rooms.r4}, (current_date - 5), '10:00', '11:00', ${people.admin}, 'booked',
                        (select id from public.departments where name = '=cmd|calc'))`;

      const text = await (await get(`from=${dayShift(today, -6)}&to=${dayShift(today, -4)}`, admin)).text();
      assert.ok(text.includes("'=cmd|calc") || text.includes('"\'=cmd|calc"'),
        'EXCEL AND SHEETS RUN A CELL THAT STARTS WITH = — it has to be defused');
      assert.ok(!/,=cmd/.test(text), 'and never left bare');
    });

    await t.test('asking for more than the register keeps is refused, kindly', async () => {
      const res = await get(`from=2020-01-01&to=${today}`, admin);
      assert.equal(res.status, 400);
      assert.match((await res.json()).message, /keeps 400 days/);
    });

    await t.test('and asking for nothing in particular is too', async () => {
      assert.equal((await get('', admin)).status, 400);
    });

    await t.test('and how far back it keeps is the church’s to change', async () => {
      await sql`
        insert into public.settings (key, value) values ('register_keep_days', '900'::jsonb)
        on conflict (key) do update set value = excluded.value`;
      const res = await get(`from=2020-01-01&to=${today}`, admin);
      assert.match((await res.json()).message, /keeps 900 days/,
        'the export reads the same setting the nightly tidy does');
      await sql`update public.settings set value = '400'::jsonb where key = 'register_keep_days'`;
    });
  } finally {
    await church.close();
  }
});
