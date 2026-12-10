# Spurgeons Hub

The web  for **Spurgeons Hub** — book a church room online, and know whether it was really used.
Runs locally. Nothing is published online.

## How it looks

It matches **kharis-main**, the church's own site — the tokens are taken from its stylesheet rather
than guessed at:

| | |
|---|---|
| Page | white, with `#F4F1F8` and `#EBE6F2` for panels |
| Text | `#1C1C1F`, muted `#4A4A52` |
| Brand | **violet `#630ED4`** — buttons, the active page, rules, links, the focus ring |
| Hairlines | the same violet at 18% and 11% |
| Type | **IBM Plex Sans**, with **IBM Plex Mono** for every figure |
| Buttons | violet pills, as in their header |
| Dark | `#0C0814`, their own darkest surface |

On top of that the portal keeps **three colours of its own**, and they only ever say what a room is
doing: **green** `#0F8A4F` free or in use, the site's **amber** `#D4920A` booked and not yet scanned,
**red** `#CC2936` released or refused. Violet means *you can press this*; the other three mean *this is
what is happening*. Nothing else on screen is allowed colour.

Two exceptions. The **foyer board** stays dark, on the brand's own `#0C0814` — it hangs on a wall and is
read from across a room. And the **dove** is the church's white artwork turned dark with `invert(1)`, so
it reads on a white page exactly as it does in the main site's header, and stays white on the board.

Every value is a token on `:root`, so the whole portal re-skins from about fifteen lines.

## Running it

Double-click **`start.command`**, or in Terminal:

    cd ~/Documents/Spurgeons\ Portal
    ./start.command

It runs the checks, then serves the portal at <http://localhost:8777> and opens it.
Only this machine can reach it.

## No front page, no dashboard

The portal opens on the sign-in page. There is nothing to read first, and no Home or Dashboard screen
behind it either: signing in puts you straight on the screen you came for.

| Role | Opens on |
|---|---|
| Member | **My day** |
| Group leader | **My day** |
| Admin | **Calendar** (the whole building) |

What the admin dashboard used to carry has gone to the screen it belongs on. A room that is running and
still unscanned shows its countdown, **Check in** and **Release** on the **Register**, beside the booking
itself. The grace period is set on **Door codes**, where it always was.

## A calendar is your own

Every role has a calendar: Monday to Sunday, one column a day — today outlined — and on a phone one day
under another. Each entry is the time, the room and what the room is for.

**Whose meetings are on it depends on who you are.**

| | What the calendar holds |
|---|---|
| Member | Their own meetings, and the ones they have been invited to |
| Group leader | The same — their own and their invitations, nobody else's |
| Admin | Every booking in the building |

A booking somebody else made never appears on your calendar, and accepting an invite is what puts a
meeting on it. Your own request still waiting for the office shows in amber, so you can see it is not a
booking yet.

**Every calendar goes back,** not only the office's. An arrow each side steps a week, **Pick a day**
opens the same month grid the register uses, and it reaches 400 days back and as far forward as the
building is booked. A member's dots mark the days *they* had something; an admin's mark the days the
building did. What stays admin-only is **deleting** — that lives on the Register, and no calendar
offers it.

## Sharing it

The sharing block is **folded away** until it is wanted — a page of bookings should be a page of
bookings. **Share** in the page heading opens it, and **Hide** puts it away again.

**Share** hands the link to whatever the device already has — WhatsApp, AirDrop, Messages, Mail, Files.
It is the system share sheet, the same one every other app uses, so there is nothing new to learn. A
browser with no share sheet copies the link instead and says so. Beside it: **Copy the link**, **Email
it**, **See what they see**, and a square anybody can scan.

The link carries whose calendar it is. A member's or a leader's link opens **their** week; an admin's
opens the building's. Whoever opens it needs **no account**, and sees the room, the time and what the
room is for — never who booked it, never whether anybody scanned, and never anything still waiting for
the office. Nothing on that page can book, change or check a room in.

## Signing in

Three demo accounts, one per role. They are listed on the sign-in page — click one and it fills itself in.

| Account | Role | How |
|---|---|---|
| `demo@kharis.org` | Group leader | Email, then a 6-digit code |
| `member@kharis.org` | Member | Email, then a 6-digit code |
| `admin@kharis.org` | Admin | Password `demo`, then a second step |
| `tech@kharis.org` | **Owner** | Password `change-me`, then a second step |

Any 6 digits work, and the code box fills itself. Every other address is refused with the message a real
account would get.

Both second steps — the password and the code — carry **Use a different address**, which goes back to the
start and empties what was typed on the way. Without it, the wrong address meant reloading the page.

Accounts are no longer managed in the portal — **People** and **Reports** are gone from the admin's nav,
and with them the screens behind them. The directory itself stays: it is what the portal reads for
somebody's role, their address and their calendar link. Adding and promoting people belongs to the Seats
API and to Kharis Login, which is where the build plan always had it.

## Nobody books a room but an admin

The screen is called **Request a room** for a member, a group leader and a pastor, because that is what
it does — it sends a request. Only an admin sees **Book a room**, and only an admin's booking holds a
room the moment it is made.

## Every booking waits for the office

Nothing holds a room until an admin says yes — a member's booking, a group leader's, a pastor's. They all
land in the same queue on **Approvals**, with the same note back and the same email either way. A group
leader's **Book a room** screen says so, and its button reads *Check and send to the office*.

An admin **is** the office, so an admin's own booking is made on the spot and their name goes on the
decision. That is the only exception, and it is the only one that would not be a loop.

Approval is no longer something a room carries. It used to be a switch per room — Main Hall and Hall B had
it, the others did not. Now it is the rule for the building, so that switch is gone from the rooms table.
Who may book a room still decides **who may ask** for it.

## What each role can see

| | Member | Group leader | Admin |
|---|:--:|:--:|:--:|
| Which rooms are free, and until when | ✅ | ✅ | ✅ |
| A calendar of **their own** meetings, and a link to share it | ✅ | ✅ | — |
| A calendar of **every** booking in the building | ❌ | ❌ | ✅ |
| **Which group** has a booked room | ❌ | own only | ✅ |
| Ask for a room, and get an answer | ✅ | ✅ | — |
| Book without waiting for an answer | ❌ | ❌ | ✅ |
| **People** and **Reports** | — | — | removed, not needed |
| A room's **whole day**, slot by slot | ❌ | ❌ | ✅ |
| The foyer board | ❌ | ❌ | ✅ |
| Whether a booking was checked in | own only | own only | ✅ |

## Photographs of a room

**Only an admin can put pictures on a room** — from the Rooms table, which shows how many each one has.
Up to six per room, from a phone or a laptop.

Once a room has them, its square on the Rooms list **turns them over** slowly, one picture at a time,
staggered so the whole column does not flip at once, and still for anybody who has asked for less
movement. **Pressing the square opens them full size**, with arrows, a thumbnail strip and the room's
own facts. A room with no pictures keeps its drawn plan and there is nothing to press.

Everybody sees the pictures; only an admin can add or remove them. That is the reading I took of *only
admin* — a photograph of a hall is no more private than its name, and it is most useful to the person
choosing a room. Say the word if you meant admins should be the only ones who can see them.

A phone photograph is three or four megabytes and everything the portal keeps has to fit in one
browser's store, so each picture is redrawn at 1000px and kept as a JPEG — a few tens of kilobytes,
small enough that a dozen of them do not fill the drawer. If the store is full, the upload is handed
back rather than failing silently and losing the lot on the next refresh.

## Departments

The church's own twenty-four are in the portal: Administration, Children's Department, Design, Drama,
Hospitality, Host Team, Tech Team, Guest Relations Team, Production, Music, Follow Up, New Believers,
Evangelism, Sanctuary Keepers, Set-up, Social Media, Sound, Uniform, Ushers, Welfare, Photography,
K-Music, Security, Spoken Word.

**Anybody may ask for any room.** A room is not kept for particular departments, and the Main Hall is
not admins-only. There used to be a rule for both, and it was a second gate in front of the one that
decides: nothing is booked until an admin says yes, so all the first gate did was turn somebody away
before the office had seen the ask. The deciding happens on the Approvals screen.

The list feeds the **what it is for** box, so typing offers the real departments without limiting
anybody to them.

## The rooms list

A booked room reads **"Booked till 12:00"** and nothing else — not the group, not the person. A free one
says when it fills up.

Beside each room is **one button, and it says one thing: Request.** There used to be two — *Book* for
rooms your role runs and *Ask for a room* for the rest — but since nobody books without the office, they
were the same act under two names, and a leader had two screens on their nav that did the same job.

Now there is one request screen per person, and pressing Request on any room opens it with that room
filled in. A room your role does not normally run is not refused: the form says *"Main Hall is normally
admins only, so say in the box what it is for and the office will decide"*, and the office decides. An
admin books from their own screen instead, and may book anything.

## A room is yours for the meeting, and no longer

The moment an admin approves a request, the booking appears in that person's day. **Check in** and
**Invite** then unlock together — five minutes before the start, exactly when check-in opens — and lock
again when the meeting ends.

| | Before | While it runs | Checked in | Never checked in |
|---|:--:|:--:|:--:|:--:|
| **Check in** in the nav | hidden | shown | hidden | hidden |
| **Invite** on the card | `opens 11:05` | button | — | `closed` |

**closed** is only said when the lock cost somebody something: before the window, so they know when to
come back, and after it has gone by unscanned. A room already checked in has nothing closed about it —
the tick says so, and a grey chip beside it is only noise.

**This is the same for everybody** — member, group leader, pastor and admin. Nobody holds a room outside
the hour they booked it for.

And a booking that nobody checked in to is marked **Absent**, which means the room went back to free.
There is nothing left to invite anybody to, so no account gets an Invite button beside that mark. A scan
at the door can still take the room back while the hour lasts, if nobody else has taken it.

## The check-in window

Check-in opens **five minutes before the start**, never earlier, and an email goes out saying so:
*"Please go to the room and scan the code by the door."* It stays open until the booking ends.

- Scan inside the grace period → **Attended**
- Scan after it → **Late**
- Nobody scans → the room is released and the booking reads **Absent**

**A booking cannot be checked in from anywhere else.** There is no typed-code fallback: the code lives on
the card by the door, it is checked against the booking, and on a screen it changes every minute. If a
code will not scan, an admin puts the record right afterwards with **Mark attended**.

### The square by the door

It holds a **link** — `…/#scan-r4-LDP8AS` — not a line of text. That matters: a camera app has nothing
to do with bare text, so pointing a phone at the old square did nothing at all. A link, every camera
offers to open.

| | What it carries | Lasts |
|---|---|---|
| **On a screen** | the room and **this minute's code** | 60 seconds, plus the minute before it |
| **On a printed card** | the room and a token of its own | for years |

A screen's code proves somebody was at that door this minute; a printed card proves they had the card.
Either way the portal still checks that the room is booked now, that check-in is open, and that whoever
scanned is named on the booking — so the code on its own confirms nothing.

**Why it changes.** A code that never changed could be photographed once and used from home for the rest
of the year. Each room's code is worked out from the room **and the minute it is**, so it becomes six
different characters every 60 seconds. A scan is taken if it carries this minute's code or the one
before, which gives up to two minutes — plenty for a slow phone, useless tomorrow. The screen itself
says none of this: pressing a room just puts its code up by itself, for a tablet by the door.

**Scanning with a phone does not work yet, and that is the local-only rule, not a bug.** The portal is
served to one computer, so nothing else on the wi-fi can open that link. What works today is the camera
on the **Check in** page. Letting phones scan means serving the portal to the network instead — a
one-line change to `start.command`, and Ruth's call to make. The portal no longer says so on screen;
it is written here instead.

### What a check-in actually proves

| | |
|---|---|
| Every **room** has a square | one per door, not one per booking — whoever holds the room scans the room's code |
| The code must be current | this minute's or the last, or a printed card's own token |
| The room must be booked now | and check-in open: five minutes before the start, until the end |
| The scanner must be on the booking | the booker, the holder of the meeting, or somebody who accepted the invite — or an admin, recorded as acting on their behalf |

Then it is written down twice: on **their** My day, with the mark and the time they scanned, and on the
**admin's** Register, with their name beside it. Nobody else sees either — that is the house rule. If
nobody scans, the mark is **Absent** and the room goes back to free. Twelve checks in `test.js` hold all
of this in place.

## The notice on My day

One line at the top, and it answers one question: is there anything to go and do?

| | |
|---|---|
| The window is open and nobody has scanned | *Check-in is open for Room 4. Go to the room and scan the code by the door.* |
| Somebody has scanned | nothing |
| Nobody scanned in time, and the room is free again | *Room 4 went back to free. Scan at the door and it is yours again, as long as nobody else has it.* |
| Nobody scanned, and somebody else now has the room | nothing — there is nothing to go and do |

The third row is the one that used to be wrong: a released room kept saying *go and scan the code*, which
stayed on screen until the hour was out and was simply untrue once another group had taken it.

## The marks

A room is marked by a **scan at the door**. Four marks, and no more:

| Mark | Shown as | Means |
|---|---|---|
| **Scheduled** | an empty ring, violet | Booked. Nothing has happened yet. |
| **Processing** | three dots, amber | Asked for, and the office has not answered yet. |
| **Attended** | a tick, green | Somebody scanned the code at the door. |
| **Late** | a clock, amber | Scanned more than a grace period after the start. |
| **Absent** | a cross, red | Nobody scanned, so the room went back to free. |

The symbols are **drawn, not typed**. They used to be characters — ◴ and ◷, the quadrant circles — and
once the portal stopped loading a web font those came out of the system one looking broken: a lopsided
pie on a Scheduled tag. A drawn path renders the same on every machine.

A successful check-in plays a short two-note tick, so whoever scans knows it worked without squinting at
a phone. The speaker button in the top bar turns it off. (A browser will not make a sound until somebody
has touched the page, and says nothing when it refuses — so the portal opens the audio on the first
touch of any kind, and a scan waits for the sound card to be running before it plays, rather than firing
notes into a suspended one where they are silently dropped.)

## What to try

- **Room 4** is booked and nobody has scanned. Watch the countdown, scan it, or release it as the Owner.
- **Scan at the room** uses your real camera. Open **Door codes** on a second window, point the camera at a QR, and the room flips to *in use*. There is no typed code — scanning at the door is the only way in.
- **Book a room → Room 2, 19:00–21:00** — the Choir already has it, so the booking is refused and names them.
- **Room**, **what it is for** and **holder of the meeting** are typed, not fixed menus — try `hall b` or `room2`, and write any purpose or name you like. A room has to be a real one; a purpose and a name do not.
- **Main Hall** is admins only, so a group leader is refused on access control.
- **Book a room** as the group leader — whatever you pick, it goes to **Approvals** and shows as *Processing*. Sign in as the admin, write a note, approve it, and watch it appear on the calendar for the right day.
- **Share this calendar** → **See what they see** opens the read-only week. No nav, no names, nothing waiting for the office.
- **Print all room codes** produces a card per door, QR and all.
- **Share** on the calendar opens the device's own share sheet — WhatsApp, AirDrop, Messages, Files. Sign in as the member and as the admin and compare the two links: one opens a week, the other opens the building.
- **Hall B** on the leader's day is **Absent** — nobody scanned, so the room went back to free and there is no Invite button on it.
- **Foyer screen** (admin) — the board for the entrance, and the one dark screen in the portal. It says **Booked till 11:30** or **Free until 11:10** and nothing else: no group, no name, and only two colours of dot, so it cannot tell a foyer full of people that somebody failed to turn up.
- **Register** (admin) — the whole day with its marks, and the two exceptions waiting to be ruled on.
- **Scheduled plan** — book a group every Wednesday for a term. It checks every week, and if even one is already taken the whole plan is refused: half a plan is worse than none, because the group turns up on a week that was quietly dropped.
- **Export** on the Register writes a CSV of exactly what the filter bar is showing — search for one group and you export that group.

## Files

    index.html            sign-in, app shell, foyer board, shared calendar page
    assets/app.css        all styling and the colour tokens
    assets/data.js        rooms, bookings, people, the sample Wednesday
    assets/views.js       one function per screen
    assets/app.js         routing, actions, QR, camera scanner
    assets/vendor/        qrcodejs and jsQR, kept locally so it works offline
    test.js               the checks; start.command refuses to serve if any fail

## Dates, times, and the clocks changing

**One clock: the church's.** GMT in the winter, BST in the summer, and nothing else — Ruth's decision,
10 December. Every date and every time on every screen, in every email and in the register means the time
on the wall at Spurgeons Centre. Not the time on the device looking at it, which might be set to anywhere
at all. `api/src/clock.js` is the only place that knows this, and `/health` says which of the two the
church is on today.

**Dates are written 10/12/2026.** That is what the office reads and what a spreadsheet opened in this
country reads back without being asked twice. The exception is deliberate: everything the API stores,
sends as JSON, or takes in a query string stays `2026-12-10`, because that can only be read one way and
it sorts properly. dd/mm/yyyy is for the places a person looks — the register export, a share link's
label. Emails write it out in full, with the year: *Thursday 10 December 2026*. An email in late December
about "Sunday 4 January" has had people turn up a year early.

**A booking is a date and two wall-clock times, never an instant.** This is why a term booked every
Sunday at 19:00 runs straight through the Sunday the clocks change and needs nothing done to it: 19:00 is
19:00 in March and 19:00 in July. In real time those two Sundays are 167 hours apart, not 168, and the
church still turns up at seven. The grace period compares wall clock with wall clock for the same reason.

**The hour that never happens.** On the last Sunday in March the clocks go forward at 01:00, and there is
no 01:30 that night. Asking for a room then is refused, with the reason in words and what to ask for
instead — because a room held for a time that never arrives would be warned about and then released as
absent, for a meeting nobody could possibly have attended. It is refused for a single booking, for a
request, for moving an existing booking into it, and for a term of weeks where any one week lands on it.

**The hour that happens twice.** On the last Sunday in October, 01:30 comes round twice, an hour apart.
Nothing is refused — it does happen — but the room is held for the first one, and the booking's record
says so: *the clocks go back … the room is held for the first one, at 01:30 BST*. Nobody has to guess.

The days are worked out from the clock itself rather than from a list someone has to maintain, so this
keeps working in 2027 and after, and `api/test/clock.test.js` checks it against the real transition days.

## The register, a day at a time

The register opens on **today** — on Thursday it is Thursday's bookings, with no setting to change.
Above it sits the day being looked at, an arrow each side, and **Pick a day**, which opens the portal's
own month grid: seven columns, violet on the day you are on, and a dot under every day something was
booked. The browser's date box is never used.

It reaches **400 days back** and forward as far as the building is booked, so yesterday, this day last
month and this day last year are all one or two presses away. A past day is read-only — no *Check in*,
no *Release*, no *Mark attended*, because none of those mean anything after the fact. **Export** follows
whatever day is on screen, and names the file after it.

The year behind the portal is worked out from the date rather than stored, so it is the same every time
the portal starts, costs nothing to keep, and reads like a real year: Sundays busy, Mondays quiet, most
rooms used, a few late, some nobody came to.

## It keeps what you do

Everything above is the sample building as delivered. The moment you book, approve, change or delete
something, that is **your** copy of it — and pressing refresh does not throw it away. The lists that can
change are written to this browser after every change and read back when the portal opens, including
**who was signed in**, so a refresh does not sign you out either.

It is the browser's own `localStorage`, so nothing leaves the machine, and nothing is shared with anyone
else who opens the portal on a different computer. A countdown is the one thing not restored — it is
wall-clock, so it is worked out again from the booking.

**Start the sample day again** is on the Door codes screen, under the grace period. It puts the whole
building back the way it was delivered. That is the only way to lose what you have done, and it asks
first.

When the Hub API exists this all moves there and the browser store goes; until then it is what makes
the prototype behave like a real thing rather than a slideshow.

## The type

**The machine's own face.** San Francisco on a Mac, Segoe UI on Windows, Roboto on Android — with the
system monospace for figures. It is what LinkedIn, GitHub, Stripe and Shopify's admin all set their
interfaces in, and the reason you cannot tell is that there is nothing to tell: no typeface was chosen.
The portal now downloads **no fonts at all**, which also means it looks the same in a church hall with
the wi-fi off.

Two faces before this one were the problem and neither fixed it, because the problem was never the
family — it was everything around it:

- **Nothing is set in capitals.** `WEDNESDAY 11 MARCH` is now *Wednesday 11 March*; `THE BUILDING` is
  *The building*. Wide-tracked small caps on every label, pill, table head and group name was most of
  what read as machine-made.
- **No letter-spacing anywhere**, except on a door code, where the characters are deliberately grouped.
- **The violet rule under every page title is gone**, and so is the eyebrow banner above it — it is just
  a grey date line now.
- **Weights came down**: headings 600 at 21px, buttons and labels 500, body 400. Hierarchy is carried by
  size and grey, the way it is on a real dashboard, rather than by making everything bold.

## The nav

A short list read once a session, so it is given room rather than squeezed: a rule above each group, the
group named in plain grey, rows with space around them, and the page you are on simply in violet — no
pill, no bar. **Sign out** is pinned to the foot of the rail however short the list is, on the desktop
rail and in the phone drawer alike.

Pages say what they are and get on with it. The rules the portal keeps are in this file, not narrated
across the top of every screen.

## Opening a booking, and deleting one

**Every row in the register opens** — press it and it unfolds underneath: the room and its size, what it
is for, the day, the times and how long, who booked it and in what role, the holder, anybody else named
on it, the mark, the time they scanned and how late, who approved it, whether it repeats or belongs to a
plan, and the words the person wrote when they asked. A *Scheduled* booking opens like any other; it
simply says *not yet* where the check-in time would be.

**Deleting** is the one thing the portal cannot undo, so it always asks, and it always lists what is
about to go. Two ways in: *Delete this booking* inside an open row, or the checkbox on the left of each
row plus the select-all at the top of the list — pick several, then **Delete 3 bookings**. Only an admin
can; a member is refused.

A deleted booking stays deleted. Days gone by are worked out from the date rather than stored, so a
deletion is remembered separately — otherwise the entry would quietly reappear the next time that day
was opened.

**Removing a room** is on the Rooms table. It counts what is booked into it first and says so plainly —
*4 booked today, 2 later this week, 1 still waiting for an answer* — because all of that goes with the
room, and the people who booked it are not told automatically. The last room cannot be removed.

## Long lists

The portal is compact throughout, because a real building produces hundreds of bookings a week.

The **Register** is one block per person who booked something — nobody else appears — each with their
own attended / late / absent tally. It carries a filter bar (search by room, group or person; narrow by
mark or room) and shows 40 rows at a time with **Show more**. The outbox pages the same way. Tested at 400 bookings: the page renders in about a
millisecond and only a page of rows ever reaches the DOM.

## A member asks, the office answers

A member cannot book a room, and since every booking needs an answer, neither can anybody else without
one. A member **asks for one**: room, day, time, a short name, who is running it, and a box to explain it
in their own words — that last part is the point, and only the office sees it. A group leader's booking
arrives in the same queue, with a line saying it came from the booking screen.

The request shows as **Processing** until somebody answers — under *Your requests today* on the request
screen if it is for today, and in amber on their calendar whichever day it is for. An admin opens Approvals,
reads what they wrote, writes **a note back** and picks one of three answers:

| Answer | What the member gets |
|---|---|
| **Approved** | The booking appears in their bookings, with the note |
| **Waiting list** | Nothing booked yet, and the note says why — it joins the queue on Approvals |
| **Declined** | The note says why, and who to speak to |

**An answered request clears itself after a fortnight.** The booking it made is the record; the request
is only the conversation that led to it, and nobody needs a year of those on their screen. Anything
still *Processing*, or on the waiting list, is live and stays until somebody answers it.

The **waiting list** has its own section on Approvals, under the requests waiting for an answer: who is
in line, in order, with the note already sent to them. If the room frees up, **Give them the room** books
it; **Take them off** ends it. Nothing is booked while they wait.

Whatever the admin types in the note goes to them in the email **word for word** — it is the place to
say *"speak to Samuel about the key"*. Approving one of two overlapping asks refuses the other
automatically, for the same reason a clash is refused.

## Holder of the meeting

A booking names whoever is actually running it. The box is **typed, and offers nothing to begin with** —
the church directory is not handed out in a dropdown. Once you have written the same name **more than
three times**, the portal starts offering it back to you, and only to you.

A name that matches a Kharis account can **scan at the door** in the booker's place, so a sick leader does
not cost the group its room. A name with no account is simply written on the booking, and the portal says
so when you book: they cannot scan unless you send them the invite link.

## My day

The same screen whatever your role: the day's bookings, in order, each with its mark or its check-in
button. A member's used to carry a list of what they had asked for and a leader's did not, which is the
only thing that made the two screens different. That list belongs on the request screen, and that is
where it is.

## Invites

Every booking has a link that names somebody onto it. **Share** hands it to the device's own share sheet
— WhatsApp, Messages, AirDrop, Mail — the same one the calendar uses, so an invite goes where people
actually talk. What it sends is a sentence somebody can read in a chat: *"Demo Leader has invited you to
Room 4 (Prayer) on Wednesday 11 March, 11:00–12:00. Open the link to accept and to check in at the
door."* **Copy the link** and **Email** are still there for a browser with no share sheet, and the square
can be scanned by somebody standing next to you.

Accepting is what adds a person to the booking. Until they do, the link shows them the booking and
nothing else — it never lets a stranger check a room in.

## Email

Email is not a page. An address is captured when an account is made, and every email the portal would
send is written out in full and filed against the person it went to — the booking, the reminder, the
check-in, the warning, the release, the request and its answer.

There is no mail server behind a local page, so nothing is actually sent: the text is built exactly as it
would go out, which is what the Hub API will send at stage 2. The admin's note on a request travels
into that email **word for word**.

## Still to build

This is the front end only. Every rule in it has to be written again in the Hub API
before go-live — that is the whole point of *all logic lives in the API*. See the knowledge
base at `~/Documents/Kharis Knowledge Base` for the build order.
