# Testing Spurgeons Hub

Two kinds of check. The machine does the first; only you can do the second.

---

## 1. What the machine checks

```
cd ~/Documents/Spurgeons\ Portal
node test.js
```

That runs everything: the portal's own checks against a fixture shaped exactly
like the API's answer, and then the API's checks against a real scratch
database built and thrown away on this machine. Nothing touches the church's
database.

`start.command` runs it too, and refuses to start if anything fails.

What it covers:

| | |
|---|---|
| The portal loads with no missing names | every screen, every role |
| Whose business a scan is | a leader sees her own and nobody else's |
| Who may book which room | and who may not |
| The check-in window | not the night before, not after it ends |
| The record of who did what | append-only, and the API cannot edit it |
| Signing in | codes, passwords, passes, locking somebody out |
| The grace period | with nobody watching |
| Email | sent, recorded, and the code never written down |
| The clocks changing | the hour that never happens, the hour that happens twice, and 19:00 staying 19:00 |
| Dates the UK way | dd/mm/yyyy where a person reads one, 2026-12-10 where a machine does |

What it does **not** cover: whether a button does the right thing when a person
presses it. That is the next section, and there is no way round it.

---

## 2. What only you can check

**Before you start:** `0003_sign_in.sql` has to have been run — see
`supabase/SETUP.md`. Without it nobody can sign in.

Double-click **`start.command`**. It starts the API on 8787 and the portal on
8777 and opens a browser. Both ports matter: the API refuses pages served from
anywhere else.

While you are testing on this machine, the sign-in code is shown on screen
instead of being emailed. That is `SEATS_SHOW_CODES` in `api/.dev.vars`, it is
never deployed, and the health check shouts if it is ever on in the live one.

### Work down this list

**Signing in**

- [ ] Your address, then the code on screen. You land on a screen, not an error.
- [ ] An address nobody has gets the same wait and the same words. No code.
- [ ] Press refresh. You are still signed in.
- [ ] Sign out. Press back. You are not signed in.

**An empty building**

- [ ] Rooms is empty, and says so rather than looking broken. Add a room.
- [ ] The room appears without a reload.

**Booking**

- [ ] Book it. It is yours at once, because you are the office.
- [ ] Book the same room at the same time again. Refused, in words.
- [ ] Book it with the finish before the start. Refused, in words.

**The two screens, side by side** — the whole point of the exercise

- [ ] Open the portal in a second window. Sign in as somebody else.
- [ ] Book a room in one window. It appears in the other.
- [ ] Cancel it in one. It goes in the other.

**Who sees what**

- [ ] As a leader, look at somebody else's booking. You see the room, the time
      and what it is for — not who booked it, and not whether they turned up.
- [ ] As an admin, you see all of it.

**The record**

- [ ] Approve something, change its time, then cancel it.
- [ ] Open its history. Three entries, each naming who and when, and the change
      saying what moved.

**Asking for a room**

- [ ] As a member, ask for one. You cannot book.
- [ ] As an admin, decline it with no note. Refused — say why.
- [ ] Decline it with a note. The member sees the note.
- [ ] Approve another. It becomes a real booking in the member's name.

**A term**

- [ ] Plan eight weeks. Check it first — every week free.
- [ ] Book a single room in the middle of that run, then plan again. It names
      the week that clashes and books nothing.
- [ ] Say book the rest. It skips that week and says so.

**The door**

- [ ] Check in to a booking running now. It goes to In use.
- [ ] Try to check in to one tomorrow. Refused.
- [ ] Try to check in to somebody else's. Refused.

**What should not work**

- [ ] Sign out, then open `http://localhost:8787/state` directly. It refuses.
- [ ] Sign in as a leader. There is no People screen, for anybody.

---

## 3. When something is wrong

The portal says what the API said, because the API writes its refusals for a
person to read. If a message is unclear, that is worth reporting — the message
is the thing to fix, not just the bug behind it.

For anything the screen cannot explain:

```
cd api && npx wrangler tail
```

That shows what the live Worker is doing, as it does it.
