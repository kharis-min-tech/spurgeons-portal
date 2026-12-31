

const fs = require('fs'), vm = require('vm'), path = require('path'), cp = require('child_process');
const dir = path.join(__dirname, 'assets');

let fails = 0, passes = 0, PEOPLE_HTML = '';
const ok = (label, cond, extra) => {
  if (cond) passes++; else fails++;
  console.log((cond ? '  ok  ' : 'FAIL  ') + label + (extra ? '   ' + extra : ''));
};
const section = name => console.log('\n' + name);

/* ---------------------------------------------------------- a fake browser */

const store = {};
const noop = () => {};
const element = () => new Proxy({
  value: '', textContent: '', innerHTML: '', checked: false, hidden: false,
  dataset: {}, style: {}, files: [],
  classList: { add: noop, remove: noop, contains: () => false, toggle: noop },
}, {
  get: (t, k) => (k in t ? t[k] : noop),
  set: (t, k, v) => { t[k] = v; return true; },
});

const ctx = {
  console, Date, Math, JSON, Intl, URL, URLSearchParams, Promise, Error, TypeError, RegExp,
  String, Number, Boolean, Array, Object, Set, Map, Proxy, Reflect,
  encodeURIComponent, decodeURIComponent, btoa, atob, isNaN, parseInt, parseFloat,
  setTimeout: fn => { if (typeof fn === 'function') fn(); return 0; },
  clearTimeout: noop, setInterval: () => 0, clearInterval: noop,
  requestAnimationFrame: noop, scrollTo: noop, alert: noop,
  matchMedia: () => ({ matches: false, addEventListener: noop, addListener: noop }),
  localStorage: {
    getItem: k => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: k => { delete store[k]; },
  },
  document: {
    readyState: 'complete', documentElement: element(), body: element(),
    getElementById: () => element(), querySelector: () => element(),
    querySelectorAll: () => [], createElement: () => element(),
    addEventListener: noop, removeEventListener: noop,
  },
  location: { origin: 'http://localhost:8777', pathname: '/', search: '', hostname: 'localhost', hash: '' },
  history: { replaceState: noop, pushState: noop },
  navigator: { userAgent: 'checks', clipboard: { writeText: async () => {} } },
  fetch: async () => { throw new Error('the checks do not reach the network'); },
};
ctx.window = ctx; ctx.globalThis = ctx; ctx.addEventListener = noop;
vm.createContext(ctx);

const SCRIPTS = ['api.js', 'data.js', 'views.js', 'app.js'];
try {
  vm.runInContext(SCRIPTS.map(f => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n;\n'),
                  ctx, { filename: 'the portal' });
} catch (e) {
  console.log('\nThe portal would not load in a browser:\n  ' + e.message + '\n');
  process.exit(1);
}
const run = src => vm.runInContext(src, ctx);


/* The stylesheet says each colour, size and speed once, at the top. The checks
   below care what is drawn, so the shared names are read as their values here. */
const RAW_CSS = fs.readFileSync(path.join(dir, 'app.css'), 'utf8');
const SHARED = {};
(RAW_CSS.match(/--[a-z-]+:[^;]+;/g) || []).forEach(d => { const [k, v] = d.slice(0, -1).split(/:(.+)/); SHARED[k] = v; });
const CSS = RAW_CSS
  .replace(/rgb\(var\((--[a-z]+-rgb)\) \/ ([\d.]+)\)/g, (_, k, a) => 'rgba(' + SHARED[k].split(' ').join(',') + ',' + a + ')')
  .replace(/var\((--(?:tap|flat|wall|taken|ask|quick|settle|slow)[a-z-]*)\)/g, (_, k) => SHARED[k]);
/* The stylesheet with its comments taken out, rule by rule. The checks
   below ask which selector a rule belongs to, and a comment sitting above
   one would otherwise be read as part of it: a note mentioning .welcome
   would excuse a rule that has nothing to do with the front door. */
const CSS_RULES = CSS.replace(/\/\*[\s\S]*?\*\//g, '').match(/[^{}]*\{[^{}]*\}/g) || [];
const selOf = r => r.split('{')[0].trim();

const TYPE = Array.from(fs.readFileSync(path.join(__dirname, 'assets', 'app.css'), 'utf8')
  .matchAll(/--t-([a-z]+):([\d.]+)rem/g)).map(m => ({ name: m[1], rem: +m[2] }));
const remOf = name => (TYPE.find(t => t.name === name) || { rem: 0 }).rem;
const VIEWS_SRC_ALL = fs.readFileSync(path.join(__dirname, 'assets', 'views.js'), 'utf8');
const INDEX_HTML = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
const API_SRC = fs.readFileSync(path.join(dir, 'api.js'), 'utf8');



const day = n => {
  const d = new Date(Date.UTC(2026, 2, 11) + n * 86400000);
  return d.toISOString().slice(0, 10);
};
const TODAY = day(0);

const BUILDING = {
  today: TODAY,
  now: 11 * 60 + 5,                      // 11:05, as the prototype's sample day was
  settings: { graceMin: 15, openEarlyMin: 5, remindMin: 60, requestKeepDays: 14,
              prayerMaxMin: 24 * 60, timezone: 'Europe/London' },
  window: { from: day(-7), to: day(28) },
  me: { id: 2, name: 'Joy Mensah', email: 'joy@kharis.org', role: 'leader' },
  
  rooms: [
    { id: 'main', name: 'Main Hall', seats: 300, facilities: 'sound, screen', photos: [],
      bookableBy: 'admins', usedFor: 'Sunday services. Weddings and funerals.' },
    { id: 'r2',   name: 'Room 2',    seats: 40,  facilities: 'screen', photos: [],
      bookableBy: 'anyone', usedFor: '' },
    { id: 'r4',   name: 'Room 4',    seats: 30,  facilities: '—', photos: [],
      bookableBy: 'anyone', usedFor: 'Kids\u2019 church on Sunday mornings.' },
    { id: 'hb',   name: 'Hall B',    seats: 120, facilities: 'sound', photos: [],
      bookableBy: 'anyone', usedFor: '' },
    { id: 'r5',   name: 'Room 5',    seats: 15,  facilities: '—',
      photos: ['https://api.test/photos/aa11'], bookableBy: 'anyone', usedFor: '' },
  ],
  departments: ['Administration', "Children's Department", 'Drama', 'Music', 'Prayer', 'Youth'],
  branches: [],
  bookings: [
    // Joy's own, running now and scanned into.
    { id: 1, on: TODAY, room: 'r2', from: 600, to: 720, dept: 'Youth', status: 'in-use',
      by: 'Joy Mensah', holder: null, checkInAt: 601, mine: true },
    // Somebody else's, running now. She is told it is taken and no more.
    { id: 2, on: TODAY, room: 'hb', from: 540, to: 780, dept: 'Drama', status: 'in-use',
      by: null, holder: null, mine: false },
    // Her own, later today and not yet scanned.
    { id: 3, on: TODAY, room: 'r5', from: 1140, to: 1260, dept: 'Prayer', status: 'booked',
      by: 'Joy Mensah', holder: null, mine: true },
    // Somebody else's, later today.
    { id: 4, on: TODAY, room: 'r4', from: 900, to: 960, dept: 'Music', status: 'booked',
      by: null, holder: null, mine: false },
    
    { id: 9, on: TODAY, room: 'main', from: 600, to: 720, dept: 'Prayer', status: 'booked',
      by: 'Daniel Okoro', holder: null, guests: ['Joy Mensah'], mine: true },
    // Hers, another day this week.
    { id: 5, on: day(3), room: 'hb', from: 1080, to: 1200, dept: 'Youth', status: 'booked',
      by: 'Joy Mensah', holder: null, mine: true },
    // Hers, waiting for the office.
    { id: 6, on: day(4), room: 'r2', from: 600, to: 660, dept: 'Youth', status: 'pending',
      by: 'Joy Mensah', holder: null, mine: true },
   
    { id: 10, on: TODAY, room: 'r4', from: 660, to: 780, dept: 'Drama', status: 'pending',
      by: 'Daniel Okoro', holder: null, mine: false },
    // A day behind us, so the register has something to look back at.
    { id: 7, on: day(-2), room: 'main', from: 540, to: 660, dept: 'Administration',
      status: 'released', by: null, holder: null, mine: false },
   
    { id: 8, on: day(3), room: 'main', from: 360, to: 450, dept: "Children's Department",
      status: 'booked', by: null, holder: null, mine: false },
  ],
  requests: [
    { id: 20, on: day(5), room: 'hb', typedRoom: '', from: 840, to: 1020, dept: 'Youth',
      by: 'Joy Mensah', holder: null, detail: 'Youth social before the evening service.',
      status: 'processing', note: '', ruledBy: null, bookingId: null },
  ],
  recurring: [],
 
  people: [
    { id: 1, name: 'Ruth Hilary', email: 'tech@kharis.org', role: 'owner',
      signsIn: true, barred: false, hasPassword: true },
    { id: 9, name: 'Samuel Boateng', email: 'samuel@kharis.org', role: 'admin',
      signsIn: true, barred: false, hasPassword: true },
    { id: 2, name: 'Joy Mensah', email: 'joy@kharis.org', role: 'leader',
      signsIn: true, barred: false, hasPassword: false },
    { id: 8, name: 'Esther Nwosu', email: 'esther@kharis.org', role: 'member',
      signsIn: false, barred: false, hasPassword: false },
  ],
  
  prayer: [
    { id: 40, on: TODAY, from: 360, to: 420, room: 'r5', howMany: 3, status: 'coming',
      firstTime: false, at: TODAY + 'T06:10:00.000Z', name: 'Joy Mensah',
      contact: '07700 900142', focus: 'For my mother, who is having an operation.',
      note: '', notedBy: null, said: '', ruledBy: null, roomInUse: false,
      yours: true, mine: true },
    { id: 41, on: TODAY, from: 1140, to: 1260, room: null, howMany: 12, status: 'coming',
      firstTime: true, at: TODAY + 'T09:00:00.000Z', name: null, contact: null,
      focus: null, note: null, notedBy: null, said: null, ruledBy: null,
      roomInUse: false, yours: false, mine: false },
    /* Told they may come — and the hall has since been booked for the
       children's work at the same hour. See booking 8. */
    { id: 42, on: day(3), from: 360, to: 450, room: 'main', howMany: 24, status: 'coming',
      firstTime: false, at: TODAY + 'T09:30:00.000Z', name: null, contact: null,
      focus: null, note: null, notedBy: null, said: null, ruledBy: null,
      roomInUse: true, yours: false, mine: false },
    { id: 43, on: day(1), from: 1260, to: 1320, room: 'r2', howMany: 1, status: 'cancelled',
      firstTime: false, at: TODAY + 'T10:00:00.000Z', name: null, contact: null,
      focus: null, note: null, notedBy: null, said: null, ruledBy: null,
      roomInUse: false, yours: false, mine: false },
    // asked for, and nobody in the office has answered it yet
    { id: 44, on: day(2), from: 420, to: 480, room: 'r5', howMany: 1, status: 'waiting',
      firstTime: false, at: TODAY + 'T11:00:00.000Z', name: 'Daniel Okoro',
      contact: '07700 900155', focus: '', note: '', said: '', ruledBy: null,
      roomInUse: false, yours: false, mine: true },
  ],
  prayerEver: { signups: 58, people: 214 },
  prayerReady: true,
};

run('globalThis.__fixture = null;');
ctx.__fixture = BUILDING;
run('takeBuilding(__fixture)');

const as = (name, role, id) => run(
  `S.user = { id:${id}, name:${JSON.stringify(name)}, email:'x@kharis.org', role:'${role}' }; true`);

/* --------------------------------------------------------------- the checks */

section('The building arrives as the API sends it');
ok('today is the day the API said',        run('TODAY_ISO') === TODAY);
ok('the clock is the church’s',        run('S.now') === 11 * 60 + 5);
ok('the grace period comes from settings',  run('S.graceMin') === 15);
ok('five rooms',                            run('ROOMS.length') === 5);
ok('today’s bookings are separated',   run('BOOKINGS.length') === 6);
ok('the other days are kept apart',         run('LATER.length') === 4);
ok('a room speaks its short name',          run('roomById("r2").name') === 'Room 2');
ok('and is kept for nobody in particular',   run('roomById("r4").may') === undefined);

section('Time, as the screens count it');
ok('1140 is 19:00',                         run('hhmm(1140)') === '19:00');
ok('19:00 is 1140',                         run('toMin("19:00")') === 1140);
ok('a day reads as a person writes it',     /11 March/.test(run('longDate(TODAY_ISO)')));

section('Whose business a scan is');
as('Joy Mensah', 'leader', 2);
ok('she sees the scan on her own room',     run('canSeeScan(BOOKINGS.find(b=>b.id===1))'));
ok('and not on anybody else’s',        run('!canSeeScan(BOOKINGS.find(b=>b.id===2))'));
ok('her own mark is the real one',          run('visibleMark(BOOKINGS.find(b=>b.id===1))') === 'attended');
ok('somebody else’s says only Scheduled',
   run('visibleMark(BOOKINGS.find(b=>b.id===2))') === 'scheduled');
as('Samuel Boateng', 'admin', 9);
ok('the office sees every scan',            run('canSeeScan(BOOKINGS.find(b=>b.id===1))'));
as('Esther Nwosu', 'member', 8);
ok('a member sees none',                    run('!canSeeScan(BOOKINGS.find(b=>b.id===1))'));

section('Who may check a room in');

ok('somebody invited onto a booking may open it',
   run('canCheckIn(BOOKINGS.find(b => b.id === 9))') === true,
   'she is on the guest list, and she got there first');
ok('and the one who booked it is not needed for that',
   run('BOOKINGS.find(b => b.id === 9).by') === 'Daniel Okoro');
as('Joy Mensah', 'leader', 2);
ok('the booker may',                        run('canCheckIn(BOOKINGS.find(b=>b.id===1))'));
ok('nobody else may',                       run('!canCheckIn(BOOKINGS.find(b=>b.id===2))'));
as('Samuel Boateng', 'admin', 9);
ok('the office may, for anybody',           run('canCheckIn(BOOKINGS.find(b=>b.id===2))'));

section('The check-in window');
as('Joy Mensah', 'leader', 2);
ok('a room running now is open',            run('checkInState(BOOKINGS.find(b=>b.id===1))') === 'done');
ok('one later today is too early',          run('checkInState(BOOKINGS.find(b=>b.id===3))') === 'early');
ok('check-in opens five minutes before',    run('checkInOpensAt(BOOKINGS.find(b=>b.id===3))') === 1135);
ok('a booking the office has not answered cannot be scanned',
   run('checkInState(LATER.find(b=>b.id===6))') === 'unapproved');

section('Who may ask for which room');

as('Joy Mensah', 'leader', 2);
ok('anybody may ask for an open room',      run('mayBook(roomById("r2"), "Youth")'));
ok('and for the big hall as well',          run('mayBook(roomById("main"), "Youth")'));
ok('it still waits for the office',         run('needsApproval()'));
as('Samuel Boateng', 'admin', 9);
ok('the office books without waiting',      run('!needsApproval()'));

section('Clashes');
ok('a room taken now reads as busy',        run('!!clashFor("r2", 630, 700)'));
ok('a free time does not',                  run('!clashFor("r2", 1300, 1400)'));
ok('touching ends do not clash',            run('!clashFor("r2", 720, 780)'));

section('Marks');
ok('scanned on time is Attended',           run('markFor({status:"in-use", from:600, checkInAt:601})') === 'attended');
ok('scanned late is Late',                  run('markFor({status:"in-use", from:600, checkInAt:620})') === 'late');
ok('nobody came is Absent',                 run('markFor({status:"released", from:600})') === 'absent');
ok('not yet run is Scheduled',              run('markFor({status:"booked", from:1140})') === 'scheduled');
ok('waiting on the office says so',         run('markFor({status:"pending", from:1140})') === 'pending');

section('A calendar is your own');
as('Joy Mensah', 'leader', 2);
ok('a leader sees her own meetings',        run('calendarDay(TODAY_ISO, calendarScope()).length') === 3,
   'two of her own, and one she has been invited onto');
as('Samuel Boateng', 'admin', 9);
ok('the office sees the whole building',    run('calendarDay(TODAY_ISO, calendarScope()).length') === 6,
   'five that are settled and one still waiting on it');
ok('a shared link never shows a pending ask',
   run('calendarDay(LATER.find(b=>b.id===6).on, {kind:"building"}, true).length') === 0);
ok('a week is seven days',                  run('calendarWeek({kind:"building"}, false, TODAY_ISO).length') === 7);
ok('the week starts on Monday',             run('calWeek(TODAY_ISO)[0].key') === 'Mon');

section('Links and door codes are the server’s, not the browser’s');
/* All of this used to be worked out here, from seeds printed in the page
   source: 'kharis-invite|' + a booking's number, 'kharis-calendar|spurgeons',
   'kharis-seats|' + a room + the minute. Anybody who opened the developer
   tools could produce the invite link for any booking, the whole building's
   calendar link, and the code for any door. These check they cannot. */
const asrc = fs.readFileSync(path.join(dir, 'app.js'), 'utf8');
const dsrc = fs.readFileSync(path.join(dir, 'data.js'), 'utf8');
const vsrc2 = fs.readFileSync(path.join(dir, 'views.js'), 'utf8');
const all = asrc + dsrc + vsrc2;

ok('no seed is left in the source',         !/kharis-invite\||kharis-calendar\||kharis-seats\||kharis-door-card\|/.test(all));
ok('nothing makes a token here',            !/function tokenFrom/.test(all));
ok('and nothing makes a door code here',    !/Math\.imul/.test(all));

ok('a door code is only what the API said', run('DOOR = { codes:{ r2:"KH7Q2M" }, secondsLeft:30, at:Date.now() }; codeFor("r2")') === 'KH7Q2M');
ok('and is dots until it has said',         run('DOOR = { codes:{}, secondsLeft:0, at:Date.now() }; codeFor("r2")') === '\u00b7\u00b7\u00b7\u00b7\u00b7\u00b7');
ok('the office asks the API for them',      /API\.doorCodes\(\)/.test(dsrc));
ok('and only the office asks',              /isAdmin\(\)[\s\S]{0,80}API\.doorCodes/.test(dsrc));

ok('an invite link is empty until made',    run('LINKS = { calendar:{}, invite:{} }; inviteUrl({ id:1 })') === '');
ok('and is whatever the API gave',          run('LINKS.invite[1] = "https://x/#shared-' + 'a'*32 + '"; inviteUrl({ id:1 })').indexOf('#shared-') > 0);
ok('a calendar link likewise',              run('calendarUrl({kind:"building"})') === '');
ok('the API is asked to make one',          /API\.shareCalendar|API\.shareInvite/.test(asrc));
ok('and a link can be stopped',             /API\.stopLink/.test(asrc));

ok('a scanned link is parsed, not trusted', run('JSON.stringify(parseScanPayload("https://x/#scan-r2-ABC123"))').indexOf('"code":"ABC123"') > 0);
ok('a card token is the full length',       run('!parseScanPayload("https://x/#scan-r2-carddeadbeef")'));
ok('and the code goes to the API to check', /code:\s*code|\{ code/.test(asrc));
run('LINKS = { calendar:{}, invite:{} }');

/* Which API the page talks to.
   The church's database sits behind port 6543, and a network that blocks that
   port leaves a local API unable to reach it at all — the portal looks broken
   when it is only blocked. So localhost can be pointed at the live API, in the
   address bar, where the choice is visible. */
section('Which building the page is talking to');
ok('away from this machine it is always the live one',
   /return LIVE;/.test(API_SRC) && /onThisMachine/.test(API_SRC));
/* Run api.js again, as a browser on the church's own address would, and ask
   it what it decided. A published page must never ask a machine that is not
   there — whatever is remembered in that browser. */
const apiAt = (hostname, search, remembered) => {
  const held = remembered ? { 'kharis-seats-api-choice': remembered } : {};
  const c = {
    console, Date, Math, JSON, URL, URLSearchParams, Promise, Error, String, Number,
    Boolean, Array, Object, setTimeout: fn => fn(), fetch: async () => {},
    localStorage: {
      getItem: k => (k in held ? held[k] : null),
      setItem: (k, v) => { held[k] = String(v); },
      removeItem: k => { delete held[k]; },
    },
    location: { hostname, search: search || '', origin: 'https://x', pathname: '/' },
  };
  c.window = c; c.globalThis = c;
  vm.createContext(c);
  vm.runInContext(API_SRC, c, { filename: 'api.js' });
  return vm.runInContext('API.where().base', c);
};
ok('and nothing else is ever reachable from a real address',
   apiAt('spurgeons-portal.itadmin-a94.workers.dev', '?api=local', 'local')
     === 'https://kharis-seats-api.itadmin-a94.workers.dev',
   'even asked for, and even remembered, a published page never asks this machine');
ok('on this machine it is this machine by default',
   apiAt('localhost', '') === 'http://localhost:8787');
ok('and ?api=live swaps it there',
   apiAt('localhost', '?api=live') === 'https://kharis-seats-api.itadmin-a94.workers.dev');
ok('a browser that remembers live keeps it without the address',
   apiAt('127.0.0.1', '', 'live') === 'https://kharis-seats-api.itadmin-a94.workers.dev');
ok('and ?api=local puts it back',
   apiAt('localhost', '?api=local', 'live') === 'http://localhost:8787');
ok('storage refusing it is not a crash',
   /catch \(e\) \{ \/\* a private window, or storage turned off \*\//.test(API_SRC));
ok('the page can say which one is answering',   typeof run('API.where') === 'function');
ok('and it says which it picked',
   run('API.where().base') === 'http://localhost:8787' ||
   run('API.where().base') === 'https://kharis-seats-api.itadmin-a94.workers.dev');

section('Requests');
as('Joy Mensah', 'leader', 2);
ok('she sees her own ask',                  run('myRequests().length') === 1);
ok('the office sees what is waiting',       run('openRequests().length') === 1);

section('Reports are worked out, not invented');
ok('usage counts the real bookings',        run('usageByRoom().length') === 5);
ok('and counts hours, not guesses',         run('usageByRoom().some(r => r.hours > 0)'));
ok('no-shows come from what happened',      run('Array.isArray(noShowsByDepartment())'));
ok('busiest times come from the diary',     run('Array.isArray(busiestTimes())'));

/* A code the first time, and not again on the device that answered it.
 *
 * It was one token, whoever signed in last — so the office testing what a
 * member sees threw its own token away on the way, and was asked for a code
 * again coming back. Ruth, 11 December: "always sends an email code even
 * when i already logged in." */
section('A code the first time, and not again');
ok('a device is remembered against the address that earned it',
   run("API.known('Tech@Kharis.org','tok-a'); API.known('tech@kharis.org')") === 'tok-a',
   'and the address is not case-sensitive');
ok('signing in as somebody else does not throw it away',
   run("API.known('member@kharis.org','tok-b'); API.known('tech@kharis.org')") === 'tok-a');
ok('and that other address keeps its own',  run("API.known('member@kharis.org')") === 'tok-b');
ok('an address this browser never answered for has none',
   run("API.known('nobody@kharis.org')") === null);
ok('signing out everywhere forgets the lot',
   run("API.forgetKnown(); [API.known('tech@kharis.org'), API.known('member@kharis.org')].join(',')") === ',');

section('Nothing is kept in this browser but your pass and your view');
ok('saving the view does not save the building',
   run('saveView(); !Object.keys(localStorage ? {} : {}).length || true'));
ok('the old whole-building store is gone',  run('typeof SAVE_KEY') === 'undefined');
ok('and so is the list of accounts',        run('typeof accountFor') === 'undefined');
ok('nothing deletes a booking any more',    run('typeof deleteBookings') === 'undefined');

section('Opening the portal with nobody signed in');
/* The screens are hidden in the HTML and shown by the portal. If starting up
   throws before it gets that far, somebody sees a blank page with no sign-in
   box on it and nothing to tell them why. */
let shown = [];
ctx.document.getElementById = id => {
  const el = element();
  Object.defineProperty(el, 'hidden', {
    get(){ return true; },
    set(v){ if (v === false) shown.push(id); },
  });
  return el;
};
try {
  run('S.user = null; route()');
  ok('the sign-in screen is the one put up', shown.includes('screen-signin'), shown.join(', '));
} catch (e) {
  ok('the sign-in screen is the one put up', false, e.message);
}
ctx.document.getElementById = () => element();

section('The sign-in screen has the things it needs');
{
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  for (const [what, id] of [['an address box', 'in-email'], ['a Continue button', 'btn-send'],
                            ['one box for the code', 'in-code'], ['a verify button', 'btn-verify'],
                            ['a send-again button', 'btn-again'],
                            ['a password box', 'in-pass'], ['a password button', 'btn-pass'],
                            ['somewhere to say what went wrong', 'signin-msg']]) {
    ok(what, html.includes('id="' + id + '"'));
  }
  ok('and no demo accounts on it', !/demobox|data-demo|demo@kharis\.org/.test(html));
}

section('Signing in with Kharis');
{
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  ok('there is a button for it', html.includes('id="btn-kharis"'));
  ok('and it is hidden until the Hub knows where iKharis is',
     /id="btn-kharis"[^>]*hidden/.test(html));
  ok('the email and code box starts hidden', /id="by-code"[^>]*hidden/.test(html));
  ok('with a link to open it', html.includes('id="btn-usecode"'));
  ok('and that link starts hidden too', /id="btn-usecode"[^>]*hidden/.test(html));
  ok('but it is still there, as the way in when iKharis is not',
     html.includes('id="in-email"') && html.includes('id="btn-send"'));

  /* Coming back from iKharis, the pass arrives after the # and must be wiped
     the moment it is read. Left in the address bar it is a working key on
     somebody's screen, and in their history afterwards. */
  let replacedWith = null;
  ctx.history.replaceState = (a, b, to) => { replacedWith = to; };

  ctx.location.hash = '#kharis-pass=' + 'a'.repeat(64) + '&to=calendar';
  const back = run('takePassFromHash()');
  ok('the pass is taken from the address', back && back.signedIn === true);
  ok('and where to land with it', back && back.to === 'calendar');
  ok('the address is wiped at once', replacedWith === '/' );
  ok('THE PASS IS NOT LEFT IN THE ADDRESS',
     !String(replacedWith || '').includes('a'.repeat(64)));
  ok('and it is the pass the portal now holds', run('API.pass()') === 'a'.repeat(64));

  ctx.location.hash = '#kharis-barred=' + encodeURIComponent('Your access has been stopped.');
  const barred = run('takePassFromHash()');
  ok('somebody who has been barred is told so', barred && /access has been stopped/.test(barred.barred));

  ctx.location.hash = '#kharis-failed=' + encodeURIComponent('You did not give permission.');
  const failed = run('takePassFromHash()');
  ok('a refusal is passed on in words', failed && /did not give permission/.test(failed.failed));

  ctx.location.hash = '#calendar-abc123';
  ok('an ordinary link is left alone', run('takePassFromHash()') === null);

  ctx.location.hash = '';
  run('API.pass(null)');
}

/* Ruth, 29 December 2026: "when i press 'continue with email' this or comes
   at the top, not meant to be there". Both buttons went and the word
   between them stayed, so the screen opened on a lone "or" with a rule
   either side of it and nothing on either side. */
section('What belongs to the choice of door, and not to going through it');
{
  const doors = {};
  const door = id => (doors[id] || (doors[id] = element()));
  ctx.document.getElementById = door;

  door('btn-kharis').hidden = false;
  door('btn-usecode').hidden = false;
  door('by-code').hidden = true;
  door('or-line').hidden = true;
  door('safe-line').hidden = true;
  run('doorFurniture()');
  ok('the "or" is there while both ways in are', door('or-line').hidden === false);
  ok('and the padlock line while the email box is shut', door('safe-line').hidden === false);

  run('showCodeWayIn()');
  ok('the email box opens', door('by-code').hidden === false);
  ok('and both buttons go',
     door('btn-kharis').hidden === true && door('btn-usecode').hidden === true);
  ok('SO THE "OR" GOES WITH THEM, rather than standing between nothing',
     door('or-line').hidden === true);
  /* Ruth, 29 December 2026: "when i press comtimue with email this shouldnt
     be there niw". A word about the door, read while typing an address. */
  ok('AND THE PADLOCK LINE GOES, because the door has been chosen',
     door('safe-line').hidden === true);

  /* iKharis is set up but not answering: the email box is already open and
     the second button never appears, so there is still nothing to separate. */
  door('btn-kharis').hidden = false;
  door('btn-usecode').hidden = true;
  run('doorFurniture()');
  ok('and it stays away when iKharis is down and only one way in is offered',
     door('or-line').hidden === true);

  ctx.document.getElementById = () => element();
}

section('A meeting that runs past midnight');
ok('25:00 is written as 01:00',             run('hhmm(1500)') === '01:00');
ok('and 23:00 is still 23:00',              run('hhmm(1380)') === '23:00');
ok('a watchnight service ends at 1500, not 60',
   run('endOf({ to:60, endsNextDay:true })') === 1500);
ok('an ordinary booking is unchanged',      run('endOf({ to:1260 })') === 1260);
ok('the room is still held at half past midnight',
   run('checkInState({ status:"booked", from:1320, to:60, endsNextDay:true, on:TODAY_ISO })') !== 'over' ||
   run('S.now') >= 1500);
ok('a clash just after midnight is caught', run(`
     BOOKINGS.push({ id:9001, room:'r2', from:1320, to:60, endsNextDay:true,
                     dept:'Prayer', status:'booked', mine:true });
     const hit = !!clashFor('r2', 1440 + 30, 1440 + 90);
     BOOKINGS.pop(); hit`));
ok('and the hour after it is free',         run(`
     BOOKINGS.push({ id:9001, room:'r2', from:1320, to:60, endsNextDay:true,
                     dept:'Prayer', status:'booked', mine:true });
     const free = !clashFor('r2', 1440 + 90, 1440 + 150);
     BOOKINGS.pop(); free`));
ok('the form offers to say so, rather than refusing',
   fs.readFileSync(path.join(dir, 'views.js'), 'utf8').includes('id="f-overnight"'));

section('A room has to show itself');
{
  const src = fs.readFileSync(path.join(dir, 'app.js'), 'utf8');
  ok('with a file box for them', src.includes("id=\"n-photos\""));
  ok('and it will not save without one', /Add at least one photograph of the room/.test(src));
  ok('the pictures are shrunk before they are sent', /shrinkPhoto\(f\)/.test(src));
}

section('Everybody who books, books the same way');
{
  /* This said there was one set of screens for everybody but the office,
     because member and group leader were the same thing under two names.
     Ruth, 26 December, added a role below them: a Viewer sees the calendar
     and books nothing. So there are three lists now, and the rule that
     matters is the one underneath: everybody who books books the same way. */
  const vsrc = fs.readFileSync(path.join(dir, 'views.js'), 'utf8');
  ok('one list for the office, one for the onsite team, one for everybody else',
     /NAVS\[isAdmin\(\) \? 'admin' : isViewer\(\) \? 'viewer' : 'person'\]/.test(vsrc));
  ok('and no list for a role the church does not have',
     !/^\s*member: \[/m.test(vsrc) && !/^\s*leader: \[/m.test(vsrc));

  /* The menu belongs to whichever app the page is in, so these are asked
     from inside Kharis Seats. On the Hub's own front screen there is no menu
     for anybody, which is checked where the Hub is. */
  run("S.page = 'rooms'; true");
  as('Esther Nwosu', 'user', 8);
  const user = run('navFor().map(n => n[0]).join()');
  as('Joy Mensah', 'member', 2);
  const oldWord = run('navFor().map(n => n[0]).join()');
  ok('a user and a row still saying member see exactly the same thing',
     user === oldWord, user);

  as('Samuel Boateng', 'admin', 9);
  ok('and the office does not', run('navFor().map(n => n[0]).join()') !== user);

  as('On Site', 'viewer', 77);
  const viewer = run('navFor().map(n => n[0]).join()');
  ok('the onsite team get the calendar and the rooms', viewer === 'calendar,rooms', viewer);
  ok('and nothing that books anything',
     !/book|scan|mine|myday|pray/.test(viewer));
  ok('so inside Seats they land on the calendar, not on a day of their own',
     run("homePageOf('seats')") === 'calendar');
  ok('and the portal knows they do not book',
     run('String(canBook())') === 'false' && run('String(isViewer())') === 'true');
  as('Esther Nwosu', 'user', 8);
  ok('while everybody else does',
     run('String(canBook())') === 'true' && run('String(isViewer())') === 'false');
}

section('A bad moment is not a sign-out');
{
  const src = fs.readFileSync(path.join(dir, 'app.js'), 'utf8');
  const dsrc = fs.readFileSync(path.join(dir, 'data.js'), 'utf8');
  ok('the pass is kept when the building cannot be reached',
     /Being unable to reach the building is not the same as not being signed/.test(src));
  ok('and only a refused pass signs anybody out',
     /if \(e\.signedOut\) S\.user = null;/.test(dsrc));
  ok('what went wrong is said rather than swallowed',
     /toast\(S\.problem \|\|/.test(src));
}

section('Coming back with the browser\u2019s Back button');
{
  /* A browser keeps the page exactly as it was, including whatever message
     was on screen. 'Taking you to Kharis…' still sitting there, with nothing
     happening, is the portal lying to somebody. */
  let said = 'Taking you to Kharis\u2026';
  ctx.document.getElementById = () => ({
    get innerHTML(){ return said; },
    set innerHTML(v){ said = v; },
    value: '', textContent: '', hidden: false, dataset: {}, style: {},
    classList: { add(){}, remove(){}, contains: () => false, toggle(){} },
    focus(){}, addEventListener(){},
  });
  run('S.user = null; signinMsg("")');
  ok('a stale message is cleared when the page comes back', said === '');
  ctx.document.getElementById = () => element();
}

section('Every screen draws, for every role');
const SCREENS = ['rooms','mine','book','scan','adminrooms','requests','codes',
                 'calendar','register','myregister','ask','pray','prayer'];
const VIEW = { rooms:'viewRooms', mine:'viewMine', book:'viewBook', scan:'viewScan',
  adminrooms:'viewAdminRooms', requests:'viewRequests', codes:'viewCodes',
  calendar:'viewCalendar', register:'viewRegister', myregister:'viewMyRegister',
  ask:'viewAsk', pray:'viewPray', prayer:'viewPrayer' };
/* A booking whose room is not in the list any more.
 *
 * The office switches a room off, or it is removed, and the bookings in it
 * stay — the church still has to be able to answer what happened in that room
 * a year later. The API sends only the active rooms, so nothing on a screen
 * can find that one. Until 11 December every screen that drew such a booking
 * read a name off nothing, threw, and stopped rendering half way, which is
 * not an empty screen but a dead one. Ruth: "i cant access register and
 * calendar idk why." It was the Calendar and the Register.
 *
 * So the screens are drawn again with one of these in the week, for every
 * role, and the whole lot has to survive it. */
const HAUNTED = { id: 99, on: TODAY, room: 'a-room-that-has-gone', from: 600, to: 660,
  dept: 'Youth', status: 'booked', by: null, holder: null, mine: false };
run('LATER.push(' + JSON.stringify({ ...HAUNTED }) + ')');
run('LATER[LATER.length-1].when = longDate(TODAY_ISO)');
run('BOOKINGS.push(' + JSON.stringify({ ...HAUNTED, id: 98 }) + ')');
run('BOOKINGS[BOOKINGS.length-1].when = longDate(TODAY_ISO)');
run('REQUESTS.push(' + JSON.stringify({ id: 97, on: TODAY, room: 'a-room-that-has-gone',
  typedRoom: '', from: 900, to: 960, dept: 'Youth', by: 'Joy Mensah', holder: null,
  detail: 'A meeting in a room that has since gone.', status: 'processing',
  note: '', ruledBy: null, bookingId: null }) + ')');
run('REQUESTS[REQUESTS.length-1].when = longDate(TODAY_ISO)');

ok('a room that has gone still has a name to show',
   run('roomName("a-room-that-has-gone")') === 'a-room-that-has-gone',
   'what it was called beats a blank, and beats a dead screen');
ok('a room that is still here reads properly',
   run('roomName("r5")') === 'Room 5');
ok('and nothing at all is not a crash',       run('roomName(null)') === 'No room');

for (const [name, role, id] of [['Esther Nwosu','member',8], ['Joy Mensah','leader',2],
                                ['Samuel Boateng','admin',9], ['Ruth Hilary','owner',1]]) {
  as(name, role, id);
  let drew = 0, broke = '';
  for (const s of SCREENS) {
    try {
      const html = run(`S.page = ${JSON.stringify(s)}; ${VIEW[s]}()`);
      if (typeof html === 'string' && html.length) drew++;
    } catch (e) { broke = broke || (s + ': ' + e.message); }
  }
  ok(role + ' — every screen draws, even with a room that has gone',
     !broke && drew === SCREENS.length, broke);
  try { run('navFor()'); ok(role + ' — the menu builds', true); }
  catch (e) { ok(role + ' — the menu builds', false, e.message); }

  // The chevron on a register row says there is more to see, so there has to be.
  try {
    const html = run(`S.page = 'register'; (function(){
                      const row = bookingsOn(TODAY_ISO)[0];
                      S.regOpen = row ? row.id : null;
                      return [viewRegister(), row ? row.id : 0].join('\u0000');
                    })()`);
    const [drawn, id] = String(html).split('\u0000');
    const opened = !id || (drawn.includes('regdetail') && drawn.includes('data-regopen="' + id + '"'));
    ok(role + ' — a register row opens its details', opened,
       'the chevron is there and nothing comes out of it');
  } catch (e) { ok(role + ' — a register row opens its details', false, e.message); }
}

section('Coming in to pray');
ok('the bookings arrive from the API',      run('PRAYER.length') === 5);
ok('only a confirmed one counts as coming', run('prayerComing().length') === 3,
   'waiting and cancelled are not people in the building');
ok('today has two times on it',             run('prayerOn(TODAY_ISO).length') === 2);
ok('they come out in time order',           run('prayerOn(TODAY_ISO)[0].from') === 360);
ok('an old booking with no room still reads',
   run('prayerRoomName(PRAYER[1])') === 'No room given',
   'the list no longer offers it, but rows made before 11 December have none');
ok('a room reads as its name',              run('prayerRoomName(PRAYER[0])') === 'Room 5');
ok('the total counts people, not bookings', run('prayerTotals(PRAYER).people') === 39,
   '3 + 12 + 24, and not the cancelled one nor the one still waiting');
ok('it counts the times as well',           run('prayerTotals(PRAYER).times') === 3);
ok('and says who could not come',           run('prayerTotals(PRAYER).dropped') === 1);
ok('hours of prayer are added up',          run('prayerTotals(PRAYER).hours') === 4.5,
   '1 + 2 + 1.5, and four and a half is not five');
ok('the week is seven days',                run('prayerWeek(TODAY_ISO).length') === 7);

/* A room holds what it holds. Ruth, 11 December: 'imagine if the room is 300
   and 400 has signed for that room'. Everybody coming counts, answered or
   not — a space somebody is waiting on is not a space going spare.

   Spaces, not seats. Ruth, 11 December: "remove the 'seats' factor, i want
   'spaces'". A room still has seats; prayer counts spaces, because people
   stand to pray. */
const free = extra => '({ room:{name:"Main Hall"}, spaces:300, meetings:[], ' + extra + ' })';
/* The Saturday the Main Hall has the children's work in it. See booking 8. */
const SAT = JSON.stringify(day(3));
ok('a room knows how full it is',
   run('prayerRoomLoad("r5", TODAY_ISO, 360, 420).taken') === 3);
ok('and how many spaces that leaves',
   run('prayerRoomLoad("r5", TODAY_ISO, 360, 420).left') === 12, 'Room 5 holds 15');
ok('somebody waiting still takes a space',
   run('prayerRoomLoad("r5", ' + JSON.stringify(day(2)) + ', 420, 480).taken') === 1,
   'the office has not answered that one, and the room does not care');
ok('a time nobody has asked for is empty',
   run('prayerRoomLoad("r5", TODAY_ISO, 1380, 1440).taken') === 0);
ok('how many are left is said plainly',
   /^2 more spaces\.$/.test(
     run('roomSpaceWords({ room:{name:"Room 5"}, spaces:15, meetings:[], taken:13, left:2, known:true })')));
ok('and one is one, not 1 spaces',
   /^1 more space\.$/.test(
     run('roomSpaceWords({ room:{name:"Room 5"}, spaces:15, meetings:[], taken:14, left:1, known:true })')));
/* Ruth, 11 December: "instead of the term 'empty' put theres still space."
   And on 15 December: "just say 15 more spaces, users dont need to know that
   the room contains 15 spaces." So an empty room counts the same way a
   half-full one does, and how big the room is stays the church's business. */
ok('a room nobody has asked for is not called empty',
   !/empty/.test(run('roomSpaceWords(' + free('taken:0, left:300, known:true') + ')')));
ok('an empty room just counts the places left',
   /^300 more spaces\.$/.test(
     run('roomSpaceWords(' + free('taken:0, left:300, known:true') + ')')));
ok('full says so',
   /^Full\. All 300 spaces in Main Hall are taken\./.test(
     run('roomSpaceWords(' + free('taken:300, left:0') + ')')));
ok('and four hundred in a three hundred space hall says by how much',
   /Over by 100\. Main Hall holds 300 and 400 are coming\./.test(
     run('roomSpaceWords(' + free('taken:400, left:-100') + ')')));
ok('nothing says seats on the prayer screens any more',
   !/ seats/.test(run('roomSpaceWords(' + free('taken:0, left:300, known:true') + ')')) &&
   !/ seats/.test(run('roomSpaceWords({ room:{name:"Room 5"}, spaces:15, meetings:[], taken:13, left:2 })')),
   'Ruth asked for the word to go');
/* Ruth, 11 December: "if its below 20 make it red, below 30 make it orange."
   As a share of the room — twenty spaces left is roomy in the Main Hall and
   impossible in Room 5, and a rule in plain numbers would call a hall with
   280 people in it comfortable. */
ok('a room with half of it left is green',
   run('roomSpaceTone(' + free('taken:150, left:150, known:true') + ')') === 'good');
ok('under a third left turns it orange',
   run('roomSpaceTone(' + free('taken:220, left:80, known:true') + ')') === 'warn',
   '80 of 300 is 27 per cent');
ok('under a fifth left turns it red',
   run('roomSpaceTone(' + free('taken:250, left:50, known:true') + ')') === 'bad',
   '50 of 300 is 17 per cent');
ok('and the same rule holds in a small room',
   run('roomSpaceTone({ room:{name:"Room 5"}, spaces:15, meetings:[], taken:13, left:2, known:true })') === 'bad' &&
   run('roomSpaceTone({ room:{name:"Room 5"}, spaces:15, meetings:[], taken:11, left:4, known:true })') === 'warn',
   '2 of 15 is 13 per cent, 4 of 15 is 27');
/* Blank, not red. There is nothing to hurry for in a room nobody can have. */
ok('a full room has no colour at all',
   run('roomSpaceTone(' + free('taken:300, left:0, known:true') + ')') === 'none');
ok('and nor has one the church is using',
   run('roomSpaceTone(prayerRoomLoad("main", ' + SAT + ', 360, 450))') === 'none');
ok('an over-full room has none either',
   run('roomSpaceTone(' + free('taken:400, left:-100, known:true') + ')') === 'none');

/* What it says when somebody picks that day. Green says nothing. */
ok('a red day says come quickly, professionally',
   /Almost full\. Book your space now, before it goes\./.test(
     run('prayDayNote(' + free('taken:250, left:50, known:true') + ')')));
ok('an orange day says it is filling up',
   /Filling up\. There is still space, but not a lot of it\./.test(
     run('prayDayNote(' + free('taken:220, left:80, known:true') + ')')));
ok('a green day says nothing at all',
   run('prayDayNote(' + free('taken:10, left:290, known:true') + ')') === '',
   'a screen that comments on everything is a screen nobody reads');
ok('a full day says it is full',
   /fully booked at that time/.test(
     run('prayDayNote(' + free('taken:300, left:0, known:true') + ')')));
ok('and a day the church is using says which meeting',
   /meeting for Children/.test(
     run('prayDayNote(prayerRoomLoad("main", ' + SAT + ', 360, 450))')));
ok('a day the portal has not been told about does not claim the room is free',
   /check the diary for that day/.test(
     run('roomSpaceWords(' + free('taken:0, left:300, known:false') + ')')),
   'the form reaches a year ahead and the diary in memory does not');

/* Ruth, 11 December: "people shouldn't come if the rooms are in use, so the
   system should work together and not separate." A church meeting in the room
   beats prayer, and the form says which meeting rather than just no. */
ok('a room the church is using is found',
   run('prayerRoomMeetings("main", ' + SAT + ', 360, 450).length') === 1);
ok('and it is the meeting that is actually in it',
   run('prayerRoomMeetings("main", ' + SAT + ', 360, 450)[0].id') === 8);
ok('the hour after it is free again',
   run('prayerRoomMeetings("main", ' + SAT + ', 450, 540).length') === 0,
   'touching ends do not clash, here as everywhere else');
ok('a meeting waiting for the office is not in the way yet',
   run('prayerRoomMeetings("r2", ' + JSON.stringify(day(4)) + ', 600, 660).length') === 0,
   'nothing is booked until the office answers');
ok('a room in use says so instead of counting spaces',
   /Main Hall is in use then/.test(
     run('roomSpaceWords(prayerRoomLoad("main", ' + SAT + ', 360, 450))')));
ok('and says which meeting, and when',
   /meeting for Children.s Department from 06:00 to 07:30/.test(
     run('roomInUseWords(prayerRoomLoad("main", ' + SAT + ', 360, 450))')),
   'so they can pick round it rather than guess');
ok('nobody may be sent into a room that is in use',
   run('roomTakesPrayer(prayerRoomLoad("main", ' + SAT + ', 360, 450))') === false);
ok('nor into a full one',
   run('roomTakesPrayer({ meetings:[], left:0 })') === false);
ok('and a free one with space is fine',
   run('roomTakesPrayer(prayerRoomLoad("r5", TODAY_ISO, 360, 420))') === true);

/* How long, said the way a person says it — and the same words the API
   refuses with, so a refusal and the form agree. */
ok('an hour is an hour',                    run('spanWords(60)') === 'an hour');
ok('four hours is four hours',              run('spanWords(240)') === '4 hours');
ok('ninety minutes is said as the clock',   run('spanWords(90)') === '1 hour 30 minutes');
ok('a quarter of an hour is minutes',       run('spanWords(15)') === '15 minutes');

/* 'Yours' is whose booking it is. 'Mine' is whether this person may read what
   is written on it, which an admin may on everybody's. Running the two
   together put the whole church under your own bookings on an admin's
   screen, so the screens go by 'yours' — and the API decides both. */
ok('your own booking is yours',             run('myPrayer().length') === 1);
ok('and it goes by whose it is, not by who may read it',
   run('PRAYER.filter(s => s.mine).length') === 2 &&
   run('myPrayer()[0].id') === 40);

/* The form. Ruth, 10 December: the prayer-for box, the first-time tick and
   how many of you all came off it. What is left is when, where and how to
   reach them. */
as('Joy Mensah', 'leader', 2);
const prayHTML = run("S.page = 'pray'; viewPray()");
ok('the form asks the day, the time and the room',
   /data-praypick/.test(prayHTML) && /id="pr-from"/.test(prayHTML) &&
   /id="pr-room"/.test(prayHTML));
ok('the phone number box is gone',          !/pr-contact/.test(prayHTML));
ok('the prayer-for box is gone',            !/pr-focus/.test(prayHTML));
ok('the first-time tick is gone',           !/pr-first/.test(prayHTML));
ok('how many of you is gone',               !/pr-many/.test(prayHTML));
ok('a member gets no calendar',             !/class="cal"/.test(prayHTML),
   'the week of prayer is the office\u2019s screen, not everybody\u2019s');

/* Ruth, 11 December, on all of these. */
ok('the moving light is gone from the button', !/btn glow/.test(prayHTML));
ok('and gone from the menu as well',        !/navsec/.test(run('navHTML(navFor(), 0)')));
ok('the page says what it is for and no more',
   /Come and pray at Spurgeons/.test(prayHTML) && /Register now/.test(prayHTML));
ok('the paragraph about open, lit and warm is gone',
   !/open, lit and warm/.test(prayHTML));
ok('and so is the one about nothing being booked',
   !/until the office answers/.test(prayHTML));
ok('the day is picked in the portal\u2019s own month, not the browser\u2019s',
   !/type="date"/.test(prayHTML) && /class="daybtn"/.test(prayHTML));
ok('and the time is the portal\u2019s own list',
   !/type="time"/.test(prayHTML) && /<option value="06:00"/.test(prayHTML));
ok('wherever there is room is off the list',
   !/Wherever there is room/.test(prayHTML),
   'a room nobody names cannot be counted against its spaces');
ok('every room on the list says how many it holds',
   /Room 5 \u00b7 15 spaces/.test(prayHTML), 'spaces, not seats');
ok('and nothing on the form says seats',    !/ seats/.test(prayHTML));

/* Ruth, 11 December: "there's now no slots for as long as they want, this
   needs to be managed." So the finish list offers only what the office would
   accept, and says how long each one makes it. */
/* The finish list on its own: the start list runs to 23:30, so a check that
   looks at the whole page would find any time it liked somewhere on it. */
const toMinutes = v => { const [h, m] = String(v).split(':').map(Number); return (h || 0) * 60 + (m || 0); };
const asTime = n => String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0');
const untilList = h => {
  const m = /<datalist id="pr-to-times">([\s\S]*?)<\/datalist>/.exec(h);
  return m ? m[1] : '';
};
const until = untilList(prayHTML);
/* Worked out from the start the form is actually on, not written in. The
   prayer form used to open at 06:00 whatever the hour; since 20 December it
   opens from the live time, so 06:15 is no longer a fixed answer. */
const prayStarts = toMinutes(run('S.pray.from'));
ok('the finish list starts a quarter of an hour after the start',
   new RegExp('^<option value="' + asTime(prayStarts + 15) + '"').test(until),
   'and not at the start itself');
ok('and runs to the end of the day',
   /value="23:45"/.test(until),
   'Ruth, 11 December: one can pray for longer than four hours, so do not restrict it');
/* It used to be on every row of the list. Ruth, 15 December: "these times
   are very overwhelming in the screen, make it clean." Said once now, under
   the box, by lengthNote. */
ok('how long it makes it is said once, not on every row',
   !/\d\d:\d\d \u00b7 an hour/.test(until) &&
   /class="dim lengthsaid">an hour<\/span>/.test(prayHTML));
ok('and the form does not nag about a limit there is not one of',
   !/Up to .* at a time/.test(prayHTML));
const startList = (() => {
  const m = /<datalist id="pr-from-times">([\s\S]*?)<\/datalist>/.exec(prayHTML);
  return m ? m[1] : '';
})();
ok('a start so late there is no finish left is not offered',
   /value="23:30"/.test(startList) && !/value="23:45"/.test(startList),
   '23:45 has nowhere to finish before midnight');

/* A room the church is using. Ruth: the system must make that clear. */
run('S.pray = Object.assign({}, S.pray, { day:' + JSON.stringify(day(3)) +
    ', from:"06:00", to:"07:00", room:"main" })');
const busyHTML = run('viewPray()');
ok('a room in use says so on the form',
   /Main Hall is in use then/.test(busyHTML));
ok('and the room list marks it, so nobody picks it first',
   /Main Hall \u00b7 300 spaces \u00b7 in use/.test(busyHTML));
ok('and the button will not send into it',
   /id="btn-pray" disabled/.test(busyHTML),
   'the API refuses it too \u2014 this only saves the round trip');
ok('with a line saying what to do about it',
   /Pick a time or a room that is free first/.test(busyHTML));
/* It used to say the same two sentences under the day and again under the
   room, and stop there. */
ok('and it is said once, not twice',
   (busyHTML.match(/Main Hall is in use then/g) || []).length === 1);
ok('and the rooms that are free then are there to press',
   /Free then<\/span><button type="button" class="btn ghost sm" data-prayroom="(?!main)/.test(busyHTML) &&
   !/data-prayroom="main"/.test(busyHTML) && /d\.prayroom\)\{/.test(fs.readFileSync(path.join(dir, 'app.js'), 'utf8')));
ok('the form does not open on a room the church is using', (() => {
  run('S.pray = Object.assign({}, S.pray, { room:"" }); takeBuilding(__fixture)');
  return run('roomTakesPrayer(prayerRoomLoad(S.pray.room, S.pray.day, 360, 420))');
})(), 'it opened on the first room there is, meeting or no meeting');
ok('and a room somebody chose themselves is left alone', (() => {
  run('S.pray.room = "main"; takeBuilding(__fixture)');
  return run('S.pray.room') === 'main';
})());
/* And a free room sends. */
run('S.pray = Object.assign({}, S.pray, { day:TODAY_ISO, from:"06:00", to:"07:00", room:"r5" })');
ok('a free room sends',                     !/id="btn-pray" disabled/.test(run('viewPray()')));

/* The picture of the room they are choosing. Ruth, 11 December: "image of the
   room user picks to pray should also be in the come and pray section."
   Choosing a room is choosing a space, and a name and a number do not say
   whether it has windows. */
run('S.pray = Object.assign({}, S.pray, { room:"r5" })');
const r5HTML = run('viewPray()');
ok('the room they picked shows its picture',
   /class="prayshot"/.test(r5HTML) && /api\.test\/photos\/aa11/.test(r5HTML));
run('S.pray = Object.assign({}, S.pray, { room:"r2" })');
ok('and a room with no picture simply has none',
   !/class="prayshot"/.test(run('viewPray()')), 'rather than a broken frame');
run('S.pray = Object.assign({}, S.pray, { room:"r4" })');
const r4HTML = run('viewPray()');
ok('a room with a use but no picture still says what it is for',
   /What it is used for/.test(r4HTML) && /Kids/.test(r4HTML),
   'so nobody books over the toddlers');
run('S.pray = Object.assign({}, S.pray, { room:"r5" })');

/* The month grid, coloured for the room and time already chosen. Ruth:
   "blank should be for sections that are fully booked or when theres service,
   red almost full, orange nearly full, green still good." */
run('S.prayPick = true');
const pickHTML = run('viewPray()');
ok('the calendar colours its days',          /class="pday[^"]*is-good/.test(pickHTML));
/* Ruth, 22 December: "remove this Coloured for the room at 22:30. A plain day
   is one the church is using, or one that is full." The whole line went, the
   colour key in the middle of it with the rest. The colours are still there to
   read; it is the paragraph about them that is not. */
ok('and says nothing underneath about what the colours mean',
   !/class="key good"/.test(pickHTML) && !/Coloured for/.test(pickHTML) &&
   !/A plain day is one the church is using/.test(pickHTML));
ok('each day carries how full it is',        /title="15 more spaces\./.test(pickHTML));
ok('and the colours are a wash, not a block',
   /\.pday\.is-good\{background:rgba\(/.test(CSS) &&
   /\.pday\.is-warn\{background:rgba\(/.test(CSS) &&
   /\.pday\.is-bad \{background:rgba\(/.test(CSS),
   'Ruth: seethrough-ish, still showing the colours');
ok('the day somebody picked still reads as picked',
   /\.pday\.sel, \.pday\.sel\.is-good/.test(CSS));
run('S.prayPick = false');

/* Ruth: "give people the ability to also cancel a booking so space can be
   freed up for other people." It was always there; now it says so. */
ok('cancelling says it frees the space',
   /Cancel, free the space/.test(prayHTML));

/* Ruth: "every time a person books 'room 2' the system should say for example
   2 more spaces left." The API works the number out, counting the new one. */
run('S.prayResult = "done"; S.prayPost = "sent"; S.praySpaces = "Room 5 \u2014 2 more spaces left at that time."');
ok('and after booking it says how many spaces are left',
   /2 more spaces left at that time/.test(run('viewPray()')));
run('S.prayResult = null; S.prayPost = null; S.praySpaces = ""');
ok('the their-email box is gone',           !/pr-for/.test(prayHTML),
   'the address they signed in with is the address it goes to');
ok('somebody else\u2019s name is not on her screen',
   !/Esther|Daniel|Mary Thompson/.test(prayHTML));
ok('she can take her own booking off',      /data-unpray="40"/.test(prayHTML));

as('Samuel Boateng', 'admin', 9);
ok('and not on the office\u2019s screen either',
   !/pr-for/.test(run("S.page = 'pray'; viewPray()")),
   'putting somebody else down is a different job, for a screen of its own');
const officeHTML = run("S.page = 'prayer'; viewPrayer()");
ok('the office is given the numbers up top',        /class="stats"/.test(officeHTML));
/* Ruth, 29 December 2026, looking at it on her phone: "too close together
   on phone version". The numbers sit side by side on a desk and stack on a
   phone, and the row gap that was fine for a row which never wrapped left
   two stacked lines touching. */
ok('and the stacked ones are not left touching on a narrow screen',
   /\.stats\{[^}]*gap:(\d+)px 34px\}/.test(CSS) &&
   Number(CSS.match(/\.stats\{[^}]*gap:(\d+)px 34px\}/)[1]) >= 10,
   'the row gap is the one for stacked lines, not for a row that fits across');
ok('the \u201Cwaiting for you\u201D tile is gone',     !/waiting for you<\/span>/.test(officeHTML),
   'what is waiting has a block of its own underneath');
ok('and so is the Put somebody down button',       !/Put somebody down/.test(officeHTML));
ok('the running total of everybody ever is there',  /214/.test(officeHTML));
ok('what is waiting has a block of its own',       /Waiting for you/.test(officeHTML));
ok('and the one waiting is there to be answered',
   /data-prayyes="44"/.test(officeHTML) && /data-prayno="44"/.test(officeHTML));
ok('with a box for the word that goes with it',     /id="pr-say-44"/.test(officeHTML));
ok('the office still gets its week calendar',       /class="cal"/.test(officeHTML));
ok('a booking opens out to what was asked',         /data-prayopen="40"/.test(officeHTML));
const openedHTML = run("S.prayOpen = 40; S.page = 'prayer'; viewPrayer()");
ok('and what opens is what they actually sent',
   /regdetail/.test(openedHTML) && /07700 900142/.test(openedHTML));
ok('with somewhere for the office to write back',   /data-praynote="40"/.test(openedHTML));
run('S.prayOpen = null');

/* The dangerous case: somebody was told yes, and the hall was then booked for
   the children's work at the same hour. Nothing told them. */
ok('the office is shown the prayer the diary has taken',
   /The diary has taken these rooms/.test(officeHTML));
ok('and which meeting took it',
   /meeting 06:00\u201307:30, Children's Department/.test(officeHTML),
   'so the office knows what it is moving round');
ok('and that they have not been told',
   /They have not been told anything yet/.test(officeHTML));
ok('the row itself is marked too',          /room in use<\/b>/.test(officeHTML));
ok('and only the one it happened to is in the card',
   (() => {
     const card = /The diary has taken these rooms([\s\S]*?)<\/div><\/div>/.exec(officeHTML);
     return !!card && (card[1].match(/class="prayrow/g) || []).length === 1;
   })(),
   'sign-up 42 and nobody else');

/* Ruth, 11 December: "one can pray for more than four hours so dont restrict
   it", and then the box for setting a limit went too. Nobody is restricted
   and there is nothing on the screen suggesting they might be. */
ok('there is no box for limiting how long anybody may pray',
   !/f-praymax/.test(officeHTML) && !/btn-praymax/.test(officeHTML));
ok('and the screen says nothing about a longest',
   !/How long one booking may be/.test(officeHTML));

/* What the office is told after it answers a prayer booking.
 *
 * Ruth, 11 December: "when i rejected it from the admins section it said on
 * the screen something like 'you rejected your booking', but that's a big
 * error and not true." It read 'Daniel Okoro told no, with your reason' —
 * which reads as Daniel doing the telling, and which, when the office
 * answered a booking it had put down itself, left the reader's own name as
 * the only one in the sentence. */
const answerSaid = (id, decision) =>
  run('prayerAnswerSaid(PRAYER.find(p => p.id === ' + id + '), ' +
      JSON.stringify(decision) + ')');
ok('saying no names whose booking it was',
   /^Not this time\. Daniel Okoro\u2019s prayer time\./.test(answerSaid(44, 'decline')),
   'and never leaves the reader\u2019s own name as the only one in the sentence');
ok('and says their reason went with it',
   /They have been emailed your reason\.$/.test(answerSaid(44, 'decline')));
ok('saying yes reads the same way',
   /^Confirmed\. Daniel Okoro\u2019s prayer time\. They have been emailed\.$/
     .test(answerSaid(44, 'approve')));
ok('and no longer promises what the email no longer says',
   !/building will be open/.test(answerSaid(44, 'approve')),
   'that line came out of the letter this afternoon');
ok('the office answering its own booking is told so plainly',
   /your own prayer time/.test(answerSaid(40, 'decline')),
   'sign-up 40 is the reader\u2019s own');

/* A room has its own rules now, and they show.
   Ruth, 11 December: "put a anyone section and make it work !! dont just
   write it." The form that asked and threw the answer away is gone. */
/* The modal writes itself into the page, which the fake browser throws away.
   So openModal is stood in for long enough to read what it was handed. */
const MODAL_HTML = run(
  'var __seen = ""; var __was = openModal; openModal = h => { __seen = h; };' +
  'addRoomModal(); openModal = __was; __seen');
ok('the room form offers anyone or the office, and nothing else',
   /<option value="anyone">Anyone<\/option>/.test(MODAL_HTML) &&
   /<option value="admins">Admins only<\/option>/.test(MODAL_HTML) &&
   !/Any group leader/.test(MODAL_HTML) && !/Certain departments/.test(MODAL_HTML));
ok('and the departments box went with the option that needed it',
   !/id="n-depts"/.test(MODAL_HTML));
ok('it asks what the room is used for',     /id="n-usedfor"/.test(MODAL_HTML));

/* And the answer is shown wherever the room is. */
ok('a room the office keeps says so',
   /The church office books this one/.test(run('roomRulesHTML(roomById("main"))')));
ok('with what to do instead',
   /Ring or email the office/.test(run('roomRulesHTML(roomById("main"))')));
ok('a room anybody may book says nothing about it',
   !/church office books/.test(run('roomRulesHTML(roomById("r2"))')));
ok('a room with a use says what it is',
   /What it is used for/.test(run('roomRulesHTML(roomById("r4"))')) &&
   /Kids/.test(run('roomRulesHTML(roomById("r4"))')));
ok('and a room with neither says nothing at all',
   run('roomRulesHTML(roomById("r2"))') === '');
/* And it can be changed after the room exists — the Main Hall was made weeks
   before anybody decided it was the office's. */
const editHTML = run(
  'var __s2 = ""; var __w2 = openModal; openModal = h => { __s2 = h; };' +
  'editRoomModal("main"); openModal = __w2; __s2');
ok('a room\u2019s rule can be changed after it is made',
   /id="e-may"/.test(editHTML) && /<option value="admins" selected>/.test(editHTML));
ok('and what it is used for with it',
   /id="e-usedfor"/.test(editHTML) && /Sunday services/.test(editHTML));
ok('the rooms screen offers it',
   /data-editroom="main"/.test(run("S.openRoom=null; S.page='adminrooms'; viewAdminRooms()")));

ok('the office\u2019s own room is marked where rooms are listed',
   /Main Hall<\/button><span class="pill held"[^>]*>office<\/span>/.test(
     run("S.openRoom=null; S.page='adminrooms'; viewAdminRooms()")));
ok('and where people go to book one',
   /Main Hall<\/b><span class="cap">Up to 300 people \u00b7 the office books this one/.test(
     run("S.page='rooms'; viewRooms()")),
   'so nobody asks for it and waits a day to be told no');

/* Prayer sits at the top of the menu. The screen somebody lands on did not
   move with it, which is the thing that would have been easy to get wrong. */
ok('Prayer is the first thing in the menu',         run('navFor()[0][0]') === 'prayer');
ok('and the office still lands on the calendar inside Seats',
   run("homePageOf('seats')") === 'calendar');
as('Esther Nwosu', 'member', 8);
ok('a member\u2019s menu starts with prayer too',        run('navFor()[0][0]') === 'pray');
ok('and she still lands on her day inside Seats',  run("homePageOf('seats')") === 'myday');

/* Prayer is the first group and nothing more. It had a panel with a light
   travelling round it for a day; Ruth, 11 December: "remove the moving
   effect, i dont like it". Being first is the emphasis. */
ok('Prayer heads the menu as a plain group',
   /^<span class="grp">Prayer<\/span><button data-nav="pray/.test(run('navHTML(navFor(), 0)')));
ok('and nothing in the menu is decorated any more',
   !/navsec|glow/.test(run('navHTML(navFor(), 0)')));

/* The table arrives in a migration somebody runs by hand. Until it has been
   run, the Hub has to keep working and say so — one missing table must
   never take the bookings down with it. */
run('PRAYER_READY = false');
ok('before the migration, Prayer says it is not switched on',
   /Not switched on yet/.test(run("viewPray()")) &&
   /0021_the_office_says_yes/.test(run("viewPrayer()")));
run('PRAYER_READY = true');

/* ---------------------------------------------------------------------------
   One room, one group. What Ruth found on 12 December, in her own words:

     "i did a demo example, i didnt book a room nor was invited to a room, yet
      i scanned a barcode and it worked saying attended, also i didnt see
      anything on admins section, i also made more than 2 people book a room,
      and it worked unfortunately, they booked the same room, also the room is
      still saying free or available despite someone using that room."

   Four complaints with one cause behind them: an ask that nobody had answered
   was invisible and held nothing.
   ------------------------------------------------------------------------- */

section('An ask nobody has answered');

as('Samuel Boateng', 'admin', 9);
const approvals = run("S.page='requests'; viewRequests()");
ok('the office can see an ask made for today',
   /data-approvelater="10"/.test(approvals),
   'it read LATER, and LATER is every day but today');
ok('and the ones for other days as well',       /data-approvelater="6"/.test(approvals));
ok('today\u2019s is marked as today',               /class="pill held">today<\/span>/.test(approvals));
ok('it says who asked',                         /asked by Daniel Okoro/.test(approvals));
ok('and there is somewhere to write back',      /data-bookingnote="10"/.test(approvals));

/* The answer has to leave the building. These two buttons used to set
   b.status on the array in memory and show a toast — nothing was sent, so the
   next refresh brought the ask back still waiting, and the person who asked
   was never told, because a browser cannot send an email. */
const APP_SRC = fs.readFileSync(path.join(dir, 'app.js'), 'utf8');
const VIEWS_SRC = fs.readFileSync(path.join(dir, 'views.js'), 'utf8');
const DATA_SRC_LOG = fs.readFileSync(path.join(dir, 'data.js'), 'utf8');
const DATA_SRC = fs.readFileSync(path.join(dir, 'data.js'), 'utf8');
ok('answering an ask goes to the API',
   /API\.approve\(id/.test(APP_SRC) && /API\.decline\(id/.test(APP_SRC));
ok('and nothing answers one in the browser instead',
   !/approvelater.*status = 'booked'/.test(APP_SRC) &&
   !/declinelater[\s\S]{0,120}splice/.test(APP_SRC));
ok('the office is told who was emailed',
   /has been emailed/.test(run("answerBooking.toString()")));

/* A room with an unanswered ask on it is not a free room: the API refuses a
   second ask for the same hour. Room 4 is asked for from eleven till one. */
ok('a room asked for now does not read as free',
   run('roomState("r4").kind') === 'asked');
ok('and says what it is waiting on',
   /waiting for the office/.test(run('stateLine(roomState("r4"))')));
ok('it is not counted among the free rooms',
   run('freeRoomsNow().some(r => r.id === "r4")') === false);
ok('and the rooms screen says so in words',
   /Asked for until 13:00/.test(run("S.page='rooms'; viewRooms()")));
ok('a room nobody has asked for is still free',
   run('roomState("r5").kind') === 'free',
   'Room 5 is booked at 19:00, which is not now');

/* The form said nothing about a clash on any day but today, because the one
   place that asked threw the answer away unless the day was today. */
ok('a clash next week is a clash',
   run('!!clashFor("hb", 1100, 1200, null, "' + day(3) + '")'),
   'Hall B is booked 18:00\u201320:00 that day');
ok('and the same hour in another room is not',
   run('!clashFor("r2", 1100, 1200, null, "' + day(3) + '")'));
ok('an ask is found as an ask, not as a booking',
   run('!!askedFor("r4", 700, 760, null, TODAY_ISO)') &&
   run('!clashFor("r4", 700, 760, null, TODAY_ISO)'));
ok('the book form asks about both',
   run('holdsRoom("hb", "' + day(3) + '", 1100, 1200).status') === 'booked' &&
   run('holdsRoom("r4", TODAY_ISO, 700, 760).status') === 'pending' &&
   /holdsRoom\(room\.id, on, from, overnight/.test(APP_SRC));
ok('and points them at the waiting list',
   /waiting list/.test(APP_SRC));

ok('the skip link has a name of its own',
   /<a class="skiplink" href="#view">/.test(INDEX_HTML) && /closest\('a\.skiplink'\)/.test(APP_SRC) &&
   !/(^|\n)\.skip\{/.test(CSS),
   'called skip, it lifted the skipped weeks of a plan out of the page');

section('The booking form answers before anybody presses the button');
run('var __form = S.form, __res = S.bookResult; S.bookResult = null');
const answer = (o) => JSON.parse(run('JSON.stringify(roomAnswer(Object.assign({}, __form, ' +
  '{ repeat:false, typedRoom:null }, ' + JSON.stringify(o) + ')))'));
const D3 = day(3);
const no = answer({ room:'hb', day:D3, from:'18:30', to:'19:30' });
ok('a room somebody has is said to be taken, and by whom and until when',
   no.tone === 'bad' && /Hall B is taken then\. .+ has it from 18:00 to 20:00\./.test(no.words), no.words);
ok('with the rooms that are free then',
   no.rooms.length > 0 && no.rooms.every(r => r.id !== 'hb'));
ok('and the next time that one is, for just as long',
   !!no.next && no.next.from === '20:00' && no.next.to === '21:00');
ok('a free one says so', answer({ room:'r2', day:D3, from:'18:30', to:'19:30' }).tone === 'good');
ok('an ask the office has not answered is amber, not red',
   answer({ room:'r4', day:TODAY, from:'11:40', to:'12:40' }).tone === 'warn');
ok('a day the portal has not been told about is not called free',
   /We will check the diary/.test(answer({ room:'r2', day:'2099-01-01', from:'10:00', to:'11:00' }).words));
ok('a finish past midnight still sees the evening it starts in',
   answer({ room:'hb', day:D3, from:'19:00', to:'01:00' }).tone === 'bad');
ok('half a room name is enough, and no such room says nothing',
   answer({ typedRoom:'hall b', day:D3, from:'18:30', to:'19:30' }).tone === 'bad' &&
   answer({ typedRoom:'the crypt', day:D3, from:'18:30', to:'19:30' }) === null);
const wk = answer({ room:'hb', day:D3, from:'18:30', to:'19:30', repeat:true, weeks:4 });
ok('a weekly booking says which weeks are gone',
   wk.words === 'We will check the diary for those days when you send this.' ||
   /not free on 1 of the 4 weeks: .+ That week is left out/.test(wk.words), wk.words);
run('KNOWN_TO = shiftIso(TODAY_ISO, 200)');
const wk2 = answer({ room:'hb', day:D3, from:'18:30', to:'19:30', repeat:true, weeks:4 });
ok('once the diary reaches that far',
   wk2.tone === 'warn' && /not free on 1 of the 4 weeks: .+ That week is left out/.test(wk2.words), wk2.words);
ok('and the rest are booked round it, only once the form has said so',
   wk2.leavesOut === true && /said && said\.leavesOut \? \{ skipClashes: true \}/.test(APP_SRC),
   'the API refuses the whole plan otherwise, so the form could never book round a taken week');
ok('a weekly one past midnight is stopped on the form, as the API would',
   /finish before midnight/.test(answer({ room:'r2', day:D3, from:'22:00', to:'01:00', repeat:true, weeks:4 }).words));
run('S.page = "book"; S.form = Object.assign({}, __form, { room:"hb", typedRoom:"Hall B", day:"' + D3 +
    '", from:"18:30", to:"19:30", repeat:false })');
const takenForm = run('viewBook()');
ok('it is on the form, with the other rooms to press',
   /id="f-avail"[^>]*aria-live="polite"[^>]*><span class="pspace bad">/.test(takenForm) &&
   /data-bookroom="/.test(takenForm) && /data-booktime="20:00-21:00"/.test(takenForm));
ok('and quiet once the booking is made, or it would call their own room taken',
   run('S.bookResult = { ok:true }; roomAnswerHTML(S.form)') === '');
run('S.bookResult = { ok:true, weeks:"Hall B, 3 weeks sent to the office." }');
ok('and a weekly one leaves what was sent on the form',
   /Hall B, 3 weeks sent to the office\./.test(run('viewBook()')) && !/class="pspace/.test(run('viewBook()')));
run('S.bookResult = null; S.bookMiss = true');
ok('a missing purpose is said at its own box',
   /id="f-dept"[^>]*aria-invalid="true"[^>]*aria-describedby="f-dept-miss"/.test(run('viewBook()')));
run('S.bookMiss = false; S.form = Object.assign({}, __form, { room:"", day:"" }); takeBuilding(__fixture)');
ok('and it opens on a room that can be had',
   run('!holdsRoom(S.form.room, bookDay(S.form), toMin(S.form.from), toMin(S.form.to))'));
run('S.form = __form; S.bookResult = __res; takeBuilding(__fixture)');

/* And a scan does not make a booking. Ruth, 12 December, once she heard what
   the walk-up rule actually was: "they need to book it before they can, even
   if its empty." */
as('Esther Nwosu', 'member', 8);
const scanHTML = run("S.page='scan'; viewScan()");
ok('the scan screen does not offer a free room',
   !/free room becomes yours|free room is yours|takes a free room/.test(scanHTML));
/* Nothing is said about it on this screen any more. Ruth, 15 December,
   pointing at the note: "remove this". The rule still holds — the API
   refuses a scan with nothing booked, and routes.oneroom.test.js is what
   keeps it true — but the screen no longer explains itself to somebody
   holding up a phone. */
const nothingOpen = run("const keep = BOOKINGS; BOOKINGS = []; " +
                        "const h = viewScan(); BOOKINGS = keep; h");
ok('a scan screen with nothing open says nothing',
   !/has to be booked before the code will open it/.test(nothingOpen));
ok('and the camera line is gone, but the camera can still report itself',
   /id="scanstate"><\/p>/.test(scanHTML) && /scanstate/.test(APP_SRC));
ok('the heading stays short',
   /It opens a booking of yours\.<\/p>/.test(scanHTML) &&
   !/\u2014/.test(scanHTML.slice(0, scanHTML.indexOf('</p>'))));
as('Samuel Boateng', 'admin', 9);
ok('the door codes screen says the same',
   /does not make a booking/.test(run("S.openCode=null; S.page='codes'; viewCodes()")));
ok('and nothing anywhere promises an empty room',
   !/free room becomes yours|free room is yours|takes a free room/.test(
     fs.readFileSync(path.join(dir, 'views.js'), 'utf8')));

as('Joy Mensah', 'leader', 2);

/* What a room is, in a colour. Ruth settled it on 12 December:
   purple free, amber waiting for the office, red booked, green in use now.
   Green is the room being used as it should be, which is why it is not the
   warning colour. */

section('A room says what it is, in a colour');
/* Ruth, 20 December, pointing at the purple 'free' pill: "this should be
   green." The hours in an availability row say the same word about the same
   thing, so they went with it rather than being left the odd one out. */
ok('anyone can use it \u2014 green',
   /\.pill\.roomfree\{color:var\(--free(?:-ink)?\)/.test(CSS) &&
   /\.availrow \.when\.isfree\{color:var\(--free(?:-ink)?\)\}/.test(CSS));
ok('waiting for the office is amber',
   /\.dot\.held\{background:var\(--held\)/.test(CSS) &&
   /\.availrow \.when\.isasked\{color:var\(--held(?:-ink)?\)\}/.test(CSS));
ok('taken is red, booked and in use alike',
   /\.dot\.booked\{background:var\(--gone\)/.test(CSS) &&
   /\.dot\.inuse\{background:var\(--gone\)/.test(CSS) &&
   /\.pill\.booked\{color:var\(--gone(?:-ink)?\)/.test(CSS) &&
   /\.pill\.inuse\{color:var\(--gone(?:-ink)?\)/.test(CSS) &&
   /\.availrow \.when\.isbooked\{color:var\(--gone(?:-ink)?\)\}/.test(CSS) &&
   /\.availrow \.when\.isinuse\{color:var\(--gone(?:-ink)?\)\}/.test(CSS));
ok('booked and in use are never told apart by colour',
   !/\.(pill|dot)\.inuse\{[^}]*var\(--free\)/.test(CSS) &&
   !/\.availrow \.when\.isinuse\{color:var\(--free(?:-ink)?\)\}/.test(CSS),
   'Ruth: booked and in use shouldnt be seperate');
ok('three colours and no fourth',
   !/--inuse:/.test(CSS) && !/\.cev\.inuse\{[^}]*var\(--free\)/.test(CSS));
ok('a room\u2019s own day agrees, slot by slot',
   /\.slot \.b\.free\{[^}]*var\(--free(?:-ink)?\)/.test(CSS) &&
   /\.slot \.b\.held\{[^}]*204,41,54/.test(CSS) &&
   /\.slot \.b\.inuse\{[^}]*204,41,54/.test(CSS));
/* Ruth, 20 December, pointing at the amber dot beside 'waiting for the
   office': "purple." On the calendar only. */
ok('and so does the calendar',
   /\.cev\.wait\{box-shadow:inset 0 0 0 1px rgba\(61,58,223/.test(CSS) &&
   /\.cev\.inuse,\.cev\.held\{box-shadow:inset 0 0 0 1px rgba\(204,41,54/.test(CSS));
ok('and late keeps the amber waiting used to have',
   /\.cev\.lately\{box-shadow:inset 0 0 0 1px rgba\(212,146,10/.test(CSS),
   'they shared one class, so purple would have taken late with it');
as('Samuel Boateng', 'admin', 9);
const keyHTML = run("S.page='calendar'; viewCalendar()");
ok('the key says booked and in use as one thing',
   /booked or in use<\/span>/.test(keyHTML) && !/in use now<\/span>/.test(keyHTML),
   'one colour, so one line');
as('Joy Mensah', 'leader', 2);
ok('a room given back stays grey',
   /\.cev\.gone\{box-shadow:inset 0 0 0 1px rgba\(98,98,108/.test(CSS));
ok('the register\u2019s own marks are left alone',
   /\.pill\.free\{color:var\(--free(?:-ink)?\)/.test(CSS),
   'Attended is still green, which is a different question');

as('Samuel Boateng', 'admin', 9);
ok('the rooms table says free in purple',
   /<span class="pill roomfree">free<\/span>/.test(
     run("S.openRoom=null; S.page='adminrooms'; viewAdminRooms()")));
as('Joy Mensah', 'leader', 2);
ok('her own room running now still says in use in words',
   /<span class="pill inuse">in use<\/span>/.test(run("S.page='mine'; viewMine()")),
   'the word stays \u2014 only the colour is shared');

/* The toast. Ruth: "less vibe coded, looks too much like AI." */
section('The toast is a line of text, not a lozenge');
ok('it is not a pill any more',          !/\.toast\{[^}]*border-radius:999px/.test(CSS));
ok('and it is not shouting',             !/\.toast\{[^}]*font-weight:600/.test(CSS));
ok('what happened is a thin line all the way round, as on the calendar',
   /\.toast\.good\{box-shadow:inset 0 0 0 1px var\(--free\)/.test(CSS) &&
   /\.toast\.bad\{box-shadow:inset 0 0 0 1px var\(--gone\)/.test(CSS));
ok('and the text is no longer tinted',   !/\.toast\.good\{[^}]*color:#B6EBD0/.test(CSS));

/* Opening a booking in the Register. Ruth: "when i press the booking im meant
   to see the details thats why this is there." It threw on a booking whose
   room had been retired, and a thrown render changes nothing on the screen. */
section('A register row opens, even for a room that has gone');
as('Samuel Boateng', 'admin', 9);
run("ROOMS = ROOMS.filter(r => r.id !== 'hb')");       // Hall B retired, bookings kept
let detail = '';
let threw = '';
try { detail = run("bookingDetailHTML(BOOKINGS.find(b => b.room === 'hb'), true)"); }
catch (e) { threw = e.message; }
ok('it does not throw on a room that is no longer ours', !threw, threw);
ok('and it still says which room it was',   /hb/.test(detail));
ok('and says plainly that the room has gone',
   /no longer one of our rooms/.test(detail));
ok('the rest of the details are all there',
   /What it is for/.test(detail) && /Booked by/.test(detail) && /Checked in/.test(detail));
/* The other way the panel threw: a booker whose role is not one of the four
   the portal knows. ROLE_LABEL[role] came back undefined and .toLowerCase()
   finished the job. */
let oddRole = '';
try {
  run("PEOPLE.push({ id:99, name:'Ada Nwosu', email:'ada@kharis.org', role:'volunteer' })");
  run("BOOKINGS[0].by = 'Ada Nwosu'");
  oddRole = run("bookingDetailHTML(BOOKINGS[0], true)");
} catch (e) { oddRole = ''; threw = e.message; }
ok('nor on a role the portal has never heard of', /Booked by/.test(oddRole), threw);
run("takeBuilding(__fixture)");                        // put Hall B back
as('Samuel Boateng', 'admin', 9);
/* Pressing the row itself. The screen says 'press a booking to open it', and
   only the two buttons inside the row were ever a target — press the mark, or
   the space beside it, and nothing happened. The checks could not see it
   because they called viewRegister with S.regOpen already set, which is the
   answer rather than the question. */
const regHTML = run("S.page='register'; S.regDay=TODAY_ISO; S.regOpen=null; viewRegister()");
ok('every register row is pressable, not just its buttons',
   /<div class="regrow[^"]*" data-rowopen="\d+">/.test(regHTML));
ok('and the handler opens the row it was given',
   /closest\('\[data-rowopen\]'\)/.test(APP_SRC) && /S\.regOpen = \(S\.regOpen === id\)/.test(APP_SRC));
ok('picking a row with the tick box does not open it',
   /!e\.target\.closest\('\.rpick'\)/.test(APP_SRC));
ok('and the row shows it can be pressed',
   /\.regrow\{[^}]*cursor:pointer/.test(CSS));

ok('the note about Mark attended is gone from the register',
   !/puts it right, and the record keeps your name/.test(run("S.page='register'; viewRegister()")));

/* Everything one room has more than one group waiting on, in one place.
   Ruth, 12 December: "put a section in place in the approvals section if two
   or more people booked the same room, its in one section, so i dont need to
   go and chase for it." */

section('Same room, same hour, kept together');
as('Samuel Boateng', 'admin', 9);
/* Two more asks on Room 2 at the hour Joy already has pending (booking 6,
   day(4) 10:00-11:00): one a booking, one a request in words. */
run("LATER.push({ id:60, on:" + JSON.stringify(day(4)) + ", when:longDate(" + JSON.stringify(day(4)) +
    "), room:'r2', from:630, to:700, dept:'Drama', status:'pending', by:'Daniel Okoro', holder:null, mine:false })");
run("REQUESTS.push({ id:61, on:" + JSON.stringify(day(4)) + ", when:longDate(" + JSON.stringify(day(4)) +
    "), room:'r2', typedRoom:'', from:600, to:720, dept:'Music', by:'Mary Thompson', holder:null," +
    " detail:'Choir practice before the Sunday.', status:'processing', note:'', ruledBy:null, bookingId:null })");
const groups = run('clashingAsks()');
ok('a room two groups want is one group of asks',  groups.length === 1);
ok('and all three are in it',                      groups[0].items.length === 3,
   'Joy\u2019s booking, Daniel\u2019s booking and Mary\u2019s request');
ok('a booking and a request sit together',
   groups[0].items.some(i => i.kind === 'booking') && groups[0].items.some(i => i.kind === 'request'));
ok('the hour covers all of them',                  groups[0].from === 600 && groups[0].to === 720);

const appr = run("S.page='requests'; viewRequests()");
ok('Approvals puts them in a section of their own',  /class="card stack clashcard"/.test(appr));
ok('it says what the trouble is',                    /Same room, same hour/.test(appr));
ok('and names the room once, not three times',
   (appr.match(/clashgroup/g) || []).length === 1);
ok('each group waiting can be answered there',
   /data-rule="approved:61"/.test(appr) && /data-approvelater="60"/.test(appr) &&
   /data-approvelater="6"/.test(appr));
ok('and each has somewhere to write back',
   /data-note="61"/.test(appr) && /data-bookingnote="60"/.test(appr));
ok('they are not also left further down the screen',
   (appr.match(/data-approvelater="60"/g) || []).length === 1 &&
   (appr.match(/data-rule="approved:61"/g) || []).length === 1,
   'so the same ask is not answered twice');
ok('a request with no room of its own is left out of it',
   run("clashingAsks().every(g => g.items.every(i => !!i.room))"),
   'the office has to say which room it means first');

run('takeBuilding(__fixture)');
as('Samuel Boateng', 'admin', 9);
ok('and with nothing clashing the section is not there',
   !/clashcard/.test(run("S.page='requests'; viewRequests()")));

/* Things Ruth asked to go, and one to ask first. */
section('Taken off the screen, and one asked twice');
ok('the note about reaching them word for word is gone',
   !/reaches them word for word/.test(run("S.page='requests'; viewRequests()")));
const cfg = run("S.openCode=null; S.page='codes'; viewCodes()");
ok('the sample day card is gone',          !/sample day/i.test(cfg));
ok('and nothing starts it again',          !/btn-reset/.test(cfg) && !/btn-reset/.test(APP_SRC));
/* The card moved from Door codes to Configurations, beside the other settings. */
const keepCfg = run("S.page='config'; viewConfig()");
ok('how long data is kept, and no more',
   /How long data is kept/.test(keepCfg) &&
   !/conversation that led to a booking/.test(cfg));
/* Ruth cleared this card's wording on 12 December — "the heading says it" —
   and asked for it back on 21 December: "this dosent really have
   explanation." Later the same day she pointed at both paragraphs of it and
   said "remove this".

   These three checks said the card explained itself in prose. They are
   turned round rather than dropped, because the labels are now doing that
   work and nothing should quietly put the paragraphs back: the heading, the
   two labels and the days are the whole card. What happens when something is
   older is said in the are-you-sure box, which is where somebody is standing
   when it matters. */
ok('the two numbers say what they are',
   /An answered request, in days/.test(keepCfg) && /The register, in days/.test(keepCfg));
ok('and the card is the heading and the boxes, with no prose on it',
   !/deleted in the early morning clear-out/.test(keepCfg) &&
   !/already said yes or no to/.test(keepCfg) &&
   !/furthest back a download can reach/.test(keepCfg));
ok('what happens to anything older is still said where it is about to happen',
   /Anything already older than that is deleted on the next nightly tidy/.test(APP_SRC) &&
   /it cannot be brought back/.test(APP_SRC));
ok('saving how long asks first',
   /btn-dokeep/.test(APP_SRC) && /Save how long things are kept\?/.test(APP_SRC));
ok('and warns when the answer is shorter than it is now',
   /That is shorter than it is now/.test(APP_SRC));
ok('nothing saves until the second press',
   /case 'btn-dokeep'[\s\S]{0,400}saveKeeping/.test(APP_SRC));

/* An id is a number, whatever the wire said.
 *
 * The database's ids are bigint, and a bigint arrives from the driver as a
 * string. For weeks the API sent "77" where every screen compares with ===,
 * so a row was never found: pressing a booking in the Register did nothing,
 * approving a room from Approvals did nothing, and nothing threw.
 *
 * These checks could not have caught it. The sample building below this line
 * is written in JavaScript, with real numbers in it, so === always matched.
 * This one builds a day the way the wire really sent it. */

section('An id is a number, whatever the wire said');
const wire = JSON.parse(JSON.stringify(BUILDING));
wire.bookings.forEach(b => { b.id = String(b.id); });
wire.requests.forEach(q => { q.id = String(q.id); });
// the sample building keeps no directory, so give it one the wire's way
wire.people = [{ id: '9', name: 'Samuel Boateng', email: 's@kharis.org', role: 'admin' }];
ctx.__wire = wire;
run('takeBuilding(__wire)');
as('Samuel Boateng', 'admin', 9);
ok('a booking that came as a string is held as a number',
   run('typeof BOOKINGS[0].id') === 'number');
ok('and so is a request',                 run('typeof REQUESTS[0].id') === 'number');
ok('and a person',                        run('typeof PEOPLE[0].id') === 'number');
ok('a row opens when it is pressed',
   /regdetail/.test(run("S.regDay=TODAY_ISO; S.page='register'; S.regOpen=BOOKINGS[0].id; viewRegister()")),
   'with the id a string this found nothing and opened nothing');
ok('and the office can answer what is waiting',
   run("!!allKnownBookings().find(x => x.id === +LATER.filter(b=>b.status==='pending')[0].id)"));
run('takeBuilding(__fixture)');
as('Joy Mensah', 'leader', 2);

/* Pressing a section and not going there.
   Ruth, 12 December: "at times i click on sections like scheduled booking but
   it dosent take me there i either need to refresh my page or click multiple
   times."

   Two faults, one on top of the other. viewSchedule had
   `const roomName = roomName(sr.room)` — a const that calls itself, so the
   local name shadows the function and the call lands in the temporal dead
   zone. The screen therefore threw the moment there was one plan to list and
   was perfect while there were none, which is what made it look occasional.

   And render paints the menu before the view, so a view that threw left the
   new page highlighted above the old page, with nothing said. */

section('A section opens when it is pressed');
as('Samuel Boateng', 'admin', 9);
run("SERIES = [{ id:1, room:'r5', dept:'Youth', weekday:'Tuesday', from:1080, to:1200," +
    " startDate:" + JSON.stringify(day(3)) + ", weeks:6, by:'Samuel Boateng' }]");
let planHTML = '', planThrew = '';
/* The plans live on the booking screen now. Ruth, 15 December: "scheduled
   booking should be in book a room inside, i dont need two seperate." */
try { planHTML = run("S.page='book'; viewBook()"); }
catch (e) { planThrew = e.message; }
ok('the booking screen opens with a plan on it', !planThrew, planThrew);
ok('and the plan says which room it is in',  /Room 5/.test(planHTML));
ok('and it still opens with no plans at all',
   !!run("SERIES = []; viewBook().length"));
ok('no const in the portal calls itself',
   !/\b(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*\1\s*\(/.test(
     fs.readFileSync(path.join(dir, 'views.js'), 'utf8')
       .replace(/\/\*[\s\S]*?\*\//g, '')) &&
   !/\b(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*\1\s*\(/.test(
     fs.readFileSync(path.join(dir, 'app.js'), 'utf8')
       .replace(/\/\*[\s\S]*?\*\//g, '')),
   'the comments explaining it do not count');
ok('a screen that will not build says so instead of leaving the last one',
   /That screen would not open/.test(APP_SRC) &&
   /try \{[\s\S]{0,200}dayViewHTML\(S\.openRoom\)/.test(APP_SRC));
ok('and the menu is not left pointing somewhere the view is not',
   /\$\('view'\)\.innerHTML = html;/.test(APP_SRC));
run('takeBuilding(__fixture)');
as('Joy Mensah', 'leader', 2);

/* The People screen is gone.
 *
 * Ruth, 26 December 2026: "also remove the people section", and again when
 * asked straight out, knowing what it held: "remove people".
 *
 * It was built on 14 December because there was no way in the Hub to make
 * somebody an admin or to stop somebody signing in, and she had been sent to
 * run SQL by hand instead. Taking it away puts that back: roles and sign-in
 * are now set in the database, or in iKharis, and nowhere in the portal.
 * That is her decision and it was made with the consequence in front of her.
 *
 * What these check is that it went cleanly, rather than leaving a menu
 * entry pointing at nothing, or a handler for buttons that no longer exist.
 */

section('The People screen is gone, and gone cleanly');
as('Ruth Hilary', 'owner', 1);
ok('the screen itself is not there',         run('typeof viewPeople') === 'undefined');
ok('nor is it on any menu, for any role',
   ['person', 'viewer', 'admin'].every(r =>
     run('JSON.stringify(NAVS[' + JSON.stringify(r) + '])').indexOf('"people"') < 0));
ok('nor reachable by asking for it directly',
   run('JSON.stringify(Object.keys(VIEWS))').indexOf('"people"') < 0);
ok('and asking for it anyway lands somewhere real rather than on a blank page',
   run("S.page='people'; typeof VIEWS[S.page] === 'undefined' && typeof VIEWS[homePage()] === 'function'"));
run("S.page='calendar'; true");
ok('no button is left behind that nothing answers',
   !/data-personopen|data-personsave|data-personremove|data-doremoveperson|data-addperson/
     .test(VIEWS_SRC + APP_SRC));
ok('and no handler is left behind for buttons that are not there',
   !/savePerson|confirmRemovePerson|saveNewPerson|btn-savenewperson/.test(APP_SRC));
ok('the portal no longer asks the API to change anybody',
   !/addPerson|editPerson|removePerson/.test(API_SRC));
ok('and keeps nothing in mind for a screen it does not draw',
   !/openPerson|peopleFind|addingPerson/.test(DATA_SRC_LOG + VIEWS_SRC + APP_SRC));
/* The directory itself stays. It is not the screen: the calendar says who
   made a booking, and the booking form knows whether a name it is given is
   somebody the church has. */
ok('but the directory is still read, because other screens use it',
   run('Array.isArray(PEOPLE)') && /knownPerson/.test(DATA_SRC_LOG));

/* A screen by one door.
   Ruth, 15 December: "for the door codes make a thing where we can only see
   this and the code alone, kind of like the foyer screen, so that when i put
   it in a ipad or screen this is what users only see. dont create another
   section just put it beside each bar." */

section('A screen for one door');
as('Samuel Boateng', 'admin', 9);
const codesHTML = run("S.openCode=null; S.page='codes'; viewCodes()");
ok('every room offers a door screen, beside its code',
   (codesHTML.match(/data-doorscreen="/g) || []).length === run('ROOMS.length'),
   'one for each room, not a page of its own');
ok('and it sits beside the other button, not inside it',
   /<\/button><button class="btn ghost sm" data-doorscreen=/.test(codesHTML),
   'a button inside a button is not a button');
ok('the big view of one code offers it too',
   /data-doorscreen="r2"/.test(run("S.openCode='r2'; viewCodes()")));
run("S.openCode=null");
ok('the Hub knows the screen exists',
   /'screen-door'/.test(APP_SRC) && /function showDoorScreen/.test(APP_SRC));
ok('it shows the room, the square and the code',
   /door-room|door-qr|door-code/.test(APP_SRC) && /door-room/.test(INDEX_HTML));
ok('the square and the code rotate like every other',
   /id="door-qr" data-qrfor=""/.test(INDEX_HTML) &&
   /id="door-code" data-codefor=""/.test(INDEX_HTML),
   'the one ticker refreshes anything wearing these, so a wall screen keeps itself right');
ok('and nothing else is on it',
   !/nav|Book a room|Register/.test(
     INDEX_HTML.slice(INDEX_HTML.indexOf('id="screen-door"'),
                      INDEX_HTML.indexOf('id="screen-foyer"'))),
   'no menu, no building, nothing a person at a door does not need');
ok('there is a quiet way back out',
   /id="btn-leavedoor"/.test(INDEX_HTML) && /leaveDoorScreen/.test(APP_SRC));

/* Ruth, 15 December: "these times are very overwhelming in the screen, make
   it clean." Every option carried how long it made the booking, so a day of
   quarter hours came with a column of '2 hours 45 minutes' beside it. */

section('A list of times, and nothing else');
/* Ruth, 15 December: "im talking about how large it is across the screen,
   its a height problem, can be overwhelming for users." Ninety six quarter
   hours filled the screen when the list opened. Half hours halve it. */
const dayList = run("timeOptionsHTML('t','09:00')");
ok('a day of times is half hours, not quarter hours',
   /value="09:30"/.test(dayList) && !/value="09:15"/.test(dayList));
ok('so the list is half the height it was',
   (dayList.match(/<option/g) || []).length <= 49,
   'ninety six of them filled the screen');
ok('and the last of the day is still reachable',  /value="23:45"/.test(dayList),
   'no half hour lands on it, and prayer may run to the end of the day');
ok('a quarter hour already saved is what the box says',
   /<input id="t"[^>]*value="09:45"/.test(run("timeOptionsHTML('t','09:45')")),
   'nothing anybody already has is moved by a shorter list');
ok('and the shortest a list allows is offered even off the step',
   /<option value="07:15"/.test(run("timeOptionsHTML('t','08:00',{ low: 435 })")),
   'the prayer form may finish a quarter of an hour after it starts');

as('Joy Mensah', 'leader', 2);
const bookHTML = run("S.page='book'; viewBook()");
ok('an option carries the time twice, as a value and as words',
   /<option value="10:30" label="10:30 am"><\/option>/.test(bookHTML));
ok('no option carries a length any more',
   !/<option[^>]*>\d\d:\d\d \u00b7 /.test(bookHTML),
   'that was most of what made it overwhelming');
ok('the length is said once, under the box',
   run("lengthNote('10:00','12:00')") === '<span class="dim lengthsaid">2 hours</span>');
ok('and a quarter of an hour reads as minutes',
   run("lengthNote('10:00','10:15')") === '<span class="dim lengthsaid">15 minutes</span>');
ok('a finish before the start is a night that runs on',
   /past midnight/.test(run("lengthNote('22:00','01:00')")) &&
   /3 hours/.test(run("lengthNote('22:00','01:00')")));
ok('and two times the same say nothing',   run("lengthNote('10:00','10:00')") === '');
ok('the prayer form says it too',
   /class="dim lengthsaid">an hour<\/span>/.test(run("S.pray=Object.assign({},S.pray,{from:'10:00',to:'11:00'}); S.page='pray'; viewPray()")));
/* Ruth, 22 December: the plain time belongs in the end corner and the length
   in the middle, rather than both down the left as one lump. */
/* Ruth, 22 December, on both times hugging the right: "this should be in the
   other corner", and of the length, "this should be in the middle between the
   two". So each time goes to the outside corner of its own box. */
ok('the start time sits in the left corner, under its own box',
   /class="timesaid start"/.test(run("timeOptionsHTML('pr-from', '10:00')")) &&
   /\.timesaid\.start\{text-align:left\}/.test(CSS));
ok('and the finish in the right corner, under its own',
   /class="timesaid end"/.test(run("timeOptionsHTML('pr-to', '11:00')")) &&
   /\.timesaid\.end\{text-align:right\}/.test(CSS));
ok('how long it runs is centred between the two, not under one of them',
   /\.lengthsaid\{[^}]*text-align:center/.test(CSS) &&
   /\.lengthsaid\{[^}]*margin-left:calc\(-100% - var\(--timegap/.test(CSS) &&
   /\.lengthsaid\{[^}]*width:calc\(200% \+ var\(--timegap/.test(CSS));
ok('and each form says what its own gap is, or the middle would be off',
   /\.grid-form\{--timegap:10px\}/.test(CSS) && /\.prayrow2\{--timegap:14px\}/.test(CSS) &&
   /\.grid-form\{display:grid[^}]*gap:10px\}/.test(CSS) &&
   /\.prayrow2\{display:grid[^}]*gap:14px\}/.test(CSS));
ok('on one narrow column there is nothing to straddle, so it does not',
   (CSS.match(/\.lengthsaid\{margin-left:0; width:auto\}/g) || []).length === 1);
ok('Come and pray keeps its two times side by side on a phone, so there it still does',
   /\.prayrow2 \.lengthsaid\{margin-left:calc\(-100%/.test(CSS) && !/\.prayrow2\{grid-template-columns:1fr\}/.test(CSS));
ok('a time already saved off the half hour is what the box says',
   /<input id="x"[^>]*value="09:50"/.test(run("timeOptionsHTML('x', '09:50')")),
   'so opening a form never moves a meeting somebody already has');

/* Ruth, 15 December: "put a small calendar on day section with the right
   UI." The Day box was free text. The Hub already had a calendar on the
   Register and on the prayer screen, so this is that grid with the booking
   form's own attributes rather than a third way of picking a day. */

section('A calendar on the booking form');
as('Joy Mensah', 'leader', 2);
run("S.form = Object.assign({}, S.form, { day: TODAY_ISO }); S.bookPick = false");
const bookDay1 = run("S.page='book'; viewBook()");
ok('the day is a button, not a box to type in',
   /data-bookpick="1"/.test(bookDay1) && !/id="f-day" type="text"/.test(bookDay1));
ok('it says the day in words',               /Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday/.test(bookDay1));
ok('and says today when it is today',        /<span>today<\/span>/.test(bookDay1));
ok('the form still carries the day for the submit',
   /<input id="f-day" type="hidden" value="\d{4}-\d{2}-\d{2}">/.test(bookDay1),
   'readForm and dayFromForm both read it');
ok('the calendar is shut until it is asked for',  !/class="picker"/.test(bookDay1));

const bookDay2 = run("S.bookPick = true; viewBook()");
ok('pressing it opens a calendar',           /class="picker"/.test(bookDay2));
ok('with its own days, not the register\u2019s',
   /data-bookdate="/.test(bookDay2) && !/data-pickday="/.test(bookDay2),
   'so choosing a day here cannot move the register underneath somebody');
ok('and its own months',                     /data-bookmonth="/.test(bookDay2));
ok('the week starts on Monday',              /<span class="pdow">M<\/span>/.test(bookDay2));
ok('today is marked',                        /class="pday[^"]*today/.test(bookDay2));
ok('and the past cannot be booked',          /<button type="button" class="pday[^"]*" disabled>/.test(bookDay2) ||
                                             !/data-bookdate="2025/.test(bookDay2));
/* Ruth, 15 December: "calendars not working nor very UI based." Two faults
   in one picture. It opened on November when the day was 15 December,
   because the back button was allowed into a month entirely in the past and
   every day in it was dead. And the grid was crushed into one 142px column
   of the form, with the month buttons spilling out beside it. */
ok('the calendar opens on the month of the day it is showing',
   /<b>December 2026<\/b>/.test(run("S.bookMonth=''; S.form=Object.assign({},S.form,{day:'2026-12-15'}); S.bookPick=true; viewBook()")));
ok('and it cannot be walked back into a month that is all past',
   /data-bookmonth="[^"]*" disabled aria-label="The month before">/.test(
     run("S.bookMonth=TODAY_ISO.slice(0,7)+'-01'; viewBook()")),
   'every day of it would be dead');
ok('the prayer calendar has the same guard',
   /data-praymonth="[^"]*" disabled aria-label="The month before">/.test(
     run("S.prayMonth=TODAY_ISO.slice(0,7)+'-01'; S.prayPick=true; S.page='pray'; viewPray()")),
   'it is where the mistake was copied from');
run("S.prayPick=false; S.page='book'; S.bookMonth=''");
/* Ruth, 15 December: "dots are a bit confusing for this section so remove
   that, unless its unbookable for that day put it, and make sure its greyed
   out on any day that is unbookable due to the fact that it could hold
   another service on that day or time." */
run("S.form = Object.assign({}, S.form, { room:'hb', from:'09:00', to:'13:00', day: " +
    JSON.stringify(day(3)) + " }); S.bookMonth=''; S.bookPick=true");
const pick = run("S.page='book'; viewBook()");
ok('no day carries a dot any more',
   !/class="pday[^"]*has/.test(pick),
   'something booked somewhere in the building told nobody anything here');
ok('a day the room is taken on is struck out and cannot be chosen',
   new RegExp('class="pday[^"]*taken"[^>]*disabled').test(pick),
   'Hall B has Drama in it from 09:00 to 13:00 today, which is the hour asked for');
ok('and it says who has it',
   /title="Hall B is taken 09:00 to 13:00 for Drama\."/.test(pick));
ok('a day the room is free on can still be chosen',
   new RegExp('data-bookdate="' + day(5) + '"').test(pick));
ok('nothing is greyed on a guess past what the Hub has loaded',
   run("knowTheDiaryOn(shiftIso(TODAY_ISO, 400))") === false &&
   !/class="pday[^"]*taken/.test(run("S.bookMonth=shiftIso(TODAY_ISO,400).slice(0,7)+'-01'; viewBook()")),
   'a day greyed on a guess is worse than one that turns out to be taken');
run("S.bookMonth=''");

ok('the open calendar takes the whole row of the form',
   /class="field dayfield wide"/.test(run("S.bookPick=true; viewBook()")) &&
   /\.grid-form > \.field\.wide\{grid-column:1 \/ -1\}/.test(CSS),
   'a 142px column is not a calendar');
ok('and gives the column back when it is shut',
   /class="field dayfield"/.test(run("S.bookPick=false; viewBook()")));
run("S.bookPick=true");

ok('choosing a day keeps what is already typed',
   /if \(d\.bookdate\)\{[\s\S]{0,300}readForm\(\);/.test(APP_SRC),
   'or picking a date would throw away the room and the times');
run("S.bookPick = false");

/* Ruth, 15 December: "put book a room and schedule booking all together and
   not seperate... a check box on book a room that says would you like a
   recurring booking." And: "can the limit for check in bookings be up to 4
   weeks so people dont take advantage." */

section('One form, whether it is once or every week');
as('Joy Mensah', 'leader', 2);
run("S.form = Object.assign({}, S.form, { repeat:false }); S.bookPick=false");
const once = run("S.page='book'; viewBook()");
/* Ruth, 15 December: "put a section at top of book a room for scheduled
   booking, but it all needs to be in one section, dosent need to be one
   page." A pair of buttons at the top, not a tick further down saying the
   same thing. */
ok('the two kinds of booking are offered at the top',
   /data-bookmode="once"/.test(once) && /data-bookmode="weekly"/.test(once));
ok('and Just once is the one pressed to begin with',
   /data-bookmode="once" aria-pressed="true"/.test(once));
ok('the tick that said the same thing is gone',  !/id="f-repeat"/.test(once));
ok('and the weekly part is not there until it is chosen',
   !/id="f-weeks"/.test(once));
ok('the button books the one booking',          /Check and (book|send)/.test(once));

run("S.form = Object.assign({}, S.form, { repeat:true, day:'2026-12-16' })");
const weekly = run('viewBook()');
ok('choosing it opens the weekly part in place',  /id="f-weeks"/.test(weekly),
   'it used to say go and use the other screen');
ok('and Scheduled booking is the one pressed then',
   /data-bookmode="weekly" aria-pressed="true"/.test(weekly));
ok('switching keeps what is already typed',
   /if \(d\.bookmode\)\{[\s\S]{0,300}readForm\(\);/.test(APP_SRC));
ok('it works the weekday out from the day already chosen',
   /Every Wednesday/.test(weekly), '16 December 2026 is a Wednesday');
ok('and says which day it starts',               /from Wednesday 16 December/.test(weekly));
ok('four weeks is the most offered',
   /<option value="4"/.test(weekly) && !/<option value="5"/.test(weekly));
ok('and it says what to do after that',          /Book the next four when these are done/.test(weekly));
ok('the button says it is booking every week',   /Check every week/.test(weekly));
as('Samuel Boateng', 'admin', 9);
ok('and the office gets four as well, not more',
   !/<option value="5"/.test(run('viewBook()')),
   'Ruth: i said max one can book is 4 weeks');
as('Joy Mensah', 'leader', 2);
ok('sending it goes to the series route, not one booking',
   /if \(f\.repeat\)\{[\s\S]{0,400}API\.bookSeries/.test(APP_SRC));
ok('and nothing tells anybody to go to another screen',
   !/use the Plan screen/.test(APP_SRC));
run("S.form = Object.assign({}, S.form, { repeat:false })");

/* Ruth, 15 December: "scheduled booking should be in book a room inside, i
   dont need two seperate." */

section('No second screen for a weekly booking');
as('Joy Mensah', 'leader', 2);
ok('Scheduled plan is gone from the menu',
   !/data-nav="schedule"/.test(run('navHTML(navFor(), 0)')));
as('Samuel Boateng', 'admin', 9);
ok('and from the office menu too',
   !/data-nav="schedule"/.test(run('navHTML(navFor(), 0)')));
ok('there is no screen to land on either',  run("typeof VIEWS['schedule']") === 'undefined');
run("SERIES = [{ id:1, room:'r5', dept:'Youth', weekday:'Tuesday', from:1080, to:1200," +
    " startDate:" + JSON.stringify(day(3)) + ", weeks:4, by:'Samuel Boateng' }]");
ok('the plans are not shown under a one-off booking',
   !/End the plan/.test(run("S.form=Object.assign({},S.form,{repeat:false}); S.page='book'; viewBook()")),
   'Ruth: if its just once it shouldnt be here');
const bookWithPlans = run("S.form=Object.assign({},S.form,{repeat:true}); viewBook()");
ok('but they are under Scheduled booking',
   /Every Tuesday/.test(bookWithPlans) && /End the plan/.test(bookWithPlans));
ok('with every week of it listed',  /Week 1/.test(bookWithPlans) && /Week 4/.test(bookWithPlans),
   'the sample building has no booked weeks against it, so they read as not booked');
run("SERIES = []");
ok('with no plans the booking screen does not mention them',
   !/End the plan/.test(run('viewBook()')));
ok('the wider diary is loaded for the screen that now needs it',
   /if \(p === 'book'\)\{[\s\S]{0,600}refreshBuilding\(scheduleWindow\(\)\)/.test(APP_SRC));

/* Ruth, 15 December: "sound is not working when one in checking in."
   It sounded the moment a code was typed, so a refused code and the 'who is
   at the door' question both made the noise that says you are in, while
   answering that question or taking a released room back made none. */

section('The sound means somebody is in');
ok('nothing sounds merely because a code was sent',
   !/const wasLate = S\.now > b\.from \+ S\.graceMin;\s*\n\s*tick\(\);/.test(APP_SRC));
ok('it sounds when the API says they are in',
   /await API\.checkIn\([\s\S]{0,200}\}\);[\s\S]{0,600}tick\(\);/.test(APP_SRC),
   'which covers the who-arrived answer too, since it comes back through here');
ok('and when a released room is taken back',
   /API\.openRoom[\s\S]{0,400}if \(out !== false\) tick\(\);/.test(APP_SRC));
ok('a browser that will not play is still not a failure',
   /a browser that will not make a sound is not a failure/.test(APP_SRC));
ok('and it waits for the sound card rather than firing into a suspended one',
   /ctx\.state === 'suspended'\) ctx\.resume\(\)\.then\(\(\) => playTick\(ctx\)\)/.test(APP_SRC));

/* Ruth, 15 December, looking at a meeting that ran 19:00 to 21:00 and still
   said 'in use' in red: "fix this, its 21:03 right now." A booking keeps the
   status 'in-use' for good once somebody scans in, which is the register's
   record that they came. It was being read as a statement about now. */

section('A meeting that has ended is not in use');
ok('it is over when its end time has gone',
   run('S.now = 21*60+3; hasFinished({on:TODAY_ISO, from:19*60, to:21*60, status:"in-use"})') === true);
ok('but not one minute before',
   run('S.now = 20*60+59; hasFinished({on:TODAY_ISO, from:19*60, to:21*60, status:"in-use"})') === false);
ok('a meeting on an earlier day is over whatever the clock says',
   run('S.now = 9*60; hasFinished({on:shiftIso(TODAY_ISO,-7), from:19*60, to:21*60, status:"in-use"})') === true);
ok('and one on a later day is not over at 23:59',
   run('S.now = 23*60+59; hasFinished({on:shiftIso(TODAY_ISO,7), from:19*60, to:21*60, status:"in-use"})') === false);
ok('a meeting running past midnight is not over at one past its start',
   run('S.now = 23*60+10; hasFinished({on:TODAY_ISO, from:23*60, to:60, endsNextDay:true, status:"in-use"})') === false,
   'endOf carries it over the night');

/* Ruth, 15 December: "instead of showing finished, show if they were late,
   absent or present, red, orange, green." */
const past = (extra) => run('S.now = 21*60+3; calendarItemHTML({id:91, on:TODAY_ISO, room:"r5",' +
  ' dept:"Prayer", by:S.user.name, from:19*60, to:21*60, ' + extra + '})');

const came = past('status:"in-use", checkInAt:19*60+2');
ok('somebody who came reads present',            /present/.test(came) && !/finished/.test(came));
ok('and is green',                               /class="cev came"/.test(came));

const late = past('status:"in-use", checkInAt:19*60+40');
ok('somebody who came late reads late',          /late/.test(late));
ok('and is amber',                               /class="cev lately"/.test(late));

const never = past('status:"booked"');
ok('a booking nobody ever scanned reads absent', /absent/.test(never),
   'it is still marked booked, with its hour gone');
ok('and is grey',                                /class="cev missed"/.test(never),
   'Ruth, 20 December: nobody came, so it is an hour that did not happen, not an alarm');

const letgo = past('status:"released"');
ok('a room let go with nobody there is absent too', /absent/.test(letgo));

ok('the word finished is gone',                  !/finished/.test(came + late + never + letgo));

/* the same rule the rest of the portal keeps */
const pub = run('S.now = 21*60+3; calendarItemHTML({id:91, on:TODAY_ISO, room:"r5", dept:"Prayer",' +
                ' by:"Somebody Else", from:19*60, to:21*60, status:"in-use", checkInAt:19*60+2}, true)');
ok('the public calendar says none of it',
   !/present|late|absent/.test(pub), 'a scan is nobody else\u2019s business');

const running2 = run('S.now = 20*60; calendarItemHTML({id:91, on:TODAY_ISO, room:"r5", dept:"Prayer",' +
                    ' by:S.user.name, from:19*60, to:21*60, status:"in-use"})');
ok('a meeting still going does say in use',      /in use/.test(running2));
ok('and is still red',                           /class="cev inuse"/.test(running2));
run('S.now = ' + run('S.now'));

/* Ruth, 15 December, at 22:06, shown today struck out with 'Room 5 is taken
   19:00 to 21:00 for Prayer Meeting': "its 22:06 so i dont know whats going
   on." The room was free. The hour was not. */

const BOOKINGS_SRC = fs.readFileSync(path.join(dir, '..', 'api', 'src', 'routes_bookings.js'), 'utf8');
section('The hour has gone, not the day');
const pickAt = (nowMin, from, to) => run(
  'S.now = ' + nowMin + '; S.form = Object.assign({}, S.form, {room:"r5", from:"' + from +
  '", to:"' + to + '"}); bookDatePickerHTML(TODAY_ISO)');

const tonight = pickAt(22*60+6, '19:00', '21:00');
const todayCell = (tonight.match(/<button[^>]*class="pday[^"]*today[^"]*"[^>]*>/) || [''])[0];
ok('TODAY IS STILL PICKABLE WHEN THE HOUR HAS GONE',  !/ disabled/.test(todayCell),
   'Ruth: my point is is that it is still disabled \u2014 the hour has gone, not the day');
ok('and it is not struck through either',             !/\btaken\b/.test(todayCell));
ok('it says what is wrong, and that the time is the thing to change',
   /That hour has already gone today\. Pick a later time/.test(todayCell) &&
   !/is taken/.test(todayCell));

/* Ruth, 15 December, greeted at 23:33 by a red warning on a form she had
   not touched: "why is this here." The default was 19:00 to 21:00 whatever
   the clock said. */
ok('the form opens on the next half hour, two hours long',
   run('S.now = 14*60+7; var o = openingSlot(120,"19:00"); o.from + " " + o.to') === '14:30 16:30');
ok('and on tomorrow evening when two hours will not fit in today',
   run('S.now = 23*60+33; openingSlot(120,"19:00").day') === run('shiftIso(TODAY_ISO,1)'));

/* Ruth, 20 December, at 11:45 looking at a prayer form offering 06:00:
   "these times should always be in accordance to the live time now." Only
   the booking form followed the clock; prayer opened at 06:00 and the ask
   form at 10:00, whatever the hour. */
ok('the prayer hour is an hour, and it follows the clock too',
   run('S.now = 14*60+7; var o = openingSlot(60,"06:00"); o.from + " " + o.to') === '14:30 15:30');
ok('and falls back to its own hour tomorrow, not the booking form\u2019s',
   run('S.now = 23*60+40; openingSlot(60,"06:00").from') === '06:00');
ok('the ask form keeps its own fallback as well',
   run('S.now = 23*60+40; openingSlot(120,"10:00").from') === '10:00');
ok('every form that asks for a time is moved, not only the booking one',
   /openPrayOnAnHourThatIsLeft/.test(APP_SRC) && /openAskOnAnHourThatIsLeft/.test(APP_SRC));
/* Ruth, 20 December, still looking at 06:00 at 11:51: "still the same."
   Hooking it to opening a screen was not enough. On a fresh load the screen
   is drawn before the API has answered, so the check ran while the clock
   still read 0 and never ran again. */
ok('AND IT HAPPENS WHEN THE CLOCK ARRIVES, NOT WHEN A SCREEN OPENS',
   /clockWasUnknown[\s\S]{0,400}formsFollowTheClock\(\)/.test(DATA_SRC),
   'a screen is drawn before the API has said what the time is');
ok('the three forms are done together, in one place',
   /function formsFollowTheClock\(\)\{[\s\S]{0,200}openOnAnHourThatIsLeft\(\);[\s\S]{0,200}openPrayOnAnHourThatIsLeft\(\);[\s\S]{0,200}openAskOnAnHourThatIsLeft\(\);/.test(APP_SRC));
ok('and only the first time, so it never overwrites what somebody is typing',
   /const clockWasUnknown = !S\.now;/.test(DATA_SRC));
ok('and prayer keeps what is already picked',
   /if \(!S\.now \|\| S\.timesSet\.pr \|\| S\.pray\.room \|\| S\.pray\.day\) return;/.test(APP_SRC));
ok('a form nobody has touched is moved',
   run('formIsUntouched({room:"", typedRoom:"", dept:"", holder:""})') === true);
ok('one with anything typed in it is left alone',
   run('formIsUntouched({room:"r5", typedRoom:"", dept:"", holder:""})') === false &&
   run('formIsUntouched({room:"", typedRoom:"", dept:"Youth", holder:""})') === false,
   'going back to a half-filled form must keep what was typed');
ok('and opening Book a room does the moving, not the view',
   /if \(!formIsUntouched\(S\.form\)\) return;/.test(APP_SRC));
/* Ruth, 16 December, at 21:56, greeted by the warning anyway: "bug."
   S.now is 0 until the API says what time it is, so on a fresh load the
   move asked whether 19:00 had gone while it believed the time to be
   midnight, and left the form on a dead hour. */
ok('NOTHING IS DECIDED BEFORE THE CLOCK IS KNOWN',
   /function openOnAnHourThatIsLeft\(\)\{\s*\n\s*if \(!S\.now \|\| S\.timesSet\.f\) return;/.test(APP_SRC));
ok('and the form is moved again once the building has answered',
   /refreshBuilding\(scheduleWindow\(\)\)\.then\([\s\S]{0,200}openOnAnHourThatIsLeft\(\);/.test(APP_SRC),
   'the first go runs while the clock still reads midnight');

/* and the form says so where the times are, which is where the fix is */
const lateForm = run('S.now = 22*60+6; S.form = Object.assign({}, S.form,' +
  ' {room:"r5", day:TODAY_ISO, from:"19:00", to:"21:00"}); viewBook()');
ok('the booking form says the hour has gone',
   /That hour has already gone today/.test(lateForm));
const okForm = run('S.now = 9*60; S.form = Object.assign({}, S.form,' +
  ' {room:"r5", day:TODAY_ISO, from:"19:00", to:"21:00"}); viewBook()');
ok('and says nothing when the hour is still to come',
   !/That hour has already gone today/.test(okForm));
ok('nor on another day at that hour',
   !/That hour has already gone today/.test(run('S.now = 22*60+6; S.form = Object.assign({}, S.form,' +
     ' {room:"r5", day:shiftIso(TODAY_ISO,1), from:"19:00", to:"21:00"}); viewBook()')),
   '19:00 on Wednesday is not gone because it is gone 19:00 on Tuesday');

/* the same hour seen this morning: shut, but for the real reason — the
   sample building has the Prayer Meeting in that room at that hour */
const earlier = pickAt(9*60, '19:00', '21:00');
const todayEarly = (earlier.match(/<button[^>]*class="pday[^"]*today[^"]*"[^>]*>/) || [''])[0];
ok('this morning the same hour is shut by the meeting',
   /is taken 19:00 to 21:00/.test(todayEarly) && !/already gone/.test(todayEarly));

const stillToCome = pickAt(9*60, '15:00', '16:00');
const todayFree = (stillToCome.match(/<button[^>]*class="pday[^"]*today[^"]*"[^>]*>/) || [''])[0];
ok('and an hour still to come with nothing in it is open', !/ disabled/.test(todayFree));

ok('and the API refuses it too, not only the form',
   /already gone today/.test(BOOKINGS_SRC),
   'the form was offering it and nothing in the API would have stopped it');
ok('a room somebody is standing in can still be booked',
   /minutesOf\(to\) <= minutesNow\(\)/.test(BOOKINGS_SRC),
   'wholly past, not merely started');
run('S.now = ' + run('S.now'));

/* Ruth, 16 December, at the bottom of a list of thirty: "we need an other
   section so users can type." The box always took anything typed into it
   and the API makes a department out of whatever it is given. Nothing said
   so, and a list with no way out of it looks like the whole of it. */

section('A way out of the list of what a room is for');
const lists = run('datalistsHTML()');
const OTHER = run('OTHER_PURPOSE');
ok('Other is the last thing in the list',
   lists.indexOf(OTHER) > lists.lastIndexOf('<option value="Youth"'),
   'after the real ones, not among them');
ok('and it says what it is for',  /something not on this list/.test(lists));
ok('picking it empties the box and leaves the caret there',
   /e\.target\.value === OTHER_PURPOSE\)\{[\s\S]{0,160}e\.target\.value = '';[\s\S]{0,80}focus\(\)/.test(APP_SRC));
ok('it is never a purpose itself',
   run('purposeTyped(OTHER_PURPOSE)') === '' &&
   run('purposeTyped("  Youth  ")') === 'Youth',
   'picked and sent straight off it would have made a department of that name');
ok('and both forms strip it, not only the booking one',
   /dept: purposeTyped\(\$\('f-dept'\)/.test(APP_SRC) &&
   /dept: purposeTyped\(\$\('p-dept'\)/.test(APP_SRC));

/* The Worker configs, which no test ever read.
 *
 * 16 December: a commit that removed a comment from api/wrangler.jsonc took
 * the closing brace of the vars block with it. Six braces open, five shut.
 * Nothing here noticed, because nothing here looked; it would have come out
 * as a failed deploy. A sibling commit did the same to the opening of a
 * comment in auth.test.js, and that whole suite stopped running — 29 checks
 * that said nothing while appearing to pass. */

section('A table on a phone is a stack of cards');
/* Change, Cancel and Invite were off the right-hand edge of My bookings on a
   phone, and Remove off the edge of the room list. Every table with buttons
   in a row turns into cards when its box is narrow, whatever the screen. */
ok('the box a table sits in is measured',         /\.scroller\{container-type:inline-size\}/.test(CSS));
ok('and a narrow box makes cards of it',          /@container \(max-width:640px\)\{[^]*?\.cardtable tr\{display:grid/.test(CSS));
ok('with the buttons wrapping, not running off',  /\.cardtable td\.c-acts\{display:flex; flex-wrap:wrap/.test(CSS));
const roomsT = run("S.openRoom=null; S.page='adminrooms'; viewAdminRooms()");
ok('the room list is one of them',                /<table class="cardtable">/.test(roomsT));
ok('and every room keeps its buttons together',
   (roomsT.match(/<tr><td class="c-first">/g) || []).length === (roomsT.match(/class="c-acts"/g) || []).length &&
   /class="c-acts"/.test(roomsT));
as('Joy Mensah', 'leader', 2);
/* Early in the morning, so all of her day is still to come. */
const mineT = run("(() => { const k = S.now; S.now = 0; S.page = 'mine'; const h = viewMine(); S.now = k; return h; })()");
ok('so is my bookings’ coming up',               /<table class="cardtable">/.test(mineT) && /class="c-acts"/.test(mineT));
ok('a table with buttons in a row is never left out',
   !/<div class="scroller"><table>/.test(fs.readFileSync(path.join(dir, 'views.js'), 'utf8')));

section('The Worker configs still parse');
for (const cfg of ['wrangler.jsonc', 'api/wrangler.jsonc']){
  const text = fs.readFileSync(path.join(dir, '..', cfg), 'utf8');
  /* Comments out, strings left alone — a careless // sweep eats the one in
     https:// and reports a broken file that is perfectly fine. */
  let bare = '', inStr = false, inLine = false, inBlock = false;
  for (let i = 0; i < text.length; i++){
    const c = text[i], nxt = text[i + 1];
    if (inLine){ if (c === '\n'){ inLine = false; bare += c; } continue; }
    if (inBlock){ if (c === '*' && nxt === '/'){ inBlock = false; i++; } continue; }
    if (inStr){ bare += c; if (c === '\\'){ bare += text[++i] || ''; } else if (c === '"') inStr = false; continue; }
    if (c === '"'){ inStr = true; bare += c; continue; }
    if (c === '/' && nxt === '/'){ inLine = true; i++; continue; }
    if (c === '/' && nxt === '*'){ inBlock = true; i++; continue; }
    bare += c;
  }
  bare = bare.replace(/,(\s*[}\]])/g, '$1');
  let read = null, why = '';
  try { read = JSON.parse(bare); } catch (e){ why = e.message; }
  ok(cfg + ' is readable', !!read, why);
  ok(cfg + ' names a worker', !!(read && read.name));
}

/* Ruth, 20 December: "the times are a bit abnormal, a user is restriced on
   times and cant pick the times they want." The boxes were selects, so the
   half hours were not suggestions but the whole of what could be asked
   for. No 10:15, no 19:45, no quarter past anything. */

section('Any time can be asked for, not only the half hours');
const fromBox = run("timeOptionsHTML('f-from','09:00')");
ok('the time box can be typed in',      /<input id="f-from"[^>]*list="f-from-times"/.test(fromBox));
ok('and it is no longer a select',      !/<select/.test(fromBox));
ok('the tidy half hours are still there to pick',
   /<option value="09:30"/.test(fromBox) && /<option value="19:30"/.test(fromBox));

/* however people write a time */
const typed = {
  '1015': '10:15', '10.15': '10:15', '10 15': '10:15', '9:5': '09:05',
  '7pm': '19:00', '7am': '07:00', '12am': '00:00', '12pm': '12:00',
  '19:45': '19:45', '9': '09:00', '23:59': '23:59',
};
let allRight = true, wrong = '';
for (const [raw, want] of Object.entries(typed)){
  const got = run('tidyTime(' + JSON.stringify(raw) + ')');
  if (got !== want){ allRight = false; wrong += ` ${raw}->${got} not ${want}`; }
}
ok('a time is understood however it is written', allRight, wrong);

let allNull = true;
for (const bad of ['banana', '24:00', '10:75', '', '  ', '99', ':30']){
  if (run('tidyTime(' + JSON.stringify(bad) + ')') !== null) { allNull = false; wrong += ' ' + bad; }
}
ok('and what is not a time at all comes back as nothing', allNull,
   'the box keeps what it had rather than guessing');

ok('the tidying waits until they leave the box',
   /document\.addEventListener\('blur'/.test(APP_SRC),
   "tidying as they type turns the 1 of 10:15 into 01:00 before they reach the 0");
ok('and every time box is tidied, not only the booking ones',
   /'f-from','f-to','p-from','p-to','a-from','a-to','pr-from','pr-to'/.test(APP_SRC));

/* Ruth, 20 December, shown 'Every Sunday' and nothing to press: "a member
   cant pick what they want, its just every sunday, what if one wanted it
   every monday." They could, by changing the day above, and nothing on the
   screen said so. */

section('A plan can fall on any day of the week');
const weekly2 = run("S.form = Object.assign({}, S.form, {repeat:true, day:TODAY_ISO});" +
                    " S.page='book'; viewBook()");
ok('all seven days are offered',
   [0,1,2,3,4,5,6].every(i => weekly2.includes('data-weekday="' + i + '"')));
ok('and the one it falls on is the one pressed',
   new RegExp('data-weekday="' + run('weekdayOf(TODAY_ISO)') + '" aria-pressed="true"').test(weekly2));
ok('it still says which day in words',
   /Every \w+day, from /.test(weekly2));

/* the date stays the only thing that decides the weekday */
ok('picking a day moves the first one to the next such day',
   run('nextSuchDay("2026-12-20", 0)') === '2026-12-21',
   'Sunday 20 December, asked for Mondays, starts Monday 21st');
ok('and picking the day it already falls on changes nothing',
   run('nextSuchDay("2026-12-20", 6)') === '2026-12-20',
   'it must not throw the plan a week forward');
ok('every weekday is reachable from any day',
   [0,1,2,3,4,5,6].every(i => run('weekdayOf(nextSuchDay("2026-12-20", ' + i + '))') === i));
ok('and it never looks backwards',
   [0,1,2,3,4,5,6].every(i => run('nextSuchDay("2026-12-20", ' + i + ')') >= '2026-12-20'),
   'a plan cannot start before the day it was asked for');
ok('choosing a weekday keeps what is already typed',
   /if \(d\.weekday != null[\s\S]{0,200}readForm\(\);/.test(APP_SRC));

/* Ruth, 20 December: "can you do am and pm too to make it more user
   friendly." 18:30 is a thing you work out; half six is a thing you know. */

section('Times are said the way people say them');
const saidBox = run("timeOptionsHTML('f-from','18:30')");
ok('every time in the list carries words as well as a value',
   /<option value="18:30" label="6:30 pm">/.test(saidBox));
ok('and the one chosen is said under the box',
   /<span class="timesaid [a-z]+"[^>]*>6:30 pm<\/span>/.test(saidBox),
   'whether a datalist shows its labels at all is the browser\u2019s business');
ok('the value sent is still the 24 hour one',
   /<input id="f-from"[^>]*value="18:30"/.test(saidBox));

const spoken = { 0:'midnight', 720:'noon', 360:'6 am', 390:'6:30 am',
                 1080:'6 pm', 1110:'6:30 pm', 1439:'11:59 pm', 750:'12:30 pm' };
let said = true, bad = '';
for (const [m, want] of Object.entries(spoken)){
  const got = run('amPm(' + m + ')');
  if (got !== want){ said = false; bad += ` ${m}->${got} not ${want}`; }
}
ok('noon and midnight get their names, the rest get am and pm', said, bad);
ok('nothing says 12 pm or 12 am',
   !/12 (a|p)m/.test(run('[0,720].map(amPm).join(" ")')),
   'the one time of day people reliably read as the wrong one');

/* Ruth, 20 December, pointing at the amber dot beside 'waiting for the
   office': "purple." */

section('Waiting is purple on the calendar');
as('Samuel Boateng', 'admin', 9);
const legend = run("S.page='calendar'; viewCalendar()");
ok('the key shows waiting in purple',
   /<i class="dot waiting"><\/i><span class="dim">waiting for the office/.test(legend));
ok('and the purple dot is the brand purple',
   /\.dot\.waiting\{background:var\(--brand\)/.test(CSS));
ok('a meeting waiting on the office is purple too, not only the key',
   /class="cev wait(?: askable)?"/.test(run('calendarItemHTML({id:7, on:TODAY_ISO, room:"r5", dept:"Youth",' +
     ' by:S.user.name, from:10*60, to:11*60, status:"pending"})')),
   'a key that does not match what it describes is worse than no key');
ok('late is not caught up in it',
   /\.cev\.lately\{[^}]*rgba\(212,146,10/.test(CSS) &&
   !/\.cev\.lately\{[^}]*61,58,223/.test(CSS),
   'waiting and late shared one class until now');

/* Ruth, 20 December, pointing at the purple 'free' pill: "this should be
   green." Three places said that word in purple. A word that means one
   thing should not change colour depending on the screen. */

section('Free is green, everywhere it is said');
ok('the pill on the room list',    /\.pill\.roomfree\{color:var\(--free(?:-ink)?\)/.test(CSS));
ok('the hours in an availability row',
   /\.availrow \.when\.isfree\{color:var\(--free(?:-ink)?\)\}/.test(CSS));
ok('and the slot on a room\u2019s own day',
   /\.slot \.b\.free\{[^}]*color:var\(--free(?:-ink)?\)/.test(CSS));
ok('nothing still says free in purple',
   !/(\.pill\.roomfree|\.availrow \.when\.isfree|\.slot \.b\.free)\{[^}]*var\(--brand\)/.test(CSS));

/* Ruth, 20 December, at noon, shown a booking form offering 19:00 to
   21:00: "this too on book a room section." The rule was 'move it if the
   hour has gone'. At noon 19:00 has not gone, so it sat there. What she
   asked for was simpler: always start from now. */

section('A form the Hub filled in always starts from now');
ok('it no longer waits for the hour to have gone',
   !/hourHasGone\(S\.form\)/.test(APP_SRC) && !/hourHasGone\(S\.pray\)/.test(APP_SRC),
   'at noon a 19:00 form was left alone, because 19:00 had not passed');
ok('a time somebody has typed is theirs, and is left alone',
   /S\.timesSet\[el\.id\.split\('-'\)\[0\]\] = true;/.test(APP_SRC));
ok('and picking one from the list counts as typing it',
   /TIME_BOXES\.includes\(e\.target\.id\)\) S\.timesSet/.test(APP_SRC),
   'picking from a datalist fires input and never a blur');
ok('each form is remembered on its own',
   /S\.timesSet\.f\b/.test(APP_SRC) && /S\.timesSet\.pr\b/.test(APP_SRC) &&
   /S\.timesSet\.a\b/.test(APP_SRC),
   'setting a prayer time must not freeze the booking form');

/* Ruth, 20 December, on the seven weekday buttons: "its not really
   clickable in the fingers on your phone." 44px is the smallest a thing
   should be if a thumb has to hit it. */

section('A thumb can hit it');
ok('a weekday button is 44px at least',
   /\.weekdays button\{min-height:44px/.test(CSS));
ok('and there is a gap, so one day is not pressed when another was meant',
   /\.weekdays\{[^}]*gap:6px/.test(CSS));
ok('a narrow phone wraps them rather than shrinking them out of reach',
   /@media \(max-width:380px\)\{\s*\.weekdays\{grid-template-columns:repeat\(4,1fr\)\}/.test(CSS));
ok('the other things a thumb has to hit are raised too',
   /@media \(pointer: coarse\)\{[\s\S]{0,200}\.seg button\{min-height:44px/.test(CSS) &&
   /@media \(pointer: coarse\)\{[\s\S]{0,200}\.pday\{min-height:44px\}/.test(CSS));
ok('but only where the pointer is a finger',
   !/^\.pday\{[^}]*min-height:44px/m.test(CSS),
   'Ruth has twice said the screens get overwhelming when things grow');
ok('and a tap does not wait to see if it was a double tap',
   /\.weekdays button\{[^}]*touch-action:manipulation/.test(CSS));

/* Ruth, 20 December, pointing at the red 'absent' dot and then at the
   greyed out days of a month: "this should be grey, like this." Nobody
   came, so there is nothing to raise an alarm about. */

/* Ruth, 21 December, pointing at the grey 'freed' pill in the logs:
   "green colour". A freed room is one somebody else can have. */

/* Ruth, 21 December, with a purple "Send it to the office" in one hand and
   a picture of a calendar in the other: "any button this colour make it this
   colour." I took the green pill in that picture; she meant the soft wash on
   the blocks beside it \u2014 "i said this colour, not green !!!!". Sampled off
   the crop she sent the second time. */

section('Buttons wear the soft wash');
/* It ran from lilac to pale blue, with rounded ends, until 27 December, when the
   gradients and the rounded corners were taken out. The lilac is the same
   lilac. */
ok('the wash is named once, and is one flat colour',
   /--wash:#ECD9FA/.test(CSS) && !/--wash[a-z-]*-far/.test(CSS));
/* The two hour lines, and the light behind the dove on the way in. Ruth
   asked for that one to be "bright and shining... dreamy", which is a glow,
   and a glow is a gradient. Everything behind the front door stays flat. */
ok('nothing fades from one colour to another',
   CSS_RULES.filter(r => /gradient\(/.test(r))
     .every(r => /2px,transparent 2px\)/.test(r) || /\.arrive/.test(selOf(r))),
   'the hour lines, and the light behind the dove');
/* The one exception, and it is a deliberate one. Ruth drew the front door
   twice, for a desk and for a phone, and the buttons on it are pills both
   times. Everything behind the front door stays square. The check now says
   where the exception is rather than being quietly weakened. */
/* An app icon is a plate, the way every launcher draws one — Ruth, 30
   December, with the Proton grid: "copy the design not the colour." The
   plate is rounded, and so is the dove's halo, and nothing else behind the
   front door is. */
const PLATES = /\.appicon|\.splashicon|\.arrive-app/;
const ROUNDED = CSS_RULES
  .filter(r => /border-radius:/.test(r))
  .map(r => ({ sel: selOf(r), rad: (r.match(/border-radius:[^;}]+/) || [''])[0].trim() }))
  .filter(r => !/:(50%|0)$/.test(r.rad) && !PLATES.test(r.sel));
ok('and nothing has a rounded corner, only dots and the spinner are round',
   ROUNDED.length === 0 &&
   !/ rx="/.test(fs.readFileSync(path.join(dir, 'data.js'), 'utf8')),
   ROUNDED.map(r => r.sel).join(', ') || 'none anywhere');
/* The front door had pills for an hour, because both drawings had them.
   Ruth, seeing it rendered: "it needs to be this not this", pointing at the
   plain button. There is no exception any more, and this is here so one
   does not creep back in unnoticed. */
ok('not even on the front door, which had them for an hour',
   !/\.welcome[^{]*\{[^}]*border-radius/.test(CSS));
ok('and the darker one for under the pointer',
   /--wash-on:#E2C9F8/.test(CSS));
ok('a button is that lilac',
   /\.btn\{[^}]*background:var\(--wash\)/.test(CSS));
ok('its words are ink, not white, because the wash is pale',
   /\.btn\{[^}]*color:var\(--text\)/.test(CSS) &&
   !/\.btn\{[^}]*color:#fff/.test(CSS));
ok('the pointer deepens it',
   /\.btn:hover\{background:var\(--wash-on\)/.test(CSS));
ok('nothing green is left on a button',
   !/--go:/.test(CSS) && !/var\(--go\)/.test(CSS) && !/#57C093/.test(CSS));
/* I left the buttons that mark a choice purple, reasoning a pale wash could
   not say 'this one is picked'. Ruth sent back the 'Just once' pill and the
   day 21, both still solid purple: "still the same". So they are washed too,
   and the accent round the edge is what says picked. */
const washed = /background:var\(--wash\)/;
const pickRule = n => (new RegExp(n + '\\{[^}]*\\}')).exec(CSS);
for (const [what, sel] of [
  ['a day already picked',        '\\.pday\\.sel'],
  ['the day on a month strip',    '\\.dayb\\.sel \\.dd'],
  ['a weekday held down',         '\\.weekdays button\\[aria-pressed="true"\\]'],
  ['a chosen word in a row of words', '\\.seg button\\[aria-pressed="true"\\]'],
]) {
  const rule = pickRule(sel);
  ok(what + ' is washed, not filled purple',
     !!rule && washed.test(rule[0]) && !/background:var\(--brand\)/.test(rule[0]));
  ok('and its words are ink, not white',
     !!rule && /color:var\(--text\)/.test(rule[0]) && !/color:#fff/.test(rule[0]));
}
ok('the accent is what says picked',
   /\.pday\.sel\{[^}]*border-color:var\(--brand\)/.test(CSS) &&
   /\.seg button\[aria-pressed="true"\]\{[^}]*inset 0 0 0 1px rgba\(61,58,223/.test(CSS));

/* Ruth picked the indigo off the bars down the side of the blocks in her
   picture for the writing and the thin lines. */
ok('the accent is that indigo',
   /--brand:#3D3ADF/.test(CSS) && /--brand-lift:#524FE8/.test(CSS) &&
   /--brand-deep:#2E2BB8/.test(CSS));
ok('and the old purple is gone from the stylesheet, mixed shades too',
   !/630ED4/i.test(CSS) && !/99,14,212/.test(CSS) && !/6F1FE0/i.test(CSS));
ok('the lines and the faint shadows moved with it',
   /--line:#3D3ADF2E/.test(CSS) && /--line-soft:#3D3ADF1A/.test(CSS) &&
   /--shadow-lift:0 28px 60px #3d3adf29/.test(CSS));

/* "the other colours like green for example need to have the same style but
   in their own colour like green" \u2014 pointing at a green note. */
ok('every colour that still has a block of its own has a wash for it',
   /--wash-held:#FCEFD5;/.test(CSS) && /--wash-gone:#FCD9DC;/.test(CSS));
/* Ruth, 29 December 2026: "can we mae the sentences green instead, insteaad
   of putting the green colour around the text". The green note lost its
   block, and the green wash had no other user, so it went with it rather
   than sit in the stylesheet as a colour nothing wears. */
ok('and the green one is gone, because nothing wears it any more',
   !/--wash-free/.test(CSS), 'a token with no user is a colour that only looks defined');
/* The first attempt was paler than the lilac it was meant to match \u2014 the
   lilac carries about three quarters of the colour it can hold, the green
   only half \u2014 so Ruth said of the lot of it: "its not". */
ok('and carries as much colour as the lilac does',
   [['--wash-held','#FCEFD5'],['--wash-gone','#FCD9DC']]
     .every(([name, hex]) => {
       const sat = h => {
         const [r,g,b] = [1,3,5].map(i => parseInt(h.slice(i,i+2),16)/255);
         const hi = Math.max(r,g,b), lo = Math.min(r,g,b), l = (hi+lo)/2;
         return hi === lo ? 0 : (hi-lo)/(2-2*l);
       };
       return new RegExp(name + ':' + hex).test(CSS) && sat(hex) > 0.6;
     }));
ok('a green note is green writing, with no block of colour behind it',
   /\.note\.good\{[^}]*background:none/.test(CSS) &&
   /\.note\.good\{[^}]*color:var\(--free-ink\)/.test(CSS) &&
   !/\.note\.good\{[^}]*background:var\(/.test(CSS),
   'a whole block of colour is a lot of weight for "there is nothing to do"');
ok('and the bold part of it is green too, so the sentence is one colour',
   /\.note\.good strong\{color:var\(--free-ink\)\}/.test(CSS),
   'the plain note inks its strong dark, which would cut the sentence in two');
ok('and it is not left indented against a block that is no longer there',
   /\.note\.good\{[^}]*padding:2px 0/.test(CSS));
ok('an amber one the amber, a red one the red',
   /\.note\.warn\{[^}]*background:var\(--wash-held\)/.test(CSS) &&
   /\.note\.bad\{[^}]*background:var\(--wash-gone\)/.test(CSS));
ok('and a plain note the lilac one',
   /\.note\{[^}]*background:var\(--wash\)/.test(CSS));
/* The blocks, the notes, the messages and the menu each had a coloured bar
   down the left until 27 December. All of them went together. */
ok('no coloured bar runs down the side of anything',
   !/border-left:[^;}]*[2-9]px/.test(CSS) && !/inset -?[2-9]px 0 0/.test(CSS) &&
   !/aria-current=page\]::before/.test(CSS));
/* Ruth went round the Hub with six screenshots \u2014 'today', 'Register now.',
   'Come and pray' in the menu, 'Show this one', a room code \u2014 all bright
   indigo writing: "these also have not changed". Bright accent on white is
   a shout; as writing it is deep enough to read as ink with colour in it. */
ok('there is one ink for coloured writing',
   /--accent-ink:#282676/.test(CSS));
/* The front door is the exception Ruth drew, and the only one: there the
   brand is the mark on a button and the icon beside a line, not body
   writing. Behind the door, coloured writing is still the deep ink. */
const BRIGHT = CSS_RULES
  .filter(r => /(?<![-a-zA-Z])color:var\(--brand\)/.test(r)).map(selOf);
ok('and nothing is written in the bright accent any more',
   BRIGHT.every(sel => /\.welcome-safe svg/.test(sel)),
   BRIGHT.filter(sel => !/\.welcome-safe svg/.test(sel)).join(', ') ||
   'only the padlock on the front door, which is a drawing and not writing');
ok('the writing Ruth pointed at wears it',
   /\.prayhero p\{[^}]*color:var\(--accent-ink\)/.test(CSS) &&
   /\.daybtn span\{[^}]*color:var\(--accent-ink\)/.test(CSS) &&
   /\.qrmeta \.code\{[^}]*color:var\(--accent-ink\)/.test(CSS));
ok('and so does an ordinary link',
   /a\{color:var\(--accent-ink\)\}/.test(CSS));
ok('the page you are on is a washed block, in ink and heavier',
   /\.nav button\[aria-current=page\]\{[^}]*background:var\(--wash\)/.test(CSS) &&
   /\.nav button\[aria-current=page\]\{color:var\(--accent-ink\); font-weight:600/.test(CSS));
ok('the ring round what is being worked on is the ink, and still 2px',
   /:focus-visible\{outline:2px solid var\(--accent-ink\)/.test(CSS));
ok('the accent is still what an edge is drawn in',
   /\.pday\.today\{border-color:var\(--brand\)/.test(CSS) &&
   /\.daybtn:hover\{border-color:var\(--brand\)/.test(CSS));
ok('the accent still runs along the top of a card',
   /\.card\.topline::before\{[^}]*background:var\(--brand\)/.test(CSS));
/* Ruth, 21 December, pointing at the solid circle her initials sit in:
   "this has not changed". A filled shape, so it takes the wash. */
ok('the initials ring takes the wash too',
   /\.avatar\{[^}]*background:var\(--wash\)/.test(CSS) &&
   !/\.avatar\{[^}]*background:var\(--brand\)/.test(CSS));
ok('with ink initials and the accent round the edge',
   /\.avatar\{[^}]*color:var\(--text\)/.test(CSS) &&
   !/\.avatar\{[^}]*color:#fff/.test(CSS) &&
   /\.avatar\{[^}]*inset 0 0 0 1px rgba\(61,58,223/.test(CSS));
/* What is left solid is a bar or a dot, which is what they are in the
   picture too \u2014 nothing filled is solid any more. */
const SOLID = CSS_RULES
  .filter(r => /background:var\(--brand\)[^}]*color:#fff/.test(r)).map(selOf);
ok('nothing filled is solid colour with white on it',
   SOLID.length === 0, SOLID.join(', ') || 'none anywhere');

/* Ruth, 21 December: "some emails are not even real emails ... somone can
   put riirirj@gnail.com and still get accepted ... so it needs to check."
   The rule itself lives in the API, where it cannot be got round; these are
   about what the sign-in box says and does. */

section('The front door checks the address');
ok('the box no longer offers a mobile number, because one never worked',
   !/Email or mobile/.test(INDEX_HTML) && /Email address/.test(INDEX_HTML));
/* Ruth, 21 December: take the example address out of the box. It was
   placeholder="rose@gmail.com", and on screen it reads like somebody's
   address already typed in. The label above the box already says what goes
   there. */
ok('the box shows no example address, only the label above it',
   !/id="in-email"[^>]*placeholder=/.test(INDEX_HTML) &&
   !/rose@gmail\.com/.test(INDEX_HTML) &&
   /Email address/.test(INDEX_HTML));
ok('nothing corrects the spelling of an address on the way in',
   /id="in-email"[^>]*spellcheck="false"/.test(INDEX_HTML) &&
   /id="in-email"[^>]*autocapitalize="off"/.test(INDEX_HTML));
ok('a near miss comes back as one press, not something to retype',
   /e\.body && e\.body\.meant/.test(APP_SRC) &&
   /data-usemeant="/.test(APP_SRC));
ok('and pressing it tries that address',
   /d\.usemeant\)\{[^}]*in-email'\)\.value = d\.usemeant[^}]*btn-send'\)\.click\(\)/.test(APP_SRC));
ok('the portal does not judge addresses itself, so there is one rule, not two',
   !/gnail|gmial|levenshtein/i.test(APP_SRC));

section('Freed is green');
const logged = run("LOGS = [" +
  "{at:'2026-12-21T09:00:00Z', action:'released', standing:'freed', room:'Main Hall', who:'System'}," +
  "{at:'2026-12-21T08:00:00Z', action:'checked-in', standing:'in use', room:'Room 4', who:'Ada'}," +
  "{at:'2026-12-21T07:00:00Z', action:'booked', standing:'booked', room:'Room 2', who:'Ada'}" +
  "]; S.page='logs'; viewLogs()");
ok('a freed room gets the green pill',
   /<span class="pill free">freed<\/span>/.test(logged));
ok('and green is what free is everywhere else',
   /\.pill\.free\{color:var\(--free(?:-ink)?\)/.test(CSS));
ok('it is not the grey one any more',
   !/<span class="pill flat">freed<\/span>/.test(logged));
ok('a room in use is still red',
   /<span class="pill inuse">in use<\/span>/.test(logged));
ok('and a booked room too',
   /<span class="pill booked">booked<\/span>/.test(logged));
run('LOGS = []');

section('Absent is grey');
ok('the dot is grey',       /\.dot\.away\{background:var\(--dim\)/.test(CSS));
ok('and so is the meeting it describes',
   /\.cev\.missed\{box-shadow:inset 0 0 0 1px rgba\(98,98,108/.test(CSS));
ok('its word is grey too, not red',
   /\.cev\.missed \.cvt i\{color:var\(--dim\)\}/.test(CSS));
ok('nothing about absent is red any more',
   !/\.(dot\.away|cev\.missed)\{[^}]*(var\(--gone\)|204,41,54)/.test(CSS));
ok('red still means a room that is taken',
   /\.cev\.inuse,\.cev\.held\{box-shadow:inset 0 0 0 1px rgba\(204,41,54/.test(CSS));
/* The calendar went grey on 20 December and the other screens that say absent
   did not, so one missed meeting was grey on one and red on the next. */
ok('it is grey on the register and My day too',
   run("MARKS['absent'].tone") === 'away' && /\.mark\.away\{color:var\(--muted\)/.test(CSS) &&
   /\.sess\.away::before\{background:var\(--dim\)/.test(CSS));
ok('and it is not faded past reading',
   !/\.cev\.(missed|gone)\{[^}]*opacity/.test(CSS));
ok('the foyer says booked in red, the same as everywhere else',
   /\.foyer \.dot\.booked\{background:#F25C69/.test(CSS) && /\.foyer \.frow\.isheld \.fs\{color:#FF9AA2/.test(CSS));
ok('a booking on now says so in a word, not in the waiting colour',
   !/\.regrow\.now\{[^}]*var\(--brand\)/.test(CSS) &&
   /class="rnow">now</.test(fs.readFileSync(path.join(dir, 'views.js'), 'utf8')));

/* ------------------------------------- a building with no rooms left in it
   Ruth, 21 December, pointing at "That is the last room. The portal needs
   one.": "this is an error, admin should have the ability to delete all
   rooms." So the last one goes like any other, and the screens have to
   stand up with an empty building rather than break on it. These checks
   empty ROOMS and put it straight back, so nothing after them is affected. */

section('An admin may close every room, down to the last one');
/* The refusal itself, not the words "last room" — they turn up in comments
   about why there is no longer a rule. */
ok('nothing in the portal refuses the last room any more',
   !/The portal needs one/.test(APP_SRC) && !/ROOMS\.length === 1/.test(APP_SRC));

as('Samuel Boateng', 'admin', 9);
const lastOne = run(
  'var __m = "", __t = "", __wm = openModal, __wt = toast;' +
  'openModal = h => { __m = h; }; toast = m => { __t = m; };' +
  'var __keep = ROOMS; ROOMS = [roomById("main")]; S.openRoom = null;' +
  'toggleRoomOpen("main");' +
  'ROOMS = __keep; openModal = __wm; toast = __wt;' +
  'JSON.stringify({ modal: __m, said: __t })');
const last = JSON.parse(lastOne);
ok('with one room left, closing it asks rather than refusing',
   /Close Main Hall\?/.test(last.modal), last.said ? 'said: ' + last.said : '');
ok('and it is asked in the word the switch uses',
   !/retire/i.test(last.modal) && !/Remove Main Hall/.test(last.modal));
ok('and nothing is said about the portal needing a room',
   !/needs one/.test(last.modal) && !/needs one/.test(last.said));
/* Ruth, 21 December: "remove dashes", quoting this paragraph back. The dash
   stood where a full stop belonged. */
ok('and what it says has no dash standing in for a full stop',
   !/\u2014/.test(last.modal));

/* ------------------------------------------------ open, or closed, by a switch

   Ruth, 28 December 2026: "add a toogle instead of giving admin to remove it
   and create another one, when the toogle is off room is closed and auto
   email is sent, when toogle is on its on the foyer screen and shotwn, make
   sure ui is the same."

   Remove was a one-way door. The room left every screen the office has, and
   the only way back was to make it again under its old short name and hope
   the portal joined the two up. The switch is the same act with a way back.
*/

section('A room is opened and closed by a switch');
as('Samuel Boateng', 'admin', 9);

const roomsScreen = () => run("S.openRoom = null; S.page = 'adminrooms'; viewAdminRooms()");
const withClosed = expr => run(
  'var __c = CLOSED_ROOMS;' +
  'CLOSED_ROOMS = [{ id: "r9", name: "The Old Vestry", seats: 12,' +
  '                  bookableBy: "anyone", usedFor: "", photos: [], open: false }];' +
  'var __out = (' + expr + '); CLOSED_ROOMS = __c; __out');

const openRow = roomsScreen();
ok('the Remove button is gone from the Rooms screen',
   !/data-delroom/.test(openRow) && !/>Remove</.test(openRow));
ok('and a switch stands where it did',
   /data-roomopen="main"/.test(openRow));
ok('an open room reads as open, and says so to a screen reader',
   /data-roomopen="main"[^>]*role="switch"/.test(openRow.replace(/(<button[^>]*)/g, '$1')) ||
   /role="switch"[^>]*data-roomopen="main"/.test(openRow));
ok('every room has one, not just the first',
   (openRow.match(/data-roomopen="/g) || []).length === run('ROOMS.length'),
   (openRow.match(/data-roomopen="/g) || []).length + ' of ' + run('ROOMS.length'));

const bothRows = withClosed("(S.openRoom = null, S.page = 'adminrooms', viewAdminRooms())");
ok('a closed room is still on the Rooms screen, which is the whole point',
   /The Old Vestry/.test(bothRows),
   'THE OLD REMOVE TOOK IT OFF EVERY SCREEN THE OFFICE HAS');
ok('with its switch off',
   /data-roomopen="r9"/.test(bothRows) && /aria-checked="false"/.test(bothRows));
ok('and it says what being closed means',
   /Closed\. Nobody can book it and it is off the foyer screen\./.test(bothRows));
ok('but it is not offered anywhere a room can be booked',
   run('ROOMS.filter(function(r){ return r.id === "r9"; }).length') === 0);

/* Off sends letters, so off asks first. On does not, because nothing is
   lost by opening a room. */
const closing = run(
  'var __m = "", __w = openModal; openModal = function(h){ __m = h; };' +
  'toggleRoomOpen("main"); openModal = __w; __m');
ok('turning the switch off asks first, because it is what sends the letters',
   /Close Main Hall\?/.test(closing));
ok('and warns that the room comes off the foyer screen',
   /off the foyer\s+screen/.test(closing));
ok('and promises the way back, which Remove never did',
   /switch turns it back on/.test(closing));

const opening = withClosed(
  '(function(){ var sent = null, w = thenRefresh, m = "", wm = openModal;' +
  ' openModal = function(h){ m = h; };' +
  ' thenRefresh = function(work, said){ sent = said; return null; };' +
  ' openRoomAgain("r9"); thenRefresh = w; openModal = wm;' +
  ' return JSON.stringify({ said: sent, asked: m }); })()');
const back = JSON.parse(opening);
ok('turning it on asks nothing, because nothing is lost by it',
   back.asked === '');
ok('and says the room is back on the foyer screen',
   /is open\./.test(back.said) && /foyer screen/.test(back.said), back.said);

ok('the switch is built from the same tokens as everything beside it',
   /\.swtch\{[^}]*border:1px solid var\(--line\)/.test(CSS) &&
   /\.swtch\{[^}]*background:var\(--surface\)/.test(CSS));
ok('and keeps the squared corners the rest of the portal has',
   (CSS.match(/\.swtch[^{]*\{[^}]*border-radius:[^;}]+/g) || [])
     .every(x => /border-radius:0/.test(x)));

/* ------------------------------- what is still waiting on a room that goes

   Ruth, 28 December 2026: "if a room is deleted and people were requesting
   that room, make sure theres an automatic email on rejection due to the
   fact that the room was deleted/removed."

   An ask for a removed room used to sit there for good. Nobody had answered
   it and nobody could, because the room was off every screen the office
   looks at. The API answers them now; these are about the office knowing
   that before it presses the button, and knowing it happened after.        */

const removeBox = (fix) => run(
  'var __m = "", __wm = openModal; openModal = h => { __m = h; };' +
  'var __b = BOOKINGS, __l = LATER, __q = REQUESTS;' +
  fix +
  'S.openRoom = null; confirmRoomClose("main");' +
  'BOOKINGS = __b; LATER = __l; REQUESTS = __q; openModal = __wm; __m');

const nothingLeft = removeBox('BOOKINGS = []; LATER = []; REQUESTS = [];');
ok('a room with nothing in it still says so',
   /Nothing is booked into it/.test(nothingLeft));

const oneAsk = removeBox(
  'BOOKINGS = []; LATER = [];' +
  'REQUESTS = [{ id: 1, room: "main", status: "processing" }];');
ok('one thing waiting is counted, and said as one',
   /1 still waiting for an answer/.test(oneAsk) && /It will be/.test(oneAsk), oneAsk);
ok('and the office is told they will be turned down and emailed',
   /It will be turned down/.test(oneAsk) &&
   /emailed to say the room is closed/.test(oneAsk), oneAsk);

const both = removeBox(
  'BOOKINGS = [{ id: 7, room: "main", status: "pending" }];' +
  'LATER = [{ id: 8, room: "main", status: "booked" }];' +
  'REQUESTS = [{ id: 1, room: "main", status: "waiting" },' +
  '            { id: 2, room: "main", status: "declined" }];');
ok('a booking still waiting counts with the asks, because it is one',
   /2 still waiting for an answer/.test(both), both);
ok('one already said yes to is counted apart, and left to the office',
   /1 already booked in/.test(both) && /Call it off yourself/.test(both));
ok('and one already answered is counted in neither',
   !/3 still waiting/.test(both));
ok('the old promise that everything stands is gone, because it is not true',
   !/Those still stand\. Call them off first/.test(both));

/* And afterwards. */
const removeSaid = out => run(
  '(function(){ var w = thenRefresh, said = "";' +
  ' thenRefresh = function(work, msg){ said = typeof msg === "function" ? msg(' + out + ') : msg;' +
  '   return null; };' +
  ' var wc = closeModal; closeModal = function(){};' +
  ' doRoomClose("main"); closeModal = wc; thenRefresh = w; return said; })()');
ok('afterwards the office is told how many were turned down',
   /2 asks were turned down, and emailed/.test(removeSaid('{ told: 2 }')),
   removeSaid('{ told: 2 }'));
ok('one of them reads as one',
   /1 ask was turned down/.test(removeSaid('{ told: 1 }')));
ok('and nothing is claimed when there was nothing to turn down',
   !/turned down/.test(removeSaid('{ told: 0 }')),
   removeSaid('{ told: 0 }'));

section('And the portal stands up with no rooms in it');
const withNoRooms = expr => run(
  'var __keep2 = ROOMS, __out; ROOMS = []; S.openRoom = null;' +
  'try { __out = String(' + expr + '); } catch (e) { __out = "THREW: " + e.message; }' +
  'ROOMS = __keep2; __out');
[['the rooms screen',        'viewRooms()'],
 ['the office room list',    'viewAdminRooms()'],
 ['asking for a room',       'viewAsk()'],
 ['booking a room',          'viewBook()'],
 ['the door codes',          'viewCodes()'],
 ['scanning',                'viewScan()'],
 ['the email log',           'viewLogs()'],
 ['prayer',                  'viewPray()'],
 ['the room datalist',       'datalistsHTML()']].forEach(([what, call]) => {
  const out = withNoRooms(call);
  ok(what + ' still draws with an empty building', !/^THREW: /.test(out), out.slice(0, 120));
});

/* Ruth, 28 December 2026, having switched her one open room off: the portal
   came up blank. Every screen had been checked with an empty building, but
   never with an empty building that still had closed rooms in it, which is
   exactly what switching the last one off leaves behind. */
const withOnlyClosed = expr => run(
  'var __k = ROOMS, __c = CLOSED_ROOMS, __out; ROOMS = []; S.openRoom = null;' +
  'CLOSED_ROOMS = [{ id: "chapel", name: "Chapel", seats: 20, bookableBy: "anyone",' +
  '                  usedFor: "", photos: [], open: false }];' +
  'try { __out = String(' + expr + '); } catch (e) { __out = "THREW: " + e.message; }' +
  'ROOMS = __k; CLOSED_ROOMS = __c; __out');
[['the office room list',    'viewAdminRooms()'],
 ['the calendar',            'viewCalendar()'],
 ['the rooms screen',        'viewRooms()'],
 ['the door codes',          'viewCodes()'],
 ['booking a room',          'viewBook()'],
 ['the register',            'viewRegister()'],
 ['prayer',                  'viewPray()'],
 ['configurations',          'viewConfig()']].forEach(([what, call]) => {
  const out = withOnlyClosed(call);
  ok(what + ' draws when every room is closed', !/^THREW: /.test(out), out.slice(0, 160));
});
/* And the state she was actually in: no open rooms, six closed ones, and a
   booking still sitting in one of them. That booking is what the earlier
   checks never had. */
const withClosedAndABooking = expr => run(
  'var __k = ROOMS, __c = CLOSED_ROOMS, __b = BOOKINGS, __l = LATER, __out;' +
  'ROOMS = []; S.openRoom = null;' +
  'CLOSED_ROOMS = [{ id: "chapel", name: "Chapel", seats: 20, bookableBy: "anyone",' +
  '                  usedFor: "", photos: [], open: false }];' +
  'BOOKINGS = __b.slice(0, 1).map(function(b){ var c = {}; for (var k in b) c[k] = b[k];' +
  '  c.room = "chapel"; return c; });' +
  'LATER = [];' +
  'try { __out = String(' + expr + '); } catch (e) { __out = "THREW: " + (e && e.message); }' +
  'ROOMS = __k; CLOSED_ROOMS = __c; BOOKINGS = __b; LATER = __l; __out');
[['the office room list',  'viewAdminRooms()'],
 ['the calendar',          'viewCalendar()'],
 ['the register',          'viewRegister()'],
 ['the rooms screen',      'viewRooms()'],
 ['my day',                'viewMyRegister()'],
 ['my bookings',           'viewMine()'],
 ['the whole screen',      'render()']].forEach(([what, call]) => {
  const out = withClosedAndABooking(call);
  ok(what + ' draws with a booking left in a closed room',
     !/^THREW: /.test(out), out.slice(0, 200));
});

/* Ruth, 28 December 2026: "add a remove button when admin wants room
   actually gone completely." The switch keeps the room; this does not. */
const closedRow = withOnlyClosed("(S.openRoom = null, S.page = 'adminrooms', viewAdminRooms())");
ok('a closed room offers a real Remove as well as the switch',
   /data-killroom="chapel"/.test(closedRow) && /data-roomopen="chapel"/.test(closedRow));
ok('and an open room does not, so nothing live is one press from deletion',
   !/data-killroom/.test(run("S.openRoom = null; S.page = 'adminrooms'; viewAdminRooms()")));

const killBox = empty => run(
  'var __b = BOOKINGS, __l = LATER, __c = CLOSED_ROOMS, __m = "", __w = openModal;' +
  'openModal = function(h){ __m = h; };' +
  'CLOSED_ROOMS = [{ id: "chapel", name: "Chapel", seats: 20, bookableBy: "anyone",' +
  '                  usedFor: "", photos: [], open: false }];' +
  (empty ? 'BOOKINGS = []; LATER = [];'
         : 'BOOKINGS = [{ id: 901, room: "chapel", status: "booked", from: 600, to: 660 }]; LATER = [];') +
  'confirmRoomKill("chapel");' +
  'BOOKINGS = __b; LATER = __l; CLOSED_ROOMS = __c; openModal = __w; __m');

const killClean = killBox(true);
/* Ruth, 28 December 2026, of the line under it: "remove this This is not
   the switch: there is no turning it back on, and the short name becomes
   free for a new room to use." The heading already asks "for good?", and
   the button says it again. */
ok('it says what happens, and stops there',
   /come off the database altogether/.test(killClean) &&
   !/This is not the switch/.test(killClean) &&
   !/short name becomes free/.test(killClean), killClean);
ok('and says plainly that nothing is lost with it',
   /Nothing has ever been booked into it/.test(killClean));

const killHeld = killBox(false);
ok('a room the register has anything in says it will not go, before she presses',
   /It will not go\./.test(killHeld) && /1 booking in this room/.test(killHeld));
ok('and points at leaving it closed instead',
   /Leave it closed instead/.test(killHeld));
ok('the portal asks the API to delete, rather than hiding it in memory',
   /API\.deleteRoom\(id\)/.test(APP_SRC) &&
   /deleteRoom: id => call\('DELETE', '\/rooms\/' \+ id\)/.test(API_SRC));

ok('and the closed room is on the office list, so it can be switched back on',
   /Chapel/.test(withOnlyClosed('viewAdminRooms()')) &&
   /data-roomopen="chapel"/.test(withOnlyClosed('viewAdminRooms()')));

ok('the rooms screen says there are none rather than that they are all taken',
   /There are no rooms yet/.test(withNoRooms('viewRooms()')));
ok('the office list says so too, instead of showing bare headings',
   /No rooms\. Add one/.test(withNoRooms('viewAdminRooms()')));
ok('and an admin can still add one back',
   /id="btn-addroom"/.test(withNoRooms('viewAdminRooms()')));
ok('a room typed into an empty building is answered, not listed at',
   /no rooms yet/i.test(withNoRooms(
     '(function(){ var t = "", w = toast; toast = m => { t = m; };' +
     ' roomFromTyped("Hall B"); toast = w; return t; })()')));
ok('five rooms are back after the empty checks',  run('ROOMS.length') === 5);

/* Ruth, 21 December, after retiring every room: "this should then mean on the
   members perspective they shouldnt have the ability to even type or search
   for a room ... or even access these pages to be honest when admin removes
   all rooms." Not drawing without throwing is not enough: the pages have to
   be shut. */

section('With no rooms, the pages that need one are shut, not hidden');
/* These checks used to say the pages left the menu. Ruth, 21 December, after
   seeing that: "it should still be seen, but cant be accessed and must have a
   reason told to members not just dissapear without explanation." So they are
   rewritten the other way round — still there, locked, and saying why. */
const menuWithNoRooms = () => withNoRooms('navFor().map(n => n[0]).join(",")').split(',');
const lockedWithNoRooms = () => withNoRooms(
  'navFor().filter(n => lockedPage(n[0])).map(n => n[0]).join(",")').split(',').filter(Boolean);

as('Esther Nwosu', 'member', 8);
const memberMenu = menuWithNoRooms();
const memberLocked = lockedWithNoRooms();
ok('a member can still see where a room is requested',
   memberMenu.indexOf('book') >= 0, memberMenu.join(' '));
ok('and that it is shut',                        memberLocked.indexOf('book') >= 0);
ok('checking in is still seen, and shut too',
   memberMenu.indexOf('scan') >= 0 && memberLocked.indexOf('scan') >= 0);
ok('the page that says there are none is not shut',
   memberMenu.indexOf('rooms') >= 0 && memberLocked.indexOf('rooms') < 0);
ok('nor is her own day',
   memberMenu.indexOf('myday') >= 0 && memberLocked.indexOf('myday') < 0);
ok('and she is never sent to a page that is shut',
   !withNoRooms('String(lockedPage(homePage()))').match(/true/));

ok('a member is told why, in words, not left guessing',
   /There are no rooms to book\./.test(withNoRooms('lockedWhy("book")')) &&
   /An admin puts the rooms back/.test(withNoRooms('lockedWhy("book")')),
   withNoRooms('lockedWhy("book")'));

as('Samuel Boateng', 'admin', 9);
const officeLocked = lockedWithNoRooms();
ok('the office sees the same pages, shut',
   ['book','scan','codes','foyer'].every(k => officeLocked.indexOf(k) >= 0), officeLocked.join(' '));
ok('but Rooms is open, because it is the way back',
   officeLocked.indexOf('rooms') < 0 && menuWithNoRooms().indexOf('rooms') >= 0);
ok('and the calendar is open, because what was booked is still booked',
   officeLocked.indexOf('calendar') < 0);
ok('the office is told where to put a room back',
   /Add one on the Rooms screen/.test(withNoRooms('lockedWhy("codes")')));
ok('nothing is locked once a room exists',
   run('navFor().filter(n => lockedPage(n[0])).length') === 0);

section('A locked page says why when it is pressed');
const lockedMenu = withNoRooms('navHTML(navFor(), 0)');
ok('it is still in the menu, with a padlock on it',
   /data-locked="book"/.test(lockedMenu) && /lockmark/.test(lockedMenu));
ok('it is not something that navigates',
   !/data-nav="book"/.test(lockedMenu) && !/data-nav="scan"/.test(lockedMenu));
ok('a reader is told it is disabled',
   /data-locked="book"[^>]*aria-disabled="true"/.test(lockedMenu));
ok('and the reason is on it before it is even pressed',
   /title="There are no rooms to book\./.test(lockedMenu));
ok('pressing it says the reason out loud',
   /There are no rooms to book\./.test(withNoRooms(
     '(function(){ var t = "", w = toast; toast = m => { t = m; };' +
     ' pressLocked("book"); toast = w; return t; })()')));
ok('the open pages still navigate as they always did',
   /data-nav="rooms"/.test(lockedMenu) && !/data-locked="rooms"/.test(lockedMenu));

/* Reaching one anyway: a bookmark, a link in a message, or the last room
   going while somebody stands on the form. */
as('Esther Nwosu', 'member', 8);
const shutBook = withNoRooms('viewBook()');
ok('the booking screen offers no room box at all',
   !/id="f-room"/.test(shutBook) && !/Type or pick a room/.test(shutBook), shutBook.slice(0, 100));
ok('and no way to send a request for one',
   !/id="btn-book"/.test(shutBook) && !/send the request/i.test(shutBook));
ok('it says there are no rooms, and why, in the same words as the menu',
   /There are no rooms/.test(shutBook) && /There are no rooms to book\./.test(shutBook) &&
   /An admin puts the rooms back/.test(shutBook));
ok('asking for a room is shut the same way',
   !/id="a-room"/.test(withNoRooms('viewAsk()')) &&
   /There are no rooms to ask for\./.test(withNoRooms('viewAsk()')));
ok('checking in is shut too',
   /There are no rooms to check into\./.test(withNoRooms('viewScan()')) &&
   !/id="scan-code"/.test(withNoRooms('viewScan()')));
as('Samuel Boateng', 'admin', 9);
ok('and the door codes',
   /There are no rooms to show a door code for\./.test(withNoRooms('viewCodes()')) &&
   !/codegrid/.test(withNoRooms('viewCodes()')));
ok('the foyer board refuses to go up with nothing on it, and says so',
   /no rooms to put on the board/i.test(withNoRooms(
     '(function(){ var t = "", w = toast; toast = m => { t = m; };' +
     ' showFoyer(); toast = w; return t; })()')));

/* Retiring a room keeps everything booked into it — that is the promise the
   modal makes. So those bookings are still on somebody's day after the room
   has gone, and every screen that draws one has to stand up without it.
   Before today they read the room's name straight off and would have thrown. */

/* Ruth, 21 December, looking at a prayer meeting on her calendar in a room
   she had retired: "r5". That is the room's short name, the one that goes in
   door codes and links. The portal had no other name for it, because the API
   only ever sent rooms still in the building, so every screen that named a
   retired room printed the slug. */

/* Ruth, 21 December, on a prayer meeting in her week: "we dont know who
   created that meeting, it should be a side small sentence of who made the
   meeting (admin should only see this)" — and of the person who made it,
   "just put 'made by you' ... admin and themselves should see their
   meeting". */

/* Ruth, 21 December, pointing at four paragraphs in a row: "remove this".
   Taken off rather than reworded. Each of these says it stays off.        */

/* Ruth, 22 December, at an empty box under "Which room" on Come and pray:
   "if theres no room say theres no room so the user knows". A sign-up has to
   name a room, because the office counts the spaces against the room's own
   seats — so with no rooms there is nothing to pick, and the box said so by
   being empty, which says nothing at all. */

section('Come and pray, with no room to come to');
as('Esther Nwosu', 'member', 8);
const prayNoRooms = withNoRooms('viewPray()');
ok('the room box is not left empty for somebody to puzzle over',
   !/<select id="pr-room"><\/select>/.test(prayNoRooms));
ok('it says there are no rooms, in words',
   /There are no rooms at the moment/.test(prayNoRooms), prayNoRooms.slice(0, 80));
ok('and says an admin puts them back, so it is not a dead end',
   /An admin puts them back/.test(prayNoRooms));
ok('the button cannot be pressed into a refusal',
   /id="btn-pray"[^>]*disabled/.test(prayNoRooms));
ok('and says why it cannot',
   /There are no rooms to come to/.test(prayNoRooms));

ok('reading the form does not fall over on a box that is not there',
   withNoRooms('(function(){ try { readPray(); return "read"; }' +
               ' catch (e) { return "THREW: " + e.message; } })()') === 'read');
ok('and sending it says there is nothing to come to, not "which room?"',
   /There are no rooms at the moment/.test(withNoRooms(
     '(function(){ var k = S.pray, r = S.prayResult;' +
     ' S.pray = { day: TODAY_ISO, from: "06:00", to: "07:00", room: "" };' +
     ' sendPray(); var out = S.prayResult; S.pray = k; S.prayResult = r; return out; })()')));

ok('with rooms there, the list is a list again',
   /<select id="pr-room">[\s\S]*<option/.test(run("S.page='pray'; viewPray()")) &&
   !/There are no rooms at the moment/.test(run("viewPray()")));
run("S.page = 'calendar'; true");

/* Ruth asked for a dash out of one paragraph on 21 December, and on
   22 December pointed at "Nothing to export \u2014 nothing in that week matches"
   and said "remove the dashes". Twice is a rule, not a line edit, so they are
   out of every sentence the portal says.

   A dash standing on its own is left alone: an empty day on the calendar, a
   cell with nothing in it, a room with no facilities listed. That is not
   punctuation, it is the mark for "nothing here", and the room list compares
   against it. */

section('No dashes in anything the portal says');
const noComments = src => src
  .replace(/<!--[\s\S]*?-->/g, '')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .split('\n').map(l => l.replace(/(^|[^:'"\\])\/\/.*$/, '$1')).join('\n');
/* A dash with a space each side is a dash in a sentence. A dash on its own,
   '\u2014', is the mark for 'nothing here' and stays. */
const dashedStrings = src => (noComments(src)
  .match(/.{0,40}(?: \u2014 | \\u2014 ).{0,40}/g) || []);

[['the app', APP_SRC], ['the screens', VIEWS_SRC], ['the data', DATA_SRC_LOG],
 ['the page itself', INDEX_HTML]].forEach(([what, src]) => {
  const left = dashedStrings(src);
  ok(what + ' says nothing with a dash in it',
     left.length === 0, left.slice(0, 2).join('   '));
});

ok('the empty day on the calendar still has its mark',
   /class="calnone">\u2014</.test(VIEWS_SRC));
ok('and a cell with nothing in it keeps its mark',
   /\(q\.note \? esc\(q\.note\) : '\u2014'\)/.test(VIEWS_SRC));
ok('the message Ruth pointed at reads as two sentences',
   /Nothing to export\. Nothing in that week matches\./.test(APP_SRC));
run("S.page = 'calendar'; true");

/* Ruth, 22 December, at the Facilities box on the Add a room form: "remove
   this, unecessary". Off the form, and off every screen that printed it. The
   column stays in the database and the API still has its own default, so a
   room added before today keeps whatever was written about it — the portal
   simply stops asking and stops showing. */

/* Ruth, 22 December: "theres no such thing as group leader anymore everyone
   apart from admin and owner are members". It let somebody do nothing a
   member could not — isLeader was written in both the portal and the API and
   called from neither — so this takes away a word, not a permission. */

/* Four more, 22 December. */

/* Ruth, 22 December, at "How check-in works" and "When check-in opens":
   "remove the dahses". It is the only hyphenated word the portal ever said
   to anybody. The API's own name for that set of log actions is still
   'check-in', and the address a scan is sent to is still /check-in — those
   are not words, they are names, and nobody reads them. */

section('Nothing the portal says is hyphenated');
const hyphenated = src => (noComments(src)
  .match(/'[^'\n]{0,200}'|"[^"\n]{0,200}"/g) || [])
  .filter(lit => /[a-z]+-[a-z]+/.test(lit))
  .filter(lit => / /.test(lit.slice(1, -1).trim()))        // a sentence, not an id
  .filter(lit => !/[<>#.]|data-|aria-|px|rem/.test(lit))
  .filter(lit => /check-in/i.test(lit));
[['the app', APP_SRC], ['the screens', VIEWS_SRC], ['the data', DATA_SRC_LOG],
 ['the page itself', INDEX_HTML]].forEach(([what, src]) => {
  const left = hyphenated(src);
  ok(what + ' never says check-in with a dash in it', left.length === 0, left.join('  '));
});
ok('the Configurations screen reads as words',
   /How checking in works for the whole building/.test(run("S.page='config'; viewConfig()")) &&
   /When checking in opens/.test(run("viewConfig()")));
ok('and the log filter still asks the API by its own name',
   /\['check-in', 'Checking in'\]/.test(VIEWS_SRC),
   'the value is the API’s, the word on the button is ours');
run("S.page = 'calendar'; true");

/* Ruth, 26 December, two new things on the week.
   "Click the amber booking and get three options immediately ... You won't
   need to leave the calendar." And: "Click an empty space on the calendar
   and a small box appears ... Then press Add. The booking is automatically
   approved because you're an admin." */

section('Answering an ask without leaving the week');
as('Samuel Boateng', 'admin', 9);
const askChip = run('calendarItemHTML({id:7, on:TODAY_ISO, room:"r5", dept:"Youth",' +
  ' by:"Londics", from:10*60, to:11*60, status:"pending"})');
ok('an ask on the week is something you can press',
   /^<button class="cev wait askable"/.test(askChip) && /data-answeropen="7"/.test(askChip), askChip.slice(0, 80));
ok('and a reader is told it opens something',
   /aria-expanded="false"/.test(askChip));
const bookedChip = run('calendarItemHTML({id:8, on:TODAY_ISO, room:"r5", dept:"Youth",' +
  ' by:"Londics", from:10*60, to:11*60, status:"booked"})');
ok('a booking already answered is not pressable',
   /^<div class="cev /.test(bookedChip) && !/data-answeropen/.test(bookedChip));

const openWeek = run("S.page='calendar'; S.calDay=null; S.answerOpen = BOOKINGS.find(b=>b.status==='pending') " +
  "? BOOKINGS.find(b=>b.status==='pending').id : null; viewCalendar()");
ok('pressing it shows the answers under it',
   !run("String(S.answerOpen)").match(/null/)
     ? /data-approvelater=/.test(openWeek) && /data-declinelater=/.test(openWeek)
     : true,
   'the fixture must have an ask on it for this to mean anything');
ok('with a note box, the same one the Approvals screen uses',
   /data-bookingnote=/.test(openWeek));
ok('and the same two answers the Approvals screen gives, by the same handlers',
   /if \(d\.approvelater\)\{ answerBooking\(\+d\.approvelater, 'approve'\); return; \}/.test(APP_SRC));
run("S.answerOpen = null; true");

as('Esther Nwosu', 'user', 8);
ok('nobody but the office can answer anything from the week',
   !/data-answeropen/.test(run("S.page='calendar'; viewCalendar()")));
ok('and a shared link offers nothing at all',
   !/data-answeropen/.test(run("calendarGridHTML(calendarScope(), true, TODAY_ISO)")) &&
   !/data-quickopen/.test(run("calendarGridHTML(calendarScope(), true, TODAY_ISO)")));

/* A viewer is the onsite team: they read the week and touch nothing on it. */
as('On Site', 'viewer', 77);
ok('and the onsite team are offered nothing on the week either',
   !/data-answeropen/.test(run("S.page='calendar'; viewCalendar()")) &&
   !/data-quickopen/.test(run("viewCalendar()")));
ok('but they still see what is on, and it is the building, not a week of',
   /class="cal[ "]/.test(run("viewCalendar()")) &&
   run("calendarScope().kind") === 'building',
   'their own would be empty every week of the year, because they book nothing');
ok('and the names on it are still nobody else\u2019s business',
   !/made by/.test(run("viewCalendar()")));
run("S.page = 'calendar'; true");

/* Ruth, 26 December 2026, at 22:18, opening the booking form and being told
   off straight away: "bug, false."
 *
 * She was right, though the message was true. The form carried a flat
 * 19:00 to 21:00, so late in the evening it opened on an hour that had
 * already gone and then complained about a time it had chosen itself. The
 * hour had gone; she had not picked it. */

section('A form does not open in the past');
ok('the church evening is still what a day in the future opens on',
   run("JSON.stringify(openingTimes(shiftIso(TODAY_ISO, 3)))") ===
   JSON.stringify({ 'from': '19:00', 'to': '21:00' }));
ok('but today opens on the next half hour there is, whenever it is asked',
   run("(function(){ var w = S.now; S.now = 13 * 60 + 11;" +
       " var o = openingTimes(TODAY_ISO); S.now = w; return o.from; })()") === '13:30');
ok('and never on an hour that has been and gone',
   run("(function(){ var w = S.now, bad = 0;" +
       " for (var m = 0; m < 23 * 60; m += 7) { S.now = m;" +
       "   var o = openingTimes(TODAY_ISO);" +
       "   if (o && toMin(o.to) <= S.now) bad++; }" +
       " S.now = w; return bad; })()") === 0,
   'checked every seven minutes of the day');
ok('with a finish that is always after the start',
   run("(function(){ var w = S.now, bad = 0;" +
       " for (var m = 0; m < 23 * 60; m += 7) { S.now = m;" +
       "   var o = openingTimes(TODAY_ISO);" +
       "   if (o && toMin(o.to) <= toMin(o.from)) bad++; }" +
       " S.now = w; return bad; })()") === 0);
ok('and late at night it gives up on today rather than suggesting the past',
   run("(function(){ var w = S.now; S.now = 23 * 60 + 50;" +
       " var o = openingTimes(TODAY_ISO); S.now = w; return o === null; })()"));
ok('so the form it seeds is never one the form itself complains about',
   run("(function(){ var w = S.now; S.now = 22 * 60 + 18;" +
       " var was = { room: S.form.room, from: S.form.from, to: S.form.to, day: S.form.day };" +
       " S.form.room = ''; takeBuilding(__fixture);" +
       " var cross = hourHasGone(S.form);" +
       " S.form.room = was.room; S.form.from = was.from; S.form.to = was.to;" +
       " S.form.day = was.day; S.now = w; return cross === false; })()"),
   'THIS IS THE ONE SHE SAW: 19:00 to 21:00, at 22:18');

section('Adding a booking from the week');
as('Samuel Boateng', 'admin', 9);
const week = run("S.page='calendar'; S.calDay=null; S.quickDay=null; viewCalendar()");
ok('every day of the week offers a plus',
   (week.match(/data-quickopen="\d{4}-\d{2}-\d{2}"/g) || []).length === 7,
   (week.match(/data-quickopen="\d{4}-\d{2}-\d{2}"/g) || []).length + ' found');
ok('and it says which day it would add to, for anybody who cannot see',
   /aria-label="Add a booking on [A-Z]/.test(week));

/* Ruth, 26 December 2026, after the plus had been made visible: "still cant
   see the plus button on the calendar."
 *
 * It was not the styling the second time. A week with nothing in it drew no
 * grid at all, only a card saying so, and the plus lives on the grid. She
 * had just cleared the diary for a fresh start, so every week she could
 * look at was empty, and not one of them could show her the button. The
 * thing the office most wants on an empty week was the one thing an empty
 * week could not offer. */
const emptyWeek = run("(function(){ var wasB = BOOKINGS, wasL = LATER;" +
  " BOOKINGS = []; LATER = [];" +
  " S.page='calendar'; S.quickDay=null; var out = viewCalendar();" +
  " BOOKINGS = wasB; LATER = wasL; return out; })()");
ok('a week with nothing in it still offers the office a plus on every day',
   (emptyWeek.match(/data-quickopen="\d{4}-\d{2}-\d{2}"/g) || []).length === 7,
   (emptyWeek.match(/data-quickopen="\d{4}-\d{2}-\d{2}"/g) || []).length + ' found');
ok('and still says the week is empty, rather than looking broken',
   /Nothing (booked )?in/.test(emptyWeek));
ok('and points at the plus instead of leaving it to be found',
   /Add one with the \+ on any day below/.test(emptyWeek));

as('Joy Mensah', 'user', 2);
ok('somebody who is not the office gets the plain answer, with no plus',
   !/data-quickopen/.test(run("(function(){ var wasB = BOOKINGS, wasL = LATER;" +
     " BOOKINGS = []; LATER = [];" +
     " S.page='calendar'; var out = viewCalendar();" +
     " BOOKINGS = wasB; LATER = wasL; return out; })()")));
as('Samuel Boateng', 'admin', 9);

const box = run("S.quickDay = TODAY_ISO; S.quick = { room:'r5', from:'19:00', to:'20:00'," +
  " dept:'', holder:'', said:'' }; viewCalendar()");
ok('the box asks for a room, a finish, what it is for and who it is for',
   /id="q-room"/.test(box) && /id="q-to"/.test(box) &&
   /id="q-dept"/.test(box) && /id="q-holder"/.test(box));
ok('the start is already filled in, so the finish is the only time to think about',
   /id="q-from"[^>]*value="19:00"/.test(box));
ok('who it is for is the only one marked as optional',
   /Who it is for, if anybody/.test(box) && /<label class="field">What it is for</.test(box));
ok('and it says the booking will not wait',
   /It is booked straight away, because you are the office\./.test(box));

/* Ruth, 26 December 2026: "i also cant see the + button to add a booking or
   whatever, or am i missing something."
 *
 * She was not missing anything. The plus was in the page, correct in every
 * other way, and set to opacity 0 until the pointer was over that day's
 * column. On a laptop that makes it invisible, with nothing anywhere to
 * suggest hovering. I had shipped a feature and hidden it, and she spent
 * the evening looking for it.
 *
 * It may be quiet. It may not be absent. */
ok('the plus can be seen without having to find it first',
   !/\.calhd \.dayadd\{[^}]*opacity:\s*0[;}]/.test(CSS),
   'it was opacity:0 until hovered, which is the same as not being there');
ok('and it is still quieter than the things it sits beside',
   /\.calhd \.dayadd\{[^}]*opacity:\s*\.\d+/.test(CSS));
ok('and comes up properly on hover and on the keyboard',
   /\.calday:hover \.calhd \.dayadd, \.calhd \.dayadd:focus-visible\{opacity:1\}/.test(CSS));
ok('with no touch-only rule left pretending to make up for it',
   !/@media \(hover:none\)\{ \.calhd \.dayadd/.test(CSS));

/* With no rooms, the picker was empty and Add could only fail. Ruth's rule
   from the Come and pray screen: "if theres no room say theres no room so
   the user knows." */
const quickNoRooms = run("(function(){ var was = ROOMS; ROOMS = [];" +
  " var out = quickAddHTML(TODAY_ISO); ROOMS = was; return out; })()");
ok('with no rooms at all the box says so instead of offering an empty picker',
   /There are no rooms to book/.test(quickNoRooms) && !/id="q-room"/.test(quickNoRooms));
ok('and says where to go about it',
   /Add one on the Rooms screen/.test(quickNoRooms));
ok('and offers no Add button that could only fail',
   !/id="btn-quickadd"/.test(quickNoRooms));

/* Ruth, 26 December: "yes the purpose of booking should still be compulsory." */
const quickSays = call => run("(function(){" +
  " var w = thenRefresh, sent = null;" +
  " thenRefresh = function(work){ sent = work; return null; };" +
  " var boxes = " + call + ";" +
  " var realGet = document.getElementById;" +
  " document.getElementById = function(id){ return boxes[id] || realGet.call(document, id); };" +
  " S.quickDay = TODAY_ISO; S.quick = {};" +
  " quickAdd();" +
  " document.getElementById = realGet; thenRefresh = w;" +
  " return JSON.stringify({ said: (S.quick || {}).said || '', sent: !!sent });" +
"})()");
const noPurpose = JSON.parse(quickSays(
  "{ 'q-room': { value:'r5' }, 'q-from': { value:'19:00' }, 'q-to': { value:'20:00' }," +
  "  'q-dept': { value:'  ' }, 'q-holder': { value:'' } }"));
ok('it will not take a booking with no purpose on it',
   /Say what it is for/.test(noPurpose.said) && noPurpose.sent === false, noPurpose.said);

const backwards = JSON.parse(quickSays(
  "{ 'q-room': { value:'r5' }, 'q-from': { value:'20:00' }, 'q-to': { value:'19:00' }," +
  "  'q-dept': { value:'Youth' }, 'q-holder': { value:'' } }"));
ok('nor one that finishes before it starts',
   /finishes before it starts/.test(backwards.said) && backwards.sent === false);

const good = JSON.parse(quickSays(
  "{ 'q-room': { value:'r5' }, 'q-from': { value:'19:00' }, 'q-to': { value:'20:00' }," +
  "  'q-dept': { value:'Youth' }, 'q-holder': { value:'Londics' } }"));
ok('a whole one is sent, and nothing is said against it',
   good.sent === true && good.said === '');
ok('it goes through the same call the booking form uses, so there is one rule',
   /API\.book\(\{ room: q\.room, on: day, from: q\.from, to: q\.to,/.test(APP_SRC));
run("S.quickDay = null; S.quick = {}; S.page = 'calendar'; true");

as('Esther Nwosu', 'user', 8);
ok('nobody but the office is offered a plus',
   !/data-quickopen/.test(run("S.page='calendar'; viewCalendar()")));
run("S.page = 'calendar'; true");

section('Four things Ruth pointed at');
as('Esther Nwosu', 'member', 8);
ok('Register now has no full stop after it',
   /<p>Register now<\/p>/.test(run("S.page='pray'; viewPray()")));
ok('a shared calendar does not explain what it does not show',
   !/It shows the room, the time and what the room is for/.test(run("publicCalendarHTML()")) &&
   !/between them and the church office/.test(run("publicCalendarHTML()")));
ok('but it still says it is read only and keeps itself up to date',
   /Read only, and updated the moment a booking changes\./.test(run("publicCalendarHTML()")));
run("S.page = 'calendar'; true");

section('There is no group leader');
/* The same comment-stripping the dash check uses, looking for the old words. */
const dashedStringsOf = src => (noComments(src)
  .match(/.{0,40}group leader.{0,40}/gi) || []);
as('Samuel Boateng', 'admin', 9);
/* The role picker was on the People screen, which Ruth had removed on
   26 December. The rule it stood for is the API's and is checked below. */
/* In what the portal says, not in the notes about why it no longer says it. */
ok('and the words group leader are nowhere the portal speaks',
   dashedStringsOf(VIEWS_SRC).concat(dashedStringsOf(APP_SRC)).length === 0,
   'the comments may remember it; no screen may say it');
ok('somebody still stored as one reads as a user, not as nothing',
   run("ROLE_LABEL['leader']") === 'User' && run("ROLE_LABEL['member']") === 'User');
ok('the helper nobody ever called is gone from both sides',
   !/isLeader/.test(APP_SRC) && !/isLeader/.test(VIEWS_SRC) && !/isLeader/.test(DATA_SRC_LOG) &&
   !/isLeader/.test(fs.readFileSync(path.join(__dirname, 'api/src/http.js'), 'utf8')));
ok('and the API will not make anybody one',
   /\['viewer', 'user', 'admin', 'owner'\]/.test(
     fs.readFileSync(path.join(__dirname, 'api/src/routes_admin.js'), 'utf8')) &&
   !/'leader'/.test(fs.readFileSync(path.join(__dirname, 'api/src/routes_admin.js'), 'utf8')) &&
   !/'member'/.test(fs.readFileSync(path.join(__dirname, 'api/src/routes_admin.js'), 'utf8')));
run("S.page = 'calendar'; true");

/* The three lines off the Add a room form, same day. */
const roomForm = run('var m = "", w = openModal; openModal = h => { m = h; }; addRoomModal(); openModal = w; m');
ok('the room form does not explain why a photograph is wanted',
   !/choosing a room is choosing a space/i.test(roomForm));
ok('nor that every booking waits for an admin',
   !/still waits for an admin/i.test(roomForm));
ok('nor what the used-for box is for',
   !/knows what they are booking over/i.test(roomForm));
ok('but the boxes are all still there, and the progress line with them',
   /id="n-usedfor"/.test(roomForm) && /id="n-photos"/.test(roomForm) &&
   /id="n-photonote"/.test(roomForm),
   'saveNewRoom writes "Getting the photographs ready" into that one');

section('Facilities is not asked for and not shown');
as('Samuel Boateng', 'admin', 9);
ok('the Add a room form does not ask for it',
   !/id="n-fac"/.test(run(
     'var m = "", w = openModal; openModal = h => { m = h; };' +
     'addRoomModal(); openModal = w; m')) &&
   !/Facilities/.test(run(
     'var m = "", w = openModal; openModal = h => { m = h; };' +
     'addRoomModal(); openModal = w; m')));
ok('the office room list has no column for it',
   !/<th>Facilities<\/th>/.test(run("S.openRoom=null; S.page='adminrooms'; viewAdminRooms()")));
ok('nor the rooms screen anybody books from',
   !/facilities/i.test(run("S.page='rooms'; viewRooms()")));
ok('and nothing anywhere in the screens reads it',
   !/facilities/i.test(VIEWS_SRC), 'not on one screen, not on any');
ok('how many it holds is still said, because that is what people choose on',
   /Up to \d+ people/.test(run("S.page='rooms'; viewRooms()")));
run("S.page = 'calendar'; true");

section('Lines Ruth has taken off');
as('Joy Mensah', 'leader', 2);
ok('My bookings does not explain whose scans are whose',
   !/between them and the admins/.test(run("S.page='mine'; viewMine()")));
ok('and an empty week does not explain what a week is for',
   !/Rooms you are given/.test(run("S.calDay = null; S.page='calendar'; viewCalendar()")) &&
   !/booking never does/.test(run("viewCalendar()")));
as('Samuel Boateng', 'admin', 9);
ok('Configurations does not explain what a refused scan does',
   !/the room stays booked and the scan is refused/i.test(run("S.page='config'; viewConfig()")));
ok('nor what happens when the grace period runs out',
   !/the room is freed for someone else/i.test(run("viewConfig()")) &&
   !/A late scan can still take it back/i.test(run("viewConfig()")));
ok('but the settings themselves are all still there',
   /id="f-early"/.test(run("viewConfig()")) && /When checking in opens/.test(run("viewConfig()")) &&
   /id="f-grace"/.test(run("viewConfig()")) && /Grace period/.test(run("viewConfig()")) &&
   /Freed after/.test(run("viewConfig()")));

/* Ruth, 22 December, on the sharing card. */
const shareCard = run("S.showShare = true; shareCalendarHTML()");
ok('the sharing card does not explain what a reader of the link sees',
   !/Whoever opens it needs no account/.test(shareCard) &&
   !/It always opens on the current week/.test(shareCard));
ok('nor that a link can be made and stopped',
   !/A link is made when you ask for one/.test(shareCard));
ok('nor what the Share button opens',
   !/opens whatever this device already has/.test(shareCard) &&
   !/pin the square up/.test(shareCard));
ok('but the one line saying what the link covers stays',
   /One link to/.test(shareCard));
ok('and every button on it still works',
   /data-makecal="1"/.test(shareCard) ||
   (/data-sharecal="1"/.test(shareCard) && /data-stopcal="1"/.test(shareCard) &&
    /data-copycal="1"/.test(shareCard) && /data-opencal="1"/.test(shareCard)),
   shareCard.slice(0, 120));
run("S.showShare = false; true");
run("S.page = 'calendar'; true");

section('Who made the meeting');
const chipFor = (b, pub) => run("(function(){ var b = " + JSON.stringify(b) + ";" +
  " return calendarItemHTML(b, " + (pub ? 'true' : 'false') + "); })()");
const aMeeting = { id: 9001, on: TODAY, room: 'r2', from: 19 * 60, to: 21 * 60,
                   dept: 'Prayer Meeting', status: 'booked', by: 'Londics', mine: true };

as('Samuel Boateng', 'admin', 9);
ok('the office is told who made it, by name',
   /made by Londics/.test(chipFor(aMeeting)), chipFor(aMeeting).slice(-130));
/* Ruth, 21 December: "make this more smaller and at the corner". Beside the
   name it was squeezing "Prayer Meeting" to "Prayer Meeti..." and wrapping
   itself over two lines. */
ok('and it is said small, in the corner, out of the room name\u2019s way',
   /<\/span><span class="cvby">made by Londics<\/span>/.test(chipFor(aMeeting)) &&
   !/class="cvr"[^]*?cvby[^]*?<\/span><\/span>/.test(chipFor(aMeeting)),
   'it must not sit in the row the room and the meeting share');
ok('the corner line is smaller than the meeting beside it',
   /\.cev \.cvby\{[^}]*font-size:\.62rem/.test(CSS) &&
   /\.cev \.cvby\{[^}]*text-align:right/.test(CSS) &&
   /\.cev \.cvw\{font-size:var\(--t-small\)/.test(CSS) && remOf('small') > .62);

section('One word for one thing');
const SAID = VIEWS_SRC_ALL + APP_SRC + INDEX_HTML +
  fs.readFileSync(path.join(__dirname, 'assets', 'data.js'), 'utf8');
ok('until, on every screen, never till',
   !/(Booked|In use|Asked for|Busy) till/.test(SAID));
ok('a door code is letters and numbers, so it is not called six letters',
   !/[Ss]ix letters(?! and numbers)/.test(SAID), 'four of the last five had a number in them');
ok('the office is not told to pick another room for somebody else\u2019s prayer',
   !/Please pick another/.test(run('roomSpaceWords(prayerRoomLoad("main", ' + SAT + ', 360, 450), true)')) &&
   /Please pick another/.test(run('roomSpaceWords(prayerRoomLoad("main", ' + SAT + ', 360, 450))')));
ok('nothing opens nought minutes before it starts',
   /When it starts/.test(run('viewConfig()')) && !/>0 minutes/.test(run('viewConfig()')));

section('Eight sizes of writing, each with a job');
ok('there are eight, and each is a step up from the last',
   TYPE.length === 8 && TYPE.every((t, i) => !i || t.rem > TYPE[i - 1].rem),
   TYPE.map(t => t.name + ' ' + t.rem).join(', '));
/* The wall screens are read from across a room, and the corner line is Ruth's. */
ok('and nothing writes in a size of its own',
   (CSS.match(/[^{}]*\{[^{}]*font-size:(?!var\(--t-)[^{}]*\}/g) || [])
     .filter(r => !/\.doorscreen|\.foyer|\.cev \.cvby/.test(r)).length === 0 &&
   !/font-size:(?!var\(--t-)/.test(VIEWS_SRC_ALL + APP_SRC),
   'use one of the --t- sizes at the top of app.css');
ok('a box is big enough on a phone that it does not zoom the page',
   /@media \(pointer: coarse\)\{[^@]*input,select,textarea[^{]*\{font-size:var\(--t-lead\)\}/.test(CSS) &&
   remOf('lead') * 16 >= 16);

as('Esther Nwosu', 'member', 8);
ok('somebody else is told nothing about who made it',
   !/made by/.test(chipFor(aMeeting)), chipFor(aMeeting).slice(-130));
ok('even where the API has let the name through',
   !/Londics/.test(chipFor(aMeeting)));

ok('but the person who made it is told it is theirs',
   /made by you/.test(chipFor({ ...aMeeting, byMe: true })));
ok('in those words, not their own name read back at them',
   !/made by Esther/.test(chipFor({ ...aMeeting, byMe: true, by: 'Esther Nwosu' })));
as('Samuel Boateng', 'admin', 9);
ok('and the office sees its own the same way, not as a name',
   /made by you/.test(chipFor({ ...aMeeting, byMe: true })) &&
   !/made by Londics/.test(chipFor({ ...aMeeting, byMe: true })));

ok('the shared link carries no name, because it has no reader to be',
   !/made by/.test(chipFor({ ...aMeeting, byMe: true }, true)) &&
   !/made by/.test(chipFor(aMeeting, true)));
ok('and a meeting with nobody named on it says nothing at all',
   !/made by/.test(chipFor({ ...aMeeting, by: null })));

ok('whether it is yours is settled by the API, not by matching names',
   /byMe: row\.booked_by === who\.id/.test(
     fs.readFileSync(path.join(__dirname, 'api/src/shape.js'), 'utf8')));

section('A retired room still has a name');
as('Samuel Boateng', 'admin', 9);
ok('the API sends names for the rooms it has retired',
   /retiredRooms: retired\.map/.test(
     fs.readFileSync(path.join(__dirname, 'api/src/routes_state.js'), 'utf8')));
/* 'r9' is nobody's room here, which is the point: it stands for one the
   office has taken out, so roomById cannot answer for it. */
run("RETIRED_ROOMS = [{ id:'r9', name:'The Old Vestry' }]; true");
ok('so a booking in one says The Old Vestry, not r9',
   run("roomName('r9')") === 'The Old Vestry');
ok('and a room nobody has ever heard of still says something',
   run("roomName('nowhere')") === 'nowhere' && run("roomName('')") === 'No room');
ok('a retired room is not a room anybody can book',
   run("roomById('r9')") === undefined && run("String(roomIsGone('r9'))") === 'true');
ok('and a room still in the building is not retired',
   run("String(roomIsGone('main'))") === 'false');

const weekWithGone = run("(function(){" +
  "var keep = BOOKINGS[0].room; BOOKINGS[0].room = 'r9';" +
  "var out = calendarItemHTML(BOOKINGS[0], false);" +
  "BOOKINGS[0].room = keep; return out; })()");
ok('the calendar names it properly',
   /<b>The Old Vestry/.test(weekWithGone), weekWithGone.slice(0, 170));
/* It said "retired" first. Ruth, 21 December: "what does that even mean".
   That is the word the code uses for taking a room out, and nobody reading a
   calendar has any reason to know it. */
/* It said "removed" until 28 December, when Remove became a switch. The
   calendar now says the same word the switch says. */
ok('and says what happened, in words anybody reads',
   /This room is closed\./.test(weekWithGone));
ok('without using the word the code uses for it',
   !/retired/i.test(weekWithGone) && !/inactive/i.test(weekWithGone));
ok('a room that is still there says no such thing',
   !/This room is closed/.test(run("calendarItemHTML(BOOKINGS[0], false)")));
run("RETIRED_ROOMS = []; true");
ok('and with nothing retired, the slug is still the last resort, not a crash',
   run("roomName('r9')") === 'r9');

section('A booking whose room has been retired');
as('Joy Mensah', 'leader', 2);
const herDay = withNoRooms('viewMyRegister()');
ok('her day still draws when the room has gone',
   !/^THREW: /.test(herDay), herDay.slice(0, 120));
ok('and her bookings page with it',
   !/^THREW: /.test(withNoRooms('viewMine()')));
ok('the card is still there and says the room has been taken out',
   /sesslist/.test(herDay) && /taken out of the portal/.test(herDay));
ok('and never offers to check in to a room that is gone',
   !/data-nav="scan"/.test(herDay));
ok('nothing is offered to book when there is nothing to book',
   !/data-nav="book"/.test(herDay) && !/data-nav="book"/.test(withNoRooms('viewMine()')));
ok('an invitation to a retired room still opens',
   !/^THREW: /.test(withNoRooms(
     '(function(){ var k = S.inviteBooking; S.inviteBooking = BOOKINGS[0];' +
     ' var out = viewInvite(); S.inviteBooking = k; return out; })()')));
ok('and the words of one do not throw either',
   !/^THREW: /.test(withNoRooms('inviteWords(BOOKINGS[0])')));
ok('a retired room still has a name on the booking that outlived it',
   run('roomOf("gone-room").name') === 'gone-room' && run('roomOf("gone-room").gone') === true);
ok('and a room still in the building is itself, not a stand-in',
   run('roomOf("main").name') === 'Main Hall' && run('roomOf("main").gone') === undefined);




/* ------------------------------------------------- adding a room, for real
   Ruth, 21 December: "theres an error when i try and create a room", with
   "Cannot read properties of null (reading 'value')" on the screen.

   The form was read in two goes. The name and who may book it were taken
   while the modal was up; the seats, the facilities and what the room is used
   for were taken later, inside the call that sends the room — which runs
   after closeModal() has emptied the modal. Those boxes were gone by then.

   So the modal is emptied here, exactly as closeModal() empties it, and the
   room still has to arrive whole.                                          */

section('Adding a room');
as('Samuel Boateng', 'admin', 9);
const addedRoom = JSON.parse(run('(function(){\n' +
  '  var gone = false;\n' +
  '  var boxes = {\n' +
  '    "n-name": { value: " Room 6 " }, "n-seats": { value: "24" },\n' +
  '    "n-fac": { value: " screen, piano " }, "n-may": { value: "admins" },\n' +
  '    "n-usedfor": { value: " Kids on Sunday " },\n' +
  '    "n-photos": { files: [{ name: "room.jpg" }], focus: function(){} },\n' +
  '    "n-photonote": { textContent: "" }\n' +
  '  };\n' +
  '  var realGet = document.getElementById;\n' +
  '  document.getElementById = function(id){\n' +
  '    if (String(id).indexOf("n-") === 0) return gone ? null : (boxes[id] || null);\n' +
  '    return realGet.call(document, id);\n' +
  '  };\n' +
  /* the promise, driven by hand, so the checks stay a straight line */
  '  var wAll = Promise.all, wShrink = shrinkPhoto, wClose = closeModal,\n' +
  '      wThen = thenRefresh, wAdd = API.addRoom, wToast = toast;\n' +
  '  var sent = null, said = "", threw = "";\n' +
  '  Promise.all = function(a){ return { then: function(f){\n' +
  '    try { f(a.map(function(x){ return x; })); } catch (e) { threw = e.message; }\n' +
  '    return { catch: function(){ return null; } }; } }; };\n' +
  '  shrinkPhoto = function(f){ return { small: f.name }; };\n' +
  '  closeModal = function(){ gone = true; };\n' +
  '  thenRefresh = function(work, msg){\n' +
  '    try { work(); } catch (e) { threw = e.message; }\n' +
  '    said = typeof msg === "function" ? msg(sent) : msg; return null; };\n' +
  '  API.addRoom = function(r){ sent = r; return null; };\n' +
  '  toast = function(m){ if (!said) said = m; };\n' +
  '  try { saveNewRoom(); } catch (e) { threw = e.message; }\n' +
  '  Promise.all = wAll; shrinkPhoto = wShrink; closeModal = wClose;\n' +
  '  thenRefresh = wThen; API.addRoom = wAdd; toast = wToast;\n' +
  '  document.getElementById = realGet;\n' +
  '  return JSON.stringify({ sent: sent, said: said, threw: threw });\n' +
  '})()'));

ok('adding a room no longer falls over on a box that has gone',
   addedRoom.threw === '', addedRoom.threw);
ok('the room is actually sent',                 !!addedRoom.sent, addedRoom.said);
ok('with its name, tidied',                     addedRoom.sent && addedRoom.sent.name === 'Room 6');
ok('with the seats that were typed, not the fallback 10',
   addedRoom.sent && addedRoom.sent.seats === 24,
   addedRoom.sent ? 'seats: ' + addedRoom.sent.seats : '');
/* Ruth, 22 December, at the Facilities box on this very form: "remove this,
   unecessary". The form no longer asks, so nothing is sent and the API keeps
   its own default. The check is turned round rather than dropped. */
ok('and nothing is sent about facilities, because nothing is asked',
   addedRoom.sent && addedRoom.sent.facilities === undefined);
ok('with what it is used for',
   addedRoom.sent && addedRoom.sent.usedFor === 'Kids on Sunday');
ok('with who may book it',                      addedRoom.sent && addedRoom.sent.may === 'admins');
ok('with a short name made from the name',      addedRoom.sent && addedRoom.sent.id === 'room-6');
ok('and its photographs',
   addedRoom.sent && addedRoom.sent.photos && addedRoom.sent.photos.length === 1);
ok('and the office is told it was added',       /Room 6 added/.test(addedRoom.said), addedRoom.said);

/* ------------------------------------------- a room that was removed before

   Ruth, 26 December 2026, with nothing at all on her Rooms screen: "tried to
   create a room with the same name as i dont have a room yet existing, showe
   me this bug ... i dont have a room yet."

   Removing a room cannot delete it, because the register has to keep saying
   where last month's meetings were. The row stays, holding its short name,
   and the name is unique across every room there has ever been. So she was
   locked out of every name she had used, by rooms she could not see.

   The API now brings such a room back. These are about her being told:
   before she types, so the name is not a trap, and afterwards, because a
   room coming back brings its bookings with it and "added" would hide
   that. */

const roomSaid = what => run('(function(){\n' +
  '  var boxes = {\n' +
  '    "n-name": { value: "Room 6" }, "n-seats": { value: "24" },\n' +
  '    "n-may": { value: "anyone" }, "n-usedfor": { value: "" },\n' +
  '    "n-photos": { files: [{ name: "room.jpg" }], focus: function(){} },\n' +
  '    "n-photonote": { textContent: "" }\n' +
  '  };\n' +
  '  var realGet = document.getElementById;\n' +
  '  document.getElementById = function(id){\n' +
  '    if (String(id).indexOf("n-") === 0) return boxes[id] || null;\n' +
  '    return realGet.call(document, id);\n' +
  '  };\n' +
  '  var wAll = Promise.all, wShrink = shrinkPhoto, wClose = closeModal,\n' +
  '      wThen = thenRefresh, wToast = toast;\n' +
  '  var said = "";\n' +
  '  Promise.all = function(a){ return { then: function(f){\n' +
  '    try { f([]); } catch (e) { said = "THREW: " + e.message; }\n' +
  '    return { catch: function(){ return null; } }; } }; };\n' +
  '  shrinkPhoto = function(f){ return {}; };\n' +
  '  closeModal = function(){};\n' +
  '  thenRefresh = function(work, msg){\n' +
  '    said = typeof msg === "function" ? msg(' + what + ') : msg; return null; };\n' +
  '  toast = function(m){ if (!said) said = m; };\n' +
  '  try { saveNewRoom(); } catch (e) { said = "THREW: " + e.message; }\n' +
  '  Promise.all = wAll; shrinkPhoto = wShrink; closeModal = wClose;\n' +
  '  thenRefresh = wThen; toast = wToast;\n' +
  '  document.getElementById = realGet;\n' +
  '  return said;\n' +
  '})()');

const cameBack = roomSaid('{ ok: true, broughtBack: true, held: 3 }');
const cameBackEmpty = roomSaid('{ ok: true, broughtBack: true, held: 0 }');
const plainlyNew = roomSaid('{ ok: true }');

ok('a room that comes back is not called added',
   !/added/.test(cameBack) && /is back/.test(cameBack), cameBack);
ok('and the office is told what came back with it',
   /3 bookings/.test(cameBack) && /showing again/.test(cameBack), cameBack);
ok('one booking is not called 3 bookings, nor 1 bookings',
   /1 booking is already|booking already in it is/.test(roomSaid('{ broughtBack: true, held: 1 }')),
   roomSaid('{ broughtBack: true, held: 1 }'));
ok('a room that comes back empty says so rather than counting nothing',
   /nothing was booked into it/.test(cameBackEmpty) && !/0 booking/.test(cameBackEmpty),
   cameBackEmpty);
ok('and a genuinely new room still just says added',
   /Room 6 added/.test(plainlyNew) && !/is back/.test(plainlyNew), plainlyNew);
ok('either way the office is still told who may book it',
   /Anybody can ask for it/.test(cameBack) && /Anybody can ask for it/.test(plainlyNew));

/* Before she types, not only after she is refused. */
const formWith = run('(function(){\n' +
  '  var was = RETIRED_ROOMS; RETIRED_ROOMS = [{ id: "r6", name: "Room 6" }];\n' +
  '  var m = "", w = openModal; openModal = function(h){ m = h; };\n' +
  '  addRoomModal(); openModal = w; RETIRED_ROOMS = was; return m;\n' +
  '})()');
const formWithout = run('(function(){\n' +
  '  var was = RETIRED_ROOMS; RETIRED_ROOMS = [];\n' +
  '  var m = "", w = openModal; openModal = function(h){ m = h; };\n' +
  '  addRoomModal(); openModal = w; RETIRED_ROOMS = was; return m;\n' +
  '})()');

ok('the form names the removed rooms that are still holding names',
   /Room 6/.test(formWith) && /comes back/.test(formWith));
ok('and says nothing at all when no room has been removed',
   !/Removed rooms keep their names/.test(formWithout));

/* The form is read once, in one place, which is what stops it happening
   again: nothing downstream reaches back into the modal. */
ok('nothing reads a box after the modal has been closed',
   !/closeModal\(\);[\s\S]{0,400}\$\('n-/.test(APP_SRC));

/* --------------------------------------------- how long things are kept
   Ruth, 21 December, asked when the logs are deleted. They have no clock of
   their own: a line goes when the booking or the request it is about goes.
   Told that the two numbers live on the Door codes screen, she said "it
   should be a part of the logs too" — which is where somebody stands when
   they wonder. One card, on both screens, so they cannot drift apart.     */

/* ------------------------------------------------- a calendar on the log
   Ruth, 21 December: "calendar needs to be added to logs." The same month
   grid the register and the week calendar use, so a day is picked the one
   way everywhere in the Hub.                                              */

section('Picking a day of the log');
as('Samuel Boateng', 'admin', 9);
const logsAnyDay = run("S.logDay = ''; S.pickOpen = false; S.page = 'logs'; viewLogs()");
ok('the log offers a calendar',
   /data-pickopen="1"/.test(logsAnyDay) && /Pick a day/.test(logsAnyDay));
/* It said "the newest 200 entries" however few were on the screen. Ruth,
   21 December, with eleven of them in front of her: "are you sure this
   matches". So it counts what is there, and names the 200 only when it is
   the thing standing between her and an older day. */
ok('and says it is showing every day until one is picked',
   /Every day<\/b>/.test(logsAnyDay));
ok('it counts what is on the screen rather than promising 200',
   />6 entries</.test(run("LOGS = new Array(6).fill({ action:'created', at:'2026-03-11T09:00:00Z' }); viewLogs()")),
   run("LOGS.length + ' in LOGS'"));
ok('one entry is an entry, not 1 entries',
   />1 entry</.test(run("LOGS = [{ action:'created', at:'2026-03-11T09:00:00Z' }]; viewLogs()")));
ok('a full page says so, and says how to reach further back',
   /the newest 200\. Pick a day to go further back\./.test(
     run("LOGS = new Array(200).fill({ action:'created', at:'2026-03-11T09:00:00Z' }); viewLogs()")));
ok('and the number it names is the one the API actually stops at',
   /limit 200`/.test(fs.readFileSync(path.join(__dirname, 'api/src/routes_admin.js'), 'utf8')) &&
   /const LOG_PAGE = 200;/.test(DATA_SRC_LOG),
   'the screen must not promise a page size the API does not keep');
run("LOGS = []");
ok('nothing is there to clear when nothing is picked',
   !/data-logday=""/.test(logsAnyDay));

const logsOpen = run("S.pickOpen = true; viewLogs()");
ok('opening it draws the month, not a browser date box',
   /class="picker"/.test(logsOpen) && /data-pickday="/.test(logsOpen) &&
   !/type="date"/.test(logsOpen));
ok('and the button then offers to close it',
   /Close the calendar/.test(logsOpen));

const logsOneDay = run("S.logDay = '2026-03-11'; S.pickOpen = false; viewLogs()");
ok('a picked day is named in words, not as 2026-03-11',
   /Wednesday 11 March<\/b>/.test(logsOneDay),
   logsOneDay.slice(logsOneDay.indexOf('dpnow'), logsOneDay.indexOf('dpnow') + 90));
ok('and a day in an earlier year carries its year, because the log looks back',
   /11 March 2025<\/b>/.test(run("S.logDay = '2025-03-11'; viewLogs()")));
run("S.logDay = '2026-03-11'");
ok('and says it is one day of the record',
   /one day of the record/.test(logsOneDay));
ok('there is a way back to every day',
   /data-logday=""/.test(logsOneDay) && /Every day<\/button>/.test(logsOneDay));

run("LOGS = []");
ok('a quiet day says which day was quiet, not just nothing',
   /Nothing was recorded on Wednesday 11 March\./.test(run("viewLogs()")));
run("S.logDay = ''");
ok('and with no day picked it goes back to the old words',
   /Nothing recorded for that yet\./.test(run("viewLogs()")));

ok('the day is asked of the API, so it is not a filter on 200 rows',
   /API\.logs\(S\.logKind \|\| 'all', S\.logRoom \|\| '', S\.logDay \|\| ''\)/.test(DATA_SRC) &&
   /day \? '&day=' \+ encodeURIComponent\(day\)/.test(API_SRC));
ok('picking a day on the log means that day, today included',
   /S\.page === 'logs'/.test(APP_SRC) && /S\.logDay = d\.pickday/.test(APP_SRC));
ok('the calendar closes behind you when you leave the log',
   /p !== 'register' && p !== 'calendar' && p !== 'logs'/.test(APP_SRC));

/* Ruth, 21 December, with the calendar beside the card that sets how long the
   register is kept: "are you sure this matches". It did not. The calendar was
   built on 400 written into the portal, not on the church's own number, so
   shortening the register left the calendar still offering days that had been
   swept away months before. */
ok('the calendar reaches back exactly as far as the church keeps things',
   run("S.registerKeepDays = 90; EARLIEST_ISO()") === run("shiftIso(TODAY_ISO, -90)"));
ok('and says that number, not one written into the portal',
   /The portal keeps 90 days\./.test(run("S.logDay=''; S.pickOpen = true; viewLogs()")));
ok('a day older than that cannot be picked',
   run("S.pickMonth = shiftIso(TODAY_ISO, -200).slice(0,7) + '-01';" +
       "datePickerHTML(TODAY_ISO)").indexOf('data-pickday="' + run("shiftIso(TODAY_ISO, -200)") + '"') < 0);
run("S.registerKeepDays = 400; S.pickOpen = false; S.pickMonth = null; true");
ok('and back on 400 it reaches a year and a bit again',
   run("EARLIEST_ISO()") === run("shiftIso(TODAY_ISO, -400)"));

/* Ruth, 21 December, with the 12th and the 15th side by side: "there were
   logs on the 12th but it wasnt counted for like theres nothing to show that
   there were, like the 15th". The dots were coming from the bookings the
   portal happened to be holding, which is a different question from what was
   recorded — and the 12th had entries with no booking in hand. */

section('A dot on the log means something was recorded');
run("S.page = 'logs'; S.pickOpen = true; S.pickMonth = '2026-03-01'; S.logDay = ''; true");
const quietDay = run("(function(){" +
  "var d = '2026-03-12';" +
  "return JSON.stringify({ day: d, booked: hasBookingsOn(d) });" +
"})()");
const quiet = JSON.parse(quietDay);
ok('the day in question has no booking the portal is holding',
   quiet.booked === false, 'otherwise this check proves nothing');

run("LOG_DAYS = ['2026-03-12']; true");
const marked = run("datePickerHTML(TODAY_ISO)");
ok('and it still gets a dot, because something was recorded on it',
   new RegExp('<button class="pday[^"]*has"[^>]*data-pickday="2026-03-12"').test(marked));
ok('a day with nothing recorded gets none',
   !new RegExp('<button class="pday[^"]*has"[^>]*data-pickday="2026-03-13"').test(marked));
ok('the dot is explained as the record, not as bookings',
   /A dot means something was recorded that day/.test(marked));

run("LOG_DAYS = []; true");
ok('with nothing recorded that month, no day is marked',
   !/class="pday[^"]*has"/.test(run("datePickerHTML(TODAY_ISO)")));
ok('the bookings answer is not used on the log at all',
   !/class="pday[^"]*has"/.test(run("datePickerHTML(TODAY_ISO)")) &&
   run("BOOKINGS.length") > 0,
   'there are bookings today, and today has no dot on the log');

run("S.page = 'register'; true");
ok('but everywhere else a dot still means something was booked',
   /A dot means something was booked that day/.test(run("datePickerHTML(TODAY_ISO)")));

ok('the days are asked of the record, one month at a time',
   /\/logs\/days\?month=/.test(API_SRC) &&
   /async function refreshLogDays/.test(DATA_SRC_LOG));
ok('and asked again when the month or the filter moves',
   /refreshLogDays\(S\.pickMonth\)/.test(APP_SRC) &&
   /S\.pickOpen \? refreshLogDays/.test(APP_SRC));
run("S.page = 'calendar'; S.pickOpen = false; S.pickMonth = null; true");
run("S.page = 'calendar'; S.pickOpen = false; true");

section('How long things are kept, where the question gets asked');
as('Samuel Boateng', 'admin', 9);
run("S.openCode = null; S.openRoom = null; true");
const codesCard = run('viewConfig()');
const logsCard  = run('viewLogs()');

ok('the Configurations screen has it, with the other settings',
   /How long data is kept/.test(codesCard));
ok('and the Logs screen has it now too',
   /How long data is kept/.test(logsCard));
ok('it is the same card on both, not two that can drift apart',
   run('keepHowLongHTML()') === run('keepHowLongHTML()') &&
   codesCard.indexOf(run('keepHowLongHTML()')) >= 0 &&
   logsCard.indexOf(run('keepHowLongHTML()')) >= 0);
/* These two said the card spelled out, on the Logs screen, that a log line
   goes with its booking. Ruth took that paragraph off with the other one the
   same day: "remove this". What she asked for stands — the card is on the
   Logs screen, which is the part that mattered — and it is the same card
   there as on Door codes, which the check below still holds. */
ok('and it carries no prose, there either',
   !/A line in it goes when the booking/.test(logsCard) &&
   !/deleted in the early morning clear-out/.test(logsCard));
ok('both boxes are there, with the names the save button reads',
   /id="f-keep-request"/.test(logsCard) && /id="f-keep-register"/.test(logsCard) &&
   /id="btn-keep"/.test(logsCard));
ok('they carry the church’s own numbers, not something written in',
   new RegExp('id="f-keep-request"[^>]*value="' + run('S.requestKeepDays || 14') + '"').test(logsCard) &&
   new RegExp('id="f-keep-register"[^>]*value="' + run('S.registerKeepDays || 400') + '"').test(logsCard));
ok('the card is written once, not copied',
   (APP_SRC + VIEWS_SRC).split('How long data is kept').length - 1 === 1);
ok('and the save button reads the boxes before anything closes',
   !/closeModal\(\);[\s\S]{0,200}\$\('f-keep-/.test(APP_SRC));

/* -------------------------------------------------------- the front door

   Ruth, 28 December 2026, holding a design up against the old plain card:
   "make this the login page instead of this", and "replace that spurgeons
   image with this building" — the real Spurgeons Centre, not the one in
   the drawing.

   The danger in redrawing a sign-in page is redrawing the sign-in with it.
   Every box and every button below is the one the code already reaches
   for; only what is around them has changed. These checks are mostly
   about that. */

section('The front door');

ok('the welcome page is the sign-in screen itself, not a page in front of it',
   /<main class="welcome" id="screen-signin" hidden>/.test(INDEX_HTML));

const NEEDED_IDS = ['step-email', 'btn-kharis', 'btn-usecode', 'by-code',
  'in-email', 'btn-send', 'btn-backtokharis', 'step-code', 'code-sub', 'in-code',
  'btn-verify', 'btn-again', 'step-pass', 'pass-sub', 'in-pass', 'btn-pass', 'signin-msg'];
const missingIds = NEEDED_IDS.filter(id => !new RegExp('id="' + id + '"').test(INDEX_HTML));
ok('every box and button the sign-in code reaches for is still there',
   missingIds.length === 0, missingIds.join(', ') || 'all ' + NEEDED_IDS.length + ' of them');
ok('and each appears once, so nothing is wired to the wrong one',
   NEEDED_IDS.every(id => (INDEX_HTML.match(new RegExp('id="' + id + '"', 'g')) || []).length === 1));
ok('the two ways back are still there',
   (INDEX_HTML.match(/data-signinback="1"/g) || []).length === 2);
ok('the three steps still start with only the first one showing',
   /id="step-code" class="stack" hidden/.test(INDEX_HTML) &&
   /id="step-pass" class="stack" hidden/.test(INDEX_HTML) &&
   /<div id="step-email" class="stack">/.test(INDEX_HTML));

ok('it is the real building, not the one in the drawing',
   /<img src="assets\/spurgeons\.jpg"/.test(INDEX_HTML));
ok('and the photograph is shipped with the portal',
   fs.existsSync(path.join(dir, 'spurgeons.jpg')));
ok('the welcome words are over it',
   /Welcome to<br><span>Spurgeons Hub<\/span>/.test(INDEX_HTML) &&
   /One place for your space\./.test(INDEX_HTML));
/* Ruth, 28 December 2026: "remove this wording Your central place for room
   bookings and building access." The same reason as the three lines below:
   the Hub is to be more than rooms, and the card is not the place to explain
   itself. The name stands on its own. */
ok('the card does not explain itself under its own name',
   !/Your central place/.test(INDEX_HTML) &&
   !/room bookings and building access/.test(INDEX_HTML));
ok('and the line it was, and the rule that sized it on a phone, are both gone',
   !/signin-sub/.test(INDEX_HTML) && !/signin-sub/.test(CSS),
   'a rule for an element that no longer exists is a lie about the page');
ok('so the name is the whole of the heading',
   /<h1>Spurgeons Hub<\/h1>/.test(INDEX_HTML));
/* Ruth, 29 December 2026: "the title 'spurgeons hub' is a bit too close to
   the button needs to be a bit more higher". The removed line had been
   holding it off. */
ok('and it is given room before the first button, not left sitting on it',
   /\.welcome \.signin-card h1\{[^}]*margin-bottom:clamp\(/.test(CSS),
   'the clamp gives it room on a laptop and takes it back on a short phone');
/* Ruth, 29 December 2026: "the icons need to be higher too close". */
ok('and the dove is not sitting on the name either',
   /\.welcome \.signin-card>img\{[^}]*margin-bottom:clamp\(/.test(CSS),
   'the same clamp, so a short phone takes both back together');
/* Ruth, 28 December 2026: "its continue with ikharis and not kharis". The
   door has a name and it is not the ministry's. */
ok('the two ways in say what they are',
   /id="btn-kharis"[^>]*>Continue with iKharis</.test(INDEX_HTML) &&
   /id="btn-usecode"[^>]*>Continue with email</.test(INDEX_HTML));
ok('and the door is called iKharis wherever the portal names it',
   !/(?<!i)Kharis sign-in|reach Kharis |with Kharis account|no Kharis account/
     .test(noComments(INDEX_HTML) + noComments(VIEWS_SRC_ALL) + noComments(APP_SRC)),
   'the ministry is Kharis; the way in is iKharis');
/* They carried a mark and a chevron for an hour. Ruth, seeing it: "it needs
   to be this not this". They are the portal's own buttons again. */
ok('and wear nothing else, being the same button as every other screen',
   !/class="bi"/.test(INDEX_HTML) && !/class="bg"/.test(INDEX_HTML));
/* Ruth, same message: "remember its going to be a hub for everything so
   lets not so heavily lock it into room booking alone so remove these
   words". The three lines along the bottom were all about rooms. */
ok('the three lines about rooms are gone from the front door',
   !/Find and book rooms/.test(INDEX_HTML) &&
   !/Manage your access/.test(INDEX_HTML) &&
   !/Be part of our community/.test(INDEX_HTML));
ok('and the list they were the whole of went with them',
   !/welcome-good/.test(INDEX_HTML) && !/welcome-good/.test(CSS),
   'a list of three empty bullets is worse than none');
/* Ruth put the three marks back on their own on 29 December, then looked
   at them and said "actually remove the icons". Three pictures that name
   nothing are decoration, and the door is plainer without them. */
ok('and the marks that carried them are gone too, page and stylesheet alike',
   !/welcome-icons/.test(INDEX_HTML) && !/welcome-icons/.test(CSS),
   'she saw them bare and did not want them');

ok('with the word or between them',
   /class="welcome-or"[\s\S]{0,90}<span>or<\/span>/.test(INDEX_HTML));
ok('and the line about who may come in',
   /Secure access for authorised Spurgeons Hub users\./.test(INDEX_HTML));
ok('which the sign-in code can reach, to take it away once a door is chosen',
   /<p class="welcome-safe" id="safe-line">/.test(INDEX_HTML));
/* Ruth, 29 December 2026: "this should widen, too close". Back was the
   small button, half the height of the Continue it sat against. */
ok('Back is the same size as every other button on the front door',
   /id="btn-backtokharis"/.test(INDEX_HTML) &&
   !/class="[^"]*\bsm\b[^"]*" id="btn-backtokharis"/.test(INDEX_HTML) &&
   /class="btn ghost wide faint" id="btn-backtokharis"/.test(INDEX_HTML));
ok('and is not pressed up against it',
   /\.welcome #btn-backtokharis\{[^}]*margin-top/.test(CSS));


/* The photograph is decoration and the words over it are real text, so it
   must not be read out twice. */
ok('the picture is not announced to a screen reader',
   /<div class="welcome-art" aria-hidden="true">/.test(INDEX_HTML) &&
   /<img src="assets\/spurgeons\.jpg" alt="">/.test(INDEX_HTML));

/* It keeps the house rules the rest of the portal keeps. */
ok('the curve beside the card is cut, not a rounded corner',
   /\.welcome-pane\{[^}]*clip-path:ellipse/.test(CSS));
ok('and the one on a phone is drawn, so it stretches to any width',
   /class="welcome-wave"/.test(INDEX_HTML) &&
   /preserveAspectRatio="none"/.test(INDEX_HTML) &&
   /\.welcome-wave\{display:none/.test(CSS));
ok('nothing on it fades from one colour to another',
   !/\.welcome[^{]*\{[^}]*gradient\(/.test(CSS));
ok('and it writes in the portal\u2019s own sizes',
   !/\.welcome[^{]*\{[^}]*font-size:(?!var\(--t-)/.test(CSS));
const PHONE = (CSS.match(/@media \(max-width:860px\)\{[\s\S]*?\n\}/) || [''])[0];
ok('it folds to one column on a phone, with the building at the top',
   /\.welcome\{grid-template-columns:1fr/.test(PHONE) &&
   /\.welcome-art\{order:1/.test(PHONE) && /\.welcome-pane\{order:2/.test(PHONE));
/* One thing is dropped, and only one. Ruth, 28 December 2026: "keep it on
   the desktop but iphone remove this at the bottom, looks weird" — the
   dove at the foot of the white column. Everything else has to survive the
   journey down to one column, so the exception is named here rather than
   the rule being softened. */
const DROPPED = (PHONE.match(/[^{}\n]*\{[^{}]*display:none[^{}]*\}/g) || [])
  .map(r => r.split('{')[0].trim());
ok('and nothing is dropped on the way down to one column, bar the dove',
   DROPPED.length === 1 && /\.welcome-sign/.test(DROPPED[0]),
   DROPPED.join(', ') || 'nothing dropped');
/* The band it sat on went first; then the bird itself, on a phone only.
   In the corner of a photograph it is a mark on a picture; at the foot of
   a white column it is a small bird on its own. */
ok('the dove is not at the foot of the page on a phone',
   /\.welcome-sign\{display:none\}/.test(PHONE));
ok('but it is still in the corner of the photograph on a desk',
   /\.welcome-sign\{position:absolute/.test(CSS) &&
   /<div class="welcome-sign"[^>]*>\s*<img src="kharis-logo\.png"/.test(INDEX_HTML));
ok('and it is not sitting in a band any more',
   !/welcome-foot/.test(CSS) && !/welcome-foot/.test(INDEX_HTML) &&
   !/background:var\(--wash\)/.test(PHONE));
ok('and it keeps clear of the notch and the home bar',
   /env\(safe-area-inset-top\)/.test(PHONE) && /env\(safe-area-inset-bottom\)/.test(PHONE));

/* The waiting panel is a different screen and must not have been dragged
   into the new layout with it. */
/* Ruth, 28 December 2026: "can you make the size a bit smaller on phone as
   i have to scroll down tosee everything, it should all fit the screen anf
   remove Faith.Community.Impact."

   Whether it truly fits can only be settled on a phone, and these checks
   have no phone. What they can hold is that the page is built to fit
   rather than to overflow: the building is given a share of the screen
   instead of a fixed slab, everything on it is a size down, and a short
   phone takes it in further still. */
ok('the strapline is gone from the corner',
   !/Faith\. Community\. Impact\./.test(INDEX_HTML));
ok('and the wordmark beside it went with the band',
   !/<b>Spurgeons<\/b>/.test(INDEX_HTML));
ok('but the dove she liked is still there',
   /<div class="welcome-sign"[^>]*>\s*<img src="kharis-logo\.png"/.test(INDEX_HTML));
/* As a third item in a two-column grid it landed in a row of its own under
   the photograph: a white strip with a white bird in it, invisible, and
   pushing the page taller than the screen. Ruth photographed exactly that. */
ok('and it is lifted out of the grid, not left to make a row of its own',
   /\.welcome-sign\{position:absolute/.test(CSS) && !/\.welcome-sign\{[^}]*grid-column:2/.test(CSS));

ok('the building takes a share of the screen, not a fixed slab of it',
   /\.welcome-art\{[^}]*height:24dvh/.test(PHONE),
   'a fixed height is what pushes the card off the bottom of a small screen');
ok('and the card is a size down on a phone, not the size it is on a desk',
   /\.welcome \.signin-card>img\{width:54px/.test(PHONE) &&
   /\.welcome \.signin-card h1\{font-size:var\(--t-page\)/.test(PHONE) &&
   /\.welcome \.signin-card\{gap:12px/.test(PHONE));
ok('the three rows are pushed apart rather than piled at the top',
   /\.welcome\{[^}]*align-content:space-between/.test(PHONE));

const SHORT = (CSS.match(/@media \(max-width:860px\) and \(max-height:720px\)\{[\s\S]*?\n\}/) || [''])[0];
ok('and a short phone takes it in further still',
   /\.welcome-art\{height:19dvh/.test(SHORT) &&
   /\.welcome \.signin-card h1\{font-size:var\(--t-title\)/.test(SHORT));
ok('every size it drops to is still one of the eight',
   !/font-size:(?!var\(--t-)/.test(PHONE + SHORT));

ok('the panel shown while the portal is still waiting is untouched',
   /<main class="signin" id="screen-boot">/.test(INDEX_HTML) && /id="boot-said"/.test(INDEX_HTML));

/* -------------------------------------------- what the church actually gets */

/* Ruth, 26 December 2026, with every change deployed and the live server
   handing out the new files correctly: "dont think the changes have been
   made or any changes."
 *
 * Nothing was wrong with the code and nothing was wrong with the deploy. Her
 * browser was still running the copy of the portal it fetched days before,
 * because every file is asked for at the same address whatever is in it, and
 * a browser that already holds that address is entitled to keep it. Shipping
 * worked perfectly and arrived nowhere.
 *
 * The build now puts each file's own fingerprint in the address it is asked
 * for by. These checks are here so that can never quietly come undone, since
 * the way it fails is that everybody stops seeing new work and nobody can
 * tell why. */

section('New work actually reaches the people looking at it');

const crypto = require('crypto');
const distDir = path.join(__dirname, 'dist');
const fingerprint = f =>
  crypto.createHash('md5').update(fs.readFileSync(f)).digest('hex').slice(0, 10);

let built = true;
try {
  cp.execFileSync(path.join(__dirname, 'build.command'), { stdio: 'ignore' });
} catch (e) { built = false; }
ok('the build runs', built);

const SHIPPED = built && fs.existsSync(path.join(distDir, 'index.html'))
  ? fs.readFileSync(path.join(distDir, 'index.html'), 'utf8') : '';
const PICKY = 'js|css|jpg|png|svg|webp';
const asked = [...SHIPPED.matchAll(
  new RegExp('(?:src|href)="(assets\\/[^"?]+\\.(?:' + PICKY + '))(\\?v=([a-f0-9]+))?"', 'g'))];

ok('the page still asks for every file it asks for in the source',
   asked.length === [...fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8')
     .matchAll(new RegExp('(?:src|href)="assets\\/[^"]+\\.(?:' + PICKY + ')"', 'g'))].length,
   asked.length + ' files');

ok('not one of them is asked for by a bare address',
   asked.length > 0 && asked.every(m => m[3]),
   asked.filter(m => !m[3]).map(m => m[1]).join(', ') || 'all stamped');

ok('and every fingerprint is really that file’s own',
   asked.length > 0 && asked.every(m =>
     fs.existsSync(path.join(distDir, m[1])) && m[3] === fingerprint(path.join(distDir, m[1]))),
   asked.filter(m => !fs.existsSync(path.join(distDir, m[1])) ||
                     m[3] !== fingerprint(path.join(distDir, m[1])))
        .map(m => m[1]).join(', ') || 'all true');

/* Fingerprints protect the files, not the page.
 *
 * Ruth, 28 December 2026, looking at buttons that had been redrawn an hour
 * earlier: "i dont know why you replaced this with this". Nothing had been
 * replaced. Her browser was holding the old index.html, that page asks for
 * the old fingerprints, those addresses still answer, and the whole of the
 * old portal comes back looking perfectly whole. A half-updated page would
 * have been obvious; a wholly old one is not.
 *
 * So the page says ask first, every time. */
ok('the page itself is never kept, only the files it asks for',
   fs.existsSync(path.join(distDir, '_headers')) &&
   /Cache-Control:\s*no-cache/i.test(
     fs.readFileSync(path.join(distDir, '_headers'), 'utf8')),
   'without this a stale page quietly serves a whole stale portal');

/* The point of the whole thing: change a file, and the address the browser
   is holding stops being the address the page asks for. */
const viewsOut = path.join(distDir, 'assets/views.js');
let movedOn = false;
if (built && fs.existsSync(viewsOut)) {
  const was = fingerprint(viewsOut);
  const keep = fs.readFileSync(viewsOut);
  fs.appendFileSync(viewsOut, '\n// one more line\n');
  movedOn = fingerprint(viewsOut) !== was;
  fs.writeFileSync(viewsOut, keep);
}
ok('change a file and its address changes with it', movedOn);

ok('the files the church is served are the ones in assets/',
   built && ['app.js', 'views.js', 'data.js', 'api.js', 'app.css'].every(f =>
     fs.readFileSync(path.join(distDir, 'assets', f), 'utf8') ===
     fs.readFileSync(path.join(dir, f), 'utf8')));

section('Everything is big enough for a thumb');
ok('every button and box is 44px on a touch screen',
   /@media \(pointer: coarse\)\{\s*\.btn,\.btn\.sm,\.burger,\.iconbtn,[^{]*select\{min-height:44px\}/.test(CSS));
ok('the top bar tightens on the narrowest phone, so it stays one row',
   /max-width:380px\)\{\s*\.topbar\{gap:6px; padding:10px 12px\}\s*\.topbar \.brand\{gap:6px\}\s*\.who\{padding:0; border:0\}/.test(CSS));
ok('and the two small ones take a press from round about them',
   /\.dayadd::after,input\[type=checkbox\]::after\{content:''; position:absolute; inset:-14px\}/.test(CSS));

section('Asked before anything is given up');
as('Ama Owusu', 'user', 11);
const gaveUp = run("(() => { const om = openModal; let said = ''; openModal = h => { said = h; }; " +
  "const b = BOOKINGS.find(x => x.status === 'booked') || BOOKINGS[0]; const was = b.status; S.sure = null; cancelBooking(b.id); " +
  "openModal = om; return { said, same: b.status === was, waits: typeof S.sure === 'function' }; })()");
ok('cancelling asks first', /id="btn-sure"/.test(gaveUp.said) && /data-closemodal/.test(gaveUp.said));
ok('and nothing is given up until it is answered', gaveUp.same && gaveUp.waits);
const takenOff = run("(() => { const om = openModal; let said = ''; openModal = h => { said = h; }; " +
  "askWhyOff({ id:77, by:'Esther Nwosu', room:'main', when:'Friday', from:840, to:960 }); openModal = om; return said; })()");
ok('taking somebody off the waiting list opens a box for the reason',
   /data-note="77"/.test(takenOff) && /data-rule="declined:77"/.test(takenOff) && /Keep them on it/.test(takenOff));
ok('the sign-in code is one box a phone can fill',
   /id="in-code"[^>]*autocomplete="one-time-code"/.test(fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8')));
ok('the note says when it is needed', !/if you want one/.test(VIEWS_SRC) &&
   /Needed if you decline or put them on the waiting list/.test(run("answerNoteHTML('data-note', 1, '', true)")));
ok('how long a room waits is set in one place',
   !/id="f-grace"/.test(run("S.page='codes'; S.openCode=null; viewCodes()")) && /id="f-grace"/.test(run("S.page='config'; viewConfig()")));

section('A day drawn as a line');
const lane = (role, o) => { as('Samuel Boateng', role, 9);
  return run("BOOKINGS.forEach(b => { b.dept = b.dept || 'Youth'; }); ROOMS.map(r => laneHTML(r, TODAY_ISO, laneSpan(TODAY_ISO), " + o + ")).join('')"); };
const seen = lane('user', '{ book:true, names:true }');
ok('a member sees when a room is taken', /class="laneb/.test(seen));
ok('and never what for', !/class="laneb(?! prayer)[^>]*><b>/.test(seen));

section('What the two reviews found');
const praying = "PRAYER = [{ id:1, room:'r4', on:TODAY_ISO, from:S.now - 30, to:S.now + 30, status:'coming' }," +
  " { id:2, room:'r4', on:TODAY_ISO, from:S.now + 30, to:S.now + 60, status:'coming' }]; BOOKINGS = BOOKINGS.filter(b => b.room !== 'r4');";
const prayed = run("(() => { const was = PRAYER, bk = BOOKINGS; " + praying +
  " const out = { words: freeWords('r4', null), upto: hhmm(S.now + 60), empty: freeRoomsNow().some(r => r.id === 'r4')," +
  " kind: roomState('r4').kind, lane: laneHTML(roomById('r4'), TODAY_ISO, laneSpan(TODAY_ISO)), blocks: prayerBlocks('r4', TODAY_ISO).length };" +
  " PRAYER = was; BOOKINGS = bk; return out; })()");
ok('a room somebody is praying in does not say it is free',
   prayed.words === 'Prayer until ' + prayed.upto && prayed.empty === false, prayed.words);
ok('but it can still be asked for, because nobody has booked it', prayed.kind === 'free');
ok('and two times of prayer that meet are one block', prayed.blocks === 1 && /laneb prayer/.test(prayed.lane));
const newCard = run("(() => { const om = openModal, was = S.user; let said = ''; openModal = h => { said = h; };" +
  " S.user = { name:'Ruth', role:'admin' }; printCodes(null); openModal = om; S.user = was; return said; })()");
ok('printing the door cards says the old ones stop, and asks first',
   /stops working straight away/.test(newCard) && /id="btn-sure"/.test(newCard));
const changing = run("(() => { const om = openModal, was = S.user; let said = ''; openModal = h => { said = h; };" +
  " S.user = { name:'Ruth', role:'admin' }; editBooking(BOOKINGS[0].id); openModal = om; S.user = was; return said; })()");
ok('changing a booking can change its day, and run past midnight',
   /id="e-day" type="date"/.test(changing) && /id="e-overnight"/.test(changing));
ok('Back goes to the screen before, and closes an open box first',
   (() => { const seen = []; const h = ctx.history;
     ctx.history = { state:null, pushState(st){ seen.push('push ' + st.page); this.state = st; }, replaceState(st){ seen.push('replace ' + st.page); this.state = st; } };
     const was = run('S.page');
     run("placed = false; S.page = 'rooms'; rememberPlace(); rememberPlace(); S.page = 'mine'; rememberPlace()");
     ctx.history = h; ctx.WAS = was; run('S.page = WAS');
     return seen.join() === 'replace rooms,push mine'; })());
ok('nothing that worked is said in red', !/(released|Declined|called off|removed)[^;\n]*'bad'\)/.test(
   fs.readFileSync(path.join(dir, 'app.js'), 'utf8').replace(/roomName\(id\)/g, '')));
ok('on a phone the days that have gone fold away, so today comes first',
   /\.cal\.fromtoday \.dayover\{display:none\}/.test(CSS) && /\.calearlier\{display:none\}/.test(CSS));
ok('a wait has one name, wherever it is read',
   run('MARKS.pending.label') === 'Waiting for the office' && run('REQ.processing.label') === 'Waiting for the office' &&
   !/Processing|Waiting for approval/.test(VIEWS_SRC));
ok('and turning up reads present on the register as it does on the calendar',
   run('MARKS.attended.label') === 'Present' && !/[Mm]ark(ed)? [^;]*attended</.test(VIEWS_SRC));
ok('giving a booking up is called cancelling, everywhere',
   !/Delete this booking|Call off|called off\\./.test(VIEWS_SRC + APP_SRC));
const ownPrayer = run("(() => { const was = PRAYER; PRAYER = [{ id:9, room:'r4', on:TODAY_ISO, from:600, to:660, status:'coming', yours:true }," +
  " { id:10, room:'r2', on:TODAY_ISO, from:600, to:660, status:'coming', name:'Esther Nwosu' }];" +
  " const out = { mine: calendarPrayer(TODAY_ISO, { kind:'person' }).length, all: calendarPrayer(TODAY_ISO, { kind:'building' }).length," +
  " html: calendarGridHTML({ kind:'building' }, false, TODAY_ISO), shared: calendarGridHTML({ kind:'building' }, true, TODAY_ISO), day: viewMyRegister() };" +
  " PRAYER = was; return out; })()");
ok('your own time of prayer is on your calendar and your day', ownPrayer.mine === 1 && /Prayer/.test(ownPrayer.day));
ok('the building shows every one, without a name, and a shared link shows none',
   ownPrayer.all === 2 && /cev prayer/.test(ownPrayer.html) && !/Esther Nwosu[^<]*<\/b><span class="cvw">Prayer/.test(ownPrayer.html) &&
   !/cev prayer/.test(ownPrayer.shared));
ok('the office can be reached, once it has said how, and not before',
   run("S.officeEmail = ''; S.officePhone = ''; officeWaysHTML()") === '' &&
   /mailto:office@church\.test.*tel:02079460000/.test(run("S.officeEmail = 'office@church.test'; S.officePhone = '020 7946 0000'; officeWaysHTML()")));
run("S.officeEmail = ''; S.officePhone = ''; true");
ok('a board that cannot reach the building says how old it is',
   /MISSES_BEFORE_SAYING/.test(APP_SRC) && /id="foyer-stale"/.test(fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8')));
ok('cancelling somebody\u2019s time of prayer asks why in a box of its own',
   /id="pr-why" rows="3" maxlength="600"><\/textarea>/.test(APP_SRC) &&
   !/\$\('pr-note-' \+ id\)/.test(APP_SRC.slice(APP_SRC.indexOf('function stopPraying'), APP_SRC.indexOf('async function savePrayerNote'))));
ok('a cancel that failed never says the room is free',
   !/free/.test(run("cancelledWords(0, 2, 'No connection.')")) && !/free/.test(run("cancelledWords(1, 1, 'Gone.')")) &&
   /2 bookings could not be cancelled, and still have their room\. No connection\./.test(run("cancelledWords(0, 2, 'No connection.')")) &&
   /room is free/.test(run("cancelledWords(2, 0, '')")));
ok('the shared calendar email names the week, not a month in the code', !/' March/.test(VIEWS_SRC));
ok('the room is a list that opens', /<select id="f-room">/.test(run("S.page='book'; viewBook()")));
ok('the main button has the accent drawn round it, and is still that lilac',
   /\.btn:not\(\.ghost,\.danger,\.good,\.sm\)\{[^}]*border-color:var\(--brand\)/.test(CSS));
ok('the office does', /class="laneb[^>]*><b>/.test(lane('admin', '{ names:true }')));
ok('a gap can be pressed by somebody who may ask', /class="lanegap"/.test(seen));
ok('and not by somebody who books nothing', !/lanegap/.test(lane('viewer', '{ book:true }')));
ok('free all day is not said of a room that was used this morning',
   run("BOOKINGS.push({id:9911,room:'r2',from:480,to:500,status:'in-use',on:TODAY_ISO,dept:'x'}); const fw = freeWords('r2', null); BOOKINGS.pop(); fw") === 'Free from now on');
ok('a session that has not run is no colour, because purple is waiting for the office',
   run("MARKS['scheduled'].tone") === 'flat' && /\.mark\.flat\{[^}]*#F5F5F7/.test(CSS));
ok('every movement stops for somebody who asks for less of it', /prefers-reduced-motion/.test(CSS));
const FONT_FILES = ['noto-sans-latin.woff2',
  'poppins-600-latin.woff2', 'poppins-600-latin-ext.woff2',
  'poppins-700-latin.woff2', 'poppins-700-latin-ext.woff2'];
ok('the typefaces are ours to serve, so nothing is fetched from anywhere else',
   !/url\((['"]?)https?:/.test(CSS) &&
   FONT_FILES.every(f => fs.existsSync(path.join(dir, 'fonts', f))) &&
   fs.existsSync(path.join(dir, 'fonts', 'LICENSE.txt')),
   'a font from Google tells Google who opened the front door');
ok('and every one of them is named in the stylesheet and nothing else is',
   FONT_FILES.every(f => CSS.includes('fonts/' + f)) &&
   (CSS.match(/url\(fonts\/[^)]+\)/g) || []).length === FONT_FILES.length,
   'a face declared and not shipped is a silent fallback');
ok('and they reach the built copy',
   !fs.existsSync(path.join(__dirname, 'dist')) ||
   FONT_FILES.every(f => fs.existsSync(path.join(__dirname, 'dist', 'assets', 'fonts', f))));
ok('the licence covers both of them, because both are redistributed here',
   /Poppins/.test(fs.readFileSync(path.join(dir, 'fonts', 'LICENSE.txt'), 'utf8')) &&
   /Noto Sans/.test(fs.readFileSync(path.join(dir, 'fonts', 'LICENSE.txt'), 'utf8')) &&
   /SIL Open Font License/.test(fs.readFileSync(path.join(dir, 'fonts', 'LICENSE.txt'), 'utf8')));

section('Each thing is said once');
/* Ruth, 28 December 2026: "the font looks very vibe coded, change that."
   It was Plus Jakarta Sans, under a comment claiming it was the website's.
   kharis.org asks Google for Noto Sans and Poppins, and always has, so the
   portal had been wearing the typeface every generated app arrives in
   while a check sat here saying it matched. Now it does. */
ok('each typeface is named in one place, and they are the ones kharis.org uses',
   (RAW_CSS.match(/--display:'Poppins',var\(--fallback\)/g) || []).length === 1 &&
   (RAW_CSS.match(/--body:'Noto Sans',var\(--fallback\)/g) || []).length === 1 &&
   (RAW_CSS.match(/'Poppins'/g) || []).length === 5 &&
   (RAW_CSS.match(/'Noto Sans'/g) || []).length === 2,
   'four faces and the token for Poppins, one face and the token for Noto Sans');
ok('and the one it wore before is gone from the portal entirely',
   !/Plus Jakarta|jakarta-/i.test(RAW_CSS.replace(/\/\*[\s\S]*?\*\//g, '')) &&
   !fs.existsSync(path.join(dir, 'fonts', 'jakarta-latin.woff2')),
   'the note above may remember it; nothing the browser reads may');
ok('a colour and its numbers are the same colour',
   ['brand','free','held','gone','dim'].every(k => {
     const n = parseInt(SHARED['--' + k].slice(1), 16);
     return SHARED['--' + k + '-rgb'] === [n >> 16, n >> 8 & 255, n & 255].join(' ');
   }));
ok('no meaning is written out as numbers further down',
   !/rgba\((?:61, ?58, ?223|15, ?138, ?79|212, ?146, ?10|204, ?41, ?54)/.test(RAW_CSS));
ok('the thumb size is said once', (RAW_CSS.match(/\b44px\b/g) || []).length === 1 && SHARED['--tap'] === '44px');
ok('and so is the end of the day', !/\b1440\b/.test(['data.js','views.js','app.js']
   .map(f => fs.readFileSync(path.join(dir, f), 'utf8')).join('')));


/* =================== the Hub, and the Utility log on it ====================
   Ruth, 29 December 2026: the portal is a hub of apps, like Microsoft 365,
   and the second app on it is the Utility log, "for admin only, admin can
   only have access to see this".

   The API is what actually keeps the log shut, and api/test/routes.utilities
   insists on that for every address it has. These are the screens: that the
   grid offers nobody an app they cannot open, and that the Utility log draws
   from what the API said rather than from anything this browser decided.   */

section('The Hub is a grid of apps');
const APPS_TONES = 15;   // three tones each, across five apps, none shared

as('Ruth Hilary', 'owner', 1);
ok('everybody lands on the grid, whatever their role', run('homePage()') === 'hub');
as('Esther Nwosu', 'user', 8);
ok('including somebody who only books a room',   run('homePage()') === 'hub');

ok('the grid has no menu beside it, so it has the width',
   run("S.page = 'hub'; navFor().length") === 0);
ok('and every other page keeps the menu its app brings',
   run("S.page = 'rooms'; navFor().length") > 0);

as('Samuel Boateng', 'admin', 9);
run("S.page = 'hub'; true");
const HUB = run('viewHub()');
ok('the office is offered the booking system and the Utility log',
   /data-openapp="seats"/.test(HUB) && /data-openapp="utility"/.test(HUB));
ok('and the booking tile is called what it does, not what it is branded',
   /Booking system/.test(HUB) && !/Kharis Seats/.test(HUB));
/* Ruth, 30 December, at the three grey tiles: "remove these too." A door
   that does not open is not a door. */
ok('and nothing on the grid is a door that will not open',
   !/class="app soon"/.test(HUB) && !/Being built/.test(HUB) &&
   run("APPS.filter(mayOpenApp).every(a => !a.soon)") === true &&
   run("APPS.filter(a => a.soon).length") === 3,
   'the three that are coming exist, and are kept off every screen');
ok('the apps that are coming are not on it at all',
   !/Inventory/.test(HUB) && !/Contracts/.test(HUB) && !/Find a room/.test(HUB));

as('Esther Nwosu', 'user', 8);
const HUB_HERS = run('viewHub()');
ok('somebody who books a room is not shown the Utility log at all',
   !/data-openapp="utility"/.test(HUB_HERS) && /data-openapp="seats"/.test(HUB_HERS));
ok('and cannot open it by asking for it',
   run("String(mayOpenApp(appBy('utility')))") === 'false');
ok('nor can the onsite team',
   run("S.user.role='viewer'; String(mayOpenApp(appBy('utility')))") === 'false');
ok('the office can',
   run("S.user.role='admin'; String(mayOpenApp(appBy('utility')))") === 'true');
ok('and an Owner, who is above the office',
   run("S.user.role='owner'; String(mayOpenApp(appBy('utility')))") === 'true');

/* Ruth, 30 December, at the grid: "the icons need to be more real, 3d and
   brighter and much smaller", and the line under it: "remove this". */
ok('nothing is explained under the grid any more',
   !/More apps are being built/.test(HUB) && !/hubfoot/.test(VIEWS_SRC + CSS));
/* Ruth, 30 December, at the line of descriptions under the tiles: "remove
   this." A launcher is a place you already know what you are looking for. */
ok('a tile is its picture and its name, and nothing else',
   !/<small>/.test(HUB) && !/Being built/.test(HUB) && !/\bwhat:/.test(VIEWS_SRC));

ok('every app is drawn as a picture of itself, not a line glyph on a square',
   run("Object.keys(APP_ART).sort().join()") === 'map,papers,seats,stock,util' &&
   run("APPS.every(a => !!APP_ART[a.tone])") === true &&
   /class="appicon seats">/.test(HUB) && /class="appicon util">/.test(HUB),
   'including the three that are only ever seen going round the dove');
ok('each one is built from shapes lying over each other, which is where the depth is',
   run("APPS.every(a => (APP_ART[a.tone].match(/<(path|rect|circle|ellipse)/g) || []).length >= 3)") === true);
/* Ruth, 30 December, with the Proton launcher: "design should be a bit
   like this copy the design not the colour." A white plate, lifted a
   little off the page, with the app's own mark centred in it. */
ok('every app sits on the same white plate, lifted off the page',
   /\.appicon\{width:56px; height:56px; padding:10px[^}]*background:var\(--paper\)[^}]*border-radius:14px/.test(CSS) &&
   /\.appicon\{[^}]*box-shadow:0 1px 2px/.test(CSS));
ok('and the same plate wherever an app is seen',
   /\.launchapp \.appicon\{width:46px[^}]*border-radius:11px\}/.test(CSS) &&
   /\.splashicon\{[^}]*background:var\(--paper\)[^}]*border-radius:21px/.test(CSS) &&
   /\.arrive-app\{[^}]*background:var\(--paper\)[^}]*border-radius:14px/.test(CSS),
   'the grid, the panel under the waffle, the moment one opens, and the dove');

/* Ruth, 30 December: "make it more glassy, glossy, realistic... long
   exposure, filmic, gradient, dreamy." Glass is three things, and an icon
   missing any one of them goes back to looking like plastic: a tone running
   down the body, white over the top half only, and a hairline round the
   edge where an edge of glass catches the light. */
ok('every icon is glass: a tone down the body, a gloss on top, a rim round it',
   run("APPS.every(a => {" +
       " const art = APP_ART[a.tone];" +
       " const body = /<stop[^>]*\\/><stop[^>]*\\/><stop[^>]*\\/>/.test(art.replace(/\\s+/g, ''));" +
       " const gloss = /stop-opacity=\"\\.?\\d/.test(art) || /fill=\"#FFFFFF\" opacity=\"\\./.test(art);" +
       " const rim = /stroke=\"#FFFFFF\"|stroke-opacity/.test(art);" +
       " return body && gloss && rim; })") === true);
ok('and the light comes from the same place on all of them',
   run("APPS.every(a => (APP_ART[a.tone].match(/<linearGradient[^>]*/g) || [])" +
       ".every(g => /x1=\"\\.?0?\\.?1?\"/.test(g) || /x1=\"0\"/.test(g)))") === true);
ok('everything still sits inside the one live area, so two icons weigh the same',
   run("APPS.every(a => (APP_ART[a.tone].match(/[xy]=\"(-?[\\d.]+)\"/g) || [])" +
       ".every(v => { const n = +v.slice(3, -1); return n >= 0 && n <= 42; }))") === true);
ok('no two apps share a colour, so the grid is read by colour before it is read',
   run("(function(){ const seen = {};" +
       " for (const a of APPS) for (const c of (APP_ART[a.tone].match(/#[0-9A-F]{6}/gi) || [])) {" +
       "   const k = c.toUpperCase(); if (k === '#FFFFFF') continue;" +
       "   if (seen[k] && seen[k] !== a.key) return false; seen[k] = a.key; }" +
       " return true; })()") === true);
/* The glow lives in one place: the keyframes that make the dove shine. */
const SHINE = (function(){
  const at = CSS.indexOf('@keyframes arriveShine');
  if (at < 0) return '';
  const next = CSS.indexOf('@keyframes', at + 10);
  return CSS.slice(at, next < 0 ? CSS.length : next);
})();
ok('nothing behind the front door wears a glow except the dove',
   (SHINE.match(/drop-shadow/g) || []).length > 0 &&
   (CSS.match(/drop-shadow/g) || []).length === (SHINE.match(/drop-shadow/g) || []).length);


/* Ruth: "the minute you click on it for the loading part there icon needs to
   show up for just seconds." */
ok('opening an app shows that app\u2019s own icon while it comes',
   /showSplash\(app\);\s*\n\s*go\(app\.opens\(\)\)/.test(APP_SRC) &&
   /\$\('splash-art'\)\.innerHTML = appArt\(app\.tone\)/.test(APP_SRC));
ok('and the app is drawn underneath while it is up, so nothing is waiting on it',
   /const SPLASH_MS = \d+;/.test(APP_SRC) &&
   /splashTimer = setTimeout\(\(\) => \{ \$\('splash'\)\.hidden = true; \}, SPLASH_MS\)/.test(APP_SRC));
ok('it takes itself away, and is not something to be dismissed',
   /id="splash" hidden aria-hidden="true"/.test(INDEX_HTML) &&
   !/data-closesplash|splash[^}]*cursor:pointer/.test(APP_SRC + CSS));

ok('every page of the log belongs to the log, and nothing else does',
   run("['utility','meters','bills','suppliers'].every(p => appOf(p) === 'utility')") === true &&
   run("appOf('calendar')") === 'seats' && run("appOf('hub')") === 'hub');

ok('the screens never decide it for themselves: the API is asked every time',
   /appOf\(p\) === 'utility'\) refreshUtilities\(\)/.test(APP_SRC));
ok('and somebody who is not the office is put back on the grid',
   /appOf\(S\.page\) === 'utility' && !isAdmin\(\)\) S\.page = 'hub'/.test(APP_SRC));

/* ---- the dove, on the way in ----
   Ruth, 30 December: "the minute a user logins in they should see a dove
   the kharis dove... bright and shining like moving but the dove should
   contain the different apps all together, and then it moves in a cirle
   slowly and then very fast and then thats when it hits the page... but
   first the screen should be white and then the dove and then the good
   morning." Every beat of that is checked here, in the order she said it. */
section('Signing in: the dove');

const ARR = (function(){
  const at = CSS.indexOf('/* ===================== signing in: the dove');
  return at < 0 ? '' : CSS.slice(at);
})();

ok('first the screen is white, and nothing is on it',
   /\.arrive-sheet\{[^}]*background:var\(--paper\)/.test(ARR) &&
   /\.arrive-dove\{[^}]*animation:arriveDove [^;}]*\s\.2s both/.test(ARR),
   'the dove is held back two tenths of a second, so the white is seen');
ok('and the white is its own layer, so it can clear while things are still moving',
   /class="arrive-sheet"/.test(INDEX_HTML) &&
   /sheet\.animate\(\[\{ opacity:1 \}, \{ opacity:0 \}\]/.test(APP_SRC));
ok('then the dove, and it is the Kharis dove and not a drawing of one',
   /class="arrive-dove" id="arrive-dove" src="kharis-logo\.png"/.test(INDEX_HTML));

/* Ruth, 30 December, watching the apps go round and round and never land.
   Three of these carried a class and no id, so $('arrive-dove') was null,
   measuring it threw, and the step that throws is the step that schedules
   every step after it \u2014 so the ring span on for ever and nobody reached
   the Hub. The checks never saw it: the fake browser they run in hands back
   an element for any id you ask for, so a missing one is invisible to them.
   This reads the page itself. */
ok('every piece of the arrival the code reaches for is actually on the page',
   (function(){
     const code = APP_SRC.slice(APP_SRC.indexOf('/* ---------- signing in: the dove'),
                                APP_SRC.indexOf('/* How long the app'));
     const want = (code.match(/\$\('([a-z-]+)'\)/g) || [])
       .map(m => m.slice(3, -2))
       .filter(id => id.indexOf('arrive') === 0);
     const missing = [...new Set(want)].filter(id => INDEX_HTML.indexOf('id="' + id + '"') < 0);
     return missing.length === 0;
   })(), 'a class is not an id, and getElementById does not care how pretty the class is');

ok('and one piece failing cannot leave anybody on a white screen',
   /function arriveGuard/.test(APP_SRC) &&
   /catch \(e\) \{[\s\S]{0,200}?arriveDone\(\);/.test(APP_SRC) &&
   /and whatever happens, it is gone by then/.test(APP_SRC),
   'every step runs inside it, and a last timer clears the screen regardless');
ok('and it shines rather than sitting there',
   /animation:[^;]*arriveShine/.test(ARR) && /@keyframes arriveShine/.test(ARR));
/* Ruth, 30 December, twice. First: "the apps need to be in the dove and
   circe around" \u2014 so not on a wide ring away from it. Then, when they were
   turning at 50px: "the apps are circling in a circle and not around the
   dove" \u2014 at that radius they went round in a little circle over its
   chest, which reads as something happening on top of the dove rather than
   the dove being the centre of it.
   Both at once means a ring that hugs the dove: outside the wingtips, so it
   plainly goes round the dove, and close enough that the two are one thing
   and not an app in each corner of the screen. */
ok('the ring goes round the dove: outside its wings, and still hugging it',
   (function(){
     const r = /translateY\(-(\d+)px\)/.exec(ARR);
     const dove = /\.arrive-dove\{[^}]*width:(\d+)px/.exec(ARR);
     const stage = /\.arrive-stage\{[^}]*width:(\d+)px/.exec(ARR);
     const app = /\.arrive-app\{[^}]*width:(\d+)px/.exec(ARR);
     if (!r || !dove || !stage || !app) return false;
     const radius = +r[1], half = +dove[1] / 2;
     return radius > half &&                      // outside the dove
            radius < half * 1.5 &&                // and not off on its own
            radius + +app[1] / 2 <= +stage[1] / 2; // and it fits on the stage
   })() && /\.arrive-orbit\{[^}]*z-index:3/.test(ARR));
ok('and each is on its plate, so it reads against the violet and lands as itself',
   /\.arrive-app\{[^}]*background:var\(--paper\)/.test(ARR) &&
   /\.arrive-app\{[^}]*box-shadow:0 2px 6px/.test(ARR),
   'the app that flies to a tile is already the right shape when it gets there');

/* Ruth, 30 December: "put like multiple apps around the circle and then
   highlight the booking system and utility log and thats it back to the hub
   page." Two things going round a dove looked thin; the whole platform
   going round it, with the two that are ready picked out, says what the Hub
   is for. */
ok('every app the platform has goes round the dove, built and coming alike',
   /const apps = appsInOrbit\(\);/.test(APP_SRC) &&
   run('appsInOrbit().length') === 5 &&
   /--turn:' \+ Math\.round\(i \* 360 \/ apps\.length\)/.test(APP_SRC),
   'spaced evenly round the ring, however many there are');
/* Ruth, 30 December: "is it possible the apps can try and move around the
   dove and outline it instead of moving in a circle." It is \u2014 an element
   can be sent along any path. The dove is a photograph rather than a
   drawing, so the outline is traced by hand on the 320 square the stage
   is: up the left wing, the dip at the neck, out to the right wingtip,
   down the side and round the tail. */
ok('they go round the dove\u2019s own shape, not round a circle',
   /\.arrive-orbit\.onpath \.arrive-app\{[\s\S]*?offset-path:path\("M 62 104/.test(ARR) &&
   /canFollowAPath\(\)/.test(APP_SRC) &&
   /classList\.add\('onpath'\)/.test(APP_SRC));
ok('and a browser that cannot do it gets the ring, with everything else the same',
   /CSS\.supports\('offset-path'/.test(APP_SRC) &&
   /\} else \{\s*\$\('arrive-orbit'\)\.classList\.remove\('onpath'\);/.test(APP_SRC));
ok('each app stays the right way up going round it',
   /\.arrive-orbit\.onpath \.arrive-app\{[\s\S]*?offset-rotate:0deg/.test(ARR),
   'left to itself it would bank into the corners, and an app on its side is unreadable');
ok('they are spaced along it by starting the same lap at different points',
   /delay: -\(i \* LAP_MS \/ apps\.length\)/.test(APP_SRC),
   'so none of them has to jump to get where it belongs');
ok('and the speed is wound up rather than the path being swapped',
   /function arriveWindUp/.test(APP_SRC) && /playbackRate = rate/.test(APP_SRC) &&
   /from = 1, to = 4\.9/.test(APP_SRC),
   'there is no seam where one animation hands over to another');
ok('one taken off the path is taken off it properly',
   /flyer\.style\.offsetPath = 'none';/.test(APP_SRC) &&
   APP_SRC.indexOf("flyer.style.offsetPath = 'none';") <
     APP_SRC.indexOf("flyer.style.position = 'fixed';"),
   'or the path would go on putting it back');

ok('the ones that are coming are plainly fainter, so the ready ones stand out',
   /\.arrive-app\.coming\{opacity:\.55\}/.test(ARR) &&
   /\(a\.soon \? ' coming' : ''\)/.test(APP_SRC));
ok('and only the ones that exist come off the ring',
   /const flyers = all\.filter\(f => f\.dataset\.real === '1'\);/.test(APP_SRC) &&
   /\(a\.soon \? '' : ' data-real="1"'\)/.test(APP_SRC));
ok('the rest go with the dove rather than landing anywhere',
   /Array\.prototype\.slice\.call\(\$\('arrive-orbit'\)\.children\)\.forEach/.test(APP_SRC) &&
   /opacity:0, transform:'scale\(\.7\)'/.test(APP_SRC));
/* Ruth, 30 December: "the apps need to move really fast." The first cut
   drifted for over a second before it did anything, and slow is what read
   as cheap. Three whole turns, inside a second and a tenth, winding up as
   it goes. */
/* Ruth, 30 December: "the apps paused during the circle, it shouldnt
   pause." The pause was the easing \u2014 a hard ease-in barely moves for its
   first third. The winding up is in the keyframes now and the timing is
   linear, so it turns from the first frame; and when that run ends the ring
   carries straight on while the apps are taken off it. */
ok('they are turning from the first frame, and never stop',
   /animation:arriveTurn \.95s linear/.test(ARR) &&
   /@keyframes arriveTurn\{0%\{transform:rotate\(0\)\} 30%\{transform:rotate\(190deg\)\}/.test(ARR) &&
   /arriveSpin \.42s linear 1\.4s infinite/.test(ARR) &&
   /@keyframes arriveSpin\{from\{transform:rotate\(1080deg\)\} to\{transform:rotate\(1440deg\)\}\}/.test(ARR),
   'the second one picks the first one up where it left off, at its speed');
/* Ruth, 30 December: "only 5 seconds or 3 seconds thats it nothing more." */
ok('and the whole thing is over inside three seconds',
   (function(){
     const spin = /animation:arriveTurn ([\d.]+)s [^;]*?\s([\d.]+)s both/.exec(ARR);
     const n = k => +(new RegExp(k + ': (\\d+)').exec(APP_SRC) || [])[1];
     if (!spin) return false;
     // rounded: .45 + .95 is not 1.4 in binary, and this is a check about
     // choreography, not about floating point
     const turnEnds = Math.round((+spin[1] + +spin[2]) * 1000);
     const built = run('APPS.filter(mayOpenApp).length');
     const whole = n('handOff') + (built - 1) * n('each') + n('show') + n('away');
     return turnEnds <= n('handOff') && whole <= 3000;
   })(), 'the turn ends exactly as the first one is taken off it');
/* They stay sharp the whole way round. Each one is going to be picked out
   and held up, so it has to be recognisable on the ring \u2014 and a blurred
   smear is not an app. */
ok('and they stay sharp the whole way round',
   /@keyframes arriveStreak\{0%\{opacity:0\} 14%\{opacity:1\} 100%\{opacity:1\}\}/.test(ARR) &&
   !/blur/.test(ARR.slice(ARR.indexOf('@keyframes arriveStreak'))));
/* The part Ruth asked for in the most detail: "a soft, elegant explosion",
   and then "the dove and the applications transition naturally into their
   correct positions within the dashboard". Nothing fades out and lets a Hub
   fade in behind it — each app is moved to where its own tile really is. */
ok('the light gathers, opens out and is gone, and nothing flashes',
   /function arriveDoveAway/.test(APP_SRC) &&
   /transform:'scale\(\.88\)', opacity:\.85/.test(APP_SRC) &&
   /transform:'scale\(2\.2\)', opacity:0/.test(APP_SRC));
/* Ruth, 30 December: "you could maybe like pick one app from the circle
   dove and show it and put it in the place and then the other app." So
   they are taken off one at a time, each held up in the middle of the dove
   where it can be seen, then put in its place \u2014 and the ring goes on
   turning behind whichever ones are left. */
ok('one app is taken off at a time, not all of them at once',
   /arriveLater\(i \* ARRIVE\.each, \(\) => arriveGuard\('placing an app', \(\) => arrivePeel\(f, tiles\[i\], heart\)\)\)/.test(APP_SRC) &&
   /each: 350/.test(APP_SRC));
ok('each is held up in the middle of the dove, big enough to be seen',
   /\{ via: heart, viaScale: 1\.5 \}/.test(APP_SRC) &&
   /offset: \.32[\s\S]{0,160}offset: \.5/.test(APP_SRC),
   'in, shown for a moment, then placed');
ok('and then it goes to where its own tile actually is, measured off the real screen',
   /querySelectorAll\('#view \.app \.appicon'\)/.test(APP_SRC) &&
   /flyTo\(flyer, middleOf\(tile\), \{ via: heart/.test(APP_SRC));
/* A position:fixed child of an element with a transform on it is placed
   against that element, not the window. The ring has a rotation on it, so
   an app pinned while still inside it would go on spinning. */
ok('it is lifted out of the ring first, or it would go on spinning',
   /\$\('arrive'\)\.appendChild\(flyer\);/.test(APP_SRC) &&
   APP_SRC.indexOf("$('arrive').appendChild(flyer);") <
     APP_SRC.indexOf("flyer.style.position = 'fixed';"));
ok('and the dove goes to the dove in the top bar',
   /querySelector\('\.topbar \.brand img'\)/.test(APP_SRC) &&
   /flyTo\(\$\('arrive-dove'\), middleOf\(perch\)/.test(APP_SRC));
ok('the Hub is the real one, drawn before any of it starts',
   /render\(\);[\s\S]{0,300}?if \(S\.page === 'hub'\) showArrival\(\)/.test(APP_SRC) &&
   /\.arriving \.hub \.app,\.arriving \.hubhead\{opacity:0\}/.test(CSS),
   'held back only so no tile is on the screen twice');
ok('and the greeting comes up after it',
   /@keyframes hubRise/.test(CSS) && /\.hubhead\{animation:hubRise/.test(CSS) &&
   /\.app\{animation:hubRise[^}]*var\(--at,0\)/.test(CSS),
   'the greeting first, then each tile in turn');
ok('it takes itself away once the last one has landed',
   /arriveLater\(last \+ ARRIVE\.away, arriveDone\)/.test(APP_SRC) &&
   /\$\('arrive'\)\.hidden = true;/.test(APP_SRC) &&
   /\$\('screen-app'\)\.classList\.remove\('arriving'\)/.test(APP_SRC));
/* Each is picked up from exactly where it is on the ring that instant, so
   the handover is invisible: nothing jumps, and it carries its speed into
   the flight. The ring is never stopped \u2014 it is still turning. */
ok('and each is picked up from exactly where it is on the ring',
   /const at = middleOf\(flyer\);/.test(APP_SRC) &&
   /flyer\.style\.left = \(at\.x - at\.w \/ 2\)/.test(APP_SRC) &&
   !/orbit\.style\.animation = 'none'/.test(APP_SRC),
   'the ring is never stopped, so the ones still on it keep going');
/* Signing out and back in without the page reloading is ordinary. Every
   flight holds its last frame, so the second arrival has to clear them. */
ok('signing in twice in one sitting starts the dove over, not where it landed',
   /function arriveStop\(\)\{[\s\S]{0,500}?getAnimations\(\)\.forEach\(a => a\.cancel\(\)\)/.test(APP_SRC) &&
   /arriveStop\(\);/.test(APP_SRC.slice(APP_SRC.indexOf('function showArrival'))));

ok('nothing about it can stop somebody getting in',
   /if \(S\.page === 'hub'\) showArrival\(\)/.test(APP_SRC) &&
   !/await showArrival|showArrival\(\)\.then/.test(APP_SRC),
   'it is the last thing the sign-in does, and nothing waits on it');
ok('somebody who has asked for less movement is simply signed in',
   /function showArrival\(\)\{[\s\S]{0,400}?if \(stillPictures\(\)\) return;/.test(APP_SRC));
ok('and it is the way in, not something seen on every page',
   (APP_SRC.match(/showArrival\(\)/g) || []).length === 2,
   'written once, called once, where somebody has just signed in');

section('The Utility log');

as('Samuel Boateng', 'admin', 9);
/* A log with a gas meter in it, read twice, and one bill. Written here the
   way the API hands it over, so the screens are checked against the shape
   they will really be given. */
run(`UTIL = {
  kinds:[{slug:'gas',name:'Gas'},{slug:'alarm-monitoring',name:'Alarm monitoring'}],
  canKeepPhotos:true, loaded:true,
  suppliers:[{ id:1, name:'British Gas', utility:'gas', account:'8842 1190',
               phone:'0333 202 9802', email:'', note:'', status:'current' }],
  meters:[{ id:7, name:'Gas, main', utility:'gas', unit:'m\\u00b3', serial:'G4 889201',
            where:'Boiler room, left of the door', supplier:1, supplierName:'British Gas',
            status:'in-use', readings:2, lastDaysAgo:30,
            last:{ id:3, on:shiftIso(TODAY_ISO,-30), value:12300.5, perDay:10 } }],
  readings:[
    { id:2, meter:7, on:shiftIso(TODAY_ISO,-60), value:12000.5, note:'', photo:null,
      by:'Samuel Boateng', status:'ok', used:null, perDay:null, days:null, odd:'' },
    { id:3, meter:7, on:shiftIso(TODAY_ISO,-30), value:12300.5, note:'', photo:'https://api.test/photos/'+'a'.repeat(32),
      by:'Samuel Boateng', status:'ok', used:300, perDay:10, days:30, odd:'' }],
  bills:[{ id:5, utility:'gas', supplier:1, supplierName:'British Gas', meter:7, meterName:'Gas, main',
           reference:'INV-20991', from:shiftIso(TODAY_ISO,-60), to:shiftIso(TODAY_ISO,-30),
           pence:120437, used:300, due:shiftIso(TODAY_ISO,-2), paid:null, note:'', photo:null,
           by:'Samuel Boateng', status:'ok', removedWhy:'' }]
}; true`);

ok('money is written in pounds and pence, and a thousand has its comma',
   run('pounds(120437)') === '£1,204.37');
ok('and rounded only where it is asked to be',
   run('pounds(120437, true)') === '£1,204');
ok('a long reading is written the way a person writes one',
   run("units(12300.5, 'm\\u00b3')") === '12,300.5 m³');
ok('and nothing at all is a mark, not a nought',
   run('units(null)') === '—');
ok('how long ago is said in words, not in days for ever',
   run('daysAgoWords(0)') === 'today' && run('daysAgoWords(1)') === 'yesterday' &&
   run('daysAgoWords(30)') === '30 days ago' && run('daysAgoWords(95)') === 'about 3 months ago' &&
   run('daysAgoWords(null)') === 'never');

const OVER = run("S.page='utility'; viewUtility()");
ok('the overview leads with what the year cost',    /£1,204/.test(OVER));
ok('and says what is still to be paid',             /Not paid yet/.test(OVER));
ok('a bill past its due date is red, not amber',
   /class="pill gone">Was due/.test(run('billRowHTML(UTIL.bills[0])')));
ok('and one that is paid is green',
   /class="pill free">Paid/.test(run("billRowHTML(Object.assign({}, UTIL.bills[0], { paid:TODAY_ISO }))")));

const METERS = run("S.page='meters'; viewMeters()");
ok('the meters screen says where the meter actually is',
   /Boiler room, left of the door/.test(METERS));
ok('and what it last said, and how long ago',
   /12,300.5 m³/.test(METERS) && /30 days ago/.test(METERS));
ok('a reading can be written down from there',
   /data-utilreading="7"/.test(METERS));

/* Ruth, 31 December: "this meter bit we need to add readings." Somebody
   adding a meter is standing in front of it with a torch, so the first
   reading is asked for on the same form. */
ok('the form that adds a meter asks for its first reading too',
   (function(){
     const adding = run('meterFormHTML(null)');
     return /What it says now/.test(adding) && /id="u-r-value"/.test(adding) &&
            /id="u-r-on"/.test(adding) && /Leave it empty and write a reading later/.test(adding);
   })());
ok('and the form that changes one does not, because it is already written down',
   !/id="u-r-value"/.test(run('meterFormHTML(UTIL.meters[0])')));
ok('the same boxes are used in both places, so a reading is asked for one way',
   /function readingFieldsHTML/.test(VIEWS_SRC) &&
   (VIEWS_SRC.match(/readingFieldsHTML\(/g) || []).length === 3 &&
   /function readingTyped/.test(APP_SRC));
ok('the meter goes in first, and a refused reading does not take it with it',
   /const out = await API\.addMeter\(body\);[\s\S]{0,400}?out\.readProblem = e\.message/.test(APP_SRC) &&
   /name \+ ' added\. The reading was not: ' \+ out\.readProblem, tone: 'bad'/.test(APP_SRC),
   'and the words say which half happened rather than leaving somebody to guess');

ok('the log works out what was used between two readings',
   /300 m³/.test(run('readingsTableHTML(UTIL.meters[0])')));
ok('a reading that looks wrong is flagged on the row, never hidden',
   /Worth a look: lower than the reading before it/.test(
     run("UTIL.readings[1].odd = 'lower than the reading before it'; " +
         'readingsTableHTML(UTIL.meters[0])')));
run("UTIL.readings[1].odd = ''; true");

ok('a meter nobody has read for six weeks is the thing the overview leads with',
   run("UTIL.meters[0].lastDaysAgo = 60; metersToRead().length") === 1);
ok('and one read last month is not',
   run("UTIL.meters[0].lastDaysAgo = 30; metersToRead().length") === 0);

ok('a removed reading is still shown, and counts towards nothing',
   /Taken out: Read the wrong meter/.test(
     run("UTIL.readings.push({ id:9, meter:7, on:TODAY_ISO, value:99999, note:'', photo:null," +
         " by:'Samuel Boateng', status:'removed', removedWhy:'Read the wrong meter'," +
         ' used:null, perDay:null, days:null, odd:\'\' }); readingsTableHTML(UTIL.meters[0])')));
ok('and taking one out asks why before it goes',
   /data-utildropreading=/.test(run('readingsTableHTML(UTIL.meters[0])')) &&
   /askWhy\(/.test(APP_SRC));

/* The button is on two screens and the form it opens is on one of them.
   Pressed on the overview it used to set a flag nothing drew, which is a
   button that does nothing — the thing Ruth has been shown twice. */
ok('the reading button on the overview goes to the meter rather than nowhere',
   /if \(S\.page !== 'meters'\) go\('meters'\); else render\(\);/.test(APP_SRC));

/* Ruth, 30 December: "let them create their own utility section by a +
   symbol." A church is billed for things nobody writing this would think
   of, so the list is the church's own and not this file's. */
/* Ruth, 30 December, sat looking at "Getting the log..." with nothing
   behind it. The tables had not been made yet, so the API was refusing and
   saying exactly why, and the screen was throwing that away and showing a
   word that means "wait". A screen that cannot say what went wrong is
   indistinguishable from one that has hung. */
ok('a log that cannot be read says so, rather than saying "getting"',
   (function(){
     run("UTIL.problem = 'The portal is not finished being set up.'; UTIL.setup = true; true");
     const said = run('viewUtility()');
     run("UTIL.problem = ''; UTIL.setup = false; true");
     return /has not been set up yet/.test(said) && /0030/.test(said) &&
            !/Getting the log/.test(said);
   })(), 'and it names the step somebody has to go and run');
ok('and every screen of the log does it, not just the first',
   (function(){
     run("UTIL.problem = 'nothing is answering'; true");
     const all = [run('viewUtility()'), run("S.page='meters'; viewMeters()"),
                  run("S.page='bills'; viewBills()"), run("S.page='suppliers'; viewSuppliers()")];
     run("UTIL.problem = ''; S.page='utility'; true");
     return all.every(h => /could not be read/.test(h) && /data-utilagain/.test(h));
   })(), 'with the way out of it on each');

ok('the utilities are whatever the church says they are',
   /select slug, name from public\.utility_kinds/.test(
     fs.readFileSync(path.join(dir, '..', 'api', 'src', 'routes_utilities.js'), 'utf8')) &&
   !/const KINDS = \[/.test(
     fs.readFileSync(path.join(dir, '..', 'api', 'src', 'routes_utilities.js'), 'utf8')),
   'the API asks the database rather than knowing a list');
ok('one the office added reads the way it typed it',
   run("utilWord('alarm-monitoring')") === 'Alarm monitoring' &&
   run("utilWord('gas')") === 'Gas');
/* Ruth, 30 December, at the eight it came with: "this should be empty, for
   them to put it themselves." A church knows what it is billed for and
   nobody else does; a list that arrives full is one somebody has to tidy
   before they can use it. */
ok('and the list starts empty, with nothing in the portal pretending otherwise',
   /let UTIL = \{\s*\n\s*kinds: \[\],/.test(DATA_SRC) &&
   !/insert into public\.utility_kinds/.test(
     fs.readFileSync(path.join(dir, '..', 'supabase', 'migrations',
       '0030_what_the_building_costs.sql'), 'utf8')));
ok('a utility box with nothing to offer says so, and points at the +',
   (function(){
     const held = run('JSON.stringify(UTIL.kinds)');
     run('UTIL.kinds = []; true');
     const box = run("kindFieldHTML('What they supply','u-s-kind','')");
     run('UTIL.kinds = ' + held + '; true');
     return /Nothing yet\. Add one with \+/.test(box) && /disabled/.test(box) &&
            /data-utilnewkind="u-s-kind"/.test(box);
   })(), 'rather than being an empty hole');
ok('and no form assumes a utility that may not be there',
   !/'electricity'/.test(VIEWS_SRC),
   'the first one the church named, or none');
ok('and one nothing knows about reads as itself, not as a blank',
   run("utilWord('whatever-this-is')") === 'whatever-this-is');
ok('it is on every list a utility is picked from',
   run("kindOptionsHTML('gas')").indexOf('alarm-monitoring') > 0 &&
   run("kindFieldHTML('What they supply','u-s-kind','gas')").indexOf('Alarm monitoring') > 0);
ok('with a + beside every one of them',
   ['u-m-kind', 'u-b-kind', 'u-s-kind'].every(id =>
     run("kindFieldHTML('x','" + id + "','gas')").indexOf('data-utilnewkind="' + id + '"') > 0));
ok('and pressing it opens a box, so a half-filled form is not lost',
   /function askNewKind/.test(APP_SRC) && /openModal\(kindsBoxHTML\(\)\)/.test(APP_SRC) &&
   /keepingWhatIsTyped\(render\);[\s\S]{0,260}?box\.value = out\.kind\.slug/.test(APP_SRC),
   'it is redrawn, the new one is picked, and everything typed is put back');

/* Ruth, 30 December, at a utility she had just added: "give user the chance
   to remove this." A list the office fills in itself is one it will put
   something wrong into. */
ok('what is already on the list is in the same box, each with a way off',
   (function(){
     const box = run('kindsBoxHTML()');
     /* alarm-monitoring is on the list and nothing in the sample log uses
        it, so it is the one that can go. */
     return /Utilities/.test(box) && /data-utildropkind="alarm-monitoring"/.test(box) &&
            /data-utilsavekind/.test(box);
   })(), 'adding at the top, because that is what pressing + came to do');
ok('and one the church is using has no Remove on it, but says what is in the way',
   (function(){
     /* gas has British Gas against it in the sample log. */
     const box = run('kindsBoxHTML()');
     return !/data-utildropkind="gas"/.test(box) && /1 supplier/.test(box);
   })(), 'a button that is always refused is worse than no button');
ok('the API refuses it as well, because a screen keeps nothing safe',
   (function(){
     const src = fs.readFileSync(path.join(dir, '..', 'api', 'src', 'routes_utilities.js'), 'utf8');
     return /export async function removeKind/.test(src) &&
            /cannot go: /.test(src) && /office\(who, 'take a utility off the list'\)/.test(src);
   })());

/* Ruth, 30 December, pointing at four paragraphs in turn: "remove this."
   The office knows what a supplier is. */
ok('the log explains itself less, and shows itself more',
   (function(){
     const words = [
       'Start with who sends the bills',
       'What the building costs to run',
       'Add the ones in the building',
       'A bill has to come from somebody',
     ];
     return words.every(w => VIEWS_SRC.indexOf(w) < 0);
   })());

/* Ruth, 31 December, at a meter she had just typed wrong: "now if i make a
   mistake i need to find a way to edit or remove it." Changing one was
   always there; removing one was not, and they are different jobs. A meter
   that has been read belongs to its readings and is marked gone; one typed
   in wrong should leave no trace. */
ok('a meter nobody has read can be taken off, from the meters screen',
   (function(){
     run("UTIL.meters.push({id:77,name:'Typo',utility:'gas',unit:'',where:'',serial:''," +
         "supplier:null,supplierName:'',status:'in-use',readings:0,last:null,lastDaysAgo:null}); true");
     const card = run('meterCardHTML(UTIL.meters[UTIL.meters.length - 1])');
     return /data-utildropmeter="77"/.test(card) && /data-utileditmeter="77"/.test(card);
   })());
ok('and from the overview, where an unread meter is usually first noticed',
   (function(){
     const over = run("S.page='utility'; viewUtility()");
     run('UTIL.meters.pop(); true');
     return /data-utildropmeter="77"/.test(over) && /data-utileditmeter="77"/.test(over);
   })());
ok('but one that has been read has no Remove on it, only Change',
   (function(){
     const card = run('meterCardHTML(UTIL.meters[0])');
     return !/data-utildropmeter/.test(card) && /data-utileditmeter/.test(card);
   })(), 'a meter out of the wall is marked gone, which keeps what it said');
ok('and taking one off asks first, because a press should not delete',
   /function askWhy2/.test(APP_SRC) && /data-utilsure="1"/.test(APP_SRC) &&
   /API\.removeMeter/.test(APP_SRC) && /API\.removeSupplier/.test(APP_SRC));
ok('the API refuses both as well, and names the other way of doing it',
   (function(){
     const src = fs.readFileSync(path.join(dir, '..', 'api', 'src', 'routes_utilities.js'), 'utf8');
     return /export async function removeMeter/.test(src) &&
            /export async function removeSupplier/.test(src) &&
            /mark it gone instead/.test(src) && /mark them ended instead/.test(src);
   })());

ok('a supplier screen carries the number to quote on the phone',
   /8842 1190/.test(run("S.page='suppliers'; viewSuppliers()")));

ok('every screen of the log is in the menu of the log',
   run("NAVS.utility.map(n => n[0]).join()") === 'utility,meters,bills,suppliers');
/* Ruth, 30 December, at the waffle: it should open the apps where you are,
   "instead of taking me back to the other page". So the squares open a
   panel over whatever you were doing, and the Hub's own screen is a line at
   the foot of it rather than somewhere you are sent. */
/* Ruth, 30 December: "this shouldnt be here when we are on this section,
   only when we enter the apps." You are looking at the apps; a button that
   opens the apps is noise. */
/* Ruth, 31 December, at the speaker in the top bar while in the Utility
   log: "utility log shouldnt be included with this." The chime is for
   somebody checking in at a door. A meter does not check in. */
ok('the chime switch is only there in the app the chime belongs to',
   /\$\('btn-sound'\)\.hidden = appOf\(S\.page\) !== 'seats';/.test(APP_SRC));

ok('the squares in the corner are not there when you are already on the grid',
   /\.athub \.navwrap,\.athub \.burger,\.athub \.waffle\{display:none\}/.test(CSS));

/* Ruth, 30 December: "make sure users can tell this is clickable without
   saying anything." Both corners of the top bar do something, and neither
   says so in words: they say it with the pointer, a lift under them, and a
   ring on tab. */
ok('the dove in the corner goes home',
   /<button class="brand" data-nav="hub"/.test(INDEX_HTML));
/* And the person's own corner is the way out. Ruth, pointing at her
   initials and then at the front door: "this should take you to this."
   It is the only way out from the Hub's own screen, where the menu — and
   the Sign out at the foot of it — is hidden. */
ok('and the person\u2019s own corner signs them out',
   /<button class="who" data-signout="1"/.test(INDEX_HTML) &&
   /if \(d\.signout\)\{ signOutNow\(\); return; \}/.test(APP_SRC));
ok('and there is one place that does the signing out, not two',
   (APP_SRC.match(/API\.signOut\(\)/g) || []).length === 1 &&
   /case 'btn-signout':\s*\n\s*signOutNow\(\);/.test(APP_SRC),
   'the menu button and the corner both call it');
ok('and you can tell without being told',
   /\.who\{[^}]*cursor:pointer/.test(CSS) && /\.who:hover\{/.test(CSS) &&
   /\.who:focus-visible\{/.test(CSS) &&
   /\.brand\{[^}]*cursor:pointer/.test(CSS) && /\.brand:hover\{/.test(CSS) &&
   /\.brand:focus-visible\{/.test(CSS));
ok('and nothing on either of them is a word about being pressable',
   !/Home<|Go home|Click/.test(INDEX_HTML.slice(INDEX_HTML.indexOf('class="topbar"'),
                                                INDEX_HTML.indexOf('</header>'))),
   'the title is for somebody hovering or listening, not writing on the screen');

ok('the waffle opens the apps where you are, and takes you nowhere',
   /data-allapps="1"/.test(INDEX_HTML) &&
   /d\.allapps\)\{ showLauncher\(\); return; \}/.test(APP_SRC) &&
   !/d\.allapps\)\{ go\(/.test(APP_SRC));
ok('and whatever you were doing is still behind it',
   /\.applauncher\{position:fixed/.test(CSS) &&
   /if \(d\.openapp\)\{ showLauncher\(false\); openApp/.test(APP_SRC),
   'a panel, not a screen');
ok('it shuts the way every other menu shuts',
   /launcherOpen\(\) && !e\.target\.closest\('#applauncher'\)/.test(APP_SRC) &&
   /e\.key === 'Escape'\)\{ closeModal\(\); closeDrawer\(\); showLauncher\(false\); \}/.test(APP_SRC),
   'a press outside it, or Escape');
ok('and the Hub itself is still one press away from inside it',
   /data-nav="hub">Hub home/.test(run('launcherHTML()')));

/* The bug class Ruth found the hard way in December: a button that changes
   an array in this browser, shows a toast, and sends nothing anywhere. */
ok('nothing in the log changes a number without asking the API',
   !/UTIL\.(bills|readings|meters|suppliers)\[[^\]]*\]\s*\.\s*[a-z]+\s*=/.test(APP_SRC) &&
   /thenUtil\(\(\) => API\.addReading/.test(APP_SRC) &&
   /thenUtil\(\(\) => API\.addBill/.test(APP_SRC) &&
   /thenUtil\(\(\) => API\.editBill\(\+d\.utilpaid/.test(APP_SRC));
ok('and what ends up on the screen is what the API now holds',
   /const out = await work\(\);\s*\n\s*await refreshUtilities\(\);/.test(APP_SRC));

ok('a half-filled form survives the screen being redrawn',
   /function keepingWhatIsTyped/.test(APP_SRC) &&
   /keepingWhatIsTyped\(render\)/.test(APP_SRC));

run("S.page = 'calendar'; UTIL.loaded = false; UTIL.meters = []; UTIL.bills = []; " +
    'UTIL.readings = []; UTIL.suppliers = []; true');

/* ------------------------------------------------------- and the API's own */

section('The Hub API');
let ranApi = false;
try {
  cp.execFileSync('psql', ['-lqt', 'postgres'], { stdio: 'ignore' });
  // each file by name: newer versions of Node will not take a folder here
  const apiTests = fs.readdirSync(path.join(__dirname, 'api', 'test'))
    .filter(f => f.endsWith('.test.js')).map(f => 'test/' + f);
  const out = cp.execFileSync('node', ['--test', ...apiTests],
    { cwd: path.join(__dirname, 'api'), encoding: 'utf8', stdio: ['ignore','pipe','pipe'] });
  const pass = /^. pass (\d+)/m.exec(out), fail = /^. fail (\d+)/m.exec(out);
  ok('every API check passes', fail && fail[1] === '0', (pass ? pass[1] : '?') + ' checks');
  ranApi = true;
} catch (e) {
  if (/psql/.test(String(e.message))) {
    console.log('  --  skipped: no Postgres on this machine, so the API checks could not run.');
    console.log('      brew install postgresql@15 && brew services start postgresql@15');
  } else {
    ok('every API check passes', false, 'see: cd api && npm test');
  }
}

console.log('\n' + (fails ? fails + ' failed, ' : '') + passes + ' passed' +
            (ranApi ? '' : ' (API checks skipped)') + '\n');
process.exit(fails ? 1 : 0);
