/* Spurgeons Hub — data layer.
   One sample Wednesday (11 March) so every role is looking at the same bookings. */

const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];

const S = {
  /* These four come from the church's own settings when the portal loads.
     The numbers here are only what to draw with before the first answer
     arrives, which is a fraction of a second. */
  graceMin: 15,            // the grace period the church sets — admin can change it
  openEarlyMin: 5,         // check-in opens this many minutes before the start
  remindMin: 60,           // how long before the start the reminder email goes out
  requestKeepDays: 14,     // how long an answered request is kept
  registerKeepDays: 400,   // how far back the register goes
  prayMaxMin: 24 * 60,     // the longest one time of prayer may be — no limit until the office sets one
  now: 0,                  // minutes since midnight, where the church is
  /* Which forms somebody has set a time on themselves. A form the Hub
     filled in may be moved to the live hour; one a person has typed into
     is theirs and is left alone. */
  timesSet: {},
  todayNum: 0,             // the day of the month, for anything counted in days
  regDay: null,            // which day the register is showing (null = today)
  pickMonth: null,         // which month the date picker is open on
  dayLabel: '',            // today, written out
  user: null,              // the signed-in account
  uid: 100,
  loading: false,          // waiting on the API
  problem: null,           // what the API last said went wrong
  // what the two booking forms start out holding
  form: { room:'', day:'', from:'19:00', to:'21:00', dept:'', holder:'', repeat:false, weeks:4 },
  ask:  { room:'', typedRoom:'', day:'', from:'10:00', to:'12:00',
          dept:'', holder:'', detail:'' },
  plan: { room:'', weekday:'Wednesday', from:'18:00', to:'20:00', dept:'', weeks:6,
          startDay:null, preview:null },
  // the long lists are filtered and paged, because a real building has hundreds
  reg: { q:'', mark:'', room:'', limit:40 },
  // coming in to pray: the form, which week the office is looking at, and
  // which sign-up is open
  pray: { day:'', from:'06:00', to:'07:00', room:'' },
  praySpaces: '',          // how many spaces the last booking left, in words
  saidAboutApi: false,     // the note about which API is answering, said once
  arriving: null,          // the scan waiting on 'who is at the door?'
  prayPick: false,         // the month grid on the Come and pray form
  prayDay: null,           // which week the prayer list is showing (null = this one)
  prayOpen: null,          // the sign-up whose details are open
  prayShow: 'coming',      // 'coming', 'cancelled' or 'all'
  prayQ: '',
  prayLimit: 40,
  calDay: null,            // which week the calendar is showing (null = this one)
  regOpen: null,           // the booking whose details are open
  bookPick: false,         // is the little calendar on the booking form open
  bookMonth: '',           // which month it is showing
  doorScreen: null,        // which room's door screen is up, if any
  kharisOpen: null,        // is the iKharis sign-in page answering today
  kharisWhy: '',           // and if not, what to tell somebody who presses it
  regSel: {},              // the bookings an admin has picked
  mailLimit: 15,
  logKind: 'all',          // which part of the record the logs screen is showing
  logRoom: '',             // one room, or every room

  /* The Utility log, the Hub's second app. */
  utilKind: '',            // one utility, or all of them
  utilOpen: null,          // the meter whose readings are open
  utilAdd: '',             // which 'add' form is open: meter, supplier, bill, or a reading
  utilEdit: null,          // the supplier or meter being changed
  utilPhoto: null,         // the picture waiting to go with what is being added
  utilBillShow: 'all',     // all bills, or only the ones nobody has paid
  utilKindFor: ''          // which utility box the + was pressed beside
};
const PAGE = 40;
/* Times here are minutes since midnight. */
const HOUR = 60, DAY_END = 24 * HOUR;
const LANE_OPENS = 8 * HOUR, LANE_CLOSES = 22 * HOUR;  // what a day line shows when nothing is outside it
const ROUND_TO = 15;           // a gap that starts now is offered from the next quarter
const SHORTEST_GAP = 30;       // nobody asks for a room for less
const USUAL_LENGTH = HOUR;     // how long an ask is until somebody says

/* When a meeting actually finishes, counted from midnight on the day it
   started. 23:00 to 01:00 is 1380 to 1500, not 1380 to 60. Every sum about
   how long a room is held has to use this rather than the raw finish, or a
   watchnight service looks like a booking that ended before it began. */
const endOf = b => (b ? b.to + (b.endsNextDay ? DAY_END : 0) : 0);

/* Filter a list of bookings the way the register bar asks for. */
function filterBookings(list, f){
  const q = (f.q || '').trim().toLowerCase();
  return list.filter(b => {
    if (f.room && b.room !== f.room) return false;
    if (f.mark && markFor(b) !== f.mark) return false;
    if (!q) return true;
    return ((roomById(b.room) || {}).name + ' ' + b.dept + ' ' + bookerName(b) + ' ' + hhmm(b.from) + ' ' +
            '').toLowerCase().indexOf(q) >= 0;
  });
}

/* ---- who is signed in ----------------------------------------------------
   There is no list of accounts here any more, and there are no demo accounts
   with passwords in a public file. Who may sign in, and how, is the church's
   own People screen, kept in the database and answered by the Hub API.    */
/* Four roles, since 26 December.
 *
 *   Viewer  the onsite team. Sees the calendar and the rooms, books nothing.
 *   User    makes and cancels their own bookings, and waits for the office
 *           like everybody else.
 *   Admin   the office: answers asks, books without waiting, runs the rooms.
 *   Owner   an admin who can also appoint admins.
 *
 * Member and group leader were the same thing under two names, and both are
 * now User. A row still carrying one of the old words reads as User rather
 * than as a role the church does not have. */
const ROLE_LABEL = {
  viewer:'Viewer', user:'User', admin:'Admin', owner:'Owner',
  member:'User', leader:'User',
};
const isAdmin = () => S.user && (S.user.role === 'admin' || S.user.role === 'owner');
/* The onsite team reads the building and books nothing. Ruth, 26 December. */
const isViewer = () => !!S.user && S.user.role === 'viewer';
const canBook = () => !!S.user && !isViewer();

/* ---- the departments of the church ---------------------------------------
   The real list, as the church keeps it. An admin ticks whichever of these run
   a room; anything the list does not cover can be written in and is kept with
   the rest from then on.                                                     */
let DEPARTMENTS = [];                       // the church's own list, from the API
let BRANCHES = [];                          // groups who travel in to meet, from the API
let EXTRA_DEPTS = [];                       // ones somebody wrote in
/* Every department the portal knows: the church's list, anything written in,
   and anything a room already carries — so opening the picker can never lose
   a name that was set before the list existed.                            */
function allDepartments(){
  const out = DEPARTMENTS.concat(EXTRA_DEPTS);
  ROOMS.forEach(r => {
    if (Array.isArray(r.may)) r.may.forEach(d => {
      if (!out.some(x => x.toLowerCase() === String(d).toLowerCase())) out.push(d);
    });
  });
  return out.sort((a, b) => a.localeCompare(b));
}
function noteDepartment(name){
  const n = String(name || '').trim();
  if (!n) return null;
  const known = allDepartments().find(d => d.toLowerCase() === n.toLowerCase());
  if (known) return known;
  EXTRA_DEPTS.push(n);
  return n;
}

/* ---- rooms --------------------------------------------------------------- */
let ROOMS = [];                             // the building, from the API

/* House rule: nothing is booked until the office says yes — a member's room,
   a group leader's, a pastor's. An admin is the office, so an admin's own
   booking is approved as it is made, and their name is on the decision.     */
const needsApproval = () => !isAdmin();
const roomById = id => ROOMS.find(r => r.id === id);

/* A room's name, for showing.
 *
 * A booking outlives its room. The office switches one off, or it is removed,
 * and the bookings in it stay — the church still has to be able to answer
 * what happened in that room a year later. The rooms the API sends are only
 * the active ones, so roomById finds nothing for the others.
 *
 * Until 11 December every screen that drew such a booking read `.name` off
 * nothing, threw, and stopped rendering half way — which looked like the
 * Calendar and the Register refusing to open at all. Ruth: "i cant access
 * register and calendar idk why."
 *
 * So nothing reads `.name` off a room it has not checked. Anything showing a
 * room's name comes through here, and a room that has gone shows what it was
 * called, which is better than a blank and far better than a dead screen. */
/* An id is a number here, whatever the wire said.
 *
 * The database's ids are bigint, and a bigint arrives from the driver as a
 * string. The API turns them back into numbers now, but a Hub page can be
 * open against a Worker that has not been deployed yet, and every screen
 * compares ids with ===. "77" never equals 77, nothing throws, and a row
 * simply never opens — which is what Ruth was looking at for an afternoon.
 * One line here means it can never matter again.
 */
function numberId(row){
  if (!row || row.id == null) return row;
  const n = Number(row.id);
  return Number.isFinite(n) ? Object.assign({}, row, { id: n }) : row;
}

/* Rooms that have been retired, by name. Not rooms — names, so a booking
   that outlived its room can still say what the room was called. Ruth,
   21 December, looking at a prayer meeting in a retired room: it said "r5",
   which is the room's short name for door codes and links, and no sort of
   answer to somebody reading their calendar. */
let RETIRED_ROOMS = [];
/* Rooms the office has closed, in full, so the Rooms screen can list one and
   switch it back on. The office only, and deliberately not in ROOMS: every
   screen that offers a room to book reads that list. */
let CLOSED_ROOMS = [];
const allRoomsForOffice = () =>
  ROOMS.map(r => ({ ...r, open: true }))
    .concat(CLOSED_ROOMS.map(r => ({ ...r, open: false })))
    .sort((a, b) => a.name.localeCompare(b.name));
const retiredRoomById = id => RETIRED_ROOMS.find(r => r.id === id);

function roomName(id){
  const r = roomById(id);
  if (r) return r.name;
  const gone = retiredRoomById(id);
  if (gone) return gone.name;
  return id ? String(id) : 'No room';
}

/* A booking outlives its room. Retiring one keeps everything booked into it,
   and the API still sends those bookings, but roomById answers only for rooms
   still in the building. So anything that draws a booking asks for this and
   gets a stand-in it can read a name off instead of throwing on one.
   Ruth, 21 December, having retired every room in the portal. */
function roomOf(id){
  /* A closed room is a whole room still, so the office finds it here and the
     switch on the Rooms screen knows which way it is set. */
  return roomById(id) || CLOSED_ROOMS.find(r => r.id === id) ||
    { id, name: roomName(id), seats: 0, bookableBy: 'anyone', gone: true };
}
/* Whether a booking is in a room the building no longer has. */
const roomIsGone = id => !roomById(id) && !!id;

/* ---- bookings ------------------------------------------------------------
   status: pending | booked | in-use | released | cancelled
   BOOKINGS is today's; LATER is every other day the portal has been told
   about. Both are filled by the API and neither is written to directly —
   every change goes to the API and the building is asked for again.        */
let BOOKINGS = [];
let LATER = [];
/* How far either side of today the portal has actually been told about.
   It matters for prayer: the form reaches a year ahead, the diary in memory
   does not, and 'we do not know yet' has to read differently from 'the room
   is free'. The API refuses either way — this is only what to say while
   somebody is still filling the form in. */
let KNOWN_FROM = '';
let KNOWN_TO = '';
const knowTheDiaryOn = iso =>
  !!iso && !!KNOWN_FROM && iso >= KNOWN_FROM && iso <= KNOWN_TO;

/* ---- requests ------------------------------------------------------------
   A member cannot book a room. They ask for one, say what it is for in their
   own words, and an admin answers with a decision and a note. Until then the
   request sits at 'processing', which is what the member sees.              */
const REQ = {
  processing: { label:'Waiting for the office', tone:'held', icon:'dots'  },
  waiting:    { label:'Waiting list', tone:'held', icon:'ring' },
  approved:   { label:'Approved',  tone:'free', icon:'tick'  },
  declined:   { label:'Declined',  tone:'gone', icon:'cross' }
};
let REQUESTS = [];                          // from the API

/* An answered request is kept for a fortnight and then goes, for good. The
   booking it made is the record; the request is just the conversation that
   led to it, and nobody needs a year of those on their screen. One still
   waiting, or on the waiting list, is live and stays until it is answered. */
/* How long an answered request is kept. The church sets it on Door codes;
   this is only what to assume before the first answer arrives. */
const REQUEST_KEEP_DAYS = 14;
/* How many days ago a request was answered. Every request carries a real
   date now, so there is no month arithmetic to get wrong. */
function dayNumberOf(iso){
  if (!iso) return null;
  return Math.round(dateOf(iso) / 86400000);
}
const answered = q => q.status === 'approved' || q.status === 'declined';
function requestAge(q){
  const ruled = dayNumberOf(q.ruledAt || q.on);
  const today = dayNumberOf(TODAY_ISO);
  return ruled == null || today == null ? 0 : today - ruled;
}
function pruneRequests(){
  const before = REQUESTS.length;
  REQUESTS = REQUESTS.filter(q => !answered(q) || requestAge(q) <= (S.requestKeepDays || REQUEST_KEEP_DAYS));
  return before - REQUESTS.length;
}

const myRequests = () => S.user ? REQUESTS.filter(q => q.by === S.user.name) : [];
/* What you asked for today, which is all the request screen shows. Anything
   for another day is on your calendar, in amber until the office answers. */
const myRequestsToday = () =>
  myRequests().filter(q => (q.on || isoFromLabel(q.when)) === TODAY_ISO);
const openRequests = () => REQUESTS.filter(q => q.status === 'processing');
function reqPill(status){
  const r = REQ[status] || REQ.processing;
  return '<span class="mark ' + r.tone + '"><i aria-hidden="true">' + drawMark(r.icon) + '</i>' +
    r.label + '</span>';
}

/* ---- dates ---------------------------------------------------------------
   The sample day is Wednesday 11 March 2026. Everything the portal keeps is
   dated, so the register can be asked for any day there has ever been one —
   yesterday, last month, last March.                                        */
/* Today, and the year we are in, as the church's own clock has it. Set from
   the API when the portal loads; a date is never worked out from the browser's
   own clock, because a laptop with the wrong date would book the wrong day. */
let TODAY_ISO = '';
let THIS_YEAR = new Date().getFullYear();
const WDAY = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];

/* One clock, the church's: GMT or BST. Every time on screen is the time on
   the wall at Spurgeons Centre, not the time on this device. */
const CHURCH_TZ = 'Europe/London';

/* '2026-12-10' -> '10/12/2026'. For people; the wire stays ISO. */
const ukDate = iso => {
  const p = String(iso || '').split('-');
  return p.length === 3 ? p[2] + '/' + p[1] + '/' + p[0] : '';
};

/* A moment from the API on the church's clock, not the device's. */
function churchTime(at){
  try {
    return new Intl.DateTimeFormat('en-GB', { timeZone: CHURCH_TZ, hour12: false,
      hour: '2-digit', minute: '2-digit' }).format(new Date(at));
  } catch (e) { return String(at || '').slice(11, 16); }
}
function churchDay(at){
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: CHURCH_TZ,
      year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(at));
  } catch (e) { return String(at || '').slice(0, 10); }
}
const pad2 = n => String(n).padStart(2, '0');
const isoOf = d => d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
function dateOf(iso){
  const p = String(iso).split('-').map(Number);
  return new Date(p[0], (p[1] || 1) - 1, p[2] || 1);
}
const shiftIso = (iso, days) => {
  const d = dateOf(iso); d.setDate(d.getDate() + days); return isoOf(d);
};
function longDate(iso){
  const d = dateOf(iso);
  return WDAY[d.getDay()] + ' ' + d.getDate() + ' ' + MONTHS[d.getMonth()] +
         (d.getFullYear() !== THIS_YEAR ? ' ' + d.getFullYear() : '');
}
const shortDate = iso => { const d = dateOf(iso); return d.getDate() + ' ' + MONTHS[d.getMonth()].slice(0,3); };
function isoFromLabel(label){
  // 'Monday 9 March' and friends, within the sample year
  const m = /(\d+)\s+([A-Za-z]+)/.exec(String(label || ''));
  if (!m) return null;
  const mi = MONTHS.findIndex(x => x.toLowerCase() === m[2].toLowerCase());
  if (mi < 0) return null;
  return THIS_YEAR + '-' + pad2(mi + 1) + '-' + pad2(+m[1]);
}

/* ---- the week the calendar shows ----------------------------------------
   Whichever week today falls in, Monday first.                            */
function calWeek(iso){
  return weekOf(iso || TODAY_ISO).map(day => {
    const d = dateOf(day);
    return { key: WDAY[d.getDay()].slice(0,3), num: d.getDate(),
             iso: day, label: longDate(day) };
  });
}
const DAYS = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];

/* Everything on one day, whichever list it is being kept in. */
function calendarEntries(label){
  const out = [];
  if (label === S.dayLabel) BOOKINGS.forEach(b => out.push(b));
  LATER.filter(b => b.when === label).forEach(b => out.push(b));
  return out.sort((a, b) => a.from - b.from || a.room.localeCompare(b.room));
}

/* ---- the building's past -------------------------------------------------
   There is none to invent any more. What the building did is what is in the
   database, and the register asks for whichever days it is showing. The
   prototype made up a year of plausible bookings so the screens had something
   to draw; a real church's register must only ever show what really happened.

   DAYS_BACK is how far the portal asks for in one go. Ask for a day outside
   it and the register fetches that window instead.                         */
/* Ruth, 21 December, with the log's calendar beside the card that sets how
   long the register is kept: "are you sure this matches". It did not. This
   was 400, written here, while the church's own number sat in the settings
   and could be changed on the Door codes screen. Change it to 90 and the
   calendar still offered days going back more than a year, every one of them
   swept away months ago. It is the church's number now, and 400 only if the
   portal has not been told otherwise. */
const HISTORY_DAYS = () => S.registerKeepDays || 400;

/* Everything the portal has been told about on one day. */
function bookingsOn(iso){
  if (iso === TODAY_ISO) return BOOKINGS.slice();
  return LATER.filter(b => (b.on || isoFromLabel(b.when)) === iso);
}
/* Bookings the office has called off. The API cancels them — nothing is ever
   deleted, because the church has to be able to answer 'what happened to our
   room' a year later — and the portal then asks for the building again.    */
async function cancelBookings(ids, reason){
  const failed = [];
  let why = '';
  for (const id of ids){
    try { await API.cancelBooking(id, { reason }); }
    catch (e) { failed.push(id); why = e.message; }
  }
  await refreshBuilding().catch(() => {});
  return { failed, why };
}
const hasBookingsOn = iso => bookingsOn(iso).length > 0;
const EARLIEST_ISO = () => shiftIso(TODAY_ISO, -HISTORY_DAYS());
/* And forward as far as anybody has booked. */
/* The register reaches forward as far as the building is booked, so Thursday
   can be looked at on Wednesday — and on Thursday it is simply what opens. */
function LATEST_ISO(){
  return LATER.reduce((a, b) => {
    const iso = b.on || isoFromLabel(b.when);
    return iso && iso > a ? iso : a;
  }, TODAY_ISO);
}
/* Whose calendar this is. A calendar is your own meetings and the ones you
   have been invited to, and nobody else's — the whole building is an admin's
   view of it, the same way the whole day of a room is.                      */
function calendarScope(who){
  if (who) return who;
  if (isAdmin()) return { kind:'building' };
  /* The onsite team see the building, not a calendar of their own: they book
     nothing, so their own would be empty every week of the year. It is the
     whole reason they have an account. Ruth, 26 December: a Viewer "can see
     the bookings calendar (the onsite team)". */
  if (isViewer()) return { kind:'building' };
  return { kind:'person', name: S.user ? S.user.name : null };
}
const inScope = (b, scope) =>
  !scope ? false : scope.kind === 'building' ? true : onBooking(b, scope.name);

/* A booking nobody has approved is not a booking, and a released one has given
   the room back — so neither goes out on a shared link.                     */
function calendarVisible(b, scope, pub){
  if (!inScope(b, scope)) return false;
  if (b.status === 'pending')  return !pub;
  if (b.status === 'released') return !pub;
  return true;
}
/* A day, by date. A label like 'Friday 13 March' is taken as well, because
   that is how the sample week writes itself down.                          */
function calendarDay(when, scope, pub){
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(String(when)) ? when : isoFromLabel(when);
  if (!iso) return [];
  return bookingsOn(iso).slice()
    .sort((a, b) => a.from - b.from || a.room.localeCompare(b.room))
    .filter(b => calendarVisible(b, scope, pub));
}

/* The seven days of whichever week a date falls in, Monday first. */
function weekOf(iso){
  const back = (dateOf(iso || TODAY_ISO).getDay() + 6) % 7;
  const mon = shiftIso(iso || TODAY_ISO, -back);
  const out = [];
  for (let i = 0; i < 7; i++) out.push(shiftIso(mon, i));
  return out;
}
/* Times of prayer for the calendar. On your own they are your own, whether the
   office has answered or not; on the building's they are when a room has
   somebody praying in it, and never who. Not bookings, so not counted as them. */
function calendarPrayer(iso, scope){
  const own = scope.kind === 'person';
  const times = own
    ? myPrayer().filter(s => s.on === iso && (s.status === 'coming' || s.status === 'waiting'))
        .map(s => ({ room:s.room, from:s.from, to:s.to, waiting:s.status === 'waiting' }))
    : ROOMS.reduce((all, r) => all.concat(prayerBlocks(r.id, iso).map(p => ({ room:r.id, from:p.from, to:p.to }))), []);
  return times.map(p => Object.assign(p, { prayer:true }));
}
function calendarWeek(scope, pub, iso){
  return weekOf(iso).map(day => {
    const d = dateOf(day);
    return {
      day: { iso:day, key:WDAY[d.getDay()].slice(0,3), num:d.getDate(),
             mon:MONTHS[d.getMonth()].slice(0,3), label:longDate(day) },
      items: calendarDay(day, scope, pub)
    };
  });
}

/* ---- people directory ---------------------------------------------------- */
let PEOPLE = [];                            // the directory, from the API (office only)

/* ---------- coming in to pray --------------------------------------------
   Not bookings, and deliberately kept apart from them. Nobody is approved,
   nothing is held against anybody else, and two people praying in the same
   room at the same hour is the point rather than a clash.

   What arrives has already been trimmed by the API: a sign-up that is not
   yours comes with no name, no contact and no focus — see shape.js. So a
   screen cannot show what it was never given, which is the way round it has
   to be.                                                                   */
let PRAYER = [];                            // the window of sign-ups, from the API
let PRAYER_EVER = null;                     // the office's running total, all time
/* Whether the Prayer table is in the database yet. Migration 0020 is run by
   hand in Supabase, so between deploying and running it there is a window,
   and the screens say which it is rather than showing an empty week as
   though nobody had signed up. */
let PRAYER_READY = true;

const prayerComing = () => PRAYER.filter(s => s.status === 'coming');
const prayerOn = iso => prayerComing().filter(s => s.on === iso)
                          .sort((a, b) => a.from - b.from);
/* Your own, which is not the same as the ones you may read: an admin may
   read everybody's. See prayerFor in api/src/shape.js. */
const myPrayer = () => PRAYER.filter(s => s.yours);
const prayerRoomName = s => s.room ? roomName(s.room) : 'No room given';

/* ---------- how full a room is, and whether it is in use at all ----------
   Ruth, 11 December: a room holds what it holds. If three hundred spaces have
   four hundred people coming, somebody has to be told before they arrive and
   stand at the back — and when it is nearly full, the person about to ask
   should see that while they are asking, not afterwards.

   Spaces, not seats. Her word, and the better one: people stand to pray.

   Everybody whose prayer time overlaps this one counts, whether the office
   has answered them yet or not: a room does not care which of them has been
   confirmed, and a space somebody is waiting on is not a space going spare. */
function prayerRoomLoad(roomId, iso, from, to){
  const room = roomById(roomId);
  if (!room) return null;
  const coming = PRAYER.filter(s =>
    s.room === roomId && s.on === iso &&
    (s.status === 'coming' || s.status === 'waiting') &&
    s.from < to && s.to > from);
  const taken = coming.reduce((n, s) => n + (s.howMany || 1), 0);
  /* 'spaces' here, 'seats' on the room itself. The room screen and the
     reports count seats, which is what a room has; prayer counts spaces,
     which is what people stand in. Ruth's word, and the better one. */
  return { room, spaces: room.seats, taken, left: room.seats - taken,
           waiting: coming.filter(s => s.status === 'waiting').length,
           meetings: prayerRoomMeetings(roomId, iso, from, to),
           known: knowTheDiaryOn(iso) };
}

/* The church's own diary, in that room, at that time.
   Ruth: "people shouldn't come if the rooms are in use, so the system should
   work together and not separate." A meeting the office has booked beats
   prayer — so this is what makes the form say no, rather than letting somebody
   turn up on a Saturday to a room full of the youth group.

   A meeting waiting for the office is not a meeting yet, and a released one
   has given the room back, so neither counts. */
function prayerRoomMeetings(roomId, iso, from, to){
  const live = b => b.status === 'booked' || b.status === 'in-use';
  const out = bookingsOn(iso).filter(b =>
    b.room === roomId && live(b) && b.from < to && endOf(b) > from);
  /* And one from the evening before that runs past midnight into this
     morning — a watchnight service is still in the room at six. */
  bookingsOn(shiftIso(iso, -1)).forEach(b => {
    if (b.room === roomId && live(b) && b.endsNextDay && b.to > from) out.push(b);
  });
  return out.sort((a, b) => a.from - b.from);
}

/* How full is too full.
   Ruth, 11 December: "if its below 20 make it red, below 30 make it orange."
   As a share of the room, because 20 spaces left is roomy in the Main Hall and
   impossible in Room 5 — a rule in plain numbers would call a hall with 280
   people in it comfortable. */
const RED_BELOW = 20;      // per cent of the room still free
const ORANGE_BELOW = 30;
const shareLeft = load =>
  !load || !load.spaces ? 100 : Math.round((load.left / load.spaces) * 100);

/* The same thing in words, because a number on its own does not tell
   anybody whether to worry. The room being in use comes first: there is no
   point telling somebody there are two spaces in a room nobody can pray in. */
function roomSpaceWords(load, office){
  if (!load) return '';
  if (load.meetings.length) return roomInUseWords(load, office);
  const { spaces, taken, left } = load;
  if (left < 0) return 'Over by ' + (-left) + '. ' + load.room.name + ' holds ' + spaces +
                       ' and ' + taken + ' are coming.';
  if (left === 0) return 'Full. All ' + spaces + ' spaces in ' + load.room.name + ' are taken.';
  if (!load.known) return load.room.name + ' holds ' + spaces + '. We will check the ' +
                          'diary for that day when you send this.';
  /* Ruth, 11 December: "instead of the term 'empty' put theres still space".
     Nobody wants to be told the room they are about to pray in is empty. */
  /* An empty room is counted the same way as a half-full one. Ruth,
     15 December: "just say 15 more spaces, users dont need to know that the
     room contains 15 spaces." How big the room is, is the church's business;
     how many places are left is theirs. */
  return left + ' more space' + (left === 1 ? '' : 's') + '.';
}

/* 'Room 2 is in use then — there is a meeting for Youth from 10:00 to 12:00.' */
/* `office` leaves off the advice, which is for somebody filling the form in. */
function roomInUseWords(load, office){
  if (!load || !load.meetings.length) return '';
  const b = load.meetings[0];
  const until = hhmm(b.to) + (b.endsNextDay ? ' the next morning' : '');
  return load.room.name + ' is in use then. There is a meeting' +
    (b.dept ? ' for ' + b.dept : '') + ' from ' + hhmm(b.from) + ' to ' + until + '.' +
    (office ? '' : ' Please pick another time, or another room.');
}

/* Whether the form may be sent at all. A room in use is not a matter of
   degree — the API refuses it, so the button should not pretend otherwise. */
const roomTakesPrayer = load => !!load && !load.meetings.length && load.left > 0;

/* Every room somebody could pray in at that hour, in the church's own order. */
const roomsToPrayIn = (iso, from, to) =>
  ROOMS.map(r => prayerRoomLoad(r.id, iso, from, Math.max(to, from + 1))).filter(roomTakesPrayer);

/* Which colour. 'none' is Ruth's blank: a room nobody can have at all, either
   because the church is using it or because every space has gone. There is
   nothing to hurry for, so it is not red. */
function roomSpaceTone(load){
  if (!load) return '';
  if (load.meetings.length) return 'none';
  if (load.left <= 0) return 'none';
  if (shareLeft(load) < RED_BELOW) return 'bad';
  if (shareLeft(load) < ORANGE_BELOW) return 'warn';
  return 'good';
}

/* What to say when somebody picks a day. Ruth: red says come quickly, orange
   says it is filling, green says nothing at all — a screen that comments on
   everything is a screen nobody reads. */
function prayDayNote(load){
  const tone = roomSpaceTone(load);
  if (tone === 'none') {
    return load && load.meetings.length
      ? roomInUseWords(load)
      : (load ? load.room.name + ' is fully booked at that time. Try another time, ' +
                'or another room.' : '');
  }
  if (tone === 'bad') return 'Almost full. Book your space now, before it goes.';
  if (tone === 'warn') return 'Filling up. There is still space, but not a lot of it.';
  return '';
}

/* The week, for the prayer calendar. Same seven columns as the room one. */
function prayerWeek(iso){
  return weekOf(iso || TODAY_ISO).map(day => {
    const d = dateOf(day);
    return {
      day: { iso:day, key:WDAY[d.getDay()].slice(0,3), num:d.getDate(),
             mon:MONTHS[d.getMonth()].slice(0,3), label:longDate(day) },
      items: prayerOn(day),
    };
  });
}

/* The numbers the office wants at the top: how many times, how many people,
   how many of them have never been before, and what came in today. */
function prayerTotals(list){
  const coming = list.filter(s => s.status === 'coming');
  return {
    times: coming.length,
    people: coming.reduce((n, s) => n + (s.howMany || 1), 0),
    firstTimers: coming.filter(s => s.firstTime).length,
    // to one decimal: four and a half hours of prayer is not five
    hours: Math.round(coming.reduce((n, s) => n + (s.to - s.from), 0) / 6) / 10,
    dropped: list.filter(s => s.status === 'cancelled').length,
  };
}

/* Everything the office is looking at, once the filter box has had its say. */
function prayerFiltered(){
  const week = weekOf(S.prayDay || TODAY_ISO);
  const inWeek = PRAYER.filter(s => s.on >= week[0] && s.on <= week[6]);
  const q = S.prayQ.trim().toLowerCase();
  return inWeek.filter(s =>
    (S.prayShow === 'all' || s.status === S.prayShow) &&
    (!q || [s.name, s.focus, prayerRoomName(s), longDate(s.on)]
             .some(v => String(v || '').toLowerCase().includes(q)))
  ).sort((a, b) => (a.on === b.on ? a.from - b.from : a.on < b.on ? -1 : 1));
}

/* ---- reports -------------------------------------------------------------
   Worked out from the bookings the portal has been given, so a number on the
   Reports screen is a number somebody can go and check. The prototype carried
   invented figures; a church making decisions on invented figures is worse
   off than one with no figures at all.                                     */
function allKnownBookings(){
  return BOOKINGS.concat(LATER);
}
function usageByRoom(){
  const live = allKnownBookings().filter(b => b.status !== 'cancelled' && b.status !== 'pending');
  return ROOMS.map(r => {
    const theirs = live.filter(b => b.room === r.id);
    const hours = theirs.reduce((t, b) => t + (endOf(b) - b.from) / 60, 0);
    return { room: r.name, seats: r.seats, bookings: theirs.length,
             hours: Math.round(hours * 10) / 10 };
  }).sort((a, b) => b.hours - a.hours);
}
function noShowsByDepartment(){
  const done = allKnownBookings().filter(b =>
    (b.on || TODAY_ISO) < TODAY_ISO && b.status !== 'cancelled' && b.status !== 'pending');
  const by = {};
  done.forEach(b => {
    const d = b.dept || '\u2014';
    by[d] = by[d] || { dept: d, booked: 0, missed: 0 };
    by[d].booked++;
    if (b.status === 'released' && b.checkInAt == null) by[d].missed++;
  });
  return Object.values(by).sort((a, b) => b.missed - a.missed || b.booked - a.booked);
}
function busiestTimes(){
  const live = allKnownBookings().filter(b => b.status !== 'cancelled' && b.status !== 'pending');
  const by = {};
  live.forEach(b => {
    const d = dateOf(b.on || TODAY_ISO);
    const key = WDAY[d.getDay()] + ' ' + hhmm(Math.floor(b.from / 60) * 60);
    by[key] = (by[key] || 0) + 1;
  });
  const most = Math.max(1, ...Object.values(by));
  return Object.entries(by)
    .map(([slot, n]) => ({ slot, count: n, pct: Math.round(n / most * 100) }))
    .sort((a, b) => b.count - a.count).slice(0, 5);
}

/* ---- helpers ------------------------------------------------------------- */
/* Minutes as a clock face. A meeting that runs past midnight is counted in
   minutes past the day it started — 01:00 the next morning is 1500 — so the
   count is brought back into the day before it is written down. Nobody says
   twenty-five o'clock. */
function hhmm(m){
  const t = ((Math.round(m) % DAY_END) + DAY_END) % DAY_END;
  return String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0');
}
/* A finish past midnight, written the way somebody would say it. */
const endText = b => hhmm(b.to) + (b.endsNextDay ? ' next morning' : '');
/* The same time said the way people say it out loud.
 *
 * The lists are 24 hour, which is right for a value and unfriendly to read:
 * 18:30 is a thing you work out, half six is a thing you know. Ruth, 20
 * December: "can you do am and pm too to make it more user friendly." So
 * every time in the list carries both, and what is stored is still HH:MM.
 *
 * Noon and midnight get their names. '12 pm' is the one time of day people
 * reliably read as the wrong one. */
function amPm(mins){
  const m = ((mins % DAY_END) + DAY_END) % DAY_END;
  if (m === 0) return 'midnight';
  if (m === 720) return 'noon';
  const h24 = Math.floor(m / 60), min = m % 60;
  const h = h24 % 12 === 0 ? 12 : h24 % 12;
  return h + (min ? ':' + String(min).padStart(2, '0') : '') +
         (h24 < 12 ? ' am' : ' pm');
}

/* Which weekday a date falls on, 0 for Monday, the way WEEKDAYS is ordered. */
const weekdayOf = iso => (dateOf(iso).getDay() + 6) % 7;

/* The first day on or after `from` that falls on `want`. Today counts, so
   choosing the weekday it is already on changes nothing rather than
   throwing the plan a week forward. */
function nextSuchDay(from, want){
  const ahead = (want - weekdayOf(from) + 7) % 7;
  return shiftIso(from, ahead);
}

/* A time somebody has typed, tidied into HH:MM.
 *
 * The time boxes were a list of half hours and nothing else, so 10:15 and
 * 19:45 could not be asked for at all. Ruth, 20 December: "the times are a
 * bit abnormal, a user is restriced on times and cant pick the times they
 * want." They are typeable now, and people type times in every way there
 * is: 1015, 10.15, 10 15, 9:5, 7pm.
 *
 * Anything that is not a time at all comes back null, and the box keeps
 * what it had. Nobody's booking is moved by a slip of the keyboard.
 */
function tidyTime(v){
  let t = String(v == null ? '' : v).trim().toLowerCase();
  if (!t) return null;

  let afternoon = false, morning = false;
  if (/(^|[^a-z])pm$/.test(t)){ afternoon = true; t = t.replace(/pm$/, '').trim(); }
  else if (/(^|[^a-z])am$/.test(t)){ morning = true; t = t.replace(/am$/, '').trim(); }

  let h, m;
  const split = t.match(/^(\d{1,2})[:.\s]+(\d{1,2})$/);
  if (split){ h = +split[1]; m = +split[2]; }
  else if (/^\d{3,4}$/.test(t)){ h = +t.slice(0, t.length - 2); m = +t.slice(-2); }
  else if (/^\d{1,2}$/.test(t)){ h = +t; m = 0; }
  else return null;

  if (afternoon && h < 12) h += 12;
  if (morning && h === 12) h = 0;
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
  if (h > 23 || m > 59) return null;
  return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
}

const toMin = v => { const [h,m] = String(v).split(':').map(Number); return (h||0)*60 + (m||0); };
/* How long something is, said the way a person would say it: 'an hour',
   '90 minutes', '4 hours'. The same words as spanWords in the API's
   routes_prayer.js, so a refusal and the form agree — the checks hold the two
   to each other. */
function spanWords(mins){
  if (mins % 60 === 0){
    const h = mins / 60;
    return h === 1 ? 'an hour' : h + ' hours';
  }
  if (mins < 60) return mins + ' minutes';
  const h = Math.floor(mins / 60), m = mins % 60;
  return h + (h === 1 ? ' hour ' : ' hours ') + m + ' minutes';
}
const esc = s => String(s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const live = () => BOOKINGS.filter(b => b.status === 'booked' || b.status === 'in-use');
const mine = () => S.user ? BOOKINGS.filter(b => b.by === S.user.name) : [];

/* Whether anybody is praying in a room at the moment, and until when. One time
   that runs into the next counts as one. */
function prayingUntil(roomId){
  let until = S.now;
  prayerOn(TODAY_ISO).forEach(s => {
    if (s.room === roomId && s.from <= until && s.to > until) until = s.to;
  });
  return until > S.now ? until : null;
}
/* The times of prayer in a room on a day, run together where they overlap. */
function prayerBlocks(roomId, iso){
  const out = [];
  prayerOn(iso).filter(s => s.room === roomId).forEach(s => {
    const last = out[out.length - 1];
    if (last && s.from <= last.to) last.to = Math.max(last.to, s.to);
    else out.push({ from:s.from, to:s.to });
  });
  return out;
}
function roomState(roomId){
  const b = live().find(x => x.room === roomId && x.from <= S.now && endOf(x) > S.now);
  if (b) return { kind: b.status === 'in-use' ? 'inuse' : 'held', booking:b, until: endOf(b) };

  /* An hour somebody has asked for and nobody has answered. It is not a free
     hour — the API refuses a second ask for it — so the room must not say
     'Free'. Ruth, 12 December: "the room is still saying free or available
     despite someone using that room."

     Only the office and the person who asked are sent a pending booking at
     all, so this is the only place it can be seen, and it names no dept to
     anybody it was not already shown to. */
  const ask = BOOKINGS.find(x => x.status === 'pending' && x.room === roomId &&
                                 x.from <= S.now && endOf(x) > S.now);
  if (ask) return { kind:'asked', booking:ask, until: endOf(ask) };

  const soon = BOOKINGS.filter(x => x.room === roomId && x.from > S.now &&
      (x.status === 'booked' || x.status === 'in-use' || x.status === 'pending'))
    .sort((a,c) => a.from - c.from)[0];
  /* Nobody has booked it, so it can still be asked for. But somebody praying
     in it is somebody in it, and a screen that says Free sends people to walk
     in on them. */
  return { kind:'free', until: soon ? soon.from : null, next: soon, praying: prayingUntil(roomId) };
}
/* "All day" beside a morning that is plainly drawn as taken is not true, so a
   room that has been used already is free from now on. */
const freeWords = (roomId, until) => prayingUntil(roomId) ? 'Prayer until ' + hhmm(prayingUntil(roomId))
  : until ? 'Free until ' + hhmm(until)
  : laneBlocks(roomId, TODAY_ISO).some(b => b.from < S.now) ? 'Free from now on' : 'Free all day';
function stateLine(st){
  if (st.kind === 'free')  return st.until ? 'Free until ' + hhmm(st.until) : 'Free all day';
  if (st.kind === 'inuse') return 'In use until ' + hhmm(st.until) + ' · ' + st.booking.dept;
  if (st.kind === 'asked') return 'Asked for until ' + hhmm(st.until) + ' · waiting for the office';
  return 'Busy until ' + hhmm(st.until) + ' · ' + st.booking.dept;
}
/* Who a room is normally run by. An admin is the office, so the question does
   not apply to them; for everybody else it decides what the Rooms list says
   about a room, not whether they may ask for it — the office decides that.  */
/* Who may ask for which room. Anybody.
   There used to be a rule here — a room kept for particular departments, or
   for the office only — and it was a second gate in front of the one that
   decides. Nothing is booked until the office says yes, so all the first gate
   did was turn somebody away before the office had seen the ask. */
function mayBook(){ return true; }

/* Is that room already somebody's at that hour, on that day?
 *
 * It read `live()` — today's booked and in-use rooms — so it could not see
 * next Saturday at all, and the one place that called it then threw the answer
 * away for any day but today. Two people could fill in the same future hour
 * and neither screen said a word.
 */
const clashFor = (roomId, from, to, ignoreId, iso) =>
  allKnownBookings().find(b =>
    b.room === roomId && b.id !== ignoreId &&
    bookingIso(b) === (iso || TODAY_ISO) &&
    (b.status === 'booked' || b.status === 'in-use') &&
    from < endOf(b) && to > b.from);

/* And has somebody asked for it and not been answered?
 *
 * Kept apart from clashFor, because an ask is not the same as a room somebody
 * has: the office can still say no to it. But the API refuses a second ask for
 * the same hour, so the form should say so before the round trip.
 *
 * A pending booking only ever reaches the office and the person who made it,
 * so for everybody else this cannot fire. The API is what actually refuses,
 * and it always can.
 */
const askedFor = (roomId, from, to, ignoreId, iso) =>
  allKnownBookings().find(b =>
    b.room === roomId && b.id !== ignoreId && b.status === 'pending' &&
    bookingIso(b) === (iso || TODAY_ISO) &&
    from < endOf(b) && to > b.from);

/* Whoever has that room then, booked or still asking, or null.
 *
 * `to` may run past midnight (more than DAY_END). A meeting from the evening
 * before that is still going in the morning counts, and so does one early
 * the next morning when this one runs into it. */
function holdsRoom(roomId, iso, from, to){
  const on = (d, a, z) => clashFor(roomId, a, z, null, d) || askedFor(roomId, a, z, null, d);
  const eve = shiftIso(iso, -1);
  return on(iso, from, to) ||
    allKnownBookings().find(b => b.room === roomId && b.endsNextDay && b.to > from &&
      bookingIso(b) === eve && ['booked', 'in-use', 'pending'].includes(b.status)) ||
    (to > DAY_END ? on(shiftIso(iso, 1), 0, to - DAY_END) : null) || null;
}

/* What the booking form can say about its room before anybody presses the
 * button: can I have it, and if not, what can I have?
 *
 * The browser has the diary already. It kept the answer to itself until the
 * form was sent, and then refused. Null means there is nothing to say yet.
 *
 * Somebody else's unanswered ask only reaches the office, so a member is told
 * nothing is booked, which is true, rather than that the room is free. */
function roomAnswer(f){
  const room = f.typedRoom != null ? resolveRoom(f.typedRoom) : roomById(f.room);
  const from = toMin(f.from), end = toMin(f.to);
  if (!room || from == null || end == null || from === end || hourHasGone(f)) return null;
  if (f.repeat && end < from)
    return { tone:'warn', words:'A scheduled booking has to finish before midnight.', rooms:[], next:null };
  const to = end > from ? end : end + DAY_END;
  const iso = bookDay(f);
  const days = Array.from({ length: f.repeat ? (f.weeks || 4) : 1 }, (_, i) => shiftIso(iso, i * 7));
  if (!days.every(knowTheDiaryOn))
    return { tone:'', words:'We will check the diary for ' + (f.repeat ? 'those days' : 'that day') +
                            ' when you send this.', rooms:[], next:null };
  const taken = days.filter(d => holdsRoom(room.id, d, from, to));
  const prayed = days.some(d => prayerBlocks(room.id, d).some(p => p.from < to && p.to > from));
  if (!taken.length)
    return { tone: prayed ? 'warn' : 'good', rooms:[], next:null,
             words: (isAdmin() ? room.name + ' is free then' : 'Nothing is booked in ' + room.name + ' then') +
                    (f.repeat && days.length > 1 ? ', all ' + days.length + ' weeks.' : '.') +
                    (prayed ? ' Somebody is down to pray there, though, and would have to be moved.' : '') };
  const rooms = ROOMS.filter(r => r.id !== room.id && days.every(d => !holdsRoom(r.id, d, from, to)));
  if (f.repeat && days.length > 1)
    return { tone: taken.length === days.length ? 'bad' : 'warn', rooms, next:null,
             leavesOut: taken.length < days.length,
             words: taken.length === days.length
               ? room.name + ' is not free then on any of those weeks.'
               : room.name + ' is not free on ' + taken.length + ' of the ' + days.length + ' weeks: ' +
                 taken.map(longDate).join(', ') + '. ' +
                 (taken.length === 1 ? 'That week is' : 'Those weeks are') + ' left out.' };
  const b = holdsRoom(room.id, iso, from, to);
  const span = hhmm(b.from) + ' to ' + hhmm(b.to) + (b.endsNextDay ? ' the next morning' : '');
  /* The same length of time, as soon as the room comes free that day. */
  let at = from, by = b;
  while (by && at + (to - from) <= LAST_TIME){
    at = bookingIso(by) === iso ? endOf(by) : by.to;
    by = holdsRoom(room.id, iso, at, at + (to - from));
  }
  return { tone: b.status === 'pending' ? 'warn' : 'bad', rooms,
           next: !by && at + (to - from) <= LAST_TIME
             ? { room: room.name, from: hhmm(at), to: hhmm(at + (to - from)) } : null,
           words: b.status === 'pending'
             ? room.name + ' has already been asked for, ' + span + ', and the office has not answered yet.'
             : room.name + ' is taken then. ' + (b.dept ? b.dept + ' has it from ' : 'It is booked from ') + span + '.' };
}

/* Everything the office has not answered yet, bookings and requests alike,
   in one shape so they can be compared with each other. */
function waitingAsks(){
  const out = [];
  allKnownBookings().forEach(b => {
    if (b.status !== 'pending') return;
    out.push({ kind:'booking', id:b.id, room:b.room, on:bookingIso(b), when:b.when,
               from:b.from, to:endOf(b), dept:b.dept, by:b.by, holder:b.holder, detail:'' });
  });
  REQUESTS.forEach(q => {
    if (q.status !== 'processing') return;
    out.push({ kind:'request', id:q.id, room:q.room, on:(q.on || isoFromLabel(q.when)), when:q.when,
               from:q.from, to:q.to, dept:q.dept, by:q.by, holder:q.holder, detail:q.detail || '' });
  });
  return out;
}

/* Two or more groups waiting on the same room at the same hour.
 *
 * Ruth, 12 December: "put a section in place in the approvals section if two
 * or more people booked the same room, its in one section, so i dont need to
 * go and chase for it."
 *
 * Asking for a room somebody has already asked for is refused now, so a clash
 * between two bookings only happens for rows made before that rule. A request
 * is words rather than a slot, and two people may still send one for the same
 * Saturday — which is exactly the case the office has to decide, and the case
 * that was scattered down the screen until now.
 *
 * A request with no room is left out: 'the room behind the stage' cannot be
 * compared with anything until the office says which room it means.
 */
function clashingAsks(){
  const groups = [];
  waitingAsks().filter(a => a.room).forEach(a => {
    const g = groups.find(x => x.room === a.room && x.on === a.on &&
                               x.items.some(i => a.from < i.to && a.to > i.from));
    if (g){
      g.items.push(a);
      g.from = Math.min(g.from, a.from);
      g.to = Math.max(g.to, a.to);
    } else {
      groups.push({ room:a.room, on:a.on, when:a.when, from:a.from, to:a.to, items:[a] });
    }
  });
  return groups.filter(g => g.items.length > 1)
    .sort((a, b) => (a.on === b.on ? a.from - b.from : (a.on < b.on ? -1 : 1)));
}

/* ---- who may see whether a room has been scanned ------------------------- */
/* House rule: whether somebody turned up is between them and the admins. A
   group leader sees the scan state of their own bookings and nobody else's.
   Everyone else just sees that the room is taken, and until when.            */
function onBooking(b, name){
  if (!b || !name) return false;
  return b.by === name || b.holder === name || (b.guests || []).indexOf(name) >= 0;
}
function canSeeScan(b){
  if (!b || !S.user) return false;
  if (isAdmin()) return true;
  return onBooking(b, S.user.name);
}
/* Anybody named on the booking may check it in — the booker, the person it is
   held for, or somebody who accepted an invite. Nobody else, invite link or
   not.

   Taken from `mine`, which the API works out and sends. It is the very same
   test the API applies when the scan arrives, so the button appears exactly
   when the door will open and never when it will not. Working it out again
   here from names was how an invited person came to be refused by their own
   screen for a booking the API would have let them straight into: the screens
   were never sent the list of who else was on it.                           */
const canCheckIn = b => !!b && !!S.user && (isAdmin() || b.mine === true);

/* ---- links that carry their own permission ------------------------------
   An invite link, and a shared calendar link. Both are made by the API, from
   real randomness, and kept there.

   They used to be worked out here, in the browser, from a fixed seed printed
   in this very file together with the booking's number. Which meant anybody
   who read the page source could produce the invite link for any booking in
   the building, and the whole building's calendar link was a constant that
   never changed. Neither was a link; both were a formula.

   What is left here is a place to keep the ones the API has given us. */
let LINKS = { calendar: {}, invite: {} };

function portalBase(){
  return (typeof location !== 'undefined')
    ? location.origin + location.pathname : 'http://localhost:8777/';
}
const scopeKey = scope => (!scope || scope.kind === 'building') ? 'building' : 'me';
const calendarUrl = scope => LINKS.calendar[scopeKey(scope)] || '';
const inviteUrl = b => (b && LINKS.invite[b.id]) || '';

/* Keep what the API gave us, so a link already made comes back on the next
   screen rather than being made again. */
function rememberLinks(links){
  for (const l of links || []){
    if (l.revoked) continue;
    if (l.kind === 'invite' && l.booking) LINKS.invite[l.booking] = l.url;
    else if (l.kind === 'calendar') LINKS.calendar[l.shares === 'the whole building' ? 'building' : 'me'] = l.url;
  }
}

/* ---- the shareable calendar ----------------------------------------------
   One link to the week you are looking at — your own meetings, or the whole
   building if you are an admin. It needs no account, and it shows the room,
   the time and what the room is for: never a name, never a scan, and never a
   booking still waiting for the office.                                     */

/* ---- room photos --------------------------------------------------------- */
/* Until somebody uploads a real photograph, a room gets a drawn thumbnail
   rather than a stock picture of a room that is not theirs.                  */
/* Photographs an admin has put on a room. Until there are any, the portal
   draws a plan rather than borrowing a stock picture of somebody else's hall. */
const MAX_ROOM_PHOTOS = 6;
const roomPhotos = r => (r && r.photos) || (r && r.photo ? [r.photo] : []);
const hasPhotos = r => roomPhotos(r).length > 0;

function roomThumb(r){
  const shots = roomPhotos(r);
  if (shots.length) return shots[0];
  let h = 0;
  for (let i = 0; i < r.id.length; i++) h = (h * 131 + r.id.charCodeAt(i) * 17) >>> 0;
  /* A plan of the room, drawn in ink on a pale tint, like
     the floor plans by the doors. Each room gets its own layout and its own
     shade, so they are still told apart at a glance.                          */
  const paper = ['#F4F1F8', '#EFEBF6', '#F6F3FA', '#EBE6F2', '#F2EEF8'][h % 5];
  const ink = '#282676';
  const variant = h % 3;
  const inner = variant === 0
      ? '<rect x="40" y="62" width="80" height="22"/><circle cx="34" cy="73" r="7"/><circle cx="126" cy="73" r="7"/>'
      : variant === 1
      ? '<rect x="26" y="60" width="32" height="12"/><rect x="66" y="60" width="32" height="12"/>' +
        '<rect x="106" y="60" width="32" height="12"/><rect x="26" y="78" width="32" height="12"/>' +
        '<rect x="66" y="78" width="32" height="12"/><rect x="106" y="78" width="32" height="12"/>'
      : '<path d="M30 86V62h30v24M100 86V62h30v24"/><rect x="66" y="68" width="28" height="18"/>';
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 112">' +
    '<rect width="160" height="112" fill="' + paper + '"/>' +
    '<g fill="none" stroke="' + ink + '" stroke-opacity=".3" stroke-width="2">' +
    '<path d="M14 50h132M14 50 32 30h96l18 20"/>' +
    (variant === 2 ? '<path d="M118 20h22v22h-22z"/>' : '<path d="M66 18h28v22H66z"/>') +
    '</g><g fill="none" stroke="' + ink + '" stroke-opacity=".55" stroke-width="2">' + inner + '</g></svg>';
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
}


/* ---- the overview screen ------------------------------------------------- */
function upcomingForMe(){
  const later = mine().filter(b => b.from > S.now && b.status !== 'released');
  return later.concat(LATER.filter(b => b.by === (S.user && S.user.name)));
}
/* ---- a day, drawn as a line ----------------------------------------------
   A room is a row, the hours run across it, and whatever has the room is a
   block where it falls. The gaps are the answer to the question people come
   here with, so a gap can be pressed to ask for it.

   What it tells a member is when a room is taken and nothing more: no
   department, no name. The office is told what each one is for. */
const inTheWay = b => b.status === 'booked' || b.status === 'in-use' || b.status === 'pending';
function laneBlocks(roomId, iso){
  const today = bookingsOn(iso).filter(b => b.room === roomId && inTheWay(b))
    .map(b => ({ id:b.id, from:b.from, to:Math.min(endOf(b), DAY_END), b }));
  /* and one from the evening before that is still going past midnight */
  const eve = bookingsOn(shiftIso(iso, -1))
    .filter(b => b.room === roomId && inTheWay(b) && b.endsNextDay)
    .map(b => ({ id:b.id, from:0, to:b.to, b }));
  return eve.concat(today).sort((a, b) => a.from - b.from);
}
/* The hours on show: eight till ten, and wider when something is. Every lane
   on a screen shares one span, or the blocks would not line up. */
function laneSpan(iso, extra){
  let a = LANE_OPENS, z = LANE_CLOSES;
  ROOMS.reduce((all, r) => all.concat(laneBlocks(r.id, iso), prayerBlocks(r.id, iso)), []).concat(extra || [])
    .forEach(b => { a = Math.min(a, b.from); z = Math.max(z, b.to); });
  return [Math.max(0, Math.floor(a / HOUR) * HOUR), Math.min(DAY_END, Math.ceil(z / HOUR) * HOUR)];
}
/* The parts of the day nobody has, from now on if it is today. */
function laneGaps(roomId, iso, span){
  let at = iso === TODAY_ISO ? Math.max(span[0], Math.ceil(S.now / ROUND_TO) * ROUND_TO) : span[0];
  const out = [];
  laneBlocks(roomId, iso).forEach(b => {
    if (b.from - at >= SHORTEST_GAP) out.push({ from:at, to:b.from });
    at = Math.max(at, b.to);
  });
  if (span[1] - at >= SHORTEST_GAP) out.push({ from:at, to:span[1] });
  return out;
}

const isEmptyNow = vs => vs.kind === 'free' && !vs.praying;
const freeRoomsNow = () => ROOMS.filter(r => isEmptyNow(visibleState(r.id)));
/* What this viewer should be told about a room, right now. */
function visibleState(roomId){
  const st = roomState(roomId);
  if (st.kind === 'free') return { kind:'free', until:st.until, praying:st.praying };
  const detail = canSeeScan(st.booking);
  /* An ask is only ever sent to the office and to whoever made it, so there
     is nobody to hide it from here. */
  if (st.kind === 'asked') {
    return { kind:'asked', booking: st.booking, until: st.until, mine: detail };
  }
  return {
    kind: detail ? (st.kind === 'inuse' ? 'inuse' : 'held') : 'taken',
    booking: st.booking, until: st.until, mine: detail
  };
}
function visibleLine(vs){
  if (vs.kind === 'free')  return vs.until ? 'Free until ' + hhmm(vs.until) : 'Free all day';
  if (vs.kind === 'inuse') return 'In use until ' + hhmm(vs.until) + ' · ' + vs.booking.dept;
  if (vs.kind === 'asked') return 'Asked for until ' + hhmm(vs.until) + ' · waiting for the office';
  if (vs.kind === 'held')  return 'Booked until ' + hhmm(vs.until) + ' · ' + vs.booking.dept + ' · not scanned';
  return 'Busy until ' + hhmm(vs.until) + ' · ' + vs.booking.dept;
}
const dotFor = k => k === 'free' ? 'free' : k === 'inuse' ? 'inuse' : 'held';

/* How long before a room is released does its warning go out. */
function warnMinutes(){ return Math.max(1, Math.min(5, Math.round(S.graceMin / 3))); }

/* ---- marks ---------------------------------------------------------------
   A room is marked by a scan at the door, not by a person signing a sheet.
   Four marks and no more: Scheduled until it has run, then Attended, Late or
   Absent. An admin can mark a room Attended when the code would not scan.    */
/* The symbols are drawn here rather than typed as characters. The quadrant
   circles ◴ ◷ are in few fonts, and once the portal stopped loading a web
   font they came out of the system one looking broken — a lopsided pie on a
   Scheduled tag. A path renders the same everywhere.                       */
const ICON_PATHS = {
  tick:  'M5 12.5l4.5 4.5L19 7',
  cross: 'M7 7l10 10M17 7L7 17',
  ring:  'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0zM12 7.5v5l3.5 2',
  dots:  'M7 12h.01M12 12h.01M17 12h.01',
  left:  'M14.5 6l-6 6 6 6',
  right: 'M9.5 6l6 6-6 6',
  down:  'M6 9.5l6 6 6-6'
};
function drawMark(name){
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" ' +
    'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' +
    (ICON_PATHS[name] || ICON_PATHS.ring) + '"/></svg>';
}

const MARKS = {
  'attended':  { label:'Present',   aria:'Present',   tone:'free', icon:'tick'  },
  'late':      { label:'Late',      aria:'Late',      tone:'held', icon:'clock' },
  /* Nobody has had to do anything yet, so it wears no colour. Indigo is the
     colour of waiting for the office on the calendar, and only that. */
  'scheduled': { label:'Scheduled', aria:'Scheduled', tone:'flat', icon:'ring'  },
  'absent':    { label:'Absent',    aria:'Absent',    tone:'away', icon:'cross' },
  'pending':   { label:'Waiting for the office', aria:'Waiting for the office', tone:'held', icon:'dots' }
};
function markFor(b){
  if (!b) return 'scheduled';
  if (b.status === 'pending') return 'pending';
  if (b.status === 'released') return b.checkInAt != null ? 'late' : 'absent';
  if (b.status === 'in-use')
    return (b.checkInAt != null && b.checkInAt > b.from + S.graceMin) ? 'late' : 'attended';
  return 'scheduled';            // booked, and nobody has had to do anything yet
}

/* ---- the check-in window --------------------------------------------------
   Check-in opens five minutes before the start, never earlier — so nobody can
   mark a room in use from their sofa the night before. It stays open until the
   booking ends; a scan after the grace period has run out counts as late.    */
/* The church sets how early the door opens, so no sentence may say a number
   of its own. */
const openEarlyWords = () => S.openEarlyMin ? S.openEarlyMin + ' minutes before it starts' : 'when it starts';
function checkInOpensAt(b){ return b ? b.from - S.openEarlyMin : 0; }
/* Which day a booking is on. Today's carry no date of their own. */
const bookingIso = b => (b && (b.on || (b.when ? isoFromLabel(b.when) : null))) || TODAY_ISO;

/* Has it finished?
 *
 * A booking's status stays 'in-use' once somebody has scanned in, and
 * nothing ever moves it on — which is right, because that is the register's
 * record that they turned up. It is not a statement about now. Ruth, 15
 * December, looking at a 19:00 to 21:00 meeting at 21:03: "fix this, its
 * 21:03 right now."
 *
 * The clock alone will not do: 21:00 on Saturday is not over because it is
 * gone 21:00 on Wednesday. The day first, then the time, and endOf so a
 * meeting running past midnight is not called finished at one minute past
 * its start. */
function hasFinished(b){
  if (!b) return false;
  const day = bookingIso(b);
  if (day < TODAY_ISO) return true;
  if (day > TODAY_ISO) return false;
  return endOf(b) <= S.now;
}

/* The last entry in the list of what a room is for, which is not a purpose
   at all but a way out of the list. */
const OTHER_PURPOSE = 'Other, type your own';
/* and it is never itself a purpose: picked and sent straight off, it would
   otherwise become a department named 'Other — type your own' */
const purposeTyped = v => {
  const t = String(v || '').trim();
  return t === OTHER_PURPOSE ? '' : t;
};

/* The hour a form opens on.
 *
 * Every form that asks for a time opened on a fixed one: the booking form
 * at 19:00, prayer at 06:00, the ask form at 10:00. Ruth, 20 December, at
 * 11:45 looking at 06:00: "these times should always be in accordance to
 * the live time now."
 *
 * The next half hour from now, for however long that form usually runs. If
 * that will not fit in what is left of today, tomorrow at the hour that
 * form has always opened on, because a form that opens on an impossible
 * day is no better than one on a dead hour.
 *
 * Only ever applied to a form nobody has touched. */
function openingSlot(span, fallbackFrom){
  const mins = span || 120;
  const from = fallbackFrom || '19:00';
  const start = Math.ceil((S.now + 10) / 30) * 30;
  if (start + mins <= 23 * 60 + 59) {
    return { day: TODAY_ISO, from: hhmm(start), to: hhmm(start + mins) };
  }
  return { day: shiftIso(TODAY_ISO, 1), from, to: hhmm(toMin(from) + mins) };
}

/* The hour a quick booking opens on, for the day that was pressed.
 *
 * Today, the next half hour that has not gone. Any other day, seven in the
 * evening, which is when most of what this building does happens. Ruth,
 * 26 December: the finish is the only time she should have to think about,
 * so the start has to be filled in with something sensible. */
function quickStartFor(iso){
  if (iso === TODAY_ISO) {
    const next = Math.ceil((S.now + 10) / 30) * 30;
    return Math.min(Math.max(next, 0), 22 * 60 + 45);
  }
  return 19 * 60;
}

/* The times a form should open on.
 *
 * 19:00 to 21:00 is the church's usual evening and it was written into the
 * form as a flat default. At twenty past ten at night that is not a
 * suggestion, it is a complaint waiting to happen: the form opens on an
 * hour that has already gone and then tells you off for a time it chose
 * itself. Ruth, 26 December 2026, looking at exactly that: "bug, false."
 *
 * So the opening times are worked out from the day. Tomorrow still opens on
 * the church's evening. Today opens on the next half hour there is. A today
 * with nothing left on it returns null, and the form starts tomorrow
 * instead of starting in the past. */
const LAST_TIME = DAY_END - ROUND_TO;
function openingTimes(iso){
  if (iso !== TODAY_ISO) return { from: '19:00', to: '21:00' };
  const from = Math.ceil((S.now + 10) / 30) * 30;
  if (from >= LAST_TIME) return null;
  return { from: hhmm(from), to: hhmm(Math.min(from + 120, LAST_TIME)) };
}

const formIsUntouched = f =>
  !!f && !f.room && !f.typedRoom && !f.dept && !f.holder;

/* The hour in the form, already behind us. Today only: 19:00 on Thursday is
   not gone because it is gone 19:00 on Tuesday. */
function hourHasGone(f){
  if (!f) return false;
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(String(f.day || ''))
    ? f.day : (isoFromLabel(f.day) || TODAY_ISO);
  if (iso !== TODAY_ISO) return false;
  const till = Math.max(toMin(f.to), toMin(f.from) + 1);
  return till <= S.now;
}

function checkInState(b){
  if (!b) return 'none';
  if (b.status === 'pending') return 'unapproved';
  if (b.status === 'in-use') return 'done';
  /* The clock alone is not enough: 09:00 on Saturday is not over because it is
     gone 11:00 on Wednesday. Compare the day first, then the time.          */
  const day = bookingIso(b);
  if (day > TODAY_ISO) return 'early';
  if (day < TODAY_ISO) return 'over';
  if (S.now >= endOf(b)) return 'over';
  if (S.now < checkInOpensAt(b)) return 'early';
  return 'open';
}
const checkInOpen = b => checkInState(b) === 'open';
/* A room is yours for the length of the meeting and no longer, whoever you
   are. Check-in and inviting unlock when check-in opens, five minutes before
   the start, and lock again when the meeting ends — member, group leader,
   pastor or admin alike.                                                    */
function unlockedFor(b){
  if (!b || b.status === 'released') return false;   // absent: the room is not yours to invite anybody to
  return canCheckIn(b) && checkInOpen(b);
}
const anyUnlocked = () => BOOKINGS.some(b => canCheckIn(b) && checkInOpen(b));

/* Which of this person's bookings is open for a scan right now. A released one
   counts: a late scan can still take the room back.                        */
function myOpenCheckIn(){
  return BOOKINGS.filter(b => canCheckIn(b) && checkInOpen(b)).sort((a,c) => a.from - c.from)[0] || null;
}

/* What that booking is actually worth telling somebody, which is not the same
   question. Once they have scanned there is nothing to say; once the room has
   been given to somebody else there is nothing to go and do.               */
function checkInNotice(){
  const b = myOpenCheckIn();
  if (!b) return null;
  if (b.status !== 'released') return { kind:'open', b };
  if (clashFor(b.room, S.now, b.to, b.id)) return null;      // somebody else has it now
  return { kind:'lost', b };                                 // free again, but still reclaimable
}

/* Only the people allowed to see a scan are told the mark. */
const visibleMark = b => canSeeScan(b) ? markFor(b) : 'scheduled';
function markPill(key){
  const m = MARKS[key];
  if (!m) return '<span class="pill flat">Booked</span>';
  return '<span class="mark ' + m.tone + '" title="' + esc(m.aria) + '">' +
    '<i aria-hidden="true">' + drawMark(m.icon) + '</i>' + m.label + '</span>';
}


/* ---- rooms and purposes people can type ---------------------------------- */
function resolveRoom(text){
  const t = String(text || '').trim().toLowerCase();
  if (!t) return null;
  return ROOMS.find(r => r.name.toLowerCase() === t)
      || ROOMS.find(r => r.id.toLowerCase() === t)
      || ROOMS.find(r => r.name.toLowerCase().startsWith(t))
      || ROOMS.find(r => r.name.toLowerCase().replace(/\s+/g,'').startsWith(t.replace(/\s+/g,'')))
      || ROOMS.find(r => r.name.toLowerCase().indexOf(t) >= 0)
      || null;
}
/* ---- holders the person has actually used --------------------------------
   The box does not hand out the church directory. A name is only ever offered
   back to the person who typed it, and only once they have typed it more than
   three times — at which point it has stopped being a one-off.              */
const HOLDER_THRESHOLD = 3;
let HOLDER_USES = {};
function noteHolder(by, name){
  const n = String(name || '').trim();
  if (!by || !n) return;
  HOLDER_USES[by] = HOLDER_USES[by] || {};
  HOLDER_USES[by][n] = (HOLDER_USES[by][n] || 0) + 1;
}
function suggestedHolders(by){
  const used = HOLDER_USES[by] || {};
  return Object.keys(used)
    .filter(n => used[n] > HOLDER_THRESHOLD)
    .sort((a, b) => used[b] - used[a]);
}

/* A holder who is not a Kharis account can be written down, but only somebody
   with an account can actually scan — so the booker is told either way.      */
/* Whose booking this is, as this viewer may be told.
 *
 * The API sends no name at all for a booking the person is not on — that is
 * the house rule about scan privacy, and it is kept on the API's side so a
 * screen cannot undo it. Which means every screen has to cope with not being
 * told, and say something sensible rather than falling over on a null.
 */
const bookerName = b => (b && b.by) || 'Another group';

/* Initials for the little round avatar. Two letters, or a dash when there is
   no name to make them from. */
function initialsOf(name){
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '\u2014';
  return parts.map(w => w[0]).join('').slice(0, 2).toUpperCase();
}

const knownPerson = n => !!PEOPLE.find(p => p.name.toLowerCase() === String(n||'').trim().toLowerCase());

/* every purpose anybody has used, so typing offers them without limiting to them */
function knownPurposes(){
  const seen = allDepartments().slice();
  BOOKINGS.concat(LATER, REQUESTS).forEach(b => { if (b.dept && seen.indexOf(b.dept) < 0) seen.push(b.dept); });
  SERIES.forEach(sr => { if (sr.dept && seen.indexOf(sr.dept) < 0) seen.push(sr.dept); });
  (S.user && S.user.depts || []).forEach(d => { if (seen.indexOf(d) < 0) seen.push(d); });
  return seen.sort();
}

/* ---- scheduled plans (a series booked once, repeating weekly) ------------ */
const WEEKDAYS = ['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
let SERIES = [];                            // from the API
let SERIES_WEEKS = [];                      // the bookings a plan produced, skipped weeks included

/* The weeks a term produces. They are real bookings in the database, so the
   portal reads them off the bookings rather than working them out again. */
function seriesOccurrences(sr){
  const weeks = SERIES_WEEKS
    .filter(b => Number(b.seriesId) === Number(sr.id));
  const out = [];
  for (let i = 1; i <= sr.weeks; i++){
    const on = sr.startDate ? shiftIso(sr.startDate, (i - 1) * 7) : null;
    const week = weeks.find(b => Number(b.seriesWeek) === i)
      || (on ? weeks.find(b => b.on === on) : null);
    out.push({
      week: i,
      on,
      date: week ? longDate(week.on) : (on ? longDate(on) : ''),
      booking: week || null,
      skipped: !!(week && week.status === 'cancelled'),
      missing: !week,
    });
  }
  return out;
}

/* ---- email --------------------------------------------------------------- */
let EMAILS = [];
let LOGS = [];
const EMAIL_KINDS = {
  booked:   'Booking confirmed',
  reminder: 'Reminder before the start',
  checkin:  'The room is open for checking in',
  request:  'Room request, and the answer to it',
  warning:  'Warning before a room is released',
  released: 'Room released',
  change:   'Booking moved or cancelled',
  approval: 'Approval asked for, given or refused',
  series:   'Scheduled plan confirmed',
  digest:   'Weekly plan, every Monday'
};
const DEFAULT_PREFS = { booked:true, reminder:true, checkin:true, request:true, warning:true, released:true, change:true, approval:true, series:true, digest:false };
PEOPLE.forEach(p => { if (!p.prefs) p.prefs = Object.assign({}, DEFAULT_PREFS); });
const personByName = n => PEOPLE.find(p => p.name === n);
function emailFor(name){
  const p = personByName(name);
  if (p && p.email) return p.email;
  return String(name || 'someone').toLowerCase().replace(/[^a-z]+/g,'.') + '@kharis.org';
}
function wants(name, kind){
  const p = personByName(name);
  const prefs = (p && p.prefs) || DEFAULT_PREFS;
  return prefs[kind] !== false;
}
/* ---- email ---------------------------------------------------------------
   The portal does not write the church's email any more. The Hub API sends
   it and keeps the record, which is the only way the church can answer 'did
   they ever get told' once the browser tab has been closed.

   What is left here is reading that record for the Email screen.          */

/* The three names the screens still call. They no longer send anything — the
   API does that as part of the booking, in the same breath. Kept so no screen
   has to know that changed, and so nothing is sent twice. */
const queueEmail   = () => null;
const requestEmail = () => null;
const bookingEmail = () => null;

/* The most the log sends in one go. The API's own limit; the screen says it
   only when it has actually been reached. */
const LOG_PAGE = 200;

/* The days of the month on screen that have something in the record, for the
   dots under the calendar. Asked of the record itself rather than worked out
   from the bookings the portal is holding: those are different questions, and
   the bookings answer was wrong. Ruth, 21 December: "there were logs on the
   12th but it wasnt counted for". Kept per month and per filter, so moving
   back a month or narrowing to one room asks again. */
let LOG_DAYS = [];
let LOG_DAYS_FOR = '';
async function refreshLogDays(month){
  const want = String(month || '').slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(want)) return false;
  const key = want + '|' + (S.logKind || 'all') + '|' + (S.logRoom || '');
  try {
    const out = await API.logDays(want, S.logKind || 'all', S.logRoom || '');
    LOG_DAYS = out.days || [];
    LOG_DAYS_FOR = key;
    return true;
  } catch (e) {
    /* A dot is not worth an error on the screen. Nothing is marked, which is
       the same as before anybody asked. */
    LOG_DAYS = [];
    LOG_DAYS_FOR = '';
    return false;
  }
}

/* What the portal has sent, newest first. The office's screen only. */
/* The building's record, newest first. The office's screen only. */
async function refreshLogs(){
  try {
    const out = await API.logs(S.logKind || 'all', S.logRoom || '', S.logDay || '');
    LOGS = out.logs || [];
    return true;
  } catch (e) {
    S.problem = e.message;
    LOGS = [];
    return false;
  }
}

async function refreshEmails(limit){
  try {
    const out = await API.emails(limit || S.mailLimit || 15);
    EMAILS = out.emails.map(e => ({
      id: e.id, kind: e.kind, toName: e.to, to: e.address, subject: e.subject,
      state: e.sent ? 'sent' : 'held',
      why: e.why,
      at: churchTime(e.at),
      on: churchDay(e.at),
    }));
    return true;
  } catch (e) {
    S.problem = e.message;
    return false;
  }
}

/* ---- the Utility log -------------------------------------------------------
   The Hub's second app: what the building costs to run. Meters, the numbers
   off them, who sends the bill and what it came to.

   The office only. That is the API's rule, not this file's — everything here
   is just what the API last said, and asking as anybody else gets nothing
   back to hold.                                                             */

/* The kinds are the church's own list, not this file's. Ruth, 30 December:
   "let them create their own utility section by a + symbol", and then "this
   should be empty, for them to put it themselves." So there is nothing here
   to start with, and nothing here to go stale either. */
let UTIL = {
  kinds: [],
  suppliers: [], meters: [], readings: [], bills: [],
  canKeepPhotos: true,
  loaded: false,
};

/* A utility written out. One the office added reads as it typed it; one
   nothing knows about reads as whatever it is called, which is better than
   an empty space. */
function utilWord(slug){
  const found = UTIL.kinds.find(k => k.slug === slug);
  return found ? found.name : String(slug || '');
}

/* The usual unit for each of the eight the Hub started with, offered when a
   meter is added. One the office added has none to offer, and types its own. The office can
   type anything over it — a gas meter in hundreds of cubic feet is a real
   thing and not one to argue with. */
const UTIL_UNITS = {
  electricity:'kWh', gas:'m³', water:'m³', oil:'litres',
  waste:'collections', internet:'', phone:'', other:''
};

/* Money. Kept everywhere as whole pence, written out once, here. */
function pounds(pence, round){
  const neg = pence < 0, n = Math.abs(Number(pence) || 0);
  const whole = round ? Math.round(n / 100) : Math.floor(n / 100);
  const out = '£' + whole.toLocaleString('en-GB') +
    (round ? '' : '.' + pad2(n % 100));
  return (neg ? '−' : '') + out;
}

/* A meter reading, written the way a person writes a long number. */
const units = (n, unit) => (n === null || n === undefined ? '—'
  : Number(n).toLocaleString('en-GB', { maximumFractionDigits: 3 }) +
    (unit ? ' ' + unit : ''));

const meterById   = id => UTIL.meters.find(m => m.id === id) || null;
const supplierById = id => UTIL.suppliers.find(s => s.id === id) || null;

/* One meter's readings, newest first, with the removed ones last. */
const readingsOf = id => UTIL.readings.filter(r => r.meter === id)
  .sort((a, b) => (a.status === b.status ? (a.on < b.on ? 1 : -1)
                                         : a.status === 'ok' ? -1 : 1));

const billsThatStand = () => UTIL.bills.filter(b => b.status === 'ok');
const billsUnpaid = () => billsThatStand().filter(b => !b.paid)
  .sort((a, b) => String(a.due || a.to) < String(b.due || b.to) ? -1 : 1);

/* How many days ago, in words a person would use. */
function daysAgoWords(n){
  if (n === null || n === undefined) return 'never';
  if (n <= 0) return 'today';
  if (n === 1) return 'yesterday';
  if (n < 31) return n + ' days ago';
  const months = Math.round(n / 30);
  return months <= 1 ? 'about a month ago' : 'about ' + months + ' months ago';
}

/* A meter nobody has been near for this long is the thing the overview
   leads with. A church reads its meters monthly at best. */
const READING_OVERDUE_DAYS = 45;
const metersToRead = () => UTIL.meters.filter(m => m.status === 'in-use' &&
  (m.lastDaysAgo === null || m.lastDaysAgo >= READING_OVERDUE_DAYS));

/* What the church has been billed for a stretch of days, by utility. Removed
   bills are not money anybody paid, so they count for nothing. */
function spendSince(iso){
  const out = {};
  billsThatStand().forEach(b => {
    if (iso && b.to < iso) return;
    out[b.utility] = (out[b.utility] || 0) + b.pence;
  });
  return out;
}
const totalOf = spend => Object.keys(spend).reduce((n, k) => n + spend[k], 0);

/* The twelve months back from today, oldest first, as a bill chart reads
   them. A bill is counted in the month it finishes, which is the month the
   church was billed for it. */
function billMonths(back){
  const months = [];
  const d = dateOf(TODAY_ISO);
  d.setDate(1);
  for (let i = (back || 12) - 1; i >= 0; i--){
    const m = new Date(d.getFullYear(), d.getMonth() - i, 1);
    months.push({
      key: m.getFullYear() + '-' + pad2(m.getMonth() + 1),
      label: MONTHS[m.getMonth()].slice(0, 3),
      year: m.getFullYear(),
      pence: 0,
    });
  }
  const at = {};
  months.forEach(m => { at[m.key] = m; });
  billsThatStand().forEach(b => {
    const key = String(b.to).slice(0, 7);
    if (at[key]) at[key].pence += b.pence;
  });
  return months;
}

async function refreshUtilities(){
  try {
    const out = await API.utilities(S.utilKind || '');
    UTIL = {
      kinds: out.kinds || UTIL.kinds,
      suppliers: out.suppliers || [],
      meters: out.meters || [],
      readings: out.readings || [],
      bills: out.bills || [],
      canKeepPhotos: out.canKeepPhotos !== false,
      loaded: true, problem: '', setup: false,
    };
    return true;
  } catch (e) {
    S.problem = e.message;
    /* Not emptied. A screen that loses everything the moment the network
       hiccups is worse than one showing a number a minute old.
     *
     * What is kept is WHY. Ruth, 30 December, sat looking at "Getting the
     * log..." with nothing behind it: a screen that cannot say what went
     * wrong is indistinguishable from one that has hung. `setup` is the
     * API saying the database step has not been run, which is a job
     * somebody has to go and do, not a fault to wait out. */
    UTIL.loaded = true;
    UTIL.problem = e.message || 'The log could not be read.';
    UTIL.setup = !!(e.body && e.body.setup);
    return false;
  }
}

/* ---- where the building actually lives -----------------------------------
   Nowhere in this browser. Every booking, request, person and room is in the
   church's database, and this file holds only whatever the API last said.

   That is the whole change. The prototype kept the building in localStorage,
   which meant two people on two phones saw two different buildings and
   clearing your browser emptied the church. Now the browser keeps exactly two
   things: the pass that says who you are, which api.js looks after, and which
   view you had open, which is nobody's business but yours.                 */

const VIEW_KEY = 'spurgeons-portal-view';

/* Your own conveniences — the screen you were on, how you had the register
   filtered. Losing these is a small annoyance and never a lost booking, so
   a browser that refuses to store them is not a problem worth reporting. */
function saveView(){
  try {
    localStorage.setItem(VIEW_KEY, JSON.stringify({
      page: S.page || null, reg: S.reg, calDay: S.calDay, mailLimit: S.mailLimit,
      prayShow: S.prayShow, prayQ: S.prayQ,
    }));
  } catch (e){ /* a private window, or storage turned off */ }
}
function loadView(){
  try {
    const v = JSON.parse(localStorage.getItem(VIEW_KEY) || 'null');
    if (!v) return;
    if (v.page) S.page = v.page;
    if (v.reg) S.reg = Object.assign(S.reg, v.reg);
    if (v.calDay) S.calDay = v.calDay;
    if (v.prayShow) S.prayShow = v.prayShow;
    if (v.prayQ) S.prayQ = v.prayQ;
    if (v.mailLimit) S.mailLimit = v.mailLimit;
  } catch (e){ /* nothing kept, which is survivable */ }
}
/* The old name, kept so every screen that calls it still works. The building
   is never saved from here any more — only how you were looking at it. */
const saveState = saveView;

/* ---- asking the API for the building -------------------------------------
   One request. The screens draw from what comes back and ask again after
   anything changes, so what is on screen is what is in the database rather
   than what this browser remembers.                                       */

/* Turn one answer from the API into the lists the screens read. */
function takeBuilding(state){
  TODAY_ISO  = state.today;
  THIS_YEAR  = Number(String(state.today).slice(0, 4)) || THIS_YEAR;
  const clockWasUnknown = !S.now;
  S.now      = state.now;
  S.nowBase  = state.now; S.nowAt = Date.now();   // so the clock runs on between answers
  S.todayNum = dateOf(state.today).getDate();
  S.dayLabel = longDate(state.today);
  /* The clock has arrived, so any form still sitting on a fixed hour can
     be brought to it. Here rather than on opening a screen, because on a
     fresh load the screen is drawn first and the check would run while the
     time of day was still unknown. */
  if (clockWasUnknown && typeof formsFollowTheClock === 'function') formsFollowTheClock();

  S.zone            = state.settings.zone || '';
  S.graceMin        = state.settings.graceMin;
  S.openEarlyMin    = state.settings.openEarlyMin;
  S.remindMin       = state.settings.remindMin;
  S.officeEmail     = state.settings.officeEmail || '';
  S.officePhone     = state.settings.officePhone || '';
  S.requestKeepDays = state.settings.requestKeepDays;
  S.registerKeepDays = state.settings.registerKeepDays;
  // The longest one time of prayer may be. The office sets it; four hours
  // until it has.
  S.prayMaxMin = Number(state.settings.prayerMaxMin) || 24 * 60;

  ROOMS       = state.rooms || [];
  RETIRED_ROOMS = state.retiredRooms || [];
  CLOSED_ROOMS = (state.closedRooms || []);
  DEPARTMENTS = state.departments || [];
  BRANCHES    = state.branches || [];
  PEOPLE      = (state.people || []).map(numberId);
  REQUESTS    = (state.requests || []).map(q =>
                  Object.assign({}, numberId(q), { when: longDate(q.on) }));
  SERIES      = (state.recurring || []).map(s => ({
    id: s.id, room: s.room, dept: s.dept || '',
    weekday: WEEKDAYS[(Number(s.weekday) || 1) - 1] || String(s.weekday),
    from: typeof s.from === 'number' ? s.from : toMin(s.from),
    to: typeof s.to === 'number' ? s.to : toMin(s.to),
    startDate: s.startDate, weeks: s.weeks, by: s.by,
  }));
  PRAYER      = (state.prayer || []).map(numberId);
  PRAYER_EVER = state.prayerEver || null;
  PRAYER_READY = state.prayerReady !== false;

  const all = (state.bookings || []).map(b =>
                Object.assign({}, numberId(b), { when: longDate(b.on) }));
  // A cancelled week stays on its plan. It does not go back on the calendar.
  const standing = all.filter(b => b.status !== 'cancelled');
  BOOKINGS = standing.filter(b => b.on === TODAY_ISO);
  LATER    = standing.filter(b => b.on !== TODAY_ISO);
  SERIES_WEEKS = all.filter(b => b.seriesId != null);
  /* How far the diary in memory reaches. The prayer form says 'we will check
     when you send this' outside it rather than implying a room is free. */
  KNOWN_FROM = (state.window && state.window.from) || '';
  KNOWN_TO   = (state.window && state.window.to) || '';

  // The forms start on today and on a room that exists, rather than on a
  // room the prototype happened to have.
  const firstRoom = (ROOMS[0] && ROOMS[0].id) || '';
  /* On a day that still has room in it, and at times that have not gone. */
  const todayLeft = openingTimes(TODAY_ISO);
  const openOn = todayLeft ? S.dayLabel : longDate(shiftIso(TODAY_ISO, 1));
  const openAt = todayLeft || openingTimes(shiftIso(TODAY_ISO, 1));
  if (!S.form.room) {
    /* On a room that can be had then, for the same reason as the times. */
    const openIso = todayLeft ? TODAY_ISO : shiftIso(TODAY_ISO, 1);
    const open = ROOMS.find(r => !holdsRoom(r.id, openIso, toMin(openAt.from), toMin(openAt.to)));
    S.form.room = open ? open.id : firstRoom; S.form.day = openOn;
    S.form.from = openAt.from; S.form.to = openAt.to;
  }
  if (!S.ask.room) {
    S.ask.room = firstRoom; S.ask.day = openOn;
    S.ask.from = openAt.from; S.ask.to = openAt.to;
  }
  if (!S.plan.room) { S.plan.room = firstRoom; }
  // Prayer starts on today, in the first room somebody could pray in then,
  // so it does not open by turning them away. With none free it is the first
  // room the church has, and the form says what is wrong. Ruth, 11
  // December: 'wherever there is room' came off the list, because a room
  // that nobody named cannot be counted against its seats.
  if (!S.pray.day) S.pray.day = TODAY_ISO;
  if (!S.pray.room) {
    const open = roomsToPrayIn(S.pray.day, toMin(S.pray.from), toMin(S.pray.to))[0];
    S.pray.room = open ? open.room.id : firstRoom;
  }

  S.problem = null;
}

/* Ask for the building. `window` lets the register look at any day there has
   ever been one without dragging the whole year back every time. */
async function refreshBuilding(window){
  S.loading = true;
  try {
    const state = await API.state(window && window.from, window && window.to);
    takeBuilding(state);
    S.missed = 0;
    /* Links already made come back, so one made last week is still on the
       screen this week rather than being made all over again. Failing to get
       them is not a reason to fail the refresh — the screen offers to make
       one instead. */
    API.myLinks().then(out => rememberLinks(out.links)).catch(() => {});
    /* The office is told this minute's door codes. A member is refused, which
       is the point, so the refusal is swallowed. */
    if (isAdmin()) {
      API.doorCodes()
        .then(out => { DOOR = { codes: out.codes, secondsLeft: out.secondsLeft, at: Date.now() }; })
        .catch(() => {});
    }
    return true;
  } catch (e) {
    S.problem = e.message;
    S.missed = (S.missed || 0) + 1;
    if (e.signedOut) S.user = null;
    return false;
  } finally {
    S.loading = false;
  }
}


