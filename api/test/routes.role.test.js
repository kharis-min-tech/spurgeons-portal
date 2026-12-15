/* Being given the keys, and being told.
 *
 * Ruth, 14 December: "make Luke.Mbanya@kharis.org admin then send a short
 * email to say that email's admin to the email."
 *
 * Being made an admin is the difference between asking for a room and
 * deciding who gets one. Somebody should be told, not find out by noticing
 * new buttons the next time they sign in.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import api from '../src/index.js';
import { startSession } from '../src/auth.js';
import { buildChurch, caller, skipWithoutPostgres } from './fixture.js';

const DB = 'seats_role_' + process.pid;

test('somebody is told what the church has made them', { skip: skipWithoutPostgres }, async t => {
  const church = await buildChurch(DB);
  const { sql, people } = church;
  /* A stand-in for the Cloudflare binding, so the letters really go
     somewhere and the checks can read what was in them. */
  const posted = [];
  const post = {
    SEATS_MAIL_FROM: 'noreply@kharis.org',
    SEATS_MAIL_NAME: 'Spurgeons Hub',
    SEATS_PORTAL_URL: 'https://hub.test',
    EMAIL: { send: async m => { posted.push(m); return { messageId: 'test-' + posted.length }; } },
  };
  const c = caller(DB, post);
  const read = async (m, p, b, tk) => {
    const r = await c(api, m, p, b, tk);
    return { status: r.status, body: await r.json() };
  };

  const owner = (await startSession(sql, people.owner)).token;
  const admin = (await startSession(sql, people.admin)).token;

  const lettersTo = async email => sql`
    select kind, subject, body, suppressed_reason from public.emails
     where lower(to_email) = lower(${email}) order by id desc`;

  try {
    await t.test('the outbox accepts a letter about somebody’s role', async () => {
      const [takes] = await sql`
        select pg_get_constraintdef(oid) like '%role%' as takes_role
          from pg_constraint
         where conrelid = 'public.emails'::regclass and conname = 'emails_kind_check'`;
      assert.equal(takes.takes_role, true,
        'without this the database refuses the letter and nobody is told');
    });

    await t.test('an owner makes somebody an admin, and they are told', async () => {
      const { status, body } = await read('PATCH', `/people/${people.leader}`,
        { role: 'admin' }, owner);
      assert.equal(status, 200);
      assert.equal(body.person.role, 'admin');

      const sent = await lettersTo('joy@kharis.org');
      assert.equal(sent.length, 1, 'one letter, about the role');
      assert.equal(sent[0].kind, 'role');
      assert.match(sent[0].subject, /Admin/);
      assert.match(sent[0].body, /made you an Admin/);
      assert.match(sent[0].body, /answer the room requests/,
        'and says what that actually means');
      assert.match(sent[0].body, /joy@kharis\.org/, 'and which address it is for');
    });

    await t.test('an admin cannot appoint one, so nobody is told', async () => {
      const before = (await lettersTo('esther@kharis.org')).length;
      const { status } = await read('PATCH', `/people/${people.member}`,
        { role: 'admin' }, admin);
      assert.equal(status, 403, 'only an Owner may');
      assert.equal((await lettersTo('esther@kharis.org')).length, before,
        'a refused change sends nothing');
    });

    await t.test('somebody added straight into the office is told as well', async () => {
      const { status, body } = await read('POST', '/people',
        { name: 'Luke Mbanya', email: 'luke.mbanya@kharis.org', role: 'admin', signsIn: true },
        owner);
      assert.equal(status, 201);
      assert.equal(body.person.role, 'admin');
      assert.equal(body.emailed, true, 'the screen can say they have been told');

      const sent = await lettersTo('luke.mbanya@kharis.org');
      assert.equal(sent.length, 1);
      assert.equal(sent[0].kind, 'role');
      assert.equal(sent[0].suppressed_reason, null, 'it really went');
      assert.match(posted.at(-1).to, /luke\.mbanya@kharis\.org/i,
        'and it was addressed to them, not to the office');
    });

    await t.test('the church gets its own copy, when it has said where', async () => {
      await sql`insert into public.settings (key, value)
                values ('role_copy_to', to_jsonb('office@kharis.org'::text))
                on conflict (key) do update set value = excluded.value`;

      const [joy] = await sql`select id from public.people where email = 'joy@kharis.org'`;
      await read('PATCH', `/people/${joy.id}`, { role: 'owner' }, owner);

      const theirs = await lettersTo('joy@kharis.org');
      assert.match(theirs[0].subject, /Owner/, 'they are told');

      const ours = await lettersTo('office@kharis.org');
      assert.equal(ours.length, 1, 'and so is the church');
      assert.match(ours[0].subject, /Joy Mensah is now Owner/);
      assert.match(ours[0].body, /for the church.s record/);
      /* It said 'They can do everything an Admin can, and you are also the
         only one...' — one set of sentences with a regex turning 'you' into
         'they', which caught the first pronoun and left the rest. */
      assert.doesNotMatch(ours[0].body, /\byou\b/i,
        'A LETTER ABOUT SOMEBODY ELSE DOES NOT SAY YOU');
      assert.match(ours[0].body, /They have been emailed/);
      assert.doesNotMatch(ours[0].body, /\u2014/, 'no dashes in a letter the church sends');
    });

    await t.test('and nothing is copied when nobody has been named', async () => {
      await sql`delete from public.settings where key = 'role_copy_to'`;
      const before = (await lettersTo('office@kharis.org')).length;
      await read('PATCH', `/people/${people.member}`, { role: 'leader' }, owner);
      assert.equal((await lettersTo('office@kharis.org')).length, before);
    });

    await t.test('a letter is signed without a dash', async () => {
      const any = await sql`select body from public.emails where kind = 'role' order by id desc limit 1`;
      assert.match(any[0].body, /Spurgeons Hub, Kharis Ministries/);
      assert.doesNotMatch(any[0].body, /\u2014 Spurgeons Hub/);
    });

    await t.test('a change that is not a role change sends nothing', async () => {
      const before = (await lettersTo('luke.mbanya@kharis.org')).length;
      await read('PATCH', `/people/${(await sql`
        select id from public.people where lower(email) = 'luke.mbanya@kharis.org'`)[0].id}`,
        { name: 'Luke A Mbanya' }, owner);
      assert.equal((await lettersTo('luke.mbanya@kharis.org')).length, before,
        'renaming somebody is not news');
    });

    await t.test('and a letter that will not send never undoes the change', async () => {
      // No way to post at all: the change still has to stand.
      const bare = caller(DB);
      const r = await bare(api, 'PATCH', `/people/${people.other}`, { role: 'leader' }, owner);
      assert.equal(r.status, 200);
      const [row] = await sql`select role from public.people where id = ${people.other}`;
      assert.equal(row.role, 'leader', 'THE CHANGE STANDS WHATEVER THE POST DOES');
    });
  } finally {
    await church.close();
  }
});
