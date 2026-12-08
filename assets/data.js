/* Spurgeons Portal — data layer.
   One sample Wednesday (11 March) so every role is looking at the same bookings. */

const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];

const S = {
  graceMin: 15,            // the grace period the church sets — admin can change it
  openEarlyMin: 5,         // check-in opens this many minutes before the start
  remindMin: 60,           // how long before the start the reminder email goes out
  now: 11 * 60 + 5,        // 11:05 on the sample day
  todayNum: 11,            // and the 11th of March, for anything counted in days
  regDay: null,            // which day the register is showing (null = today)
  pickMonth: null,         // which month the date picker is open on
  dayLabel: 'Wednesday 11 March',
  user: null,              // the signed-in account
  uid: 100,
  // what the two booking forms start out holding
  form: { room:'r2', day:'Wednesday 11 March', from:'19:00', to:'21:00', dept:'Youth', holder:'', repeat:false },
  ask:  { room:'r2', typedRoom:'', day:'Saturday 14 March', from:'10:00', to:'12:00',
          dept:'', holder:'', detail:'' },
  plan: { room:'r5', weekday:'Wednesday', from:'18:00', to:'20:00', dept:'Youth', weeks:6, startDay:11, preview:null },
  // the long lists are filtered and paged, because a real building has hundreds
  reg: { q:'', mark:'', room:'', limit:40 },
  calDay: null,            // which week the calendar is showing (null = this one)
  regOpen: null,           // the booking whose details are open
  regSel: {},              // the bookings an admin has picked
  mailLimit: 15
};
const PAGE = 40;

/* Filter a list of bookings the way the register bar asks for. */
function filterBookings(list, f){
  const q = (f.q || '').trim().toLowerCase();
  return list.filter(b => {
    if (f.room && b.room !== f.room) return false;
    if (f.mark && markFor(b) !== f.mark) return false;
    if (!q) return true;
    return (roomById(b.room).name + ' ' + b.dept + ' ' + b.by + ' ' + hhmm(b.from) + ' ' +
            '').toLowerCase().indexOf(q) >= 0;
  });
}

/* ---- accounts that can actually sign in ---------------------------------- */
/* One demo account for showing the portal to anybody. Everything else is a real
   account and is refused until an Owner adds it on the People screen.          */
const ACCOUNTS = [
  { email:'demo@kharis.org',   name:'Demo Leader', role:'leader', depts:['Youth','Alpha','Prayer'],
    method:'code', demo:true },
  { email:'member@kharis.org', name:'Demo Member', role:'member', depts:[],
    method:'code', demo:true },
  { email:'admin@kharis.org',  name:'Demo Admin',  role:'admin',  depts:[],
    method:'password', password:'demo', demo:true },
  /* The owner's own account. The password here is a placeholder, because this
     code is public — the real one lives in Kharis Login, not in a file.     */
  { email:'tech@kharis.org',   name:'Ruth Hilary', role:'owner',  depts:[],
    method:'password', password:'change-me' }
];
const accountFor = email => ACCOUNTS.find(a => a.email.toLowerCase() === String(email).trim().toLowerCase());

const ROLE_LABEL = { member:'Member', leader:'Group leader', admin:'Admin', owner:'Owner' };
const isAdmin = () => S.user && (S.user.role === 'admin' || S.user.role === 'owner');
const isLeader = () => S.user && (S.user.role === 'leader' || isAdmin());

/* ---- the departments of the church ---------------------------------------
   The real list, as the church keeps it. An admin ticks whichever of these run
   a room; anything the list does not cover can be written in and is kept with
   the rest from then on.                                                     */
const DEPARTMENTS = [
  'Administration', "Children's Department", 'Design', 'Drama', 'Hospitality',
  'Host Team', 'Tech Team', 'Guest Relations Team', 'Production', 'Music',
  'Follow Up', 'New Believers', 'Evangelism', 'Sanctuary Keepers', 'Set-up',
  'Social Media', 'Sound', 'Uniform', 'Ushers', 'Welfare',
  'Photography', 'K-Music', 'Security', 'Spoken Word'
];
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
let ROOMS = [
  { id:'main', name:'Main Hall', seats:300, facilities:'sound, screen', may:'admins' },
  { id:'r2',   name:'Room 2',    seats:40,  facilities:'screen',        may:'any'    },
  { id:'r4',   name:'Room 4',    seats:30,  facilities:'—',             may:["Children's Department", 'Music'] },
  { id:'hb',   name:'Hall B',    seats:120, facilities:'sound',         may:'any'    },
  { id:'r5',   name:'Room 5',    seats:15,  facilities:'—',             may:'any'    }
];
/* House rule: nothing is booked until the office says yes — a member's room,
   a group leader's, a pastor's. An admin is the office, so an admin's own
   booking is approved as it is made, and their name is on the decision.     */
const needsApproval = () => !isAdmin();
const roomById = id => ROOMS.find(r => r.id === id);

/* ---- today's bookings ---------------------------------------------------- */
/* status: booked | in-use | released | pending   */
let BOOKINGS = [
  { id:1,  room:'r5',   from:450, to:540,  dept:'Prayer', by:'Esther Nwosu',   status:'in-use', checkInAt:452 },
  { id:2,  room:'main', from:540, to:600,  dept:'Setup',  by:'Samuel Boateng', status:'in-use', checkInAt:562 },
  { id:3,  room:'r4',   from:540, to:630,  dept:'Kids',   by:'Daniel Okoro',   status:'released' },
  { id:4,  room:'r2',   from:510, to:600,  dept:'Choir',  by:'Mary Thompson',  status:'in-use', checkInAt:513 },
  { id:5,  room:'hb',   from:540, to:630,  dept:'Alpha',  by:'Demo Leader',   status:'released' },
  { id:6,  room:'main', from:600, to:690,  dept:'Kids',   by:'Daniel Okoro',   status:'in-use', checkInAt:609 },
  { id:7,  room:'r2',   from:600, to:720,  dept:'Alpha',  by:'Demo Leader',   status:'in-use', checkInAt:601, holder:'Joy Mensah' },
  { id:8,  room:'r4',   from:660, to:720,  dept:'Prayer', by:'Demo Leader',   status:'booked'   },
  { id:9,  room:'hb',   from:660, to:780,  dept:'Youth',  by:'Joy Mensah',     status:'in-use', checkInAt:663 },
  { id:10, room:'r5',   from:720, to:810,  dept:'Kids',   by:'Daniel Okoro',   status:'booked'   },
  { id:11, room:'r2',   from:840, to:960,  dept:'Kids',   by:'Daniel Okoro',   status:'booked'   },
  { id:12, room:'main', from:1140,to:1230, dept:'Prayer', by:'Esther Nwosu',   status:'booked'   },
  { id:13, room:'r2',   from:1140,to:1260, dept:'Choir',  by:'Mary Thompson',  status:'booked'   },
  { id:14, room:'hb',   from:1140,to:1260, dept:'Youth',  by:'Demo Leader',   status:'booked', repeat:'weekly' },
  { id:15, room:'r5',   from:670, to:715,  dept:'Bible study', by:'Demo Member', status:'booked', fromRequest:35 }
];

/* bookings on the other days of the week — what the calendar is made of */
let LATER = [
  { id:20, when:'Friday 13 March',  from:1080, to:1200, room:'hb', dept:'Choir', status:'pending', by:'Demo Leader' },
  { id:21, when:'Saturday 14 March',from:540,  to:660,  room:'r4', dept:'Kids',  status:'booked',  by:'Demo Leader', repeat:'weekly' },
  { id:22, when:'Monday 9 March',    from:600,  to:720,  room:'r2',   dept:'Prayer',       status:'booked', by:'Esther Nwosu' },
  { id:23, when:'Monday 9 March',    from:1140, to:1260, room:'hb',   dept:'Alpha',        status:'booked', by:'Demo Leader' },
  { id:24, when:'Tuesday 10 March',  from:600,  to:720,  room:'r4',   dept:'Kids',         status:'booked', by:'Daniel Okoro' },
  { id:25, when:'Tuesday 10 March',  from:1140, to:1290, room:'main', dept:'Choir',        status:'booked', by:'Mary Thompson' },
  { id:26, when:'Thursday 12 March', from:660,  to:780,  room:'r5',   dept:'Bible study',  status:'booked', by:'Demo Member' },
  { id:27, when:'Thursday 12 March', from:1080, to:1260, room:'hb',   dept:'Youth',        status:'booked', by:'Joy Mensah' },
  { id:28, when:'Friday 13 March',   from:600,  to:690,  room:'r4',   dept:'Setup',        status:'booked', by:'Samuel Boateng' },
  { id:29, when:'Saturday 14 March', from:840,  to:1020, room:'main', dept:'Wedding rehearsal', status:'booked', by:'Samuel Boateng' },
  { id:40, when:'Sunday 15 March',   from:540,  to:780,  room:'main', dept:'Service',      status:'booked', by:'Samuel Boateng' },
  { id:41, when:'Sunday 15 March',   from:600,  to:720,  room:'r4',   dept:'Kids',         status:'booked', by:'Daniel Okoro' },
  { id:42, when:'Sunday 15 March',   from:600,  to:720,  room:'r2',   dept:'Youth',        status:'booked', by:'Joy Mensah' }
];

/* ---- requests ------------------------------------------------------------
   A member cannot book a room. They ask for one, say what it is for in their
   own words, and an admin answers with a decision and a note. Until then the
   request sits at 'processing', which is what the member sees.              */
const REQ = {
  processing: { label:'Processing', tone:'held', icon:'dots'  },
  waiting:    { label:'Waiting list', tone:'held', icon:'ring' },
  approved:   { label:'Approved',  tone:'free', icon:'tick'  },
  declined:   { label:'Declined',  tone:'gone', icon:'cross' }
};
let REQUESTS = [
  { id:30, room:'hb', when:'Saturday 14 March', from:840,  to:1020, dept:'Youth', by:'Joy Mensah',
    status:'processing', detail:'Youth social before the evening service.', note:'' },
  { id:31, room:'hb', when:'Saturday 14 March', from:900,  to:1080, dept:'Choir', by:'Mary Thompson',
    status:'processing', detail:'Rehearsal for the Christmas service.', note:'' },
  { id:32, room:'r2', when:'Saturday 14 March', from:600,  to:720,  dept:"Men's breakfast", by:'Demo Member',
    status:'processing', holder:'Demo Member',
    detail:'About fifteen of us, once a month. We bring our own food and clear up afterwards.', note:'' },
  { id:35, room:'r5', when:'Wednesday 11 March', from:670, to:715, dept:'Bible study', by:'Demo Member',
    status:'approved', holder:'Demo Member', detail:'Eight or nine of us, straight after the Alpha course.',
    note:'Yes, Room 5 is yours. The key is on the hook in the office.', ruledBy:'Samuel Boateng',
    ruledDay:11 },
  { id:34, room:'main', when:'Sunday 15 March', from:840, to:960, dept:'Baby shower', by:'Esther Nwosu',
    status:'waiting', detail:'For my daughter, about forty people.',
    note:'Main Hall is held for the service until the trustees decide. I will come back to you on Monday.',
    ruledBy:'Samuel Boateng' },
  { id:33, room:'r5', when:'Friday 13 March',   from:1140, to:1260, dept:'Bible study', by:'Demo Member',
    status:'approved', holder:'Demo Member', detail:'A small group, eight or nine people.',
    note:'Yes, that is fine. Speak to Samuel about the key on the night.', ruledBy:'Samuel Boateng',
    ruledDay:10 },
  /* answered three weeks ago — the portal drops this one on its own */
  { id:36, room:'r2', when:'Wednesday 18 February', from:600, to:720, dept:'Toddler group', by:'Mary Thompson',
    status:'approved', detail:'Our usual Wednesday morning.', note:'Yes, as always.',
    ruledBy:'Samuel Boateng', ruledDay:-7 }
];
/* An answered request is kept for a fortnight and then goes, for good. The
   booking it made is the record; the request is just the conversation that
   led to it, and nobody needs a year of those on their screen. One still
   waiting, or on the waiting list, is live and stays until it is answered. */
const REQUEST_KEEP_DAYS = 14;
const MARCH_DAYS = 31;
function dayNumberOf(label){
  const m = /(\d+)\s+(March|April)/.exec(String(label || ''));
  if (!m) return null;
  return +m[1] + (m[2] === 'April' ? MARCH_DAYS : 0);
}
const answered = q => q.status === 'approved' || q.status === 'declined';
function requestAge(q){
  const ruled = q.ruledDay != null ? q.ruledDay : dayNumberOf(q.when);
  return ruled == null ? 0 : S.todayNum - ruled;
}
function pruneRequests(){
  const before = REQUESTS.length;
  REQUESTS = REQUESTS.filter(q => !answered(q) || requestAge(q) <= REQUEST_KEEP_DAYS);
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
const TODAY_ISO = '2026-03-11';
const WDAY = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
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
         (d.getFullYear() !== dateOf(TODAY_ISO).getFullYear() ? ' ' + d.getFullYear() : '');
}
const shortDate = iso => { const d = dateOf(iso); return d.getDate() + ' ' + MONTHS[d.getMonth()].slice(0,3); };
function isoFromLabel(label){
  // 'Monday 9 March' and friends, within the sample year
  const m = /(\d+)\s+([A-Za-z]+)/.exec(String(label || ''));
  if (!m) return null;
  const mi = MONTHS.findIndex(x => x.toLowerCase() === m[2].toLowerCase());
  if (mi < 0) return null;
  return dateOf(TODAY_ISO).getFullYear() + '-' + pad2(mi + 1) + '-' + pad2(+m[1]);
}

/* ---- the week the calendar shows ----------------------------------------
   One sample week with Wednesday 11 March in the middle of it.             */
const CAL_WEEK = [
  { key:'Mon', num:9,  label:'Monday 9 March' },
  { key:'Tue', num:10, label:'Tuesday 10 March' },
  { key:'Wed', num:11, label:'Wednesday 11 March' },
  { key:'Thu', num:12, label:'Thursday 12 March' },
  { key:'Fri', num:13, label:'Friday 13 March' },
  { key:'Sat', num:14, label:'Saturday 14 March' },
  { key:'Sun', num:15, label:'Sunday 15 March' }
];
const DAYS = CAL_WEEK.map(d => d.key);

/* Everything on one day, whichever list it is being kept in. */
function calendarEntries(label){
  const out = [];
  if (label === S.dayLabel) BOOKINGS.forEach(b => out.push(b));
  LATER.filter(b => b.when === label).forEach(b => out.push(b));
  return out.sort((a, b) => a.from - b.from || a.room.localeCompare(b.room));
}

/* ---- the building's history ---------------------------------------------
   A church that has been running for a year has a year of bookings behind it,
   and the register is where somebody goes to look one up. This is that year:
   worked out from the date rather than stored, so it is the same every time
   the portal starts and costs nothing to keep.                             */
let DELETED = {};
const HISTORY_DAYS = 400;
const HIST_ROOMS = ['main','r2','r4','hb','r5'];
const HIST_DEPTS = ['Kids','Youth','Choir','Prayer','Alpha','Setup','Bible study','Men\u2019s breakfast'];
const HIST_WHO   = ['Daniel Okoro','Mary Thompson','Joy Mensah','Esther Nwosu','Demo Leader','Samuel Boateng'];
function histSeed(iso, n){
  let h = 2166136261;
  const seed = iso + '|' + n;
  for (let i = 0; i < seed.length; i++){ h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0);
}
/* What was booked on a day gone by. Sundays are busy, Mondays are quiet. */
function historyFor(iso){
  const d = dateOf(iso);
  const dow = d.getDay();
  const how = dow === 0 ? 5 : dow === 3 ? 4 : dow === 6 ? 3 : dow === 1 ? 1 : 2;
  const out = [];
  for (let n = 0; n < how; n++){
    const h = histSeed(iso, n);
    const room = HIST_ROOMS[(h >>> 2) % HIST_ROOMS.length];
    const start = 540 + ((h >>> 5) % 11) * 60;              // 09:00 to 19:00, on the hour
    const len = [60, 90, 120][(h >>> 9) % 3];
    const by = HIST_WHO[(h >>> 13) % HIST_WHO.length];
    const dept = HIST_DEPTS[(h >>> 17) % HIST_DEPTS.length];
    const roll = (h >>> 21) % 100;                           // what became of it
    let status = 'in-use', checkInAt = start + ((h >>> 24) % 6);
    if (roll < 9){ status = 'released'; checkInAt = undefined; }        // nobody came
    else if (roll < 16) checkInAt = start + S.graceMin + 1 + ((h >>> 26) % 9);   // late
    const b = { id: 100000 + histSeed(iso, n) % 90000, on:iso, when:longDate(iso),
                room, from:start, to:start + len, dept, by, status };
    if (checkInAt != null) b.checkInAt = checkInAt;
    if (DELETED[b.id]) continue;
    if (out.some(x => x.room === b.room && b.from < x.to && b.to > x.from)) continue;  // no double-booking
    out.push(b);
  }
  return out.sort((a, b) => a.from - b.from);
}

/* Every booking on one day, whichever list it lives in: today's, the rest of
   this week's, or the year behind us. */
function bookingsOn(iso){
  if (iso === TODAY_ISO) return BOOKINGS.slice();
  const later = LATER.filter(b => (b.on || isoFromLabel(b.when)) === iso);
  if (later.length) return later;
  const back = (dateOf(TODAY_ISO) - dateOf(iso)) / 86400000;
  if (back > 0 && back <= HISTORY_DAYS) return historyFor(iso);
  return [];
}
/* A booking an admin has deleted. The day behind us is worked out rather than
   stored, so a deletion has to be remembered separately or the entry would
   come back the next time the day was asked for.                           */
function deleteBookings(ids){
  let n = 0;
  ids.forEach(id => {
    if (DELETED[id]) return;
    DELETED[id] = true; n++;
    let i = BOOKINGS.findIndex(b => b.id === id);
    if (i >= 0) BOOKINGS.splice(i, 1);
    i = LATER.findIndex(b => b.id === id);
    if (i >= 0) LATER.splice(i, 1);
  });
  return n;
}
const hasBookingsOn = iso => bookingsOn(iso).length > 0;
const EARLIEST_ISO = () => shiftIso(TODAY_ISO, -HISTORY_DAYS);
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
let PEOPLE = [
  { id:1, name:'Ruth Hilary',    email:'tech@kharis.org',    role:'owner',  dept:'—',                    signsIn:true  },
  { id:2, name:'Demo Leader',    email:'demo@kharis.org',    role:'leader', dept:'Youth, Alpha, Prayer', signsIn:true, demo:true },
  { id:8, name:'Demo Member',    email:'member@kharis.org',  role:'member', dept:'—',                    signsIn:true, demo:true },
  { id:9, name:'Demo Admin',     email:'admin@kharis.org',   role:'admin',  dept:'—',                    signsIn:true, demo:true },
  { id:3, name:'Samuel Boateng', email:'samuel@kharis.org',  role:'admin',  dept:'—',                    signsIn:false },
  { id:4, name:'Daniel Okoro',   email:'daniel@kharis.org',  role:'leader', dept:'Kids',                 signsIn:false },
  { id:5, name:'Mary Thompson',  email:'mary@kharis.org',    role:'leader', dept:'Choir',                signsIn:false },
  { id:6, name:'Joy Mensah',     email:'joy@kharis.org',     role:'leader', dept:'Youth',                signsIn:false },
  { id:7, name:'Esther Nwosu',   email:'esther@kharis.org',  role:'leader', dept:'Prayer',               signsIn:false }
];

/* ---- reports ------------------------------------------------------------- */
const USAGE = [
  { room:'Main Hall', seats:300, typical:240, pct:86 },
  { room:'Room 2',    seats:40,  typical:29,  pct:71 },
  { room:'Hall B',    seats:120, typical:52,  pct:44 },
  { room:'Room 4',    seats:30,  typical:7,   pct:22 },
  { room:'Room 5',    seats:15,  typical:2,   pct:12 }
];
const NOSHOWS = [
  { dept:'Kids',   booked:22, missed:5 },
  { dept:'Youth',  booked:18, missed:1 },
  { dept:'Choir',  booked:12, missed:4 },
  { dept:'Alpha',  booked:9,  missed:2 },
  { dept:'Prayer', booked:14, missed:0 }
];
const BUSIEST = [
  { slot:'Sunday 09:00 – 13:00', pct:97 }, { slot:'Wednesday 19:00 – 21:00', pct:88 },
  { slot:'Friday 18:00 – 20:00', pct:64 }, { slot:'Tuesday 10:00 – 12:00',  pct:41 },
  { slot:'Monday 14:00 – 16:00', pct:18 }
];

/* ---- helpers ------------------------------------------------------------- */
const hhmm = m => String(Math.floor(m / 60)).padStart(2,'0') + ':' + String(m % 60).padStart(2,'0');
const toMin = v => { const [h,m] = String(v).split(':').map(Number); return (h||0)*60 + (m||0); };
const esc = s => String(s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const live = () => BOOKINGS.filter(b => b.status === 'booked' || b.status === 'in-use');
const mine = () => S.user ? BOOKINGS.filter(b => b.by === S.user.name) : [];

function roomState(roomId){
  const b = live().find(x => x.room === roomId && x.from <= S.now && x.to > S.now);
  if (!b){
    const next = live().filter(x => x.room === roomId && x.from > S.now).sort((a,c) => a.from - c.from)[0];
    return { kind:'free', until: next ? next.from : null, next };
  }
  return { kind: b.status === 'in-use' ? 'inuse' : 'held', booking:b, until:b.to };
}
function stateLine(st){
  if (st.kind === 'free')  return st.until ? 'Free until ' + hhmm(st.until) : 'Free all day';
  if (st.kind === 'inuse') return 'In use till ' + hhmm(st.until) + ' · ' + st.booking.dept;
  return 'Busy till ' + hhmm(st.until) + ' · ' + st.booking.dept;
}
/* Who a room is normally run by. An admin is the office, so the question does
   not apply to them; for everybody else it decides what the Rooms list says
   about a room, not whether they may ask for it — the office decides that.  */
function mayBook(room, dept){
  if (isAdmin()) return true;
  if (room.may === 'admins') return false;
  if (room.may === 'any') return true;
  return room.may.includes(dept);
}
function mayLine(room){
  if (room.may === 'admins') return 'Admins only';
  if (room.may === 'any') return 'Any group leader';
  return room.may.join(' and ');
}
const clashFor = (roomId, from, to, ignoreId) =>
  live().find(b => b.room === roomId && b.id !== ignoreId && from < b.to && to > b.from);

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
/* Anybody named on the booking may check it in — the booker, the holder of
   somebody who accepted the invite. Nobody else, invite link or not.        */
const canCheckIn = b => !!b && !!S.user && (isAdmin() || onBooking(b, S.user.name));

/* ---- invite links -------------------------------------------------------- */
function tokenFrom(seed, len){
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++){ h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
  const A = 'abcdefghijkmnpqrstuvwxyz23456789';
  let out = '';
  for (let i = 0; i < (len || 8); i++){ h = Math.imul(h ^ (h >>> 13), 16777619); out += A[(h >>> 0) % A.length]; }
  return out;
}
const inviteToken = id => tokenFrom('kharis-invite|' + id, 8);
const inviteHash = b => '#invite-' + b.id + '-' + inviteToken(b.id);
function portalBase(){
  return (typeof location !== 'undefined')
    ? location.origin + location.pathname : 'http://localhost:8777/';
}
const inviteUrl = b => portalBase() + inviteHash(b);

/* ---- the shareable calendar ----------------------------------------------
   One link to the week you are looking at — your own meetings, or the whole
   building if you are an admin. It needs no account, and it shows the room,
   the time and what the room is for: never a name, never a scan, and never a
   booking still waiting for the office.                                     */
const calendarToken = scope => tokenFrom('kharis-calendar|' +
  (!scope || scope.kind === 'building' ? 'spurgeons' : 'who|' + scope.name), 10);
const calendarHash = scope => '#calendar-' + calendarToken(scope);
const calendarUrl = scope => portalBase() + calendarHash(scope);
/* Read a link back into the calendar it opens. */
function calendarScopeFor(token){
  if (token === calendarToken({ kind:'building' })) return { kind:'building' };
  const p = PEOPLE.find(x => calendarToken({ kind:'person', name:x.name }) === token);
  return p ? { kind:'person', name:p.name } : null;
}
function bookingByInvite(id, token){
  const b = BOOKINGS.find(x => x.id === +id) || LATER.find(x => x.id === +id);
  return (b && inviteToken(b.id) === token) ? b : null;
}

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
  /* A plan of the room, drawn in the church's violet on a pale tint of it, like
     the floor plans by the doors. Each room gets its own layout and its own
     shade, so they are still told apart at a glance.                          */
  const paper = ['#F4F1F8', '#EFEBF6', '#F6F3FA', '#EBE6F2', '#F2EEF8'][h % 5];
  const ink = '#630ED4';
  const variant = h % 3;
  const inner = variant === 0
      ? '<rect x="40" y="62" width="80" height="22" rx="3"/><circle cx="34" cy="73" r="7"/><circle cx="126" cy="73" r="7"/>'
      : variant === 1
      ? '<rect x="26" y="60" width="32" height="12" rx="2"/><rect x="66" y="60" width="32" height="12" rx="2"/>' +
        '<rect x="106" y="60" width="32" height="12" rx="2"/><rect x="26" y="78" width="32" height="12" rx="2"/>' +
        '<rect x="66" y="78" width="32" height="12" rx="2"/><rect x="106" y="78" width="32" height="12" rx="2"/>'
      : '<path d="M30 86V62h30v24M100 86V62h30v24"/><rect x="66" y="68" width="28" height="18" rx="2"/>';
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
const freeRoomsNow = () => ROOMS.filter(r => visibleState(r.id).kind === 'free');
/* What this viewer should be told about a room, right now. */
function visibleState(roomId){
  const st = roomState(roomId);
  if (st.kind === 'free') return { kind:'free', until:st.until };
  const detail = canSeeScan(st.booking);
  return {
    kind: detail ? (st.kind === 'inuse' ? 'inuse' : 'held') : 'taken',
    booking: st.booking, until: st.until, mine: detail
  };
}
function visibleLine(vs){
  if (vs.kind === 'free')  return vs.until ? 'Free until ' + hhmm(vs.until) : 'Free all day';
  if (vs.kind === 'inuse') return 'In use till ' + hhmm(vs.until) + ' · ' + vs.booking.dept;
  if (vs.kind === 'held')  return 'Booked till ' + hhmm(vs.until) + ' · ' + vs.booking.dept + ' · not scanned';
  return 'Busy till ' + hhmm(vs.until) + ' · ' + vs.booking.dept;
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
  dots:  'M7 12h.01M12 12h.01M17 12h.01'
};
function drawMark(name){
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" ' +
    'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' +
    (ICON_PATHS[name] || ICON_PATHS.ring) + '"/></svg>';
}

const MARKS = {
  'attended':  { label:'Attended',  aria:'Attended',  tone:'free', icon:'tick'  },
  'late':      { label:'Late',      aria:'Late',      tone:'held', icon:'clock' },
  'scheduled': { label:'Scheduled', aria:'Scheduled', tone:'flat', icon:'ring'  },
  'absent':    { label:'Absent',    aria:'Absent',    tone:'gone', icon:'cross' },
  'pending':   { label:'Waiting for approval', aria:'Waiting for approval', tone:'held', icon:'dots' }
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
function checkInOpensAt(b){ return b ? b.from - S.openEarlyMin : 0; }
/* Which day a booking is on. Today's carry no date of their own. */
const bookingIso = b => (b && (b.on || (b.when ? isoFromLabel(b.when) : null))) || TODAY_ISO;

function checkInState(b){
  if (!b) return 'none';
  if (b.status === 'pending') return 'unapproved';
  if (b.status === 'in-use') return 'done';
  /* The clock alone is not enough: 09:00 on Saturday is not over because it is
     gone 11:00 on Wednesday. Compare the day first, then the time.          */
  const day = bookingIso(b);
  if (day > TODAY_ISO) return 'early';
  if (day < TODAY_ISO) return 'over';
  if (S.now >= b.to) return 'over';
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
let SERIES = [
  { id:60, room:'hb', dept:'Youth', weekday:'Wednesday', from:1140, to:1260,
    startDay:11, weeks:8, by:'Demo Leader', skipped:[4] }
];
/* The sample term runs from Wednesday 11 March, so dates are that day plus whole weeks. */
function occurrenceDate(startDay, weekIndex){
  const d = startDay + weekIndex * 7;
  return d <= 31 ? d + ' March' : (d - 31) + ' April';
}
function seriesOccurrences(sr){
  const out = [];
  for (let i = 0; i < sr.weeks; i++){
    out.push({ week:i + 1, date:occurrenceDate(sr.startDay, i),
               skipped:(sr.skipped || []).indexOf(i) >= 0 });
  }
  return out;
}

/* ---- email --------------------------------------------------------------- */
let EMAILS = [];
const EMAIL_KINDS = {
  booked:   'Booking confirmed',
  reminder: 'Reminder before the start',
  checkin:  'Check-in is open',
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
function queueEmail(kind, toName, subject, body, when){
  if (!wants(toName, kind)) return null;
  const e = { id:++S.uid, kind, toName, to:emailFor(toName), subject, body,
              when: when || 'now', state: when && when !== 'now' ? 'queued' : 'sent',
              at: hhmm(S.now) };
  EMAILS.unshift(e);
  if (EMAILS.length > 60) EMAILS.length = 60;
  return e;
}
function requestEmail(q, kind){
  const room = roomById(q.room).name;
  const when = q.when + ', ' + hhmm(q.from) + '\u2013' + hhmm(q.to);
  const T = {
    sent: ['We have your request: ' + room + ', ' + q.when,
      'Thank you. Your request is with the church office.\n\nRoom: ' + room + '\nWhen: ' + when +
      '\nWhat it is for: ' + q.dept + '\n\nWhat you told us:\n\u201C' + (q.detail || '') + '\u201D\n\n' +
      'It shows as Processing in the portal until somebody answers. You will get an email either way.'],
    approved: ['Approved: ' + room + ', ' + q.when,
      room + ' is yours for ' + when + '.\n\n' + (q.note ? 'From the office:\n\u201C' + q.note + '\u201D\n\n' : '') +
      'It is in your bookings now. On the day, go to the room and scan the code by the door.'],
    waiting: ['On the waiting list: ' + room + ', ' + q.when,
      'Your request for ' + room + ' on ' + when + ' is on the waiting list.\n\n' +
      (q.note ? 'From the office:\n\u201C' + q.note + '\u201D\n\n' : '') +
      'Nothing is booked yet. You will hear again if the room frees up.'],
    declined: ['Not this time: ' + room + ', ' + q.when,
      'Your request for ' + room + ' on ' + when + ' was not granted.\n\n' +
      (q.note ? 'From the office:\n\u201C' + q.note + '\u201D\n\n' : '') +
      'If you think there has been a mistake, reply to this email and the office will look again.']
  };
  const t = T[kind] || T.sent;
  return queueEmail('request', q.by, t[0], t[1] + signature);
}

const signature = '\n\n— Spurgeons Portal, Kharis Christian Centre\nYou are getting this because you book rooms. Change which emails you get on your People entry.';
function bookingEmail(kind, b, extra){
  const room = roomById(b.room).name;
  const when = (b.dayLabel || S.dayLabel) + ', ' + hhmm(b.from) + '\u2013' + hhmm(b.to);
  const T = {
    booked: ['Booked: ' + room + ' for ' + b.dept + ', ' + when,
      room + ' is yours.\n\nWhen: ' + when + '\nFor: ' + b.dept +
      (b.holder ? '\nHolder of the meeting: ' + b.holder : '') +
      '\n\nEverybody can now see that the room is taken. On the day, scan the code by the door to check in. ' +
      'If nobody scans within ' + S.graceMin + ' minutes of the start, the room goes back to free for somebody else.'],
    checkin: ['Check in now: ' + room + ', ' + hhmm(b.from),
      'Check-in is open for ' + room + ' (' + b.dept + ', ' + when + ').\n\n' +
      'Please go to the room and scan the code by the door. It will not accept a scan from anywhere else, ' +
      'and the code on a screen changes every minute.\n\n' +
      'If nobody scans within ' + S.graceMin + ' minutes of the start, the room goes back to free. ' +
      'A scan after that still counts, but it is recorded as late.'],
    reminder: ['Starts in an hour: ' + room + ', ' + hhmm(b.from),
      room + ' starts at ' + hhmm(b.from) + ' for ' + b.dept + '.\n\nScan the code by the door when you arrive. ' +
      'That is what turns "booked" into "in use" for everybody watching.'],
    warning: ['Action needed: ' + room + ' frees itself shortly',
      'Nobody has checked in to ' + room + ' (' + b.dept + ', ' + when + ').\n\n' +
      'It will go back to free in about ' + warnMinutes() + ' minutes unless somebody scans the code by the door. ' +
      'If you are in the room and the code will not scan, say so in the portal and an admin will record it.'],
    released: ['Released: ' + room + ' went back to free',
      'Nobody checked in to ' + room + ' (' + b.dept + ', ' + when + ') within the ' + S.graceMin +
      '-minute grace period, so the room is free for anybody.\n\n' +
      'If your group was in there and the code would not scan, tell an admin \u2014 they can mark it attended.'],
    change: ['Changed: ' + room + ', ' + when, (extra || 'Your booking has changed.') + '\n\nNow: ' + room + ', ' + when + ' for ' + b.dept + '.'],
    approval: ['Approval: ' + room + ', ' + when, (extra || 'There is a decision on your request.')]
  };
  const t = T[kind] || T.change;
  const at = kind === 'reminder' ? hhmm(Math.max(b.from - S.remindMin, 0))
           : kind === 'checkin'  ? hhmm(Math.max(checkInOpensAt(b), 0)) : 'now';
  return queueEmail(kind, b.by, t[0], t[1] + signature, at);
}

/* ---- keeping it between refreshes ----------------------------------------
   Everything above is the sample building as it starts. Once somebody books,
   approves, cancels or deletes something, that is their copy of it — and
   pressing refresh should not throw it away. So the lists that can change are
   written to this browser after every change and read back when the portal
   opens. Nothing leaves the machine; it is the same localStorage a browser
   uses to remember which tab you had open.                                  */
const SAVE_KEY = 'spurgeons-portal-state';
const SAVE_VERSION = 3;

function snapshot(){
  return {
    v: SAVE_VERSION,
    rooms: ROOMS, bookings: BOOKINGS, later: LATER, requests: REQUESTS,
    people: PEOPLE, series: SERIES, emails: EMAILS,
    deleted: DELETED, holders: HOLDER_USES, extraDepts: EXTRA_DEPTS,
    uid: S.uid, graceMin: S.graceMin, remindMin: S.remindMin,
    signedIn: S.user ? S.user.email : null
  };
}

let saveTimer = null;
function saveState(){
  if (typeof localStorage === 'undefined') return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(snapshot())); }
    catch (e){ /* a full or blocked store is not worth an error on screen */ }
  }, 120);
}

/* Returns the account to sign back in as, if there was one. */
function loadState(){
  if (typeof localStorage === 'undefined') return null;
  let saved;
  try { saved = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null'); }
  catch (e){ return null; }
  if (!saved || saved.v !== SAVE_VERSION) return null;      // an older shape: start fresh
  try {
    if (saved.rooms)    ROOMS    = saved.rooms;
    if (saved.bookings) BOOKINGS = saved.bookings;
    if (saved.later)    LATER    = saved.later;
    if (saved.requests) REQUESTS = saved.requests;
    if (saved.people)   PEOPLE   = saved.people;
    if (saved.series)   SERIES   = saved.series;
    if (saved.emails)   EMAILS   = saved.emails;
    if (saved.deleted)  DELETED  = saved.deleted;
    if (saved.holders)  HOLDER_USES = saved.holders;
    if (saved.extraDepts) EXTRA_DEPTS = saved.extraDepts;
    if (saved.uid)      S.uid    = saved.uid;
    if (saved.graceMin) S.graceMin = saved.graceMin;
    if (saved.remindMin) S.remindMin = saved.remindMin;
    // a countdown is wall-clock, so it is worked out again rather than restored
    BOOKINGS.forEach(b => { delete b.deadlineMs; delete b.warned; });
    return saved.signedIn ? accountFor(saved.signedIn) : null;
  } catch (e){ return null; }
}

/* Back to the building as it was delivered. */
function forgetState(){
  try { localStorage.removeItem(SAVE_KEY); } catch (e){}
}
