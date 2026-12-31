/* Spurgeons Hub — the Utility log.
 *
 * What the building costs to run: the meters, the numbers off them, the
 * suppliers and the bills. Ruth, 29 December 2026: "this is for admin only,
 * admin can only have access to see this."
 *
 * So every route in this file begins with the same line, and there is no
 * route in it that anybody else can reach. A screen is not what keeps this
 * shut — a screen can be read, edited and re-run by anybody who can open it.
 *
 * Two things this file will not do:
 *
 *   It does not store usage. How much gas was burnt between two readings is
 *   the difference between them, worked out when somebody looks. Stored sums
 *   go wrong the first time a reading is corrected, and then the log says one
 *   thing on the meters screen and another on the chart.
 *
 *   It does not refuse a reading for looking wrong. A meter that goes
 *   backwards is usually a typo and occasionally a new meter or one that has
 *   rolled over past its last digit. The office is told it looks odd, and the
 *   office decides. A log that argues with the person holding the torch is a
 *   log that stops being filled in.
 */

import { json, refuse } from './http.js';
import { isAdmin, isoDay } from './shape.js';
import { keep, forget, photoUrl, canStorePhotos } from './photos.js';

/* What the church is billed for.
 *
 * This was a fixed list of eight words in this file until Ruth said "let
 * them create their own utility section by a + symbol". It lives in the
 * database now, because a church is billed for things nobody writing this
 * would think of — alarm monitoring, the lift — and a list somebody else
 * owns is a list that is always missing one.
 *
 * So nothing here knows what the kinds are. It asks. */
const kindsIn = sql => sql`
  select slug, name from public.utility_kinds order by position, name`;

const knownKind = async (sql, slug) => {
  if (!slug) return false;
  const [row] = await sql`select 1 as yes from public.utility_kinds where slug = ${slug}`;
  return !!row;
};

/* 'Alarm monitoring' -> 'alarm-monitoring'. What the office types is what it
   reads as; this is only how the row is pointed at. */
export function slugOf(name) {
  return String(name || '').toLowerCase().trim()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30);
}

const office = (who, what) => isAdmin(who) ? null
  : refuse(`Only the church office can ${what}.`, 403);

const words = (v, max = 200) => String(v ?? '').trim().slice(0, max);
const isDay = v => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) &&
  !Number.isNaN(Date.parse(String(v) + 'T12:00:00Z')) &&
  new Date(String(v) + 'T12:00:00Z').toISOString().slice(0, 10) === String(v);

/* A number off a meter. Commas and spaces are how people write long numbers
   down, and 'E' is not a digit however much JavaScript would like it to be. */
function amountOf(v) {
  if (v === null || v === undefined || v === '') return null;
  const clean = String(v).replace(/[,\s£]/g, '');
  if (!/^\d+(\.\d+)?$/.test(clean)) return null;
  const n = Number(clean);
  return Number.isFinite(n) ? n : null;
}

/* Money, in pence, from whatever the screen sent. £1,204.37 is 120437 and
   never 120436.99999. */
function penceOf(body) {
  if (body.amountPence !== undefined && body.amountPence !== null && body.amountPence !== '') {
    const n = Number(body.amountPence);
    return Number.isInteger(n) && n >= 0 ? n : null;
  }
  const pounds = amountOf(body.amount);
  if (pounds === null) return null;
  return Math.round(pounds * 100);
}

/* How many days between two days, counted the way a calendar counts them. */
const daysBetween = (a, b) =>
  Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 86400000);

const dayText = v => (v == null ? null : String(v).slice(0, 10));

/* ------------------------------------------------------------- the shapes */

const supplierFor = row => ({
  id: row.id,
  name: row.name,
  utility: row.utility,
  account: row.account_number || '',
  phone: row.phone || '',
  email: row.email || '',
  note: row.note || '',
  status: row.status,
});

const meterFor = row => ({
  id: row.id,
  name: row.name,
  utility: row.utility,
  unit: row.unit || '',
  serial: row.serial || '',
  where: row.whereabouts || '',
  supplier: row.supplier_id ?? null,
  supplierName: row.supplier_name || '',
  status: row.status,
});

const readingFor = (row, env) => ({
  id: row.id,
  meter: row.meter_id,
  on: dayText(row.read_on),
  value: Number(row.value),
  note: row.note || '',
  photo: row.photo_key ? photoUrl(env, row.photo_key) : null,
  by: row.read_by_name || '',
  status: row.status,
  removedWhy: row.removed_why || '',
});

const billFor = (row, env) => ({
  id: row.id,
  utility: row.utility,
  supplier: row.supplier_id,
  supplierName: row.supplier_name || '',
  meter: row.meter_id ?? null,
  meterName: row.meter_name || '',
  reference: row.reference || '',
  from: dayText(row.period_from),
  to: dayText(row.period_to),
  pence: Number(row.amount_pence),
  used: row.used == null ? null : Number(row.used),
  due: dayText(row.due_on),
  paid: dayText(row.paid_on),
  note: row.note || '',
  photo: row.photo_key ? photoUrl(env, row.photo_key) : null,
  by: row.added_by_name || '',
  status: row.status,
  removedWhy: row.removed_why || '',
});

/* What was used between one reading and the next, and how much a day that
   comes to. Readings arrive oldest first, per meter.
 *
 * 'odd' is the whole point of keeping a log: a meter that has gone backwards,
 * or a day that is wildly unlike the days before it. It is a flag on a row and
 * never a refusal. */
function workOutUsage(list) {
  const out = [];
  let before = null;
  for (const r of list) {
    let used = null, perDay = null, days = null, odd = '';
    if (before) {
      days = daysBetween(before.on, r.on);
      used = +(r.value - before.value).toFixed(3);
      if (used < 0) odd = 'lower than the reading before it';
      if (days > 0) perDay = +(used / days).toFixed(3);
    }
    const row = { ...r, used, perDay, days, odd };
    out.push(row);
    before = r;
  }
  /* A day that is more than four times the usual one. Worked out only once
     there is enough of a usual to be unlike: three earlier readings. */
  const rates = out.map(r => r.perDay).filter(n => n != null && n > 0);
  if (rates.length >= 3) {
    const sorted = [...rates].sort((a, b) => a - b);
    const middle = sorted[Math.floor(sorted.length / 2)];
    for (const r of out) {
      if (!r.odd && r.perDay != null && middle > 0 && r.perDay > middle * 4) {
        r.odd = 'about ' + Math.round(r.perDay / middle) + ' times the usual day';
      }
    }
  }
  return out;
}

/* ------------------------------------------------------------ reading it */

export async function all(sql, request, who, env) {
  const no = office(who, 'see the utility log'); if (no) return no;

  const url = new URL(request.url);
  const kind = words(url.searchParams.get('kind'), 30);
  if (kind && !(await knownKind(sql, kind))) return refuse('There is no such utility.');

  const suppliers = await sql`
    select * from public.utility_suppliers
     where (${kind === ''} or utility = ${kind || 'other'})
     order by utility, name`;

  const meters = await sql`
    select m.*, s.name as supplier_name
      from public.utility_meters m
      left join public.utility_suppliers s on s.id = m.supplier_id
     where (${kind === ''} or m.utility = ${kind || 'other'})
     order by m.status, m.utility, m.name`;

  /* Every reading the log holds, oldest first, so the usage between them can
     be worked out in one pass. A church has a handful of meters read
     monthly: this is hundreds of rows, not millions. */
  const readingRows = await sql`
    select r.*, p.name as read_by_name
      from public.utility_readings r
      left join public.people p on p.id = r.read_by
     where (${kind === ''} or r.meter_id in (
             select id from public.utility_meters where utility = ${kind || 'other'}))
     order by r.meter_id, r.read_on, r.id`;

  const byMeter = new Map();
  for (const row of readingRows) {
    const shaped = readingFor(row, env);
    if (!byMeter.has(shaped.meter)) byMeter.set(shaped.meter, []);
    byMeter.get(shaped.meter).push(shaped);
  }
  const readings = [];
  for (const [meterId, list] of byMeter) {
    /* Only the readings that still stand take part in the sums. A removed one
       is still handed over, because the office must be able to see what was
       taken out and why, but it does not move the usage. */
    const standing = workOutUsage(list.filter(r => r.status === 'ok'));
    const gone = list.filter(r => r.status !== 'ok')
      .map(r => ({ ...r, used: null, perDay: null, days: null, odd: '' }));
    readings.push(...standing, ...gone);
    byMeter.set(meterId, standing);
  }

  const bills = (await sql`
    select b.*, s.name as supplier_name, m.name as meter_name
      from public.utility_bills b
      left join public.utility_suppliers s on s.id = b.supplier_id
      left join public.utility_meters m on m.id = b.meter_id
     where (${kind === ''} or b.utility = ${kind || 'other'})
     order by b.period_from desc, b.id desc`).map(r => billFor(r, env));

  /* The last reading of each meter, which is what the meters screen leads
     with: a number nobody has taken for four months is the thing to notice. */
  const today = isoDay(new Date());
  const withLast = meters.map(row => {
    const m = meterFor(row);
    const list = byMeter.get(m.id) || [];
    const last = list.length ? list[list.length - 1] : null;
    return {
      ...m,
      readings: list.length,
      last: last ? { id: last.id, on: last.on, value: last.value, perDay: last.perDay } : null,
      lastDaysAgo: last ? daysBetween(last.on, today) : null,
    };
  });

  return json({
    ok: true,
    kinds: (await kindsIn(sql)).map(k => ({ slug: k.slug, name: k.name })),
    canKeepPhotos: canStorePhotos(env),
    suppliers: suppliers.map(supplierFor),
    meters: withLast,
    readings,
    bills,
  });
}

/* --------------------------------------------------------------- a kind */

/* Ruth, 30 December 2026: "let them create their own utility section by a +
   symbol." Adding one is adding a row; it then behaves exactly like the
   eight the Hub started with, including on every dropdown. */
export async function addKind(sql, request, who, body) {
  const no = office(who, 'add a utility'); if (no) return no;

  const name = words(body.name, 40);
  if (!name) return refuse('What is it called?');
  const slug = slugOf(name);
  if (!slug) return refuse('Give it a name with some letters in it.');

  /* Already there, under that name or that slug: hand back the one that
     exists rather than refusing. Somebody adding "Water" twice means they
     could not see the first one, and a second row would not help them. */
  const [already] = await sql`
    select slug, name from public.utility_kinds
     where slug = ${slug} or lower(name) = lower(${name})`;
  if (already) return json({ ok: true, kind: already, already: true });

  const [row] = await sql`
    insert into public.utility_kinds (slug, name, position, added_by)
    values (${slug}, ${name}, 500, ${who.id})
    returning slug, name`;
  return json({ ok: true, kind: row }, 201);
}

/* Taking one back off the list.
 *
 * Ruth, 30 December 2026: "give user the chance to remove this." A list the
 * office fills in itself is one it will put something wrong into.
 *
 * A kind anything is attached to does not go. The database would refuse
 * anyway — nothing pointing at this table cascades — but a refusal that
 * says "3 bills are for electricity" is worth more than one that says a
 * constraint was violated. */
export async function removeKind(sql, request, who, slug) {
  const no = office(who, 'take a utility off the list'); if (no) return no;

  const [kind] = await sql`select slug, name from public.utility_kinds where slug = ${slug}`;
  if (!kind) return refuse('There is no such utility.', 404);

  const [{ suppliers, meters, bills }] = await sql`
    select (select count(*) from public.utility_suppliers where utility = ${slug})::int as suppliers,
           (select count(*) from public.utility_meters    where utility = ${slug})::int as meters,
           (select count(*) from public.utility_bills     where utility = ${slug})::int as bills`;

  const used = [
    suppliers && suppliers + (suppliers === 1 ? ' supplier' : ' suppliers'),
    meters && meters + (meters === 1 ? ' meter' : ' meters'),
    bills && bills + (bills === 1 ? ' bill' : ' bills'),
  ].filter(Boolean);
  if (used.length) {
    return refuse(kind.name + ' cannot go: ' + used.join(', ') +
      (used.length === 1 ? ' is' : ' are') + ' down as ' + kind.name.toLowerCase() + '. ' +
      'Change those first, and then it will.');
  }

  await sql`delete from public.utility_kinds where slug = ${slug}`;
  return json({ ok: true, gone: kind.slug });
}

/* ------------------------------------------------------------- suppliers */

export async function addSupplier(sql, request, who, body) {
  const no = office(who, 'add a supplier'); if (no) return no;

  const name = words(body.name, 120);
  const utility = words(body.utility, 30);
  if (!name) return refuse('What is the supplier called?');
  if (!(await knownKind(sql, utility))) return refuse('Which utility do they supply?');

  const [row] = await sql`
    insert into public.utility_suppliers (name, utility, account_number, phone, email, note)
    values (${name}, ${utility}, ${words(body.account, 60)}, ${words(body.phone, 40)},
            ${words(body.email, 120)}, ${words(body.note, 500)})
    returning *`;
  return json({ ok: true, supplier: supplierFor(row) }, 201);
}

export async function editSupplier(sql, request, who, id, body) {
  const no = office(who, 'change a supplier'); if (no) return no;

  const [was] = await sql`select * from public.utility_suppliers where id = ${id}`;
  if (!was) return refuse('There is no such supplier.', 404);

  const utility = body.utility === undefined ? was.utility : words(body.utility, 30);
  if (!(await knownKind(sql, utility))) return refuse('There is no such utility.');
  const name = body.name === undefined ? was.name : words(body.name, 120);
  if (!name) return refuse('What is the supplier called?');
  const status = body.status === undefined ? was.status : words(body.status, 20);
  if (!['current', 'ended'].includes(status)) return refuse('A supplier is current or ended.');

  const [row] = await sql`
    update public.utility_suppliers set
      name = ${name},
      utility = ${utility},
      account_number = ${body.account === undefined ? was.account_number : words(body.account, 60)},
      phone = ${body.phone === undefined ? was.phone : words(body.phone, 40)},
      email = ${body.email === undefined ? was.email : words(body.email, 120)},
      note = ${body.note === undefined ? was.note : words(body.note, 500)},
      status = ${status}
     where id = ${id}
    returning *`;
  return json({ ok: true, supplier: supplierFor(row) });
}

/* Taking a supplier back off.
 *
 * Only one nothing points at. A supplier that has sent a bill is protected
 * by the schema; one that is named on a meter is not, so it is counted here
 * and refused in words rather than being quietly detached. */
export async function removeSupplier(sql, request, who, id) {
  const no = office(who, 'take a supplier off'); if (no) return no;

  const [row] = await sql`select name from public.utility_suppliers where id = ${id}`;
  if (!row) return refuse('There is no such supplier.', 404);

  const [{ meters, bills }] = await sql`
    select (select count(*) from public.utility_meters where supplier_id = ${id})::int as meters,
           (select count(*) from public.utility_bills  where supplier_id = ${id})::int as bills`;
  const used = [
    meters && meters + (meters === 1 ? ' meter' : ' meters'),
    bills && bills + (bills === 1 ? ' bill' : ' bills'),
  ].filter(Boolean);
  if (used.length) {
    return refuse(row.name + ' cannot go: ' + used.join(' and ') + ' ' +
      (used.length === 1 && !/s$/.test(used[0]) ? 'is' : 'are') + ' down against them. ' +
      'If they are simply no longer the supplier, mark them ended instead.');
  }

  await sql`delete from public.utility_suppliers where id = ${id}`;
  return json({ ok: true, gone: id });
}

/* ---------------------------------------------------------------- meters */

async function readMeter(sql, id) {
  const [row] = await sql`
    select m.*, s.name as supplier_name
      from public.utility_meters m
      left join public.utility_suppliers s on s.id = m.supplier_id
     where m.id = ${id}`;
  return row || null;
}

/* A supplier named on a meter or a bill has to exist, and has to supply that
   utility. A gas bill from the water company is a typo, every time. */
async function supplierCheck(sql, supplierId, utility) {
  if (supplierId == null) return { id: null };
  const id = Number(supplierId);
  if (!Number.isInteger(id)) return { bad: 'There is no such supplier.' };
  const [row] = await sql`select * from public.utility_suppliers where id = ${id}`;
  if (!row) return { bad: 'There is no such supplier.' };
  if (utility && row.utility !== utility) {
    return { bad: `${row.name} supplies ${row.utility}, not ${utility}.` };
  }
  return { id };
}

export async function addMeter(sql, request, who, body) {
  const no = office(who, 'add a meter'); if (no) return no;

  const name = words(body.name, 120);
  const utility = words(body.utility, 30);
  if (!name) return refuse('What is the meter called?');
  if (!(await knownKind(sql, utility))) return refuse('What does the meter count?');

  const supplier = await supplierCheck(sql, body.supplier ?? null, utility);
  if (supplier.bad) return refuse(supplier.bad);

  const [row] = await sql`
    insert into public.utility_meters (name, utility, unit, serial, whereabouts, supplier_id)
    values (${name}, ${utility}, ${words(body.unit, 20)}, ${words(body.serial, 60)},
            ${words(body.where, 200)}, ${supplier.id})
    returning id`;
  return json({ ok: true, meter: meterFor(await readMeter(sql, row.id)) }, 201);
}

export async function editMeter(sql, request, who, id, body) {
  const no = office(who, 'change a meter'); if (no) return no;

  const was = await readMeter(sql, id);
  if (!was) return refuse('There is no such meter.', 404);

  const utility = body.utility === undefined ? was.utility : words(body.utility, 30);
  if (!(await knownKind(sql, utility))) return refuse('There is no such utility.');
  const name = body.name === undefined ? was.name : words(body.name, 120);
  if (!name) return refuse('What is the meter called?');
  const status = body.status === undefined ? was.status : words(body.status, 20);
  if (!['in-use', 'gone'].includes(status)) return refuse('A meter is in use or gone.');

  const supplier = await supplierCheck(sql,
    body.supplier === undefined ? was.supplier_id : body.supplier, utility);
  if (supplier.bad) return refuse(supplier.bad);

  await sql`
    update public.utility_meters set
      name = ${name},
      utility = ${utility},
      unit = ${body.unit === undefined ? was.unit : words(body.unit, 20)},
      serial = ${body.serial === undefined ? was.serial : words(body.serial, 60)},
      whereabouts = ${body.where === undefined ? was.whereabouts : words(body.where, 200)},
      supplier_id = ${supplier.id},
      status = ${status}
     where id = ${id}`;
  return json({ ok: true, meter: meterFor(await readMeter(sql, id)) });
}

/* Taking a meter back off.
 *
 * Ruth, 31 December: "now if i make a mistake i need to find a way to edit
 * or remove it." A meter that has been read belongs to its readings and is
 * marked gone instead; one typed in wrong leaves no trace. */
export async function removeMeter(sql, request, who, id) {
  const no = office(who, 'take a meter off'); if (no) return no;

  const row = await readMeter(sql, id);
  if (!row) return refuse('There is no such meter.', 404);

  const [{ readings, bills }] = await sql`
    select (select count(*) from public.utility_readings where meter_id = ${id})::int as readings,
           (select count(*) from public.utility_bills    where meter_id = ${id})::int as bills`;
  const used = [
    readings && readings + (readings === 1 ? ' reading' : ' readings'),
    bills && bills + (bills === 1 ? ' bill' : ' bills'),
  ].filter(Boolean);
  if (used.length) {
    return refuse(row.name + ' cannot go: ' + used.join(' and ') + ' belong to it. ' +
      'If the meter itself has gone from the building, mark it gone instead \u2014 ' +
      'that keeps what it said.');
  }

  await sql`delete from public.utility_meters where id = ${id}`;
  return json({ ok: true, gone: id });
}

/* -------------------------------------------------------------- readings */

async function readReading(sql, id, env) {
  const [row] = await sql`
    select r.*, p.name as read_by_name
      from public.utility_readings r
      left join public.people p on p.id = r.read_by
     where r.id = ${id}`;
  return row ? readingFor(row, env) : null;
}

/* The photograph, if one was sent. Returns { key, type, bytes } or { bad },
   or nothing at all when the screen sent no picture. */
async function keepPhoto(env, value) {
  if (!value) return {};
  if (!canStorePhotos(env)) {
    return { bad: 'The portal has nowhere to keep photographs yet.' };
  }
  const out = await keep(env, value);
  return out.bad ? { bad: out.bad } : out;
}

export async function addReading(sql, request, who, body, env) {
  const no = office(who, 'write down a reading'); if (no) return no;

  const meterId = Number(body.meter);
  if (!Number.isInteger(meterId)) return refuse('Which meter is this a reading of?');
  const meter = await readMeter(sql, meterId);
  if (!meter) return refuse('There is no such meter.', 404);

  const on = words(body.on, 10) || isoDay(new Date());
  if (!isDay(on)) return refuse('That is not a day.');
  if (on > isoDay(new Date())) return refuse('That day has not happened yet.');

  const value = amountOf(body.value);
  if (value === null) return refuse('What does the meter say? Numbers only.');

  const [already] = await sql`
    select id from public.utility_readings
     where meter_id = ${meterId} and read_on = ${on} and status = 'ok'`;
  if (already) {
    return refuse(`${meter.name} already has a reading for that day. Change that one instead.`);
  }

  const photo = await keepPhoto(env, body.photo);
  if (photo.bad) return refuse(photo.bad);

  const [row] = await sql`
    insert into public.utility_readings
      (meter_id, read_on, value, note, photo_key, photo_type, photo_bytes, read_by)
    values (${meterId}, ${on}, ${value}, ${words(body.note, 500)},
            ${photo.key ?? null}, ${photo.type ?? null}, ${photo.bytes ?? null}, ${who.id})
    returning id`;

  /* Whether it looks odd is worked out against the readings that stand, and
     said back to the screen so the office hears it while it still has the
     torch in its hand. */
  const list = (await sql`
    select read_on, value from public.utility_readings
     where meter_id = ${meterId} and status = 'ok' and read_on <= ${on}
     order by read_on desc, id desc limit 2`);
  let odd = '';
  if (list.length === 2) {
    const used = Number(list[0].value) - Number(list[1].value);
    if (used < 0) odd = 'That is lower than the reading before it. Worth a second look.';
  }

  return json({ ok: true, reading: await readReading(sql, row.id, env), odd }, 201);
}

export async function editReading(sql, request, who, id, body, env) {
  const no = office(who, 'change a reading'); if (no) return no;

  const [was] = await sql`select * from public.utility_readings where id = ${id}`;
  if (!was) return refuse('There is no such reading.', 404);

  /* Taking one out. It keeps the row, who did it and why — the question
     'what did we think the meter said in March' stays answerable. */
  if (body.remove === true) {
    const why = words(body.why, 200);
    if (!why) return refuse('Why is this reading being taken out?');
    await sql`
      update public.utility_readings
         set status = 'removed', removed_by = ${who.id}, removed_at = now(), removed_why = ${why}
       where id = ${id}`;
    return json({ ok: true, reading: await readReading(sql, id, env) });
  }

  const on = body.on === undefined ? dayText(was.read_on) : words(body.on, 10);
  if (!isDay(on)) return refuse('That is not a day.');
  if (on > isoDay(new Date())) return refuse('That day has not happened yet.');

  const value = body.value === undefined ? Number(was.value) : amountOf(body.value);
  if (value === null) return refuse('What does the meter say? Numbers only.');

  if (on !== dayText(was.read_on)) {
    const [clash] = await sql`
      select id from public.utility_readings
       where meter_id = ${was.meter_id} and read_on = ${on} and status = 'ok' and id <> ${id}`;
    if (clash) return refuse('That meter already has a reading for that day.');
  }

  let photo = {};
  if (body.photo) {
    photo = await keepPhoto(env, body.photo);
    if (photo.bad) return refuse(photo.bad);
  }

  await sql`
    update public.utility_readings set
      read_on = ${on},
      value = ${value},
      note = ${body.note === undefined ? was.note : words(body.note, 500)},
      photo_key = ${photo.key ?? was.photo_key},
      photo_type = ${photo.type ?? was.photo_type},
      photo_bytes = ${photo.bytes ?? was.photo_bytes}
     where id = ${id}`;

  // the picture it had before, once the row no longer points at it
  if (photo.key && was.photo_key) await forget(env, was.photo_key);

  return json({ ok: true, reading: await readReading(sql, id, env) });
}

/* ----------------------------------------------------------------- bills */

async function readBill(sql, id, env) {
  const [row] = await sql`
    select b.*, s.name as supplier_name, m.name as meter_name, p.name as added_by_name
      from public.utility_bills b
      left join public.utility_suppliers s on s.id = b.supplier_id
      left join public.utility_meters m on m.id = b.meter_id
      left join public.people p on p.id = b.added_by
     where b.id = ${id}`;
  return row ? billFor(row, env) : null;
}

/* A meter named on a bill has to exist and has to count that utility. */
async function meterCheck(sql, meterId, utility) {
  if (meterId == null || meterId === '') return { id: null };
  const id = Number(meterId);
  if (!Number.isInteger(id)) return { bad: 'There is no such meter.' };
  const row = await readMeter(sql, id);
  if (!row) return { bad: 'There is no such meter.' };
  if (utility && row.utility !== utility) {
    return { bad: `${row.name} is a ${row.utility} meter, not ${utility}.` };
  }
  return { id };
}

export async function addBill(sql, request, who, body, env) {
  const no = office(who, 'add a bill'); if (no) return no;

  const utility = words(body.utility, 30);
  if (!(await knownKind(sql, utility))) return refuse('What is the bill for?');

  const supplier = await supplierCheck(sql, body.supplier ?? null, utility);
  if (supplier.bad) return refuse(supplier.bad);
  if (supplier.id == null) return refuse('Who sent the bill?');

  const meter = await meterCheck(sql, body.meter ?? null, utility);
  if (meter.bad) return refuse(meter.bad);

  const from = words(body.from, 10), to = words(body.to, 10);
  if (!isDay(from) || !isDay(to)) return refuse('What period does the bill cover?');
  if (to < from) return refuse('The bill cannot end before it starts.');

  const pence = penceOf(body);
  if (pence === null) return refuse('How much is the bill? Pounds and pence.');

  const due = body.due ? words(body.due, 10) : null;
  if (due && !isDay(due)) return refuse('That is not a day.');
  const paid = body.paid ? words(body.paid, 10) : null;
  if (paid && !isDay(paid)) return refuse('That is not a day.');

  const used = body.used === undefined || body.used === null || body.used === ''
    ? null : amountOf(body.used);
  if (body.used !== undefined && body.used !== null && body.used !== '' && used === null) {
    return refuse('How much was used? Numbers only, or leave it empty.');
  }

  const photo = await keepPhoto(env, body.photo);
  if (photo.bad) return refuse(photo.bad);

  const [row] = await sql`
    insert into public.utility_bills
      (utility, supplier_id, meter_id, reference, period_from, period_to,
       amount_pence, used, due_on, paid_on, note,
       photo_key, photo_type, photo_bytes, added_by)
    values (${utility}, ${supplier.id}, ${meter.id}, ${words(body.reference, 60)},
            ${from}, ${to}, ${pence}, ${used}, ${due}, ${paid}, ${words(body.note, 500)},
            ${photo.key ?? null}, ${photo.type ?? null}, ${photo.bytes ?? null}, ${who.id})
    returning id`;

  return json({ ok: true, bill: await readBill(sql, row.id, env) }, 201);
}

export async function editBill(sql, request, who, id, body, env) {
  const no = office(who, 'change a bill'); if (no) return no;

  const [was] = await sql`select * from public.utility_bills where id = ${id}`;
  if (!was) return refuse('There is no such bill.', 404);

  if (body.remove === true) {
    const why = words(body.why, 200);
    if (!why) return refuse('Why is this bill being taken out?');
    await sql`
      update public.utility_bills
         set status = 'removed', removed_by = ${who.id}, removed_at = now(), removed_why = ${why}
       where id = ${id}`;
    return json({ ok: true, bill: await readBill(sql, id, env) });
  }

  const utility = body.utility === undefined ? was.utility : words(body.utility, 30);
  if (!(await knownKind(sql, utility))) return refuse('There is no such utility.');

  const supplier = await supplierCheck(sql,
    body.supplier === undefined ? was.supplier_id : body.supplier, utility);
  if (supplier.bad) return refuse(supplier.bad);
  if (supplier.id == null) return refuse('Who sent the bill?');

  const meter = await meterCheck(sql,
    body.meter === undefined ? was.meter_id : body.meter, utility);
  if (meter.bad) return refuse(meter.bad);

  const from = body.from === undefined ? dayText(was.period_from) : words(body.from, 10);
  const to = body.to === undefined ? dayText(was.period_to) : words(body.to, 10);
  if (!isDay(from) || !isDay(to)) return refuse('What period does the bill cover?');
  if (to < from) return refuse('The bill cannot end before it starts.');

  const pence = body.amount === undefined && body.amountPence === undefined
    ? Number(was.amount_pence) : penceOf(body);
  if (pence === null) return refuse('How much is the bill? Pounds and pence.');

  let due = dayText(was.due_on);
  if (body.due !== undefined) {
    due = body.due ? words(body.due, 10) : null;
    if (due && !isDay(due)) return refuse('That is not a day.');
  }
  /* Marking one paid is the commonest change there is, so it is the plainest
     thing to send: paid: true means today. */
  let paid = dayText(was.paid_on);
  if (body.paid !== undefined) {
    if (body.paid === true) paid = isoDay(new Date());
    else if (!body.paid) paid = null;
    else {
      paid = words(body.paid, 10);
      if (!isDay(paid)) return refuse('That is not a day.');
    }
  }

  let used = was.used == null ? null : Number(was.used);
  if (body.used !== undefined) {
    used = body.used === null || body.used === '' ? null : amountOf(body.used);
    if (body.used !== null && body.used !== '' && used === null) {
      return refuse('How much was used? Numbers only, or leave it empty.');
    }
  }

  let photo = {};
  if (body.photo) {
    photo = await keepPhoto(env, body.photo);
    if (photo.bad) return refuse(photo.bad);
  }

  await sql`
    update public.utility_bills set
      utility = ${utility},
      supplier_id = ${supplier.id},
      meter_id = ${meter.id},
      reference = ${body.reference === undefined ? was.reference : words(body.reference, 60)},
      period_from = ${from},
      period_to = ${to},
      amount_pence = ${pence},
      used = ${used},
      due_on = ${due},
      paid_on = ${paid},
      note = ${body.note === undefined ? was.note : words(body.note, 500)},
      photo_key = ${photo.key ?? was.photo_key},
      photo_type = ${photo.type ?? was.photo_type},
      photo_bytes = ${photo.bytes ?? was.photo_bytes}
     where id = ${id}`;

  if (photo.key && was.photo_key) await forget(env, was.photo_key);

  return json({ ok: true, bill: await readBill(sql, id, env) });
}
