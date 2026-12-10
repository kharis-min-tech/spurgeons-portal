# Signing in with Kharis

One Kharis account. Sign in to iKharis, and Spurgeons Hub knows who you are.

---

## What this actually is

iKharis is already an OpenID Connect provider. It has an authorization
endpoint, a token endpoint, published signing keys and its own consent screen —
all of it live at `staging.kairos.kharis.org`. So the Hub does not build
sign-in again, and there is no second password anywhere.

The Hub became a **client** of the identity the church already has. That was
Phase 2 in iKharis's own `BETTER_AUTH_SETUP.md`, and this is it.

```
  Spurgeons Hub            iKharis                     the person
       │                      │                             │
       │  1. sends them ──────────────────────────────────▶  │
       │     (with a one-time secret kept at home)           │
       │                      │  2. signs in, agrees  ◀───── │
       │  3. ◀── comes back with a code ─────────────────────│
       │  4. swaps the code for tokens, using that secret
       │  5. checks the signature against iKharis's keys
       │  6. asks who they are and what they run
       │  7. issues its own pass
```

The Hub never takes the browser's word for any of it. Every step is checked
against something the Hub itself wrote down first.

---

## What a Kharis role means here

iKharis knows somebody is a `DepartmentLeader` for Music at a branch. The Hub
needs to know whether they can book Room 4. One becomes the other in exactly
one place — `roleFor()` in `api/src/sso.js`:

| In iKharis | In the Hub |
|---|---|
| Administers the church (`kairos_system_role: admin`) | **Admin** — the office |
| Holds any functional grant — leads a department, fellowship or branch | **Group leader** |
| Everybody else | **Member** — asks for a room rather than booking it |
| — | **Owner** is never given out by signing in. An Owner appoints an Owner. |

Two rules the code will not bend on:

**A code, the first time only.** The very first time somebody arrives, the Hub
emails a 6-digit code to the address iKharis gave for them and waits for it.
That is the moment the two accounts are tied together for good, and everything
afterwards hangs off the link — so proving the person actually reads that
mailbox is worth doing once. It is also the moment an address typed wrongly
into iKharis would otherwise quietly become somebody's Hub account. After
that, signing in with Kharis is enough on its own.

**If the church knows you, you can use the Hub.** Somebody signing in with
iKharis for the first time is added and let straight in — no queue, no Owner
having to tick them. The people who book rooms are the people the church
already has on its books.

**And the same goes for the code.** Ruth, 10 December: an address typed into
the sign-in box should work. Until then it only worked if that address was
already in `people`, and because the portal must never say whether an address
exists, everybody else got the code box and no email — which reads exactly
like email being broken. It was not email. It was a missing account: three
addresses had one, and the portal has had no People screen since accounts
moved to the API.

So an address nobody has makes itself an account on the way past, as a
**member**, and the code goes to it. Reading that mailbox is still the only
way anybody gets in, which is the same proof everybody else gives — so this
is not a door left open, it is the same door with nobody standing in front of
it. `people.signed_up_at` says somebody came in this way rather than being
added by the office, `verified_at` is still only set when a code is actually
redeemed, and no more than twenty strangers an hour can do it, so hammering
the box with made-up addresses cannot fill the directory or spend the day's
email allowance. Past that count the portal goes quiet, exactly as it used to.

An Owner's decisions are untouched by it: somebody barred, or somebody
switched off, already has a row, so nothing is created and no code is sent.
`SEATS_SIGN_IN_DOMAINS` in `api/wrangler.jsonc` narrows it to listed domains
if the church ever wants that; empty means anybody, which is the decision as
it stands. `/health` says which, in words.

**An Owner can still bar somebody, and signing in does not undo it.** There is
no screen for it — `PATCH /people/:id` with `{"signsIn": false}`, or SQL — and
barred is a different thing in the database from never having signed in — `people.barred_at`. Without that difference the
next sign-in would simply let them back in. The database refuses to hold
somebody who is barred and signed in at once, so it is not a rule the API has
to remember.

**An Owner is never demoted by a sign-in.** What iKharis said is still recorded
against them, so when an Owner overrules the mapping both are visible and
"why is this person only a member" has an answer.

---

## Setting it up

### 1. Register the Hub in iKharis

In iKharis, signed in as an admin: **Dashboard → Admin → OAuth clients → add**.

| Field | Value |
|---|---|
| Name | `Spurgeons Hub` |
| Description | `Room booking at Spurgeons Road` |
| Client type | **confidential** |
| Redirect URI | `https://kharis-seats-api.itadmin-a94.workers.dev/auth/sso/callback` |
| Scopes | `openid`, `profile`, `email`, `kairos:grants` |
| Trusted | your call — a trusted client skips the consent screen |

**The client secret is shown once and never again.** Copy it before you leave
the page.

For local work, add a second redirect URI: `http://localhost:8787/auth/sso/callback`.

### 2. Tell the Hub

```
cd ~/Documents/Spurgeons\ Portal/api
npx wrangler secret put IKHARIS_CLIENT_ID
npx wrangler secret put IKHARIS_CLIENT_SECRET
```

The issuer and the redirect address are not secret and are already in
`wrangler.jsonc`.

For local work, the same two go in `api/.dev.vars`, along with:

```
IKHARIS_REDIRECT_URI="http://localhost:8787/auth/sso/callback"
SEATS_PORTAL_URL="http://localhost:8777"
```

### 3. Run the migration

```
pbcopy < ~/Documents/Spurgeons\ Portal/supabase/migrations/0004_kharis_login.sql
```

Supabase SQL Editor → paste → Run. It adds the handshake table and the three
`ikharis_*` columns on people.

### 4. Deploy

```
cd ~/Documents/Spurgeons\ Portal/api && npx wrangler deploy
```

### 5. Check

```
curl -s https://kharis-seats-api.itadmin-a94.workers.dev/health
```

Should say `"ikharis": "ready, https://staging.kairos.kharis.org/api/oauth"`.

Then open the portal. **Sign in with Kharis** appears on the sign-in screen —
it stays hidden until the Hub has somewhere to send people, because a button
that goes nowhere is worse than no button.

---

## When production iKharis lands

`kairos.kharis.org` answers 404 today, so this is wired to staging. When
production is live:

1. Register the Hub again, in production iKharis.
2. Change one line in `api/wrangler.jsonc`:
   `"IKHARIS_ISSUER": "https://kairos.kharis.org/api/oauth"`
3. Put the new client id and secret.
4. Deploy.

Nothing else changes. Every endpoint and signing key is read from iKharis
itself rather than written down here, which is the point of that one line
being the only setting.

---

## If it goes wrong

Every refusal is written for a person to read and comes back on the sign-in
screen. The ones you are most likely to meet:

| What it says | What it means |
|---|---|
| "is not set up yet" | the client id or secret has not been put |
| "Your access to room booking has been stopped" | an Owner barred them. `PATCH /people/:id {"signsIn": true}` lifts it |
| "does not match the one that was started" | a stale tab, or somebody pressed back. Start again |
| "expired or was already used" | the same, or they took more than fifteen minutes |
| "could not be shown to come from iKharis" | serious. The token failed its signature check. Do not wave it through |

Every failed attempt is recorded in `sso_handshakes.failed_reason`, so a
sign-in that goes wrong silently is a support call somebody can actually
answer:

```sql
select created_at, failed_reason from public.sso_handshakes
 where failed_reason is not null order by created_at desc limit 20;
```
