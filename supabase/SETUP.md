# Setting up the Seats database

Run these in order, in Supabase's **SQL Editor**. Each step says what it does
and how you know it worked.

**Two windows, and they are not interchangeable.** Anything starting `pbcopy`,
`cd`, `npm` or `npx` is a **Terminal** command — the window with the `>` prompt.
Everything else is SQL and goes in the Supabase box. Putting a Terminal command
in the SQL Editor gives you `syntax error at or near "pbcopy"`; it has done no
harm, clear the box and carry on.

`pbcopy` puts a file on your clipboard so you can paste it. It prints nothing
at all when it works — no message is the sign that it worked.

Nothing here can be half-done: every file runs inside one transaction, so if
anything in it fails, none of it happened and you can fix it and run it again.

---

## Which Supabase project — settled, 9 December 2026

**The Hub has its own Supabase project — `Spurgeons Portal`, Ireland
(eu-west-1), created 9 December 2026. Not Kharis Digital.**

Its project reference is deliberately not written here. This repository is
public, and while the reference is not a password it does say exactly where
the church's database is. Supabase shows it on the project's own page.

Ireland rather than London, which is where Kharis Digital sits. It makes no
practical difference — both are inside the EU and UK data rules, and the few
milliseconds are nothing against a church booking a room. Worth knowing rather
than discovering.

Kharis Digital was checked before anything was run, and another Kharis app
already lives in its `public` schema: `branches`, `testimonies`, `app_config`,
`media`, `venues`, `services`, `events` and more.

Two things would have gone wrong there:

1. `branches` collides. The Seats schema creates a table of that name, so it
   would have failed outright.
2. The one that would not have failed. The schema ends with
   `revoke all on all tables in schema public from anon`, meant to lock down
   the Seats tables. It does not know whose tables are whose, so it would have
   taken access away from `testimonies`, `media`, `venues` and the rest as
   well — cleanly, with no error, and that app would have stopped working with
   nothing to show why.

So: a second Supabase project, Seats alone in it. The free plan allows two.

**If you are setting this up again on a new project, run this first and expect
nothing back:**

```sql
select table_name,
       pg_size_pretty(pg_total_relation_size(('public.' || table_name)::regclass)) as size
  from information_schema.tables
 where table_schema = 'public' and table_type = 'BASE TABLE'
 order by pg_total_relation_size(('public.' || table_name)::regclass) desc;
```

Anything comes back, you are in the wrong project. Stop.

---

## 1. The tables

In **Terminal**:

```
pbcopy < ~/Documents/Spurgeons\ Portal/supabase/migrations/0001_seats_schema.sql
```

Then in the **SQL Editor**: clear the box, paste, run. You should see 392 lines
beginning `-- Spurgeons Hub — the database behind the portal.`

It makes 13 tables: rooms, departments, branches, people, bookings, recurring
bookings, requests, guests, the email outbox, the settings, and `booking_events`
— the record of who approved, changed or cancelled what.

**How you know it worked:**

```sql
select count(*) from information_schema.tables where table_schema = 'public';
```

Should say **13**.

---

## Who runs a migration

**Migrations are run as the project owner, in the SQL Editor. Never with the
connection string in `api/.dev.vars`.**

That string signs in as `seats_api_user`, which is deliberately not allowed to
alter a table. Trying it gives:

    ERROR:  must be owner of table people

That is the security working, not a fault. An API login that could rewrite the
schema would be an API login that could quietly remove the rule stopping it
from rewriting the record of who did what.

So: every `.sql` file in `supabase/migrations/` is pasted into the SQL Editor
and run there, in number order.

---

## 2. The API's permissions

In **Terminal**:

```
pbcopy < ~/Documents/Spurgeons\ Portal/supabase/migrations/0002_api_login.sql
```

Then clear the SQL Editor, paste, run.

This makes a role called `seats_api`. It is deliberately small: it can read and
write bookings, but it **cannot delete a booking**, **cannot edit or delete the
record of who did what**, cannot drop a table and cannot turn the security off.
If the Worker is ever broken into, that is the limit of the damage.

**How you know it worked:**

```sql
select count(*) from pg_policies where schemaname = 'public';
```

Should say **13** — one for each table.

---

## 3. The account that signs in

The file above makes the permissions. It does **not** make an account, because
an account needs a password and that file is public on GitHub.

Make one up now — long, random, and not a password you use anywhere else. A
password manager is the right place for it. Then run this with your password in
place of `PUT-YOUR-PASSWORD-HERE`:

```sql
create role seats_api_user login password 'PUT-YOUR-PASSWORD-HERE' valid until 'infinity';
grant seats_api to seats_api_user;
```

`valid until 'infinity'` is there on purpose. An account with an expiry date
that passes does not fail with "your password expired" through the pooler — it
fails with `FATAL: (EAUTHQUERY) unsupported or invalid secret format`, which
tells you nothing and sends you looking in the wrong place. Saying it plainly
now saves that afternoon.

**Do not paste that line back to anybody, me included.** Once it has run, clear
the SQL Editor so it is not sitting on screen.

**How you know it worked:**

```sql
select rolname, rolcanlogin from pg_roles where rolname like 'seats_api%';
```

Two rows: `seats_api` with `f`, and `seats_api_user` with `t`.

---

## 3b. Signing in

In **Terminal**:

```
pbcopy < ~/Documents/Spurgeons\ Portal/supabase/migrations/0003_sign_in.sql
```

Clear the SQL Editor, paste, run.

This adds the two tables sign-in needs — the 6-digit codes and the passes —
and gives admins and owners somewhere to keep a password. It also lets the
email outbox record that a code was sent. The code itself is never written
down: a table of live sign-in codes is a key cupboard, not a record.

**How you know it worked:**

```sql
select count(*) from information_schema.tables where table_schema = 'public';
```

Should say **15**.

---

## 4. The church's starting state

In **Terminal**:

```
pbcopy < ~/Documents/Spurgeons\ Portal/supabase/seed.sql
```

Then clear the SQL Editor, paste, run.

It puts in the 24 departments the church keeps, the five settings from the build
plan, and one person — your Owner account. That is all. No sample bookings, no
invented people, no rooms: the rooms' seat counts were never confirmed, so they
get added on the Rooms screen once somebody has counted them.

It refuses to run twice, so you cannot double everything by accident.

**How you know it worked:**

```sql
select (select count(*) from departments) as departments,
       (select count(*) from people)      as people,
       (select count(*) from settings)    as settings;
```

Should say **24, 1, 5**.

---

## 5. The connection string

In Supabase, press **Connect** at the top of the page, and choose
**Transaction pooler** — the one ending `:6543`.

Take the string it gives you and change two things:

- `postgres.<project>` becomes `seats_api_user.<project>` — so the Worker signs
  in as the limited account, not as the master one.
- `[YOUR-PASSWORD]` becomes the password you made up in step 3.

It ends up looking like this:

```
postgresql://seats_api_user.abcdefgh:your-password@aws-0-eu-west-2.pooler.supabase.com:6543/postgres
```

**Use the pooler, not the direct connection.** A Cloudflare Worker can be
running in dozens of places at once. Each one going straight at Postgres is a
real connection, and the database falls over long before anyone notices. The
pooler shares a handful of connections between all of them.

Put it in two places:

**On your Mac**, in a file at `api/.dev.vars` — git ignores it:

```
SEATS_DATABASE_URL="postgresql://seats_api_user...."
```

**On Cloudflare**, so the live Worker has it:

```
cd ~/Documents/Spurgeons\ Portal/api
npx wrangler secret put SEATS_DATABASE_URL
```

It asks for the value and never writes it to disk.

---

## 6. Check it from end to end

```
cd ~/Documents/Spurgeons\ Portal/api
npm test
npx wrangler dev
```

Then open <http://localhost:8787/health>. It should say:

```json
{ "ok": true, "database": "answering", "tables": 13, "set_up": true }
```

If it says `not answering`, the message underneath says why. The three it is
most likely to be:

| What it says | What it means |
|---|---|
| `password authentication failed` | The password is wrong, or the username is missing the `.project-ref` on the end |
| `Tenant or user not found` | The `.project-ref` part is wrong, or you used the direct host rather than the pooler one |
| `(EAUTHQUERY) unsupported or invalid secret format` | The account has an expiry date on it — see step 3 |

---

## Prayer — added 10 December 2026

The Prayer section is one more migration and, if you want the Prayer screen to
have a week on it to look at, the demonstration data.

In **Terminal**:

```
pbcopy < ~/Documents/Spurgeons\ Portal/supabase/migrations/0020_come_and_pray.sql
```

Paste into the **SQL Editor** and run. It makes one table, `prayer_signups`,
and adds a column to the email outbox so a sign-up's confirmation points at
the sign-up rather than at a booking.

**How you know it worked:** `/health` on the API says `set_up: true` and counts
19 tables. If it still names `prayer_signups` as missing, the file did not run.

Then deploy the API, because the screens ask it for the prayer list. **From the
project root, not from `api/`** — wrangler inside `api/node_modules` hangs on
everything, including `--version`, and a hung deploy looks exactly like a
successful one:

```
cd ~/Documents/Spurgeons\ Portal
CI=true npx wrangler deploy --config api/wrangler.jsonc
```

Check `/health` afterwards. If the prayer addresses answer `You are not signed
in` rather than `There is nothing at that address`, the deploy really landed.

For a week of made-up sign-ups to look at — seven of them, built around today,
including a first-timer and somebody who took their name off again:

```
pbcopy < ~/Documents/Spurgeons\ Portal/supabase/demo-data.sql
```

That file is the whole demonstration building, not only the prayer part, and
the last comment in it is how to take it all away again.

---

## Prayer and the diary — 11 December 2026

**No migration.** Three rules were added and all three are arithmetic over
tables that already exist:

- **A room in use cannot be prayed in.** Checked against `bookings.period`, the
  same generated column that stops two meetings being booked on top of each
  other. A church meeting beats prayer; the person is told which meeting and
  when, so they can pick round it.
- **A room holds what it holds.** `rooms.seats` against everybody whose prayer
  overlaps, answered or not.
- **A time of prayer has a longest.** Four hours, until the office sets its own
  on the Prayer screen. That writes `prayer_max_minutes` into `settings`, which
  takes any key — so there is nothing to run for it either.

The one thing worth knowing: the rules only bind **prayer**. The office can
still book a meeting into a room somebody has been told they may pray in, and
the church's own diary should win. What it cannot do is happen quietly — the
office is handed a line about it as it books, and the Prayer screen carries a
card at the top of it, *The diary has taken these rooms*, until somebody has
dealt with them.

---

## A room has its own rules — 11 December 2026

**One migration, and it needs running**, because this one adds columns:

```
pbcopy < ~/Documents/Spurgeons\ Portal/supabase/migrations/0022_a_room_has_its_own_rules.sql
```

Paste into the **SQL Editor** and run. It adds two columns to `rooms`:

- `bookable_by` — `anyone` or `admins`. The Add a room form had asked *Who may
  book* since the beginning and the API had thrown the answer away, so every
  room was bookable by anybody who could sign in, whatever the box said. Now
  it is kept, and refused on all four ways into a room: booking, asking,
  moving a booking in, and planning a term.
- `used_for` — what the church actually uses the room for, in its own words.
  Shown on the room and on Come and pray.

Every existing room comes out as `anyone`, which is what they all were in
practice. **Nothing is locked by running it.**

**Until it is run** the Hub keeps working: the rooms are read out of the row as
JSON, so a missing column reads as null and every room behaves as `anyone` —
exactly as before. `/health` names the missing columns so it is not silent.

To set a room to the office's own afterwards: **Rooms → Who may book**.

---

## Afterwards

Two things worth doing in the first week:

- **Backups.** The free plan does not give you a restore button you can rely on.
  A nightly `pg_dump` of the church's bookings, kept somewhere else, is an hour's
  work and the difference between a bad morning and a disaster.
- **Keep migrations in order.** Everything that changes the database from here
  on gets a numbered file in `supabase/migrations/`, and `npm test` proves it
  still holds. Never change the database by typing into the SQL Editor — a
  change nobody wrote down is a change nobody can repeat.
