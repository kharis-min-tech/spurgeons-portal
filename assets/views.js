
/* ===================== the Hub, and the apps on it =========================
   Spurgeons Hub is a platform, not a room booking system with extras bolted
   on. Ruth, 29 December 2026, with the Microsoft 365 app grid beside her: "i
   want you to create this like microsoft 365, the different apps... spurgeons
   version."

   So the front screen of the Hub is the apps, and each app brings its own
   menu with it. Which app you are in is worked out from the page you are on,
   not kept in a second place — one thing to be wrong rather than two, and
   Back on a phone keeps working without being told about any of it.         */
/* Two lists in one, and the difference matters.
 *
 * THE GRID carries only what is actually built. Ruth, 30 December, at the
 * three grey tiles: "remove these too." A door that does not open is not a
 * door, so Inventory, Contracts and Find a room are not on it.
 *
 * THE CIRCLE on the way in carries all of them. Ruth, the same evening:
 * "put like multiple apps around the circle and then highlight the booking
 * system and utility log." Two things going round a dove looks thin; the
 * whole platform going round it, with the two that are ready picked out of
 * it and placed, says what the Hub is for.
 *
 * `soon` is what tells them apart. mayOpenApp refuses it, so it never
 * reaches the grid, the launcher or anywhere it could be pressed. */
const APPS = [
  /* Called what it does on the grid. Ruth, 30 December: "this should rather
     be named booking system." Kharis Seats is still its name everywhere
     else; the tile is for somebody looking for the thing, not the brand. */
  { key:'seats', name:'Booking system', tone:'seats', opens:() => homePageOf('seats') },
  { key:'inventory', name:'Inventory', tone:'stock', soon:true },
  { key:'utility', name:'Utility log', tone:'util', office:true, opens:() => 'utility' },
  { key:'contracts', name:'Contracts', tone:'papers', soon:true },
  { key:'map', name:'Find a room', tone:'map', soon:true },
];

/* Who goes round the dove: everything that is coming, and everything this
   person may actually open. An office app somebody cannot open is not shown
   to them even as a promise. */
const appsInOrbit = () => APPS.filter(a => a.soon || mayOpenApp(a));

/* Which app a page belongs to. Anything not named here is Kharis Seats,
   which is where every page in the portal was until today. */
const APP_OF = {
  hub:'hub',
  utility:'utility', meters:'utility', bills:'utility', suppliers:'utility',
};
const appOf = page => APP_OF[page] || 'seats';
const appBy = key => APPS.find(a => a.key === key) || null;

/* Whether this person may open an app at all. The office-only ones are shut
   here so the tile does not appear, and shut again in the API so that hiding
   the tile is not what keeps them out. */
function mayOpenApp(app){
  if (!app || app.soon) return false;
  return app.office ? isAdmin() : true;
}

const NAVS = {
  person: [['pray','Come and pray','Prayer'],
           ['myday','My day','Mine'],['calendar','My calendar'],['mine','My bookings'],
           ['book','Request a room'],['scan','Check in'],
           ['rooms','Rooms','Rooms']],
  /* The onsite team. They are in the building, they need to know what is on
     in it, and they book nothing. Ruth, 26 December: a Viewer "can see the
     bookings calendar (the onsite team)". */
  viewer: [['calendar','Calendar','The building'],['rooms','Rooms']],
  admin:  [['prayer','Prayer','Prayer'],['pray','Come and pray'],
           ['calendar','Calendar','The building'],['register','Register'],['rooms','Rooms'],
           ['book','Book a room'],
           ['requests','Approvals','Decisions'],['codes','Door codes'],['scan','Check in'],
           ['foyer','Foyer screen','Setup'],
           ['config','Configurations','Admin'],['logs','Logs']],

  /* The Utility log. One app, four screens, and every one of them the
     office's. */
  utility: [['utility','Overview','Utility log'],
            ['meters','Meters and readings'],
            ['bills','Bills'],
            ['suppliers','Suppliers']]
};
const ICONS = {
  rooms:'M3 10.5 12 4l9 6.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  help:'M12 17h.01M12 14c0-2 2.5-2.2 2.5-4A2.5 2.5 0 0 0 9.6 9M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z',
  mine:'M8 3v3M16 3v3M4 9h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z',
  book:'M12 8v8M8 12h8M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z',
  scan:'M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M4 12h16',
  foyer:'M3 5h18v11H3zM9 20h6M12 16v4',
  today:'M4 13h4v7H4zM10 7h4v13h-4zM16 10h4v10h-4z',
  bookings:'M8 3v3M16 3v3M4 9h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z',
  requests:'m5 13 4 4L19 7',
  codes:'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 14h2v2h-2zM14 18h2v2h-2zM18 18h2v2h-2z',
  reports:'M4 19V5M4 19h16M8 16V9M12 16v-4M16 16v-7',
  register:'M9 11l2 2 4-4M8 3v3M16 3v3M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z',
  myday:'M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z',
  schedule:'M3 10h18M8 3v3M16 3v3M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM8 14h3M8 17h3M15 14h1M15 17h1',
  overview:'M4 13h6V4H4zM14 20h6v-9h-6zM14 8h6V4h-6zM4 20h6v-4H4z',
  ask:'M12 19v.01M12 16a3 3 0 0 0 1-5.8A3 3 0 0 0 9.3 8M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z',
  calendar:'M8 3v3M16 3v3M3 10h18M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM8 14h2M14 14h2M8 17h2M14 17h2',
  config:'M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM19.4 15a1.7 1.7 0 0 0 .34 1.84l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06A1.7 1.7 0 0 0 15 19.4a1.7 1.7 0 0 0-1 .6 1.7 1.7 0 0 0-.4 1.1V21a2 2 0 1 1-4 0v-.09A1.7 1.7 0 0 0 9 19.4a1.7 1.7 0 0 0-1.84.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-.6-1 1.7 1.7 0 0 0-1.1-.4H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.6 9a1.7 1.7 0 0 0-.34-1.84l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1-.6 1.7 1.7 0 0 0 .4-1.1V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 .4 1.1 1.7 1.7 0 0 0 1 .6 1.7 1.7 0 0 0 1.84-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 19.4 9c.26.6.78 1.02 1.4 1.1H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51.9z',
  logs:'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
 
  pray:'M12 3c2.2 2.6 3.3 4.3 3.3 5.8a3.3 3.3 0 0 1-6.6 0C8.7 7.3 9.8 5.6 12 3zM12 12v4M8 21h8M9.5 16h5a1 1 0 0 1 1 1v4h-7v-4a1 1 0 0 1 1-1z',

  prayer:'M4 6h10M4 12h10M4 18h7M16.5 17.5l1.6 1.6 3.4-3.4',

  lock:'M8 11V7.5a4 4 0 0 1 8 0V11M6 11h12a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1z',

  /* The Hub itself, and the Utility log. */
  hub:'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  utility:'M12 21a8 8 0 1 1 0-16 8 8 0 0 1 0 16zM12 13l3.5-3.5M12 13h.01',
  meters:'M12 21a8 8 0 1 1 0-16 8 8 0 0 1 0 16zM12 13l3.5-3.5M12 13h.01',
  bills:'M6 3h12a1 1 0 0 1 1 1v17l-3-2-2 2-2-2-2 2-2-2-3 2V4a1 1 0 0 1 1-1zM9 8h6M9 12h6M9 16h3',
  suppliers:'M3 8h11v9H3zM14 11h4l3 3v3h-7zM7.5 20a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM17.5 20a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z',
  stock:'M3 7.5 12 3l9 4.5v9L12 21l-9-4.5zM3 7.5 12 12l9-4.5M12 12v9',
  papers:'M8 3h7l4 4v11a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM14 3v5h5M5 7v13a1 1 0 0 0 1 1h10',
  map:'M9 4 3 6v14l6-2 6 2 6-2V4l-6 2zM9 4v14M15 6v14'
};
const icon = k => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" ' +
  'stroke-linecap="round" stroke-linejoin="round"><path d="' + (ICONS[k] || ICONS.rooms) + '"/></svg>';

const arrow = way => '<span class="arrow">' + drawMark(way) + '</span>';

/* ---- a day, drawn as a line: see laneBlocks in data.js ------------------- */
const laneAt = (m, span) => +((Math.min(Math.max(m, span[0]), span[1]) - span[0]) /
                              (span[1] - span[0]) * 100).toFixed(2);
function laneBox(from, to, span){
  const a = laneAt(from, span);
  return 'left:' + a + '%;width:' + +(laneAt(to, span) - a).toFixed(2) + '%';
}
function laneHoursHTML(span){
  let out = '';
  for (let h = Math.ceil(span[0] / 120) * 2; h * 60 <= span[1]; h += 2)
    out += '<span' + (h % 4 ? ' class="odd"' : '') + ' style="left:' + laneAt(h * 60, span) + '%">' +
           pad2(h % 24) + '</span>';
  return '<div class="lanehours" aria-hidden="true">' + out + '</div>';
}
/* `book` lets a gap be pressed. `pick` is the time being asked for, and `skip`
   the booking it already is. `names` is the office's own view: what each one
   is for. A member, and the board in the foyer, are told only that it is
   taken. */
function laneHTML(r, iso, span, o){
  o = o || {};
  const blocks = laneBlocks(r.id, iso).filter(b => b.id !== o.skip);
  const names = !!o.names && isAdmin();
  const may = o.book && canBook() && (isAdmin() || r.bookableBy !== 'admins');
  const key = r.id + '|' + iso;
  const praying = prayerBlocks(r.id, iso);
  const words = blocks.map(b => (b.b.status === 'pending' ? 'asked for ' : 'booked ') +
    hhmm(b.from) + ' to ' + hhmm(b.to))
    .concat(praying.map(p => 'prayer ' + hhmm(p.from) + ' to ' + hhmm(p.to))).join(', ');
  return '<div class="lane" data-lane="' + key + '" style="--hours:' + (span[1] - span[0]) / 60 + '">' +
    '<span class="vh">' + esc(r.name) + ': ' + (words || 'nothing booked') + '. </span>' +
    (iso === TODAY_ISO && S.now > span[0]
      ? '<i class="lanepast" style="width:' + laneAt(S.now, span) + '%"></i>' : '') +
    /* Every gap is also reachable by the button beside the room, so the
       keyboard is not walked through all of them to get down the page. */
    (may ? laneGaps(r.id, iso, span).map(g =>
      '<button type="button" class="lanegap" tabindex="-1" data-lanebook="' + key + '" data-from="' + g.from +
      '" data-to="' + g.to + '" style="' + laneBox(g.from, g.to, span) + '" aria-label="' +
      esc(r.name) + ', free ' + hhmm(g.from) + ' to ' + hhmm(g.to) + '"></button>').join('') : '') +
    praying.map(p => '<span class="laneb prayer" aria-hidden="true" style="' + laneBox(p.from, p.to, span) +
      '" title="Prayer, ' + hhmm(p.from) + ' to ' + hhmm(p.to) + '"><b>Prayer</b></span>').join('') +
    blocks.map(b => '<span class="laneb' + (b.b.status === 'pending' ? ' wait' : '') + '" aria-hidden="true" ' +
      'data-block="' + key + '|' + b.id + '" style="' + laneBox(b.from, b.to, span) + '" title="' +
      hhmm(b.from) + ' to ' + hhmm(b.to) + (names ? ', ' + esc(b.b.dept) : '') + '">' +
      (names ? '<b>' + esc(b.b.dept) + '</b>' : '') + '</span>').join('') +
    (o.pick ? '<span class="laneb pick' + (o.pick.bad ? ' bad' : '') + '" aria-hidden="true" data-block="pick" ' +
      'style="' + laneBox(o.pick.from, o.pick.to, span) + '"><b>' + esc(o.pick.say) + '</b></span>' : '') +
  '</div>';
}
/* The day somebody is asking for, with their time on it. */
function askLaneHTML(q, skip){
  const iso = bookingIso(q), r = roomById(q.room);
  if (!r || !iso || !knowTheDiaryOn(iso)) return '';
  const pick = { from:q.from, to:Math.min(endOf(q), DAY_END), say:'This one',
                 bad: laneBlocks(r.id, iso).some(b => b.id !== skip && b.b.status !== 'pending' &&
                                                     b.from < q.to && b.to > q.from) };
  const span = laneSpan(iso, [pick]);
  return '<div class="lanewrap">' + laneHoursHTML(span) +
    laneHTML(r, iso, span, { pick, skip, names:true }) + '</div>';
}
/* The same on the booking form: the block slides as the time is changed, and
   a gap can be pressed instead of typing one. */
function bookLaneHTML(f){
  const r = f.typedRoom != null ? resolveRoom(f.typedRoom) : roomById(f.room);
  const iso = bookDay(f), from = toMin(f.from), end = toMin(f.to);
  if (!r || from == null || end == null || !knowTheDiaryOn(iso)) return '';
  const to = end > from ? end : DAY_END;
  const done = S.bookResult && S.bookResult.ok;
  const pick = done || hourHasGone(f) ? null
    : { from, to, say:'Yours', bad: !!holdsRoom(r.id, iso, from, to) };
  const span = laneSpan(iso, pick ? [pick] : []);
  return laneHoursHTML(span) + laneHTML(r, iso, span, { book:true, pick, names:true });
}

/* The moment at the door. */
function youAreInHTML(b, room, said){
  return '<span class="intick">' + drawMark('tick') + '</span>' +
    '<h2>You are in</h2>' +
    '<p class="inroom">' + esc(room.name) + ' until ' + hhmm(b.to) + '</p>' +
    '<p class="muted">' + esc(said) + '</p>' +
    '<div class="row"><button class="btn" data-closemodal="1">Done</button></div>';
}

/* The box that goes with an answer. It says when it is needed, because a
   button that refuses is no way to find out. */
function answerNoteHTML(attr, id, value, waitlist){
  return '<label class="field">A note back to them<span class="dim">Needed if you decline' +
    (waitlist ? ' or put them on the waiting list' : '') + '. They are sent it.</span>' +
    '<input class="reqnote" ' + attr + '="' + id + '" maxlength="200" autocomplete="off" value="' +
    esc(value || '') + '"></label>';
}

/* Where an app opens. Ruth, 29 December: everybody lands on the grid of
   apps and picks one, the way Microsoft 365 does it. */
function homePage(){
  return 'hub';
}
function homePageOf(app){
  if (app === 'utility') return 'utility';
  if (isAdmin()) return 'calendar';
  // A viewer has no day of their own, because they book nothing.
  return isViewer() ? 'calendar' : 'myday';
}

const PAGES_NEEDING_A_ROOM = ['book', 'ask', 'scan', 'codes', 'foyer'];
const LOCK_WHY = {
  book: 'There are no rooms to book.',
  ask:  'There are no rooms to ask for.',
  scan: 'There are no rooms to check into.',
  codes:'There are no rooms to show a door code for.',
  foyer:'There are no rooms to put on the board.'
};
/* The menu is the menu of whichever app the page belongs to. The Hub's own
   front screen has none at all: it is the grid, full width, and the way out
   of every app is the same button in the corner. */
function navFor(){
  const app = appOf(S.page);
  if (app === 'hub') return [];
  if (app === 'utility') return NAVS.utility;
  return NAVS[isAdmin() ? 'admin' : isViewer() ? 'viewer' : 'person'];
}

function lockedPage(k){
  return PAGES_NEEDING_A_ROOM.indexOf(k) >= 0 && !ROOMS.length;
}

/* Why it is shut, in a sentence, and what opens it again. Never a dead end.
   The line declaring this function was taken out by a comment clean-up, which
   left its body loose and views.js unable to parse at all — so every screen
   in the portal would have come up blank. Put back 22 December. */
function lockedWhy(k){
  if (!lockedPage(k)) return '';
  return (LOCK_WHY[k] || 'There are no rooms in the portal.') + ' ' +
    (isAdmin() ? 'Add one on the Rooms screen and this opens again.'
               : 'An admin puts the rooms back, and this opens again.');
}

function noRoomsHTML(title, key){
  return '<div class="stack"><div class="band"><h1>' + esc(title) + '</h1></div>' +
    '<div class="card plain stack"><h2>There are no rooms</h2>' +
    '<p class="muted">Every room has been taken out of the portal. ' +
    esc(lockedWhy(key) || 'An admin puts them back.') + '</p></div></div>';
}


const CODE_SECONDS = 60;


let DOOR = { codes: {}, secondsLeft: 60, at: 0 };
const codeFor = roomId => DOOR.codes[roomId] || '\u00b7\u00b7\u00b7\u00b7\u00b7\u00b7';
function codeSecondsLeft(){
  const gone = Math.floor((Date.now() - DOOR.at) / 1000);
  return Math.max(0, DOOR.secondsLeft - gone);
}


const scanHash = (roomId, code) => '#scan-' + roomId + '-' + (code || codeFor(roomId));
const payloadFor = roomId => portalBase() + scanHash(roomId);


const cardPayloadFor = (roomId, token) => portalBase() + scanHash(roomId, token);


function parseScanPayload(text){
  const t = String(text || '').trim();
  let m = /#scan-([a-z0-9-]+)-(card[0-9a-f]{32}|[A-Z0-9]{6})$/.exec(t);
  if (m) return { room:m[1], code:m[2], card:m[2].indexOf('card') === 0 };
  m = /^KHARIS-SEATS:([a-z0-9-]+):([A-Z0-9]{6})$/.exec(t);
  if (m) return { room:m[1], code:m[2], card:false };
  return null;
}

/* ---------- shared fragments ---------- */
function dayViewHTML(roomId){
  // the whole day of a room is an admin's view of the building, nobody else's
  if (!isAdmin()) return '<div class="card plain stack"><h2>Not for you, this one</h2>' +
    '<p class="muted">The whole day of a room is an admin\u2019s view. You can see which rooms are free ' +
    'and until when on the Rooms page.</p>' +
    '<button class="btn" data-nav="rooms">Back to the rooms</button></div>';
  const r = roomById(roomId);
  const day = live().filter(b => b.room === roomId).sort((a,b) => a.from - b.from);
  const slots = []; let cursor = LANE_OPENS; const END = LANE_CLOSES;
  day.forEach(b => {
    if (b.from > cursor) slots.push({ from:cursor, to:b.from, free:true });
    slots.push({ from:b.from, to:b.to, free:false, b });
    cursor = Math.max(cursor, b.to);
  });
  if (cursor < END) slots.push({ from:cursor, to:END, free:true });

  return '<div class="stack">' +
    '<div class="dashhead"><div class="band"><h1>' + esc(r.name) + '</h1>' +
      '<p class="sub">' + esc(S.dayLabel) + ' · ' + r.seats + ' seats</p></div>' +
      '<button class="btn ghost" data-close="1">Back</button></div>' +
    roomRulesHTML(r) +
    '<div class="day">' + slots.map(s =>
      '<div class="slot"><span class="t">' + hhmm(s.from) + '–' + hhmm(s.to) + '</span>' +
      (s.free ? '<span class="b free">Free</span>'
              : '<span class="b ' + (canSeeScan(s.b) && s.b.status === 'in-use' && !hasFinished(s.b)
                                        ? 'inuse' : 'held') + '">' +
                esc(s.b.dept) +
                (canSeeScan(s.b)
                  ? (s.b.status === 'in-use'
                      ? (hasFinished(s.b) ? ' · finished' : ' · in use')
                      : hasFinished(s.b) ? ' · nobody scanned' : ' · booked, not scanned')
                  : '') +
                (isAdmin() ? ' · ' + esc(s.b.by) : '') + '</span>') + '</div>').join('') + '</div>' +
    '<p class="dim">Booked slots show the department, the start and the end. ' +
    (isAdmin() ? 'Admins also see who made the booking, and whether anybody scanned.'
               : 'They never show who made the booking, what the meeting is about, or whether anybody scanned it, unless it is yours.') +
    '</p></div>';
}

                        
function roomShotHTML(r, cls){
  const shots = roomPhotos(r);
  if (!shots.length)
    return '<img class="thumb ' + (cls || '') + '" src="' + roomThumb(r) + '" alt="">';
  return '<button class="thumb shot ' + (cls || '') + '" data-photos="' + r.id + '" ' +
    'aria-label="Photographs of ' + esc(r.name) + '">' +
    shots.map((src, i) =>
      '<img src="' + src + '" alt=""' + (i ? '' : ' class="on"') + '>').join('') +
    (shots.length > 1 ? '<i class="shotn">' + shots.length + '</i>' : '') +
  '</button>';
}


function roomRulesHTML(r){
  if (!r) return '';
  const office = r.bookableBy === 'admins';
  if (!r.usedFor && !office) return '';
  return '<div class="roomrules">' +
    (r.usedFor
      ? '<p><b>What it is used for</b><br>' + esc(r.usedFor) + '</p>' : '') +
    (office
      ? '<p class="onlyoffice"><b>The church office books this one.</b> ' +
        'Ring or email the office and they will put it in for you.</p>' : '') +
  '</div>';
}

/* The pictures, full size, with the room's own facts under them. */
function roomPhotosHTML(r){
  const shots = roomPhotos(r);
  const at = Math.min(S.photoAt || 0, Math.max(shots.length - 1, 0));
  return '<h2>' + esc(r.name) + '</h2>' +
    '<p class="muted">Up to ' + r.seats + ' people</p>' +
    roomRulesHTML(r) +
    (shots.length
      ? '<div class="shotbig"><img src="' + shots[at] + '" alt="' + esc(r.name) + '">' +
        (shots.length > 1
          ? '<button class="shotarrow left" data-photostep="-1" aria-label="Previous">' + arrow('left') + '</button>' +
            '<button class="shotarrow right" data-photostep="1" aria-label="Next">' + arrow('right') + '</button>' +
            '<span class="shotcount">' + (at + 1) + ' of ' + shots.length + '</span>'
          : '') + '</div>' +
        (shots.length > 1
          ? '<div class="shotrow">' + shots.map((src, i) =>
              '<button class="shotpick' + (i === at ? ' on' : '') + '" data-photoat="' + i + '">' +
              '<img src="' + src + '" alt=""></button>').join('') + '</div>'
          : '')
      : '<p class="muted">No photographs yet.</p>') +
    (isAdmin()
      ? '<div class="row"><label class="btn ghost sm" style="cursor:pointer">Add photographs' +
        '<input type="file" accept="image/*" multiple hidden data-addphotos="' + r.id + '"></label>' +
        (shots.length
          ? '<button class="btn danger sm" data-dropphoto="' + r.id + ':' + at + '">Remove this one</button>'
          : '') +
        '<span class="dim">Up to ' + MAX_ROOM_PHOTOS + '. Everybody who opens the Hub sees them.</span></div>'
      : '') +
    '<div class="row"><button class="btn ghost" data-closemodal="1">Close</button></div>';
}


/* The lists behind the two typable boxes. Typing is not limited to them. */
/* Which room, as a list that opens. It was a box to type in with its choices
   hidden behind it, and nothing said there were any; there are only ever the
   rooms there are. */
function roomSelectHTML(id, f){
  const at = roomById(f.room) || (f.typedRoom != null && resolveRoom(f.typedRoom)) || null;
  return '<select id="' + id + '">' + (at ? '' : '<option value="">Pick a room</option>') +
    ROOMS.map(r => '<option value="' + esc(r.name) + '"' + (at && r.id === at.id ? ' selected' : '') + '>' +
      esc(r.name) + ', up to ' + r.seats + ' people</option>').join('') + '</select>';
}
function datalistsHTML(){
  return '<datalist id="roomlist">' + ROOMS.map(r =>
      '<option value="' + esc(r.name) + '" label="' + r.seats + ' seats"></option>').join('') +
    /* A way out of the list.
     *
     * The box has always taken anything typed into it, and the API makes a
     * new department out of whatever it is given. Nobody could tell. Scroll
     * to the bottom of thirty choices and the list looks like the whole of
     * it. Ruth, 16 December: "we need an other section so users can type."
     *
     * Picking it empties the box and puts the caret in it, so the thing
     * that happens next is typing. */
    '</datalist><datalist id="deptlist">' + knownPurposes().map(d =>
      '<option value="' + esc(d) + '"></option>').join('') +
      '<option value="' + OTHER_PURPOSE + '" label="something not on this list"></option>' +
    '</datalist><datalist id="peoplelist">' + suggestedHolders(S.user.name).map(n =>
      '<option value="' + esc(n) + '"></option>').join('') + '</datalist>';
}

/* ---------- member ---------- */
/* ---------- Rooms — one page, free first ---------- */
function viewRooms(){
  if (S.openRoom) return dayViewHTML(S.openRoom);
  const states = ROOMS.map(r => ({ r, vs: visibleState(r.id) }));
  const free = states.filter(x => isEmptyNow(x.vs));
  const onlyFree = S.roomsFilter === 'free';
  const list = (onlyFree ? free : states).slice().sort((a,b) => {
    const fa = isEmptyNow(a.vs), fb = isEmptyNow(b.vs);
    return fa === fb ? b.r.seats - a.r.seats : (fa ? -1 : 1);
  });

  const span = laneSpan(TODAY_ISO), pics = ROOMS.some(hasPhotos);

  return '<div class="stack">' +
    '<div class="band"><h1>Rooms</h1><p class="sub">' + esc(S.dayLabel) + ', ' + hhmm(S.now) + '. ' + free.length + ' of ' + ROOMS.length + ' free right now.</p></div>' +
    '<div class="seg" role="group">' +
      '<button data-roomfilter="all"' + (onlyFree ? '' : ' aria-pressed="true"') + '>All rooms</button>' +
      '<button data-roomfilter="free"' + (onlyFree ? ' aria-pressed="true"' : '') + '>Free now</button>' +
    '</div>' +
    (list.length ? '<div class="availlist' + (pics ? ' pics' : '') + '">' +
      '<div class="availrow head"><span class="an dim">' +
        (canBook() ? 'Press a gap to ask for it' : '') + '</span>' + laneHoursHTML(span) + '</div>' +
      list.map(({ r, vs }) => {
      const isFree = isEmptyNow(vs);
      const when = vs.kind === 'free'
        ? freeWords(r.id, vs.until)
        /* An ask is not a booking and must not be read as one, but it is not
           free either — asking for it again is refused. */
        : vs.kind === 'asked'
          ? 'Asked for until ' + hhmm(vs.until)
          : 'Booked until ' + hhmm(vs.until);
      return '<div class="availrow">' +
        (pics ? roomShotHTML(r) : '') +
        '<span class="an"><b>' + esc(r.name) + '</b>' +
        '<span class="cap">Up to ' + r.seats + ' people' +
          // the office's own, so nobody asks for it and waits to be told no
          (r.bookableBy === 'admins' ? ' \u00b7 the office books this one' : '') +
        '</span></span>' +
        /* The same three the key under the calendar gives: purple booked,
           amber waiting on the office, red in use. Free has no colour of the
           three because it is not a booking. */
        '<span class="when ' + (isFree ? 'isfree'
                              : vs.praying ? 'isprayer'
                              : vs.kind === 'asked' ? 'isasked'
                              : vs.kind === 'inuse' ? 'isinuse' : 'isbooked') + '">' + when +
          (vs.kind === 'asked' ? '<br><span class="dim">waiting for the office</span>' : '') +
        '</span>' +
        laneHTML(r, TODAY_ISO, span, { book:true }) +
        /* No button on a room it would only be refused for, or for somebody
           who books nothing. */
        (canBook() && (isAdmin() || r.bookableBy !== 'admins')
          ? '<button class="btn sm' + (isFree ? '' : ' ghost') + '" data-askroom="' + r.id + '">' +
            (isFree ? (needsApproval() ? 'Request' : 'Book') : 'Another time') + '</button>'
          : '<span class="nobtn"></span>') +
      '</div>';
    }).join('') + '</div>'
      : '<div class="card plain"><p class="muted">' +
          (ROOMS.length ? 'Every room is taken at the moment.'
                        : 'There are no rooms yet. An admin adds them.') + '</p></div>') + '</div>';
}



/* ---------- group leader ---------- */
function viewMine(){
  const held = mine().filter(b => b.status !== 'released');
  const nowB = held.find(b => b.from <= S.now && b.to > S.now);
  const awaiting = held.filter(b => b.status === 'booked' && b.from <= S.now && b.to > S.now);
  /* Coming up means coming up: today's still to start, then the days ahead.
     A booking from Monday is not coming up, whatever its mark says.        */
  const later = held.filter(b => b.from > S.now).map(b => ({ ...b, when:'Today' }))
    .concat(LATER.filter(b => b.by === S.user.name && bookingIso(b) >= TODAY_ISO))
    .sort((a, b) => (bookingIso(a) === bookingIso(b)
      ? a.from - b.from
      : (bookingIso(a) < bookingIso(b) ? -1 : 1)));

  let html = '<div class="stack"><div class="band"><h1>My bookings</h1>' +
    '<p class="sub">Yours only, soonest first. If nobody scans within ' + S.graceMin +
    ' minutes of the start, the room goes back to free.</p></div>';

  awaiting.forEach(b => {
    html += '<div class="card stack">' +
      '<div class="row"><span class="pill held">waiting for your scan</span><span class="spacer"></span>' +
      '<span class="tnum" style="color:var(--held-ink)" data-countdown="' + b.id + '">' + graceLeftText(b) + '</span></div>' +
      '<h2>' + esc(roomName(b.room)) + ' · ' + esc(b.dept) + '</h2>' +
      '<p class="muted tnum">' + hhmm(b.from) + ' – ' + hhmm(b.to) + '</p>' +
      '<p class="muted">Scan the code by the door to confirm you are in. If nobody scans within the ' +
      S.graceMin + '-minute grace period, the room goes back to free for somebody else.</p>' +
      '<div class="row"><button class="btn" data-nav="scan">Scan at the room</button>' +
      '<button class="btn ghost" data-invite="' + b.id + '">Invite somebody</button>' +
      '<button class="btn ghost" data-edit="' + b.id + '">Change</button>' +
      '<button class="btn danger" data-cancel="' + b.id + '">Cancel</button></div></div>' +
      (S.openInvite === b.id ? inviteBlockHTML(b) : '');
  });

  if (nowB && nowB.status === 'in-use'){
    html += '<div class="card stack">' +
      '<div class="row"><span class="pill inuse">in use</span><span class="spacer"></span>' +
      '<span class="dim">everybody can see this</span></div>' +
      '<h2>' + esc(roomName(nowB.room)) + ' is in use</h2>' +
      '<p class="muted tnum">yours until ' + hhmm(nowB.to) + ' · ' + esc(nowB.dept) + '</p>' +
      (nowB.holder ? '<p class="dim">Holder of the meeting: ' + esc(nowB.holder) + '</p>' : '') +
      '<div class="row"><button class="btn ghost" data-handback="' + nowB.id + '">Finished early? Hand it back</button></div></div>';
  }

  html += '<div class="card stack"><h2>Coming up</h2>' +
    (later.length ? '<div class="scroller"><table class="cardtable"><tbody>' + later.map(b =>
      '<tr><td class="tnum c-first" style="white-space:nowrap">' + esc(b.when) + '<br>' + hhmm(b.from) + ' – ' + hhmm(b.to) + '</td>' +
      '<td><b>' + esc(roomName(b.room)) + '</b><br><span class="dim">' + esc(b.dept) +
        (b.holder ? ' · held by ' + esc(b.holder) : '') + '</span></td>' +
      '<td class="c-side">' + markPill(markFor(b)) +
        (b.repeat ? ' <span class="pill info">weekly</span>' : '') + '</td>' +
      '<td class="c-acts" style="text-align:right;white-space:nowrap">' +
        (unlockedFor(b)
          ? '<button class="btn ghost sm" data-invite="' + b.id + '">Invite</button> '
          : checkInState(b) === 'early'
            ? '<span class="chip locked">invite opens ' + hhmm(checkInOpensAt(b)) + '</span> '
            : checkInState(b) === 'over'
              ? '<span class="chip locked">closed</span> ' : '') +
        '<button class="btn ghost sm" data-edit="' + b.id + '">Change</button> ' +
        (b.repeat ? '<button class="btn ghost sm" data-skip="' + b.id + '">Skip this week</button> ' : '') +
        '<button class="btn danger sm" data-cancel="' + b.id + '">Cancel</button></td></tr>' +
        (S.openInvite === b.id
          ? '<tr class="c-extra"><td colspan="4" style="padding:0 0 10px">' + inviteBlockHTML(b) + '</td></tr>' : '')).join('') +
      '</tbody></table></div>' : '<p class="muted">Nothing else booked.</p>') + '</div>';

  const asked = myRequests().filter(q => q.status === 'processing' || q.status === 'waiting');
  if (asked.length) html += requestListHTML(asked, 'With the office, not booked yet');

  html += '</div>';
  return html;
}

/* Under the times, because it is about all of them at once: that room, that
   day, that hour. Quiet once the booking is made, or it would tell somebody
   the room they have just booked is taken. */
function roomAnswerHTML(f){
  const a = S.bookResult && S.bookResult.ok ? null : roomAnswer(f);
  if (!a) return '';
  return '<span class="pspace ' + a.tone + '">' + esc(a.words) + '</span>' +
    (a.rooms.length || a.next
      ? '<div class="row">' +
        (a.rooms.length ? '<span class="dim">' + (f.repeat ? 'Free every week' : 'Free then') + '</span>' +
          a.rooms.map(r => '<button type="button" class="btn ghost sm" data-bookroom="' + esc(r.id) + '">' +
            esc(r.name) + '</button>').join('') : '') +
        (a.next ? '<span class="dim">' + (a.rooms.length ? 'or later' : 'Free later') + '</span>' +
          '<button type="button" class="btn ghost sm" data-booktime="' + a.next.from + '-' + a.next.to + '">' +
            esc(a.next.room) + ', ' + a.next.from + ' to ' + a.next.to + '</button>' : '') +
        '</div>' : '');
}

function viewBook(){
  if (!ROOMS.length) return noRoomsHTML((needsApproval() ? 'Request a room' : 'Book a room'), 'book');
  const f = S.form;
  const allowed = ROOMS.filter(r => mayBook(r, f.dept));
  const depts = S.user.depts && S.user.depts.length ? S.user.depts : ['Youth','Kids','Choir','Prayer','Alpha','Setup'];
  let result = '';
  if (S.bookResult === 'badtime'){
    /* The end being before the start is usually a typo and occasionally a
       watchnight service. The portal asks rather than deciding. */
    result = '<div class="note bad"><strong>That finishes before it starts.</strong> ' +
      'Change the time, or say it runs past midnight.' +
      '<label class="tickrow">' +
        '<input type="checkbox" id="f-overnight"' + (f.overnight ? ' checked' : '') + '>' +
        '<span>It runs past midnight and finishes at ' + esc(f.to) + ' the next morning</span>' +
      '</label></div>';
  } else if (S.bookResult && S.bookResult.weeks){
    result = '<div class="card stack"><p>' + esc(S.bookResult.weeks) + '</p>' +
      '<div class="row"><button class="btn ghost" data-nav="calendar">Open the calendar</button></div></div>';
  } else if (S.bookResult && S.bookResult.ok){
    const b = S.bookResult.b;
    const sent = !!S.bookResult.sent;          // sent to the office, not booked
    result = '<div class="card stack">' +
      '<span class="pill ' + (sent ? 'held' : 'free') + '">' + (sent ? 'waiting for the office' : 'booked') + '</span>' +
      '<h2>' + esc(roomName(b.room)) + (sent ? ' is with the office' : ' is yours') + '</h2>' +
      '<p class="muted tnum">' + esc(S.bookResult.day) + ', ' + hhmm(b.from) + ' – ' + hhmm(b.to) + '</p>' +
      '<p class="muted">for ' + esc(b.dept) + (b.holder ? ' · held by ' + esc(b.holder) : '') +
      (b.repeat ? ' · repeats weekly' : '') + '</p>' +
      (sent
        ? '<p class="dim">Nothing is booked yet. Every booking needs the office to say yes. Yours shows as ' +
          '<em>Waiting for the office</em> until somebody answers, and you get an email either way.</p>' +
          '<div class="row"><button class="btn ghost" data-nav="mine">See it in my bookings</button>' +
          '<button class="btn ghost" data-nav="calendar">Open the calendar</button></div>'
        : '<p class="dim">You are the office, so it is booked as you made it and your name is on the decision. ' +
          'Everyone can see it now.</p>' +
          '<div class="row"><button class="btn ghost" data-nav="mine">View in my bookings</button>' +
          '<button class="btn ghost" data-invite="' + b.id + '">Invite somebody</button>' +
          '<button class="btn danger" data-cancel="' + b.id + '">Cancel</button></div>') +
      '</div>' + (S.openInvite === b.id ? inviteBlockHTML(b) : '');
  }

  return '<div class="stack">' +
    '<div class="band"><h1>' + (needsApproval() ? 'Request a room' : 'Book a room') + '</h1><p class="muted">' +
    (needsApproval()
      ? 'This goes to the church office. Nobody books a room here. You ask for one, and ' +
        'nothing is held until they say yes. That is the same for everybody, a pastor included.'
      : 'You are the office, so yours is booked as you make it.') + '</p></div>' +

    /* Which kind of booking, at the top of the one screen. Ruth, 15
       December: "put a section at top of book a room for scheduled booking,
       but it all needs to be in one section, dosent need to be one page."
       The same form underneath either way; the weekly part opens in place. */
    '<div class="seg" role="group" aria-label="What kind of booking">' +
      '<button type="button" data-bookmode="once"' +
        (f.repeat ? '' : ' aria-pressed="true"') + '>Just once</button>' +
      '<button type="button" data-bookmode="weekly"' +
        (f.repeat ? ' aria-pressed="true"' : '') + '>Scheduled booking</button>' +
    '</div>' + result +
    '<div class="card stack"><div class="grid-form bookgrid">' +
      '<label class="field">Room' + roomSelectHTML('f-room', f) + '</label>' +
      /* A calendar, not a box to type a date into. Ruth, 15 December: "put a
         small calendar on day section with the right UI." The input stays,
         hidden, holding the chosen day, because readForm and dayFromForm
         both read it and both already understand an ISO date. */
      '<div class="field dayfield' + (S.bookPick ? ' wide' : '') + '">' +
        '<span class="flabel">Day</span>' +
        '<button type="button" class="daybtn" data-bookpick="1" aria-expanded="' +
          (S.bookPick ? 'true' : 'false') + '">' +
          '<b>' + esc(longDate(bookDay(f))) + '</b>' +
          '<span>' + (bookDay(f) === TODAY_ISO ? 'today' : 'change') + '</span></button>' +
        '<input id="f-day" type="hidden" value="' + esc(bookDay(f)) + '">' +
        (S.bookPick ? '<div class="pickwrap">' + bookDatePickerHTML(bookDay(f)) + '</div>' : '') +
      '</div>' +
      '<label class="field">From' + timeOptionsHTML('f-from', f.from) + '</label>' +
      '<label class="field">Until' + timeOptionsHTML('f-to', f.to) +
        lengthNote(f.from, f.to) + '</label>' +
      /* The hour, not the day. Said here, under the times, because the
         times are the thing to change. */
      (hourHasGone(f) ? '<p class="note bad" style="grid-column:1/-1">' +
        'That hour has already gone today. Pick a later time, or another day.</p>' : '') +
      '<div class="avail" id="f-avail" tabindex="-1" aria-live="polite">' + roomAnswerHTML(f) + '</div>' +
      '<div class="lanewrap" id="f-lane">' + bookLaneHTML(f) + '</div>' +
      '<label class="field">What it is for<input id="f-dept" list="deptlist" autocomplete="off" ' +
        (S.bookMiss ? 'aria-invalid="true" aria-describedby="f-dept-miss" ' : '') +
        'placeholder="Youth, Alpha, a wedding rehearsal\u2026" maxlength="40" value="' + esc(f.dept) + '">' +
        (S.bookMiss ? '<span class="fieldmiss" id="f-dept-miss">Say what the room is for. ' +
          'It is what everybody else sees against it.</span>' : '') + '</label>' +
      '<label class="field">Holder of the meeting<input id="f-holder" list="peoplelist" autocomplete="off" ' +
        'placeholder="Write a name" maxlength="40" value="' + esc(f.holder || '') + '"></label>' +
      '<p class="dim">Start typing in either box, or click it for the list.</p>' +
    '</div>' +
    /* The weekly part, opened by the pair of buttons at the top rather than
       by a tick saying the same thing twice. The weekday is not asked for,
       because the day already chosen above decides it. */
    (f.repeat
      ? '<div class="grid-form">' +
          '<label class="field">How many weeks' +
            '<select id="f-weeks">' +
              Array.from({ length: maxPlanWeeks() }, (_, i) => i + 1).map(n =>
                '<option value="' + n + '"' + (n === (f.weeks || 4) ? ' selected' : '') + '>' +
                n + (n === 1 ? ' week' : ' weeks') + '</option>').join('') +
            '</select></label>' +
         
          '<div class="field"><span class="flabel">Which day each week</span>' +
            '<div class="weekdays" role="group" aria-label="Which day each week">' +
              WEEKDAYS.map((name, i) =>
                '<button type="button" data-weekday="' + i + '"' +
                  (i === weekdayOf(bookDay(f)) ? ' aria-pressed="true"' : '') +
                  ' title="Every ' + esc(name) + '">' + esc(name.slice(0, 3)) +
                '</button>').join('') +
            '</div>' +
            '<span class="dim">Every ' +
              esc(WEEKDAYS[weekdayOf(bookDay(f))]) +
              ', from ' + esc(longDate(bookDay(f))) + '</span></div>' +
        '</div>' +
        '<p class="dim">Four weeks at a time. Book the next four when these ' +
        'are done.</p>'
      : '') +
    datalistsHTML() +
    '<button class="btn" id="btn-check">' +
      (f.repeat
        ? (needsApproval() ? 'Check every week and send the request' : 'Check every week and book')
        : (needsApproval() ? 'Check and send the request' : 'Check and book')) + '</button>' +
    '</div>' +
    /* The other half of a weekly booking: the ones already made. It used to
       be a screen of its own. Ruth, 15 December: "i dont need two
       seperate" — and then, seeing them under a one-off booking: "if its
       just once it shouldnt be here, only on this section." So they belong
       to Scheduled booking and show only while that is the one chosen. */
    (f.repeat && SERIES.filter(sr => isAdmin() || sr.by === S.user.name).length
      ? plansHTML() : '') +
    '</div>';
}

function viewScan(){
  if (!ROOMS.length) return noRoomsHTML('Check in', 'scan');
  const notice = checkInNotice();
  const target = notice && notice.kind === 'open' ? notice.b : null;
  const lost = notice && notice.kind === 'lost' ? notice.b : null;
  const waiting = mine().filter(b => b.status === 'booked' && S.now < b.to);
  const soon = waiting.filter(b => checkInState(b) === 'early').sort((a,b) => a.from - b.from)[0];

  return '<div class="stack"><div class="band"><h1>Check in</h1>' +
    '<p class="sub">Point your phone\u2019s own camera at the square by the door, or do it here. ' +
    'It opens a booking of yours.</p></div>' +
    (lost
      ? '<div class="note warn"><strong>' + esc(roomName(lost.room)) + ' went back to free.</strong> ' +
        'Nobody scanned in time. A scan at the door still takes it back, as long as nobody else has it.</div>'
      : target
      ? '<div class="note good"><strong>' + esc(roomName(target.room)) + ' · ' + esc(target.dept) +
        ', ' + hhmm(target.from) + '–' + hhmm(target.to) + '</strong> is open for checking in' +
        (S.now > target.from + S.graceMin ? '. A scan now is recorded as late.' : '.') + '</div>'
      : soon
        ? '<div class="note warn"><strong>Not yet.</strong> ' + esc(roomName(soon.room)) +
          ' opens at ' + hhmm(checkInOpensAt(soon)) + ', ' + openEarlyWords() + '. ' +
          'You will get an email when it does.</div>'
        : '') +
    '<div class="checkin">' +
    '<div class="card stack">' +
      '<div class="scanwrap" id="scanwrap"><video id="scanvideo" playsinline muted></video>' +
      '<div class="retic"></div><div class="off">Camera off</div></div>' +
      '<div class="row scanacts">' +
        '<button class="btn" id="btn-camera">Use the camera</button>' +
        '<button class="btn ghost" id="btn-stopcam" hidden>Stop</button></div>' +
      /* Empty until the camera has something to say. It is still here
         because startCamera and stopCamera write into it. */
      '<p class="dim" id="scanstate"></p>' +
    '</div>' +
    '<form class="card stack typecode" id="typecode">' +
      '<h2>Or type the code</h2>' +
      '<label class="field">Room' +
        '<select id="f-scanroom">' + ROOMS.map(r =>
          '<option value="' + esc(r.id) + '"' + (r.id === (S.scanRoom || (target && target.room) || '') ? ' selected' : '') + '>' +
          esc(r.name) + '</option>').join('') +
        '</select></label>' +
      '<label class="field">Code, six letters and numbers' +
        '<input id="f-scancode" autocomplete="off" autocapitalize="characters" spellcheck="false" ' +
          'maxlength="200" placeholder="Under the square, or paste the link" value="' +
          esc(S.scanCode || '') + '"></label>' +
      '<button class="btn" id="btn-typecode" type="submit">Check in with this code</button>' +
    '</form></div></div>';
}

/* ---------- admin ---------- */
/* Open, or closed. One switch, in the place the Remove button used to be.
 *
 * Ruth, 28 December 2026: "add a toogle instead of giving admin to remove it
 * and create another one, when the toogle is off room is closed and auto
 * email is sent, when toogle is on its on the foyer screen and shotwn."
 *
 * It is a real button with a real state, not a checkbox dressed up, so a
 * screen reader is told it is a switch and told which way it is set. */
function openSwitchHTML(r){
  const on = r.open !== false;
  return '<button class="swtch' + (on ? ' on' : '') + '" role="switch" ' +
    'aria-checked="' + (on ? 'true' : 'false') + '" data-roomopen="' + esc(r.id) + '" ' +
    'title="' + (on ? 'Open. Press to close it.' : 'Closed. Press to open it.') + '">' +
    '<span class="swdot"></span>' +
    '<span class="swsaid">' + (on ? 'Open' : 'Closed') + '</span></button>';
}

function viewAdminRooms(){
  if (S.openRoom) return dayViewHTML(S.openRoom);
  /* Both lists, because a room the office has closed is the one thing it
     cannot reach any other way. */
  const rows = allRoomsForOffice();
  const span = laneSpan(TODAY_ISO), pics = rows.some(hasPhotos);
  return '<div class="stack"><div class="dashhead"><div class="band"><h1>Rooms</h1>' +
    '<p class="sub">Today in every room. Press a gap to book it, or a name for its whole day.</p></div>' +
    '<span class="spacer"></span><button class="btn" id="btn-addroom">Add a room</button></div>' +
    '<div class="card stack"><div class="scroller"><table class="cardtable">' +
    '<thead><tr><th>Room</th><th style="text-align:right">Seats</th>' +
    '<th class="c-lane"><span class="vh">Today</span>' + laneHoursHTML(span) + '</th>' +
    '<th>Now</th><th><span class="vh">Actions</span></th></tr></thead><tbody>' +
    /* Ruth, 21 December: every room can be retired, so the table can be empty.
       An empty table with headings on it looks broken; this says what it is. */
    (rows.length ? '' : '<tr><td colspan="5" class="muted">No rooms. ' +
      'Add one and it is bookable straight away.</td></tr>') +
    rows.map(r => {
      const st = r.open ? roomState(r.id) : null;
      /* A closed room is still a room. It keeps its line, its name and its
         photographs, and the switch is the only thing that moves. Taking it
         off the screen is what made the old Remove so hard to undo. */
      if (!r.open) {
        return '<tr class="shut"><td class="c-first"><span class="row" style="gap:8px;flex-wrap:nowrap">' +
            (pics ? roomShotHTML(r, 'tiny') : '') +
            '<span class="name">' + esc(r.name) + '</span></span></td>' +
          '<td class="tnum c-seats" style="text-align:right">' + r.seats + '</td>' +
          '<td class="c-lane"><span class="dim">Closed. Nobody can book it and it is ' +
            'off the foyer screen.</span></td>' +
          '<td class="c-side"><span class="pill flat">closed</span></td>' +
          '<td class="c-acts" style="text-align:right;white-space:nowrap">' +
            '<button class="btn ghost sm" data-photos="' + r.id + '">' +
            (hasPhotos(r) ? roomPhotos(r).length + ' photo' + (roomPhotos(r).length === 1 ? '' : 's') : 'Photographs') +
            '</button> ' + openSwitchHTML(r) +
            ' <button class="btn danger sm" data-killroom="' + esc(r.id) + '">Remove</button>' +
          '</td></tr>';
      }
      return '<tr><td class="c-first"><span class="row" style="gap:8px;flex-wrap:nowrap">' +
          (pics ? roomShotHTML(r, 'tiny') : '') +
          '<button class="linkbtn name" data-open="' + r.id + '">' + esc(r.name) + '</button>' +
          (r.bookableBy === 'admins'
            ? '<span class="pill held" title="Only the church office may book it">office</span>'
            : '') + '</span></td>' +
        '<td class="tnum c-seats" style="text-align:right">' + r.seats + '</td>' +
        '<td class="c-lane">' + laneHTML(r, TODAY_ISO, span, { book:true, names:true }) + '</td>' +
        '<td class="c-side">' + (isEmptyNow(st) ? '<span class="pill roomfree">free</span>'
          : st.praying ? '<span class="pill flat">prayer</span>'
          : st.kind === 'inuse' ? '<span class="pill inuse">in use</span>' : '<span class="pill booked">booked</span>') +
        '</td>' +
        '<td class="c-acts" style="text-align:right;white-space:nowrap">' +
        '<button class="btn ghost sm" data-photos="' + r.id + '">' +
        (hasPhotos(r) ? roomPhotos(r).length + ' photo' + (roomPhotos(r).length === 1 ? '' : 's') : 'Photographs') +
        '</button> ' +
        /* Who may book it, and what it is for, after the room exists. A rule
           that can only be set on the day a room is made is a rule nobody can
           change their mind about — and the Main Hall was made weeks ago. */
        '<button class="btn ghost sm" data-editroom="' + r.id + '">Who may book</button> ' +
        openSwitchHTML(r) + '</td></tr>';
    }).join('') + '</tbody></table></div>' +
    '</div>' +
    '</div>';
}

function viewRequests(){
  /* Everything one room has more than one group waiting on, gathered in one
     place at the top. They are taken out of the lists below so the same ask
     is not answered twice from two different screens-worth of scrolling. */
  const clashes = clashingAsks();
  const inClash = {};
  clashes.forEach(g => g.items.forEach(i => { inClash[i.kind + ':' + i.id] = true; }));
  const open = openRequests().filter(q => !inClash['request:' + q.id]);
  const waitlist = REQUESTS.filter(q => q.status === 'waiting');
  const done = REQUESTS.filter(q => q.status === 'approved' || q.status === 'declined');
  /* Every ask waiting on the office, including the ones for today.
     It read LATER alone until 12 December, and LATER is 'not today' — so a
     room asked for this morning never appeared on this screen at all. Ruth:
     "i also didnt see anything on admins section." Soonest first, because
     today's is the one somebody is waiting on. */
  const pendingAll = allKnownBookings()
    .filter(b => b.status === 'pending' && !inClash['booking:' + b.id])
    .sort((a, b) => (bookingIso(a) === bookingIso(b)
      ? a.from - b.from
      : (bookingIso(a) < bookingIso(b) ? -1 : 1)));

  const card = q => {
    const clash = REQUESTS.find(o => o.id !== q.id && o.status === 'processing' && o.room === q.room &&
                                     o.when === q.when && q.from < o.to && q.to > o.from);
    return '<div class="reqcard">' +
      '<div class="reqhead"><b>' + esc(roomName(q.room)) + '</b>' +
        '<span>' + esc(q.when) + ', ' + hhmm(q.from) + '–' + hhmm(q.to) + '</span></div>' +
      '<p class="muted">' + esc(q.dept) + ', asked by ' + esc(q.by) +
        (personByName(q.by) && ROLE_LABEL[personByName(q.by).role]
          ? ' (' + ROLE_LABEL[personByName(q.by).role].toLowerCase() + ')' : '') + '</p>' +
      askLaneHTML(q) +
      (q.detail ? '<p class="reqdetail">“' + esc(q.detail) + '”</p>' : '') +
      (q.holder ? '<p class="dim">Running it: ' + esc(q.holder) + '</p>' : '') +
      (clash ? '<div class="note warn" style="margin:2px 0">' + esc(clash.dept) + ' has asked for the same ' +
        'room at the same time. Approving one refuses the other.</div>' : '') +
      answerNoteHTML('data-note', q.id, q.note, true) +
      '<div class="row"><button class="btn" data-rule="approved:' + q.id + '">Approve</button>' +
        '<button class="btn ghost" data-rule="waiting:' + q.id + '">Waiting list</button>' +
        '<button class="btn danger" data-rule="declined:' + q.id + '">Decline</button></div>' +
    '</div>';
  };

  return '<div class="stack"><div class="band"><h1>Approvals</h1>' +
    '<p class="sub">Nothing holds a room until you say yes.</p></div>' +

    /* One room, more than one group waiting on it. */
    (clashes.length
      ? '<div class="card stack clashcard">' +
        '<div class="row"><h2>Same room, same hour</h2>' +
        '<span class="spacer"></span><span class="pill held">' + clashes.length +
        ' to settle</span></div>' +
        '<p class="muted">More than one group is waiting on each of these. Giving it to one ' +
        'refuses the rest, so they are kept together rather than spread down the screen.</p>' +
        clashes.map(g => '<div class="clashgroup">' +
          '<div class="reqhead"><b>' + esc(roomName(g.room)) + '</b>' +
            '<span class="chip">' + esc(g.when || longDate(g.on)) + '</span>' +
            '<span class="chip">' + hhmm(g.from) + '\u2013' + hhmm(g.to) + '</span>' +
            '<span class="spacer"></span><span class="dim">' + g.items.length +
            ' groups asking</span></div>' +
        g.items.map(i => '<div class="clashone">' +
          '<div class="reqhead"><b>' + esc(i.by || 'Somebody') + '</b>' +
            '<span class="chip">' + esc(i.dept) + '</span>' +
            '<span class="chip">' + hhmm(i.from) + '\u2013' + hhmm(i.to) + '</span>' +
            '<span class="dim">' + (i.kind === 'request' ? 'asked in words' : 'asked for the room') +
            '</span></div>' +
          (i.detail ? '<p class="reqdetail">\u201C' + esc(i.detail) + '\u201D</p>' : '') +
          (i.holder ? '<p class="dim">Running it: ' + esc(i.holder) + '</p>' : '') +
          (i.kind === 'request'
            ? answerNoteHTML('data-note', i.id, '', true) +
              '<div class="row"><button class="btn" data-rule="approved:' + i.id + '">Give it to them</button>' +
                '<button class="btn ghost" data-rule="waiting:' + i.id + '">Waiting list</button>' +
                '<button class="btn danger" data-rule="declined:' + i.id + '">Decline</button></div>'
            : answerNoteHTML('data-bookingnote', i.id) +
              '<div class="row"><button class="btn" data-approvelater="' + i.id + '">Give it to them</button>' +
                '<button class="btn danger" data-declinelater="' + i.id + '">Decline</button></div>') +
        '</div>').join('') +        '</div>').join('') +
      '</div>'
      : '') +
    (open.length
      ? '<div class="card stack"><h2>Waiting for you · ' + open.length + '</h2>' +
        open.map(card).join('') + '</div>'
      : '<div class="note good">Nothing is waiting. Every request has been answered.</div>') +

    (pendingAll.length ? '<div class="card stack"><h2>Rooms that need approval · ' +
      pendingAll.length + '</h2>' +
      pendingAll.map(b => '<div class="reqcard">' +
        '<div class="reqhead"><b>' + esc(roomName(b.room)) + '</b>' +
          '<span>' + esc(b.when) + ', ' + hhmm(b.from) + '–' + hhmm(b.to) + '</span>' +
          (bookingIso(b) === TODAY_ISO ? '<span class="pill held">today</span>' : '') + '</div>' +
        '<p class="muted">' + esc(b.dept) + ', asked by ' + esc(b.by || 'somebody') + '</p>' +
        askLaneHTML(b, b.id) +
        (b.holder ? '<p class="dim">Running it: ' + esc(b.holder) + '</p>' : '') +
        answerNoteHTML('data-bookingnote', b.id) +
        '<div class="row"><button class="btn" data-approvelater="' + b.id + '">Approve</button>' +
          '<button class="btn danger" data-declinelater="' + b.id + '">Decline</button></div>' +
      '</div>').join('') + '</div>' : '') +

    (waitlist.length ? '<div class="card stack"><div class="row"><h2>Waiting list</h2>' +
      '<span class="spacer"></span><span class="pill held">' + waitlist.length + '</span></div>' +
      '<p class="dim">Not refused, not granted. Nothing is booked. If the room frees up, this is the queue.</p>' +
      '<div class="reg">' + waitlist.map((q, i) =>
        '<div class="regrow">' +
        '<span class="rt"><b>' + (i + 1) + '</b>in line</span>' +
        '<span class="rr"><b>' + esc(roomName(q.room)) + ' \u00b7 ' + esc(q.dept) + '</b>' +
        '<span>' + esc(q.when) + ', ' + hhmm(q.from) + '\u2013' + hhmm(q.to) + ' \u00b7 ' + esc(q.by) +
        (q.note ? ' \u00b7 \u201C' + esc(q.note) + '\u201D' : '') + '</span></span>' +
        '<span class="ra"><button class="btn good sm" data-rule="approved:' + q.id + '">Give them the room</button>' +
        '<button class="btn danger sm" data-rule="declined:' + q.id + '">Take them off</button></span></div>').join('') +
      '</div></div>' : '') +

    (done.length ? '<div class="card plain stack"><h2>Already answered</h2>' +
      '<div class="scroller"><table class="cardtable"><thead><tr><th>Room</th><th>When</th><th>Asked by</th><th>Answer</th>' +
      '<th>Note</th></tr></thead><tbody>' +
      done.map(q => '<tr><td class="c-first"><b>' + esc(roomName(q.room)) + '</b><br><span class="dim">' + esc(q.dept) + '</span></td>' +
        '<td class="tnum" data-label="When">' + esc(q.when) + '<br>' + hhmm(q.from) + '–' + hhmm(q.to) + '</td>' +
        '<td class="muted" data-label="Asked by">' + esc(q.by) + '</td><td class="c-side">' + reqPill(q.status) + '</td>' +
        '<td class="muted" data-label="Note">' + (q.note ? esc(q.note) : '—') +
        (q.ruledBy ? '<br><span class="dim">' + esc(q.ruledBy) + '</span>' : '') + '</td></tr>').join('') +
      '</tbody></table></div></div>' : '') +

    '</div>';
}

/* One room, filling the screen: what you leave on a tablet by the door. */
function viewOneCode(){
  const r = roomById(S.openCode);
  if (!r) return viewCodes();
  const st = roomState(r.id);
  return '<div class="stack">' +
    '<div class="dashhead"><div class="band">' +
    '<h1>' + esc(r.name) + '</h1><p class="muted">' +
    (st.kind === 'free'
      ? freeWords(r.id, st.until)
      : 'Booked until ' + hhmm(st.until)) + '</p></div>' +
    '<span class="spacer"></span>' +
    '<button class="btn" data-doorscreen="' + r.id + '">Door screen</button>' +
    '<button class="btn ghost" data-printone="' + r.id + '">Print this one</button>' +
    '<button class="btn ghost" data-closecode="1">All the codes</button></div>' +

    '<div class="card doorcard">' +
      '<div class="qrbox big" data-qrfor="' + r.id + '"></div>' +
      '<div class="doormeta">' +
        '<h2>Scan this at the door</h2>' +
        '<div class="code big" data-codefor="' + r.id + '">' + codeFor(r.id) + '</div>' +
        '<div class="rotring"><span class="barwrap"><i data-rotbar style="width:100%"></i></span>' +
        '<span data-rotsec>' + codeSecondsLeft() + 's</span></div>' +
        '<p class="muted">This square is a link. A camera that can reach the portal will offer to open ' +
        'it, and the room goes into use. There is nothing to type.</p>' +
      '</div>' +
    '</div>' +
  '</div>';
}

function viewCodes(){
  if (!ROOMS.length) return noRoomsHTML('Door codes', 'codes');
  if (S.openCode) return viewOneCode();
  return '<div class="stack"><div class="dashhead"><div class="band"><h1>Door codes</h1>' +
    '<p class="muted">One code per room, on the screen by that door. A scan checks a booking in, ' +
    'or gives a released room back if it is still free. It does not make a booking: an empty ' +
    'room still has to be booked first.</p></div>' +
    '<span class="spacer"></span>' +
    '<button class="btn" id="btn-printcodes">Print all room codes</button></div>' +
    '<div class="codegrid">' + ROOMS.map(r =>
      /* The card opens the big version inside the Hub. Beside it, the door
         screen: the square and the code alone, for an iPad on the wall. */
      '<div class="qrcard">' +
      '<div class="qrbox" data-qrfor="' + r.id + '"></div>' +
      '<div class="qrmeta"><b>' + esc(r.name) + '</b>' +
      '<div class="code" data-codefor="' + r.id + '">' + codeFor(r.id) + '</div>' +
      '<div class="rotring"><span class="barwrap"><i data-rotbar style="width:100%"></i></span>' +
      '<span data-rotsec>' + codeSecondsLeft() + 's</span></div></div>' +
      '<div class="row"><button class="btn ghost sm" data-opencode="' + r.id + '" aria-label="Open it here: ' +
        esc(r.name) + '">Open it here</button>' +
      '<button class="btn ghost sm" data-doorscreen="' + r.id + '" aria-label="Door screen for ' +
        esc(r.name) + '" title="The square and the code alone, for a screen by the door">Door screen</button></div>' +
      '</div>').join('') +
    '</div>' +
    /* Set in one place. It could be changed here as well, and this one saved
       itself the moment it was touched. */
    '<p class="dim">The door opens ' + openEarlyWords() + ', and a booking nobody has scanned is freed ' +
      S.graceMin + ' minutes after. <button class="linkbtn" data-nav="config">Change that</button></p>' +
    '</div>';
}

/* How long the church keeps things, on every screen the answer matters on.
 *
 * Asked when the logs are cleared out, Ruth said on 21 December "it should be
 * a part of the logs too". A log line is not kept on its own clock: it goes
 * when the booking or the request it is about goes, so these two numbers are
 * the answer there as well. One card, used on both screens, so the two can
 * never come to say different things. Only one of them is ever on screen at a
 * time, so the boxes keep the names the save button already looks for.
 *
 * The prose is gone, twice over. Ruth took it off on 12 December — "the
 * heading says it" — and when it came back on 21 December she pointed at
 * both paragraphs and said "remove this". The heading and the two labels are
 * the card. Anything that needs saying about what these numbers do belongs in
 * the are-you-sure box, which is where somebody is actually about to shorten
 * them, and it already says that what goes cannot be brought back. */
/* How to reach the office, as links, or nothing until the office has said. */
function officeWaysHTML(){
  const ways = [
    S.officeEmail ? '<a href="mailto:' + esc(S.officeEmail) + '">' + esc(S.officeEmail) + '</a>' : '',
    S.officePhone ? '<a href="tel:' + esc(S.officePhone.replace(/[^+\d]/g, '')) + '">' + esc(S.officePhone) + '</a>' : '',
  ].filter(Boolean);
  return ways.length ? ' <span class="ways">' + ways.join(' ') + '</span>' : '';
}
function keepHowLongHTML(){
  return '<div class="card stack"><h2>How long data is kept</h2>' +
    '<div class="row">' +
      '<label class="field">An answered request, in days' +
        '<input id="f-keep-request" type="number" min="1" max="365" step="1" ' +
        'value="' + (S.requestKeepDays || 14) + '"></label>' +
      '<label class="field">The register, in days' +
        '<input id="f-keep-register" type="number" min="30" max="3650" step="1" ' +
        'value="' + (S.registerKeepDays || 400) + '"></label>' +
    '</div>' +
    '<button class="btn" id="btn-keep" style="align-self:flex-start">Save days kept</button>' +
  '</div>';
}


function viewConfig(){
  const grace = [5, 10, 15, 20, 30, 45, 60];
  const early = [0, 5, 10, 15, 30];
  if (grace.indexOf(S.graceMin) < 0) grace.push(S.graceMin);
  if (early.indexOf(S.openEarlyMin) < 0) early.push(S.openEarlyMin);
  const opt = (list, current, tail) => list.map(m =>
    '<option value="' + m + '"' + (m === current ? ' selected' : '') + '>' +
    (m ? m + ' minutes' + tail : 'When it starts') + '</option>').join('');
  return '<div class="stack"><div class="band"><h1>Configurations</h1>' +
    '<p class="sub">How checking in works for the whole building, and how to reach the office.</p></div>' +
    '<div class="card stack"><h2>When checking in opens</h2>' +
      '<p class="muted">How long before a booking starts somebody can scan the door.</p>' +
      '<label class="field">Opens' +
        '<select id="f-early">' + opt(early, S.openEarlyMin, ' before the start') + '</select></label></div>' +
    '<div class="card stack"><h2>Grace period</h2>' +
      '<p class="muted">The latest a booking will wait for somebody to arrive.</p>' +
      '<label class="field">Freed after' +
        '<select id="f-grace">' + opt(grace, S.graceMin, ' after the start') + '</select></label></div>' +
    '<div class="card stack"><h2>How to reach the office</h2>' +
      '<p class="muted">Shown to everybody who is signed in. Leave one empty to leave it out.</p>' +
      '<div class="row"><label class="field">Email' +
        '<input id="f-officeemail" type="email" autocomplete="off" maxlength="120" value="' + esc(S.officeEmail || '') + '"></label>' +
      '<label class="field">Phone' +
        '<input id="f-officephone" type="tel" autocomplete="off" maxlength="30" value="' + esc(S.officePhone || '') + '"></label></div></div>' +
    '<button class="btn" id="btn-saveconfig" style="align-self:flex-start">Save settings</button>' +
    keepHowLongHTML() + '</div>';
}

const LOG_WORDS = {
  'checked-in': 'checked in',
  'marked-used': 'was marked in use by the office',
  'released': 'was freed because nobody was there',
  'handed-back': 'was handed back',
  'created': 'was booked',
  'approved': 'was approved',
  'declined': 'was declined',
  changed: 'was changed',
  cancelled: 'was cancelled',
  'series-created': 'was booked as part of a plan',
  'series-cancelled': 'had its weekly plan cancelled',
  waitlisted: 'was waitlisted',
};

function logWhen(iso){
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso || '');
  return d.toLocaleString('en-GB', {
    day: 'numeric', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  });
}

function logChanges(changes){
  if (!changes || typeof changes !== 'object') return '';
  return Object.keys(changes).map(k => {
    const c = changes[k] || {};
    return k.replace(/_/g, ' ') + ' ' + (c.from ?? '—') + ' → ' + (c.to ?? '—');
  }).join('; ');
}

function viewLogs(){
  const kind = S.logKind || 'all';
  const room = S.logRoom || '';
  const day = S.logDay || '';
  /* The value is the API's own name for that set of actions and stays as it
     is; only the word on the button is ours to write. */
  const kinds = [['all', 'Everything'], ['check-in', 'Checking in'], ['bookings', 'Bookings']];
  /* A freed room is one somebody else can have, so it is green, the same
     green as a free room everywhere else. Ruth, 21 December, pointing at
     the grey 'freed' pill: "green colour". */
  const pill = s => s === 'in use' ? 'inuse' : s === 'booked' ? 'booked' :
                    s === 'freed' ? 'free' : 'flat';
  return '<div class="stack"><div class="band"><h1>Logs</h1>' +
    '<p class="sub">A record of who used each room and when, so you can look back if something goes wrong.</p></div>' +
    '<div class="logfilters">' +
      '<label class="field">Show<select id="f-logkind">' + kinds.map(([v, label]) =>
        '<option value="' + v + '"' + (v === kind ? ' selected' : '') + '>' + label + '</option>').join('') +
      '</select></label>' +
      '<label class="field">Room<select id="f-logroom">' +
        '<option value="">Every room</option>' +
        ROOMS.map(r => '<option value="' + esc(r.id) + '"' + (r.id === room ? ' selected' : '') + '>' +
          esc(r.name) + '</option>').join('') +
      '</select></label></div>' +

    /* The calendar. Ruth, 21 December: "calendar needs to be added to logs."
       The same month grid the register and the calendar use, so a day is
       picked the one way everywhere. It picks the day a thing happened,
       which is the date at the top of each entry. */
    '<div class="card plain daypick">' +
      '<span class="dpnow"><b>' + esc(day ? longDate(day) : 'Every day') + '</b>' +
        /* What is on the screen, counted, rather than the limit the API would
           stop at. Ruth, 21 December: "are you sure this matches". It said
           "the newest 200 entries" over eleven of them. The 200 is worth
           saying only when it is actually in the way. */
        '<span>' + (day ? 'one day of the record'
                        : LOGS.length >= LOG_PAGE
                          ? 'the newest ' + LOG_PAGE + '. Pick a day to go further back.'
                          : LOGS.length + (LOGS.length === 1 ? ' entry' : ' entries')) +
        '</span></span>' +
      '<span class="spacer"></span>' +
      (day ? '<button class="btn ghost sm" data-logday="">Every day</button>' : '') +
      '<button class="btn' + (S.pickOpen ? '' : ' ghost') + ' sm" data-pickopen="1" aria-expanded="' +
        (S.pickOpen ? 'true' : 'false') + '">' + (S.pickOpen ? 'Close the calendar' : 'Pick a day') +
      '</button>' +
    '</div>' +
    (S.pickOpen ? '<div class="card stack">' + datePickerHTML(day || TODAY_ISO) + '</div>' : '') +

    (LOGS.length
      ? '<div class="loglist">' + LOGS.map(e => {
          const did = LOG_WORDS[e.action] || e.action;
          const moved = logChanges(e.changes);
          return '<article class="logrow">' +
            '<div class="row"><span class="when">' + esc(logWhen(e.at)) + '</span><span class="spacer"></span>' +
            '<span class="pill ' + pill(e.standing) + '">' + esc(e.standing) + '</span></div>' +
            '<p><b>' + esc(e.room || 'A booking') + '</b> ' + esc(did) + '.</p>' +
            '<p class="muted">' + esc(e.who) +
              (e.email ? ' · ' + esc(e.email) : '') +
              (e.role && e.role !== 'system' ? ' · ' + esc(e.role) : '') + '</p>' +
            (e.on ? '<p class="dim">Booking ' + esc(e.on) +
              (e.from ? ', ' + esc(e.from) + '–' + esc(e.to) : '') +
              (e.dept ? ' · ' + esc(e.dept) : '') +
              (e.holder ? ' · held for ' + esc(e.holder) : '') +
              (e.now ? '. Now: ' + esc(e.now) : '') + '.</p>' : '') +
            (e.note ? '<p>' + esc(e.note) + '</p>' : '') +
            (moved ? '<p class="dim">' + esc(moved) + '</p>' : '') +
          '</article>';
        }).join('') + '</div>'
      : '<div class="card plain"><p class="muted">' +
        (day ? 'Nothing was recorded on ' + esc(longDate(day)) + '.'
             : 'Nothing recorded for that yet.') + '</p></div>') +
    keepHowLongHTML() +
    '</div>';
}

/* The app icons.
 *
 * Ruth, 30 December 2026: "make it more glassy, glossy, realistic... long
 * exposure, filmic, gradient, dreamy."
 *
 * The forms stay as they were — a month for the booking system, readings as
 * columns for the utility log — because those are what the icons mean, and
 * they are abstract geometry rather than a picture of a thing, which is what
 * keeps them out of emoji. What changes is the light on them.
 *
 * Every icon is now built in four layers, and the next one must be too:
 *
 *   BODY    the shape, filled with a gradient running down and slightly
 *           right: light at the top, the colour in the middle, deep at the
 *           foot. Three stops, one hue, no second colour anywhere.
 *   GLOSS   white over the top half, strongest at the very top and gone by
 *           the middle, with a curved lower edge. This is the whole of the
 *           glass: a hard-edged white block looks like plastic.
 *   RIM     a hairline of white around the outside, which is what an edge
 *           of glass does to light.
 *   MARK    whatever the icon has to say, in white, laid on last so it stays
 *           crisp.
 *
 * Everything still lives between 6 and 42 in a 48 box, so two icons side by
 * side carry the same weight.
 */
const APP_ART = (function () {
  const T = {
    seats:  { light:'#8B88F7', mid:'#3D3ADF', deep:'#262399' },
    util:   { light:'#FFD166', mid:'#EF8E09', deep:'#A8470A' },
    /* The three that are coming. They are only ever seen going round the
       dove on the way in, never on the grid — but they are built to the
       same four layers, so the day one of them is real its tile already
       looks like the others. */
    stock:  { light:'#5CE0A4', mid:'#0FA47A', deep:'#07614C' },
    papers: { light:'#7DB9F5', mid:'#2F7FD6', deep:'#1B4E8F' },
    map:    { light:'#F56F93', mid:'#D32F5B', deep:'#8E1839' },
  };

  /* The body gradient: light, the colour, deep. Down and slightly right,
     which is where the light is coming from on every one of these. */
  const body = (id, t) =>
    '<linearGradient id="' + id + '" x1=".1" y1="0" x2=".75" y2="1">' +
    '<stop offset="0" stop-color="' + t.light + '"/>' +
    '<stop offset=".52" stop-color="' + t.mid + '"/>' +
    '<stop offset="1" stop-color="' + t.deep + '"/></linearGradient>';
  /* The gloss: white at the top, nothing by halfway. */
  const gloss = id =>
    '<linearGradient id="' + id + '" x1="0" y1="0" x2="0" y2="1">' +
    '<stop offset="0" stop-color="#FFFFFF" stop-opacity=".46"/>' +
    '<stop offset="1" stop-color="#FFFFFF" stop-opacity="0"/></linearGradient>';
  const svg = (defs, inner) =>
    '<svg viewBox="0 0 48 48" aria-hidden="true" focusable="false"><defs>' + defs + '</defs>' + inner + '</svg>';

  /* A day on the month grid, as a pane of the same glass. */
  const cell = (col, row, lit) =>
    '<rect x="' + (9 + col * 11) + '" y="' + (21 + row * 10) + '" width="8" height="7" rx="2" ' +
    'fill="#FFFFFF" opacity="' + lit + '"/>';

  /* A column of the reading chart: the glass tube, the light down its left
     side, and the brighter cap where the top curves over. */
  const column = (x, y, id, floor) => {
    const foot = floor || 40, h = foot - y;
    return '<rect x="' + x + '" y="' + y + '" width="9" height="' + h + '" rx="3" fill="url(#' + id + ')"/>' +
      '<rect x="' + (x + 1.6) + '" y="' + (y + 2) + '" width="2.6" height="' + (h - 5) + '" rx="1.3" ' +
        'fill="#FFFFFF" opacity=".3"/>' +
      '<rect x="' + x + '" y="' + y + '" width="9" height="' + h + '" rx="3" fill="none" ' +
        'stroke="#FFFFFF" stroke-opacity=".3" stroke-width=".9"/>';
  };

  /* A rim of light round the edge of a shape, which is what glass does. */
  const rim = (x, y, w, h, r) =>
    '<rect x="' + (x + .5) + '" y="' + (y + .5) + '" width="' + (w - 1) + '" height="' + (h - 1) +
    '" rx="' + r + '" fill="none" stroke="#FFFFFF" stroke-opacity=".32" stroke-width="1"/>';

  return {
    /* A diary with its rings, and the tick that means the room is yours.
       Ruth, 31 December, with a drawing of it: the booking system is not a
       calendar, it is a calendar somebody has said yes to. */
    seats: svg(
      body('seatsBody', T.seats) + gloss('seatsGloss') +
      '<linearGradient id="seatsHead" x1=".1" y1="0" x2=".7" y2="1">' +
        '<stop offset="0" stop-color="' + T.seats.mid + '"/>' +
        '<stop offset="1" stop-color="' + T.seats.deep + '"/></linearGradient>' +
      '<linearGradient id="seatsTick" x1=".1" y1="0" x2=".8" y2="1">' +
        '<stop offset="0" stop-color="#6A5BF2"/>' +
        '<stop offset="1" stop-color="' + T.seats.deep + '"/></linearGradient>',
      /* the two rings, standing above the head of it */
      '<rect x="15.5" y="3.5" width="4.4" height="10" rx="2.2" fill="#FFFFFF" ' +
        'stroke="' + T.seats.deep + '" stroke-width="1.5"/>' +
      '<rect x="28.1" y="3.5" width="4.4" height="10" rx="2.2" fill="#FFFFFF" ' +
        'stroke="' + T.seats.deep + '" stroke-width="1.5"/>' +
      '<rect x="7" y="8" width="34" height="31" rx="4.5" fill="url(#seatsBody)"/>' +
      '<path d="M7 12.5a4.5 4.5 0 0 1 4.5-4.5h25a4.5 4.5 0 0 1 4.5 4.5V18H7z" fill="url(#seatsHead)"/>' +
      '<path d="M7 12.5a4.5 4.5 0 0 1 4.5-4.5h25a4.5 4.5 0 0 1 4.5 4.5v7.8c-5.3 2.4-11 3.6-17 3.6' +
        'S12.3 22.7 7 20.3z" fill="url(#seatsGloss)"/>' +
      /* the days: three, then two, because the tick sits where the sixth was */
      '<rect x="11" y="21" width="7" height="6.6" rx="2" fill="#FFFFFF" opacity=".92"/>' +
      '<rect x="20.5" y="21" width="7" height="6.6" rx="2" fill="#FFFFFF" opacity=".92"/>' +
      '<rect x="30" y="21" width="7" height="6.6" rx="2" fill="#FFFFFF" opacity=".92"/>' +
      '<rect x="11" y="29.6" width="7" height="6.6" rx="2" fill="#FFFFFF" opacity=".72"/>' +
      '<rect x="20.5" y="29.6" width="7" height="6.6" rx="2" fill="#FFFFFF" opacity=".72"/>' +
      '<rect x="7.6" y="8.6" width="32.8" height="29.8" rx="4" fill="none" ' +
        'stroke="#FFFFFF" stroke-opacity=".3" stroke-width="1.1"/>' +
      /* said yes to */
      '<circle cx="34" cy="33.4" r="8" fill="#FFFFFF"/>' +
      '<circle cx="34" cy="33.4" r="6.9" fill="url(#seatsTick)"/>' +
      '<path d="M30.6 33.5 33.1 36.1 37.5 30.8" stroke="#FFFFFF" stroke-width="2.3" fill="none" ' +
        'stroke-linecap="round" stroke-linejoin="round"/>'),

    /* The readings, as columns, with the app's own letters on a badge at
       the foot of it. Ruth, 31 December, holding up Word and OneNote: the
       W and the N are how you tell one from another across a grid, so the
       Utility log gets UL.

       The letters are drawn rather than typed. A letter set in a font is a
       letter that changes when the font has not loaded yet, and an icon
       that flickers into its right shape is worse than one that never
       had a letter at all. U and L are two strokes each; nothing is lost. */
    util: svg(
      '<linearGradient id="utilA" x1=".1" y1="0" x2=".8" y2="1">' +
        '<stop offset="0" stop-color="#FFE39B"/><stop offset=".5" stop-color="' + T.util.light + '"/>' +
        '<stop offset="1" stop-color="' + T.util.mid + '"/></linearGradient>' +
      '<linearGradient id="utilB" x1=".1" y1="0" x2=".8" y2="1">' +
        '<stop offset="0" stop-color="' + T.util.light + '"/><stop offset=".5" stop-color="' + T.util.mid + '"/>' +
        '<stop offset="1" stop-color="' + T.util.deep + '"/></linearGradient>' +
      '<linearGradient id="utilC" x1=".1" y1="0" x2=".8" y2="1">' +
        '<stop offset="0" stop-color="' + T.util.mid + '"/><stop offset=".5" stop-color="#C9650B"/>' +
        '<stop offset="1" stop-color="' + T.util.deep + '"/></linearGradient>' +
      '<linearGradient id="utilBadge" x1=".1" y1="0" x2=".8" y2="1">' +
        '<stop offset="0" stop-color="#C9650B"/>' +
        '<stop offset="1" stop-color="' + T.util.deep + '"/></linearGradient>',
      /* the columns, shifted up and left to make room for the badge */
      column(6, 22, 'utilA', 34) + column(16.5, 14, 'utilB', 34) + column(27, 5, 'utilC', 34) +
      /* and the badge over the foot of them, on the right */
      '<rect x="16" y="23" width="26" height="19" rx="4.5" fill="url(#utilBadge)"/>' +
      '<rect x="16" y="23" width="26" height="9.5" rx="4.5" fill="#FFFFFF" opacity=".16"/>' +
      '<path d="M21 28v4.9a3.5 3.5 0 0 0 7 0V28" fill="none" stroke="#FFFFFF" ' +
        'stroke-width="2.9" stroke-linecap="round"/>' +
      '<path d="M31.6 28v9.3h5.6" fill="none" stroke="#FFFFFF" stroke-width="2.9" ' +
        'stroke-linecap="round" stroke-linejoin="round"/>'),

    /* Inventory: a stack of what the centre holds, each slab lit along its
       top edge the way a shelf of glass would be. */
    stock: svg(
      body('stockBody', T.stock) + gloss('stockGloss'),
      '<rect x="15" y="9" width="24" height="8" rx="2.5" fill="' + T.stock.light + '"/>' +
      '<rect x="15" y="9" width="24" height="4" rx="2.5" fill="url(#stockGloss)"/>' +
      '<rect x="10.5" y="20" width="28" height="8" rx="2.5" fill="url(#stockBody)"/>' +
      '<rect x="10.5" y="20" width="28" height="4" rx="2.5" fill="url(#stockGloss)"/>' +
      '<rect x="6" y="31" width="32" height="8" rx="2.5" fill="' + T.stock.deep + '"/>' +
      rim(15, 9, 24, 8, 2.5) + rim(10.5, 20, 28, 8, 2.5) + rim(6, 31, 32, 8, 2.5)),

    /* Contracts: sheets, the front one with its corner turned. */
    papers: svg(
      body('papersBody', T.papers) + gloss('papersGloss'),
      '<rect x="19" y="6" width="23" height="29" rx="3" fill="' + T.papers.deep + '"/>' +
      '<path d="M6 14a3 3 0 0 1 3-3h13l10 10v20a3 3 0 0 1-3 3H9a3 3 0 0 1-3-3z" fill="url(#papersBody)"/>' +
      '<path d="M6 14a3 3 0 0 1 3-3h13l10 10v3.5c-5.2 2-10.7 3-16.5 3S10.6 25.5 6 23.6z" fill="url(#papersGloss)"/>' +
      '<path d="M22 11l10 10H22z" fill="' + T.papers.light + '"/>' +
      '<rect x="11" y="28" width="16" height="2.5" rx="1.25" fill="#FFFFFF"/>' +
      '<rect x="11" y="34" width="11" height="2.5" rx="1.25" fill="#FFFFFF" opacity=".55"/>' +
      rim(6, 11, 30, 33, 3)),

    /* Find a room: a floor plan, three spaces and the walls between them. */
    map: svg(
      body('mapBody', T.map) + gloss('mapGloss'),
      '<rect x="6" y="8" width="36" height="32" rx="3" fill="url(#mapBody)"/>' +
      '<rect x="26.5" y="8" width="15.5" height="13.5" rx="3" fill="' + T.map.light + '"/>' +
      '<rect x="26.5" y="26.5" width="15.5" height="13.5" rx="3" fill="' + T.map.deep + '"/>' +
      '<rect x="22.5" y="8" width="4" height="32" fill="#FFFFFF"/>' +
      '<rect x="26.5" y="21.5" width="15.5" height="5" fill="#FFFFFF"/>' +
      '<path d="M6 11a3 3 0 0 1 3-3h30a3 3 0 0 1 3 3v6.5c-5.6 2.4-11.6 3.6-18 3.6S11.6 19.9 6 17.5z" ' +
        'fill="url(#mapGloss)"/>' +
      rim(6, 8, 36, 32, 3)),
  };
})();
const appArt = tone => APP_ART[tone] || APP_ART.seats;





/* ======================= the Hub's front screen ===========================
   The apps, as a grid. Ruth, 29 December 2026, with the Microsoft 365 grid
   beside her: the same idea, in the church's own colours.

   A tile is a button and goes somewhere. An app that is not built yet is not
   a button — it says when it is coming and cannot be pressed, because a tile
   that does nothing when you press it is worse than no tile at all.        */
function appTileHTML(app, at){
  const soon = !!app.soon;
  const badge = !soon && app.key === 'seats' && isAdmin()
    ? openRequests().length + LATER.filter(b => b.status === 'pending').length : 0;
  /* The icon and the name, and nothing else. Ruth, 30 December, at the line
     of descriptions under the grid: "remove this." An app launcher is a
     place you already know what you are looking for. What is not built yet
     says so to anybody who hovers or presses it, which is where that
     question is actually asked. */
  const inside = '<span class="appicon ' + app.tone + '">' + appArt(app.tone) + '</span>' +
    '<b>' + esc(app.name) + '</b>' +
    (badge ? '<span class="badge">' + badge + '</span>' : '');
  return soon
    ? '<span class="app soon" aria-disabled="true" title="' + esc(app.name) + ' is being built">' +
      inside + '<span class="vh"> (being built)</span></span>'
    : '<button class="app" style="--at:' + (at || 0) + '" data-openapp="' + app.key + '">' +
      inside + '</button>';
}

/* The apps, in a panel under the waffle.
 *
 * Ruth, 30 December 2026, pointing at the Microsoft 365 launcher: pressing
 * the squares should open the apps where you are, "instead of taking me
 * back to the other page". Somebody deep in the Register who wants the
 * Utility log should not lose the Register to get there.
 *
 * Same tiles as the Hub's own screen, smaller, and the way to the Hub
 * itself is at the foot of it. */
function launcherHTML(){
  const mine = APPS.filter(mayOpenApp);
  return '<p class="launchhead">Your apps</p>' +
    '<div class="launchgrid">' + mine.map(a =>
      '<button class="launchapp" data-openapp="' + a.key + '">' +
        '<span class="appicon ' + a.tone + '">' + appArt(a.tone) + '</span>' +
        '<b>' + esc(a.name) + '</b>' +
      '</button>').join('') + '</div>' +
    '<button class="btn ghost sm wide" data-nav="hub">Hub home</button>';
}

/* The box behind the + beside every utility picker.
 *
 * It does both jobs, because they are the same job: the list is the
 * church's and this is where it is kept. Adding is at the top, because that
 * is what somebody pressing + came to do; what is already there is under
 * it, each with a way off. Ruth, 30 December: "give user the chance to
 * remove this."
 *
 * One the church is using has no Remove on it. The API refuses anyway and
 * says what is in the way, but a button that is always refused is worse
 * than no button. */
function kindsBoxHTML(){
  return '<h2>Utilities</h2>' +
    '<p class="dim">What the church is billed for. These are the choices on every ' +
    'meter, supplier and bill.</p>' +
    '<label class="field">Add one<input id="u-kindname" maxlength="40" autocomplete="off" ' +
      'placeholder="Alarm monitoring"></label>' +
    '<div class="row"><button class="btn" data-utilsavekind="' + esc(S.utilKindFor || '') + '">Add it</button>' +
      '<button class="btn ghost" data-closemodal="1">Done</button></div>' +
    (UTIL.kinds.length
      ? '<div class="kindlist">' + UTIL.kinds.map(k => {
          const used = kindIsUsed(k.slug);
          return '<div class="kindrow"><b>' + esc(k.name) + '</b>' +
            '<span class="spacer"></span>' +
            (used
              ? '<span class="dim">' + esc(used) + '</span>'
              : '<button class="btn ghost sm" data-utildropkind="' + esc(k.slug) + '">Remove</button>') +
          '</div>';
        }).join('') + '</div>'
      : '');
}

/* What is down as this utility, in words, or '' if nothing is. Worked out
   from what the screen already has, so the list can say it without asking. */
/* What belongs to a meter, in words, or '' if nothing does. A meter that
   has been read is kept and marked gone instead; one typed in wrong two
   minutes ago should leave no trace, so only that one gets a Remove. */
function meterIsUsed(id){
  const bits = [];
  const r = UTIL.readings.filter(x => x.meter === id).length;
  const b = UTIL.bills.filter(x => x.meter === id).length;
  if (r) bits.push(r + (r === 1 ? ' reading' : ' readings'));
  if (b) bits.push(b + (b === 1 ? ' bill' : ' bills'));
  return bits.join(', ');
}
function supplierIsUsed(id){
  const bits = [];
  const m = UTIL.meters.filter(x => x.supplier === id).length;
  const b = UTIL.bills.filter(x => x.supplier === id).length;
  if (m) bits.push(m + (m === 1 ? ' meter' : ' meters'));
  if (b) bits.push(b + (b === 1 ? ' bill' : ' bills'));
  return bits.join(', ');
}

function kindIsUsed(slug){
  const bits = [];
  const sup = UTIL.suppliers.filter(x => x.utility === slug).length;
  const met = UTIL.meters.filter(x => x.utility === slug).length;
  const bil = UTIL.bills.filter(x => x.utility === slug).length;
  if (sup) bits.push(sup + (sup === 1 ? ' supplier' : ' suppliers'));
  if (met) bits.push(met + (met === 1 ? ' meter' : ' meters'));
  if (bil) bits.push(bil + (bil === 1 ? ' bill' : ' bills'));
  return bits.join(', ');
}

function viewHub(){
  const hour = Math.floor(S.now / HOUR);
  const greet = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const first = String(S.user.name || '').split(' ')[0];
  const mine = APPS.filter(mayOpenApp);
  return '<div class="hub">' +
    /* What lands after the dove: the greeting, and nothing else. Ruth asked
       for "Welcome back to Kharis" under it on 30 December and took it off
       again the same evening, then the date after it. The day is in the
       corner of the top bar already. */
    '<div class="hubhead">' +
      '<h1>' + esc(greet) + ', ' + esc(first) + '</h1>' +
    '</div>' +
    '<div class="apps">' + mine.map((a, i) => appTileHTML(a, i)).join('') + '</div>' +
  '</div>';
}

/* ========================== the Utility log ===============================
   The office only, every screen of it. The API says so; these screens are
   drawn for somebody the API has already agreed to answer.                 */

const utilPill = k => '<span class="pill kind ' + esc(k) + '">' + esc(utilWord(k)) + '</span>';

const kindOptionsHTML = (sel, blank) =>
  (blank ? '<option value="">' + esc(blank) + '</option>' : '') +
  UTIL.kinds.map(k => '<option value="' + esc(k.slug) + '"' +
    (k.slug === sel ? ' selected' : '') + '>' + esc(k.name) + '</option>').join('');

/* A utility box, with the + beside it. Ruth, 30 December: "let them create
   their own utility section by a + symbol." Pressing it asks for a name and
   then picks the new one, so a form somebody is halfway through filling in
   carries on from where they left it. */
function kindFieldHTML(label, id, sel, hint){
  const none = !UTIL.kinds.length;
  return '<label class="field" for="' + id + '">' + esc(label) +
    (hint ? '<span class="dim">' + esc(hint) + '</span>' : '') +
    '<span class="kindpick">' +
      /* Nothing in the list yet, so the box says so rather than being an
         empty hole, and the + beside it is the thing to press. */
      '<select id="' + id + '"' + (none ? ' disabled' : '') + '>' +
        (none ? '<option value="">Nothing yet. Add one with +</option>'
              : kindOptionsHTML(sel)) + '</select>' +
      '<button type="button" class="btn ghost sm addkind" data-utilnewkind="' + id + '" ' +
        'title="Add a utility of your own" aria-label="Add a utility of your own">+</button>' +
    '</span></label>';
}

function utilBandHTML(title, sub, button){
  return '<div class="dashhead"><div class="band"><h1>' + esc(title) + '</h1>' +
    (sub ? '<p class="sub">' + esc(sub) + '</p>' : '') + '</div>' +
    (button || '') + '</div>';
}

/* The photograph that goes with a reading or a bill. Ruth asked for one with
   every reading: a number somebody typed is a number somebody can mistype,
   and the picture of the dial settles it months later. */
function photoFieldHTML(words){
  if (!UTIL.canKeepPhotos) {
    return '<p class="dim">The portal has nowhere to keep photographs at the moment, ' +
      'so this one is being written down without a picture.</p>';
  }
  return '<label class="field">' + esc(words) +
    '<span class="dim">A phone photograph is fine. It is shrunk before it is sent.</span>' +
    '<input type="file" accept="image/*" capture="environment" data-utilpic="1"></label>' +
    (S.utilPhoto
      ? '<div class="utilpic"><img src="' + S.utilPhoto + '" alt="The picture about to be sent">' +
        '<button type="button" class="btn ghost sm" data-utildroppic="1">Take it off</button></div>'
      : '');
}

const utilCancelHTML = '<button class="btn ghost" data-utilcancel="1">Cancel</button>';

/* ---- the overview -------------------------------------------------------- */

/* Why the log is not on the screen, when it is not.
 *
 * Never a word that means "wait" with nothing behind it. Ruth, 30 December,
 * sat looking at "Getting the log..." : the tables had not been made yet,
 * the API was refusing and saying exactly why, and this screen was throwing
 * that away. A screen that cannot say what went wrong is indistinguishable
 * from one that has hung. */
function utilWaitHTML(words){
  if (!UTIL.problem) return '<div class="card plain"><p class="muted">' + esc(words) + '</p></div>';
  return '<div class="card plain stack">' +
    (UTIL.setup
      ? '<h2>The log has not been set up yet</h2>' +
        '<p class="muted">Its tables have not been made in the database. Somebody has to ' +
        'run the step that makes them: the file 0030 in supabase/migrations, pasted into ' +
        'Supabase and run. Nothing else in the Hub is affected by this.</p>' +
        '<p class="dim">' + esc(UTIL.problem) + '</p>'
      : '<h2>The log could not be read</h2>' +
        '<p class="muted">' + esc(UTIL.problem) + '</p>') +
    '<button class="btn ghost" data-utilagain="1" style="align-self:flex-start">Try again</button>' +
  '</div>';
}

function utilEmptyHTML(){
  return '<div class="card plain stack"><h2>Nothing in the log yet</h2>' +
    '<div class="row"><button class="btn" data-nav="suppliers">Add a supplier</button>' +
    '<button class="btn ghost" data-nav="meters">Add a meter</button></div></div>';
}

function spendBarsHTML(spend){
  const kinds = Object.keys(spend).sort((a, b) => spend[b] - spend[a]);
  const most = kinds.length ? spend[kinds[0]] : 0;
  if (!kinds.length) return '<p class="muted">No bills have been written down yet.</p>';
  return '<div class="spendbars">' + kinds.map(k =>
    '<div class="spendbar"><span class="nm">' + esc(utilWord(k)) + '</span>' +
    '<span class="barwrap"><i class="' + esc(k) + '" style="width:' +
      (most ? Math.max(2, Math.round(spend[k] / most * 100)) : 0) + '%"></i></span>' +
    '<b>' + pounds(spend[k], true) + '</b></div>').join('') + '</div>';
}

function billChartHTML(){
  const months = billMonths(12);
  const most = months.reduce((n, m) => Math.max(n, m.pence), 0);
  if (!most) return '';
  return '<div class="card stack"><h2>What the last year cost</h2>' +
    '<p class="muted">Each bill counted in the month it ends.</p>' +
    '<div class="billchart">' + months.map(m =>
      '<span class="bcol" title="' + esc(m.label + ' ' + m.year) + ': ' + pounds(m.pence, true) + '">' +
      '<i style="height:' + Math.round(m.pence / most * 100) + '%"></i>' +
      '<small>' + esc(m.label) + '</small></span>').join('') +
    '</div></div>';
}

function viewUtility(){
  if (!UTIL.loaded || UTIL.problem) return utilWaitHTML('Getting the log…');
  const band = utilBandHTML('Utility log', '');
  if (!UTIL.meters.length && !UTIL.bills.length && !UTIL.suppliers.length) {
    return '<div class="stack">' + band + utilEmptyHTML() + '</div>';
  }

  const yearStart = shiftIso(TODAY_ISO, -365);
  const spend = spendSince(yearStart);
  const owed = billsUnpaid();
  const due = metersToRead();
  const late = owed.filter(b => b.due && b.due < TODAY_ISO);

  return '<div class="stack">' + band +
    '<div class="tiles">' +
      '<div class="tile"><small>Billed in the last year</small><b>' + pounds(totalOf(spend), true) + '</b>' +
        '<span class="dim">' + billsThatStand().length + ' bill' +
        (billsThatStand().length === 1 ? '' : 's') + ' written down</span></div>' +
      '<div class="tile' + (owed.length ? ' warn' : '') + '"><small>Not paid yet</small><b>' +
        pounds(owed.reduce((n, b) => n + b.pence, 0), true) + '</b>' +
        '<span class="dim">' + (owed.length ? owed.length + ' bill' + (owed.length === 1 ? '' : 's') +
          (late.length ? ', ' + late.length + ' past the due date' : '') : 'Everything is paid') +
        '</span></div>' +
      '<div class="tile' + (due.length ? ' warn' : '') + '"><small>Meters to read</small><b>' +
        due.length + '</b><span class="dim">' +
        (due.length ? 'Nothing for over six weeks' : 'All read recently') + '</span></div>' +
    '</div>' +

    '<div class="card stack"><h2>Where the money went</h2>' +
      '<p class="muted">The last twelve months, by utility.</p>' +
      spendBarsHTML(spend) + '</div>' +

    billChartHTML() +

    (owed.length
      ? '<div class="card stack"><h2>Waiting to be paid</h2>' +
        '<div class="utillist">' + owed.slice(0, 5).map(billRowHTML).join('') + '</div>' +
        (owed.length > 5 ? '<button class="btn ghost sm" data-nav="bills">See all the bills</button>' : '') +
        '</div>'
      : '') +

    (due.length
      ? '<div class="card stack"><h2>Nobody has read these</h2>' +
        '<div class="utillist">' + due.map(m =>
          '<article class="utilrow"><div class="row"><b>' + esc(m.name) + '</b>' + utilPill(m.utility) +
          '<span class="spacer"></span><span class="dim">Last read ' +
          esc(daysAgoWords(m.lastDaysAgo)) + '</span></div>' +
          (m.where ? '<p class="dim">' + esc(m.where) + '</p>' : '') +
          '<div class="row">' +
            '<button class="btn sm" data-utilreading="' + m.id + '">Write down a reading</button>' +
            /* A meter nobody has read is often a meter somebody typed wrong,
               so it can be put right from here rather than hunted for. */
            '<button class="btn ghost sm" data-utileditmeter="' + m.id + '">Change</button>' +
            (meterIsUsed(m.id) ? '' :
              '<button class="btn ghost sm" data-utildropmeter="' + m.id + '">Remove</button>') +
          '</div>' +
          '</article>').join('') + '</div></div>'
      : '') +
  '</div>';
}

/* ---- meters and readings ------------------------------------------------- */

function meterFormHTML(m){
  const kind = m ? m.utility : (UTIL.kinds[0] || {}).slug || '';
  return '<div class="card stack formcard">' +
    '<h2>' + (m ? 'Change ' + esc(m.name) : 'Add a meter') + '</h2>' +
    '<label class="field">What it is called<span class="dim">The name the office uses. ' +
      '“Gas, main” or “Electricity, hall”.</span>' +
      '<input id="u-m-name" maxlength="120" value="' + esc(m ? m.name : '') + '"></label>' +
    '<div class="two">' +
      kindFieldHTML('What it counts', 'u-m-kind', kind) +
      '<label class="field">Unit<span class="dim">kWh, m³, litres.</span>' +
        '<input id="u-m-unit" maxlength="20" value="' +
          esc(m ? m.unit : (UTIL_UNITS[kind] || '')) + '"></label>' +
    '</div>' +
    '<label class="field">Where it is<span class="dim">The whole reason half of this app exists. ' +
      '“Boiler room, left of the door.”</span>' +
      '<input id="u-m-where" maxlength="200" value="' + esc(m ? m.where : '') + '"></label>' +
    '<div class="two">' +
      '<label class="field">Serial number<span class="dim">MPAN, MPRN, or whatever is on the front.</span>' +
        '<input id="u-m-serial" maxlength="60" value="' + esc(m ? m.serial : '') + '"></label>' +
      '<label class="field">Who supplies it<select id="u-m-supplier">' +
        '<option value="">Nobody written down yet</option>' +
        UTIL.suppliers.map(sp => '<option value="' + sp.id + '"' +
          (m && m.supplier === sp.id ? ' selected' : '') + '>' + esc(sp.name) +
          ' · ' + esc(utilWord(sp.utility)) + '</option>').join('') +
      '</select></label>' +
    '</div>' +
    (m ? '<label class="field">Is it still there<select id="u-m-status">' +
        '<option value="in-use"' + (m.status === 'in-use' ? ' selected' : '') + '>In use</option>' +
        '<option value="gone"' + (m.status === 'gone' ? ' selected' : '') + '>Gone</option>' +
      '</select></label>' : '') +
    /* And its first reading, here, while somebody is standing in front of
       it with a torch. Leaving it empty adds the meter and nothing else. */
    (m ? '' :
      '<div class="alsoread">' +
        '<h3>What it says now</h3>' +
        '<p class="dim">If you are at the meter. Leave it empty and write a reading later.</p>' +
        readingFieldsHTML('') +
      '</div>') +
    '<div class="row"><button class="btn" data-utilsavemeter="' + (m ? m.id : 'new') + '">' +
      (m ? 'Save the changes' : 'Add the meter') + '</button>' + utilCancelHTML + '</div>' +
  '</div>';
}

/* The day, the number, the photograph and the note. Written once, because
   a reading is asked for in two places: on its own, and at the foot of the
   form that adds the meter — Ruth, 31 December: "this meter bit we need to
   add readings." Somebody adding a meter is standing in front of it. */
function readingFieldsHTML(unit){
  return '<div class="two">' +
      '<label class="field">The day<input id="u-r-on" type="date" max="' + TODAY_ISO +
        '" value="' + TODAY_ISO + '"></label>' +
      '<label class="field">What the meter says' +
        (unit ? '<span class="dim">In ' + esc(unit) + '.</span>' : '') +
        '<input id="u-r-value" inputmode="decimal" autocomplete="off" placeholder="0"></label>' +
    '</div>' +
    photoFieldHTML('A photograph of the dial') +
    '<label class="field">A note<span class="dim">Only if there is something to say.</span>' +
      '<input id="u-r-note" maxlength="200"></label>';
}

function readingFormHTML(m){
  return '<div class="card stack formcard">' +
    '<h2>A reading of ' + esc(m.name) + '</h2>' +
    (m.last ? '<p class="muted">Last read ' + esc(longDate(m.last.on)) + ' at ' +
      esc(units(m.last.value, m.unit)) + '.</p>' : '<p class="muted">The first reading of this meter.</p>') +
    readingFieldsHTML(m.unit) +
    '<div class="row"><button class="btn" data-utilsavereading="' + m.id + '">Write it down</button>' +
      utilCancelHTML + '</div>' +
  '</div>';
}

function readingsTableHTML(m){
  const list = readingsOf(m.id);
  if (!list.length) return '<p class="muted">No readings yet.</p>';
  return '<div class="utiltable readings">' +
    '<div class="hd"><span>Day</span><span>Reading</span><span>Used</span><span>A day</span><span></span></div>' +
    list.map(r => '<div class="rw' + (r.status !== 'ok' ? ' gone' : '') + '">' +
      '<span>' + esc(shortDate(r.on)) + '<small>' + esc(r.by || '') + '</small></span>' +
      '<span><b>' + esc(units(r.value, '')) + '</b></span>' +
      '<span>' + (r.used === null || r.used === undefined ? '—' : esc(units(r.used, m.unit))) + '</span>' +
      '<span>' + (r.perDay === null || r.perDay === undefined ? '—' : esc(units(r.perDay, m.unit))) + '</span>' +
      '<span class="end">' +
        (r.photo ? '<a class="linkbtn sm" href="' + esc(r.photo) + '" target="_blank" rel="noopener">Photo</a>' : '') +
        (r.status === 'ok' ? '<button class="btn ghost sm" data-utildropreading="' + r.id + '">Take out</button>' : '') +
      '</span>' +
      (r.odd ? '<p class="odd">Worth a look: ' + esc(r.odd) + '.</p>' : '') +
      (r.note ? '<p class="dim">' + esc(r.note) + '</p>' : '') +
      (r.status !== 'ok' ? '<p class="dim">Taken out' + (r.removedWhy ? ': ' + esc(r.removedWhy) : '') + '.</p>' : '') +
    '</div>').join('') + '</div>';
}

function meterCardHTML(m){
  const open = S.utilOpen === m.id;
  const changing = S.utilEdit === 'meter:' + m.id;
  if (changing) return meterFormHTML(m);
  return '<article class="card stack meter' + (m.status === 'gone' ? ' gone' : '') + '">' +
    '<div class="row"><b class="mname">' + esc(m.name) + '</b>' + utilPill(m.utility) +
      (m.status === 'gone' ? '<span class="pill flat">Gone</span>' : '') +
      '<span class="spacer"></span>' +
      '<button class="btn ghost sm" data-utileditmeter="' + m.id + '">Change</button>' +
      (meterIsUsed(m.id) ? '' :
        '<button class="btn ghost sm" data-utildropmeter="' + m.id + '">Remove</button>') +
      '</div>' +
    '<div class="meterfacts">' +
      (m.where ? '<span><small>Where</small>' + esc(m.where) + '</span>' : '') +
      (m.serial ? '<span><small>Serial</small>' + esc(m.serial) + '</span>' : '') +
      (m.supplierName ? '<span><small>Supplier</small>' + esc(m.supplierName) + '</span>' : '') +
    '</div>' +
    '<div class="lastread' + (m.lastDaysAgo === null || m.lastDaysAgo >= READING_OVERDUE_DAYS ? ' warn' : '') + '">' +
      (m.last
        ? '<b>' + esc(units(m.last.value, m.unit)) + '</b><span>Read ' + esc(daysAgoWords(m.lastDaysAgo)) +
          ', ' + esc(longDate(m.last.on)) + '</span>' +
          (m.last.perDay != null ? '<span class="dim">About ' + esc(units(m.last.perDay, m.unit)) +
            ' a day since the reading before</span>' : '')
        : '<b>No readings</b><span>Nobody has written this meter down yet</span>') +
    '</div>' +
    '<div class="row">' +
      '<button class="btn sm" data-utilreading="' + m.id + '">Write down a reading</button>' +
      (m.readings ? '<button class="btn ghost sm" data-utilopen="' + m.id + '" aria-expanded="' +
        (open ? 'true' : 'false') + '">' + (open ? 'Hide the readings' : m.readings +
        ' reading' + (m.readings === 1 ? '' : 's')) + '</button>' : '') +
    '</div>' +
    (S.utilAdd === 'reading:' + m.id ? readingFormHTML(m) : '') +
    (open ? readingsTableHTML(m) : '') +
  '</article>';
}

function kindFilterHTML(){
  return '<label class="field">Utility<select id="u-kind">' +
    kindOptionsHTML(S.utilKind, 'Everything') + '</select></label>';
}

function viewMeters(){
  if (!UTIL.loaded || UTIL.problem) return utilWaitHTML('Getting the meters…');
  const adding = S.utilAdd === 'meter';
  return '<div class="stack">' +
    utilBandHTML('Meters and readings',
      'Every meter in the building, where it is, and what it last said.',
      '<button class="btn" data-utiladd="meter">Add a meter</button>') +
    '<div class="logfilters">' + kindFilterHTML() + '</div>' +
    (adding ? meterFormHTML(null) : '') +
    (UTIL.meters.length
      ? UTIL.meters.map(meterCardHTML).join('')
      : '<div class="card plain stack"><h2>No meters yet</h2></div>') +
  '</div>';
}

/* ---- bills --------------------------------------------------------------- */

function billFormHTML(){
  const kind = S.utilKind || (UTIL.kinds[0] || {}).slug || '';
  return '<div class="card stack formcard"><h2>Add a bill</h2>' +
    '<div class="two">' +
      kindFieldHTML('What it is for', 'u-b-kind', kind) +
      '<label class="field">Who sent it<select id="u-b-supplier">' +
        '<option value="">Pick a supplier</option>' +
        UTIL.suppliers.filter(sp => sp.status === 'current').map(sp =>
          '<option value="' + sp.id + '" data-kind="' + esc(sp.utility) + '">' + esc(sp.name) +
          ' · ' + esc(utilWord(sp.utility)) + '</option>').join('') +
      '</select></label>' +
    '</div>' +
    '<div class="two">' +
      '<label class="field">From<input id="u-b-from" type="date"></label>' +
      '<label class="field">To<input id="u-b-to" type="date"></label>' +
    '</div>' +
    '<div class="two">' +
      '<label class="field">How much<span class="dim">Pounds and pence.</span>' +
        '<input id="u-b-amount" inputmode="decimal" placeholder="0.00"></label>' +
      '<label class="field">Units used<span class="dim">If the bill says. Leave it empty if not.</span>' +
        '<input id="u-b-used" inputmode="decimal"></label>' +
    '</div>' +
    '<div class="two">' +
      '<label class="field">Due by<input id="u-b-due" type="date"></label>' +
      '<label class="field">Reference<span class="dim">The number on the bill.</span>' +
        '<input id="u-b-ref" maxlength="60"></label>' +
    '</div>' +
    '<label class="field">Which meter<span class="dim">Only if it is for one. A standing ' +
      'charge for the whole site is for none.</span>' +
      '<select id="u-b-meter"><option value="">No meter in particular</option>' +
      UTIL.meters.map(m => '<option value="' + m.id + '" data-kind="' + esc(m.utility) + '">' +
        esc(m.name) + '</option>').join('') + '</select></label>' +
    photoFieldHTML('A photograph of the bill') +
    '<label class="field">A note<input id="u-b-note" maxlength="200"></label>' +
    '<div class="row"><button class="btn" data-utilsavebill="1">Add the bill</button>' +
      utilCancelHTML + '</div>' +
  '</div>';
}

function billRowHTML(b){
  const late = !b.paid && b.due && b.due < TODAY_ISO;
  const m = b.meter ? meterById(b.meter) : null;
  return '<article class="utilrow' + (b.status !== 'ok' ? ' gone' : '') + '">' +
    '<div class="row"><b>' + esc(b.supplierName || 'A supplier') + '</b>' + utilPill(b.utility) +
      '<span class="spacer"></span><b class="amount">' + pounds(b.pence) + '</b></div>' +
    '<p class="muted">' + esc(shortDate(b.from)) + ' to ' + esc(longDate(b.to)) +
      (b.used != null ? ' · ' + esc(units(b.used, m ? m.unit : '')) : '') +
      (b.reference ? ' · ' + esc(b.reference) : '') + '</p>' +
    '<div class="row">' +
      (b.status !== 'ok'
        ? '<span class="pill flat">Taken out' + (b.removedWhy ? ': ' + esc(b.removedWhy) : '') + '</span>'
        : b.paid
          ? '<span class="pill free">Paid ' + esc(shortDate(b.paid)) + '</span>'
          : '<span class="pill ' + (late ? 'gone' : 'held') + '">' +
            (b.due ? (late ? 'Was due ' : 'Due ') + esc(shortDate(b.due)) : 'Not paid') + '</span>') +
      '<span class="spacer"></span>' +
      (b.photo ? '<a class="linkbtn sm" href="' + esc(b.photo) + '" target="_blank" rel="noopener">Photo</a>' : '') +
      (b.status === 'ok' && !b.paid ? '<button class="btn sm" data-utilpaid="' + b.id + '">Mark it paid</button>' : '') +
      (b.status === 'ok' ? '<button class="btn ghost sm" data-utildropbill="' + b.id + '">Take out</button>' : '') +
    '</div>' +
    (b.note ? '<p class="dim">' + esc(b.note) + '</p>' : '') +
  '</article>';
}

function viewBills(){
  if (!UTIL.loaded || UTIL.problem) return utilWaitHTML('Getting the bills…');
  const only = S.utilBillShow === 'unpaid';
  const list = only ? billsUnpaid() : UTIL.bills;
  const owed = billsUnpaid();
  return '<div class="stack">' +
    utilBandHTML('Bills', 'What the church was charged, and whether it has been paid.',
      '<button class="btn" data-utiladd="bill">Add a bill</button>') +
    '<div class="logfilters">' + kindFilterHTML() +
      '<label class="field">Show<select id="u-billshow">' +
        '<option value="all"' + (only ? '' : ' selected') + '>Every bill</option>' +
        '<option value="unpaid"' + (only ? ' selected' : '') + '>Not paid yet</option>' +
      '</select></label></div>' +
    (S.utilAdd === 'bill' ? billFormHTML() : '') +
    (owed.length && !only
      ? '<p class="muted">' + owed.length + ' bill' + (owed.length === 1 ? '' : 's') +
        ' still to pay, ' + pounds(owed.reduce((n, b) => n + b.pence, 0), true) + ' in all.</p>'
      : '') +
    (list.length
      ? '<div class="utillist">' + list.map(billRowHTML).join('') + '</div>'
      : '<div class="card plain"><p class="muted">' +
        (only ? 'Every bill in the log has been paid.' : 'No bills written down yet.') +
        '</p></div>') +
  '</div>';
}

/* ---- suppliers ----------------------------------------------------------- */

function supplierFormHTML(sp){
  return '<div class="card stack formcard">' +
    '<h2>' + (sp ? 'Change ' + esc(sp.name) : 'Add a supplier') + '</h2>' +
    '<div class="two">' +
      '<label class="field">Who they are<input id="u-s-name" maxlength="120" value="' +
        esc(sp ? sp.name : '') + '"></label>' +
      kindFieldHTML('What they supply', 'u-s-kind', sp ? sp.utility : (UTIL.kinds[0] || {}).slug || '') +
    '</div>' +
    '<div class="two">' +
      '<label class="field">Account number<span class="dim">What to quote on the phone.</span>' +
        '<input id="u-s-account" maxlength="60" value="' + esc(sp ? sp.account : '') + '"></label>' +
      '<label class="field">Phone<input id="u-s-phone" maxlength="40" value="' +
        esc(sp ? sp.phone : '') + '"></label>' +
    '</div>' +
    '<label class="field">Email<input id="u-s-email" maxlength="120" value="' +
      esc(sp ? sp.email : '') + '"></label>' +
    '<label class="field">A note<input id="u-s-note" maxlength="200" value="' +
      esc(sp ? sp.note : '') + '"></label>' +
    (sp ? '<label class="field">Are they still the supplier<select id="u-s-status">' +
        '<option value="current"' + (sp.status === 'current' ? ' selected' : '') + '>Yes, current</option>' +
        '<option value="ended"' + (sp.status === 'ended' ? ' selected' : '') + '>No, ended</option>' +
      '</select></label>' : '') +
    '<div class="row"><button class="btn" data-utilsavesupplier="' + (sp ? sp.id : 'new') + '">' +
      (sp ? 'Save the changes' : 'Add the supplier') + '</button>' + utilCancelHTML + '</div>' +
  '</div>';
}

function viewSuppliers(){
  if (!UTIL.loaded || UTIL.problem) return utilWaitHTML('Getting the suppliers…');
  return '<div class="stack">' +
    utilBandHTML('Suppliers', 'Who sends each bill, and the account number to quote.',
      '<button class="btn" data-utiladd="supplier">Add a supplier</button>') +
    '<div class="logfilters">' + kindFilterHTML() + '</div>' +
    (S.utilAdd === 'supplier' ? supplierFormHTML(null) : '') +
    (UTIL.suppliers.length
      ? UTIL.suppliers.map(sp => S.utilEdit === 'supplier:' + sp.id ? supplierFormHTML(sp) :
          '<article class="card stack supplier' + (sp.status === 'ended' ? ' gone' : '') + '">' +
          '<div class="row"><b class="mname">' + esc(sp.name) + '</b>' + utilPill(sp.utility) +
            (sp.status === 'ended' ? '<span class="pill flat">Ended</span>' : '') +
            '<span class="spacer"></span>' +
            '<button class="btn ghost sm" data-utileditsupplier="' + sp.id + '">Change</button>' +
            (supplierIsUsed(sp.id) ? '' :
              '<button class="btn ghost sm" data-utildropsupplier="' + sp.id + '">Remove</button>') +
            '</div>' +
          '<div class="meterfacts">' +
            (sp.account ? '<span><small>Account</small>' + esc(sp.account) + '</span>' : '') +
            (sp.phone ? '<span><small>Phone</small>' + esc(sp.phone) + '</span>' : '') +
            (sp.email ? '<span><small>Email</small>' + esc(sp.email) + '</span>' : '') +
          '</div>' +
          (sp.note ? '<p class="dim">' + esc(sp.note) + '</p>' : '') +
          '</article>').join('')
      : '<div class="card plain stack"><h2>No suppliers yet</h2></div>') +
  '</div>';
}

const VIEWS = {
  hub:viewHub,
  invite:viewInvite, ask:viewAsk, calendar:viewCalendar,
  pray:viewPray, prayer:viewPrayer,
  register:viewRegister, myday:viewMyRegister,
  rooms:viewRooms, mine:viewMine, book:viewBook, scan:viewScan,
  requests:viewRequests, codes:viewCodes, config:viewConfig, logs:viewLogs,
  /* The Utility log. */
  utility:viewUtility, meters:viewMeters, bills:viewBills, suppliers:viewSuppliers
};

/* ================= the calendar ===========================================
   The week as a notice board: the room, the time, and what the room is for.
   Everybody gets the same seven columns, and one link anybody can open — so
   the calendar can go on the wall or in a group chat without an account.
   What it never carries is a name or a scan, which is the same rule the rest
   of the portal keeps.                                                      */
function calendarItemHTML(b, pub){
  const scan = !pub && canSeeScan(b);
  const running = b.from <= S.now && b.to > S.now && (b.when || S.dayLabel) === S.dayLabel;
  /* A meeting that has ended is not in use, whatever its status still says,
     and the room it was in is free.

     What it says instead is what happened. Ruth, 15 December: "instead of
     showing finished, show if they were late, absent or present, red,
     orange, green." Present is green, late is amber, absent is red, which
     is the order they matter in: a room held and nobody there is worse than
     a room used ten minutes late.

     markFor is the register's own working out, so the calendar and the
     register cannot come to different answers about the same meeting. A
     booking still marked 'booked' when its hour has gone is one nobody ever
     scanned, which is absent.

     It is scan information, so it keeps the rule the rest of the portal
     keeps: only somebody allowed to see the scan sees it. The public
     calendar shows the hour and the room and nothing else. */
  const over = hasFinished(b);
  const went = over && scan && b.status !== 'pending'
    ? (markFor(b) === 'attended' ? 'present' : markFor(b) === 'late' ? 'late' : 'absent')
    : null;
  const tone = b.status === 'pending'  ? 'wait'
             : went === 'present' ? 'came'
             : went === 'late'    ? 'lately'
             : went === 'absent'  ? 'missed'
             : over               ? 'gone'
             : b.status === 'released' ? 'gone'
             : scan && b.status === 'in-use' ? 'inuse'
             : scan && running ? 'held' : 'book';
  /* one word each, because a column is only so wide — the legend says the rest */
  const say = b.status === 'pending'  ? 'waiting'
            : went ? went
            : over ? ''
            : b.status === 'released' ? 'released'
            : scan && b.status === 'in-use' ? 'in use'
            : scan && running ? 'not scanned' : '';
  /* Who made it. Ruth, 21 December: "we dont know who created that meeting,
     it should be a side small sentence of who made the meeting (admin should
     only see this)" — and, of the person who made it, "just put 'made by
     you' ... admin and themselves should see their meeting".

     So the office sees a name on every meeting, and everybody else sees only
     that their own is their own. Nobody is told who booked somebody else's
     room, which is the rule the rest of the calendar keeps, and the shared
     link carries no names at all: it has no reader to be. */
  const made = pub ? ''
             : b.byMe ? 'made by you'
             : (isAdmin() && b.by) ? 'made by ' + b.by
             : '';
  /* An ask the office has not answered is pressable, and opens its three
     answers right there. Ruth, 26 December: "You won't need to leave the
     calendar." Everything else on the week is still a plain block. */
  const answerable = !pub && isAdmin() && b.status === 'pending';
  /* two lines, or three with a name on it: the time, then the room and what
     it is for, then who made it */
  return '<' + (answerable ? 'button' : 'div') + ' class="cev ' + tone +
      (answerable ? ' askable' : '') + '"' +
      (answerable ? ' data-answeropen="' + b.id + '" aria-expanded="' +
        (S.answerOpen === b.id ? 'true' : 'false') + '"' : '') + '>' +
    '<span class="cvt tnum">' + hhmm(b.from) + '–' + hhmm(b.to) +
      (say ? '<i>' + say + '</i>' : '') + '</span>' +
    /* A room that has been retired keeps everything booked into it, so its
       meetings stay on the calendar. Saying only the name leaves somebody
       reading their week with no idea the room has gone. Ruth, 21 December:
       "the room is deleted, no more a room, but its still there". */
    '<span class="cvr"><b>' + esc(roomName(b.room)) + '</b>' +
    '<span class="cvw">' + esc(b.dept) + (b.repeat ? ' · weekly' : '') + '</span></span>' +
    /* Ruth, 21 December, at a chip that said "retired": "what does that even
       mean". It is the word the code uses for taking a room out, and no sort
       of word to read on a calendar. It says what happened instead. */
    (roomIsGone(b.room)
      ? '<span class="cvby">This room is closed.</span>' : '') +
    /* Its own line in the corner, small. Beside the name it squeezed "Prayer
       Meeting" down to "Prayer Meeti..." and wrapped itself over two lines.
       Ruth, 21 December: "make this more smaller and at the corner". */
    (made ? '<span class="cvby">' + esc(made) + '</span>' : '') +
  '</' + (answerable ? 'button' : 'div') + '>';
}
/* Answering an ask without leaving the week.
 *
 * Ruth, 26 December: "Click the amber booking and get three options
 * immediately. You won't need to leave the calendar."
 *
 * The same two answers the Approvals screen gives, and the same note box,
 * opened under the booking that was pressed. Approvals stays as the list of
 * everything outstanding; this is for the one in front of you.
 */
function answerPanelHTML(b){
  return '<div class="cvanswer" data-keepopen="1">' +
    '<span class="dim">' + esc(b.by || 'Somebody') + ' asked for this.</span>' +
    answerNoteHTML('data-bookingnote', b.id) +
    '<div class="row">' +
      '<button class="btn sm" data-approvelater="' + b.id + '">Approve</button>' +
      '<button class="btn danger sm" data-declinelater="' + b.id + '">Decline</button>' +
      '<button class="btn ghost sm" data-answeropen="">Close</button>' +
    '</div></div>';
}

/* Putting a booking straight into the week.
 *
 * Ruth, 26 December: "Click an empty space on the calendar and a small box
 * appears. You only need to enter: Room, Finish time, What the booking is
 * for, Who it is for (optional). Then press Add. The booking is
 * automatically approved because you're an admin."
 *
 * The start is already filled in, so the finish is the only time to think
 * about. What it is for is required, because that word is what everybody
 * else sees against the room. On a phone there is nothing to point at, so
 * the plus sits in the day's heading, which is where it is on a laptop too.
 */
function quickAddHTML(iso){
  const q = S.quick || {};
  /* Ruth's rule, from the Come and pray screen on 22 December: "if theres no
     room say theres no room so the user knows". An empty picker above an Add
     button is a box that can only fail. */
  if (!ROOMS.length) {
    return '<div class="cvquick" data-keepopen="1">' +
      '<b class="boxname">' + esc(longDate(iso)) + '</b>' +
      '<p class="muted">There are no rooms to book. Add one on the Rooms screen ' +
      'and this works again.</p>' +
      '<div class="row"><button class="btn ghost sm" data-quickopen="">Close</button></div>' +
    '</div>';
  }
  return '<div class="cvquick" data-keepopen="1">' +
    '<b class="boxname">' + esc(longDate(iso)) + '</b>' +
    (q.said ? '<div class="note bad">' + esc(q.said) + '</div>' : '') +
    '<label class="field">Room' +
      '<select id="q-room">' + ROOMS.map(r =>
        '<option value="' + esc(r.id) + '"' + (q.room === r.id ? ' selected' : '') + '>' +
        esc(r.name) + '</option>').join('') + '</select></label>' +
    '<div class="row">' +
      '<label class="field">From' + timeOptionsHTML('q-from', q.from) + '</label>' +
      '<label class="field">Until' + timeOptionsHTML('q-to', q.to) +
        lengthNote(q.from, q.to) + '</label>' +
    '</div>' +
    '<label class="field">What it is for' +
      '<input id="q-dept" list="deptlist" autocomplete="off" maxlength="40" ' +
      'placeholder="Youth, Alpha, a wedding rehearsal" value="' + esc(q.dept || '') + '"></label>' +
    '<label class="field">Who it is for, if anybody' +
      '<input id="q-holder" list="peoplelist" autocomplete="off" maxlength="40" ' +
      'placeholder="Write a name" value="' + esc(q.holder || '') + '"></label>' +
    datalistsHTML() +
    '<div class="row"><button class="btn sm" id="btn-quickadd">Add</button>' +
      '<button class="btn ghost sm" data-quickopen="">Cancel</button></div>' +
    '<p class="dim">It is booked straight away, because you are the office.</p>' +
  '</div>';
}

function calendarPrayerHTML(p){
  return '<div class="cev prayer"><span class="cvt tnum">' + hhmm(p.from) + '\u2013' + hhmm(p.to) +
    (p.waiting ? '<i>waiting</i>' : '') + '</span>' +
    '<span class="cvr"><b>' + esc(roomName(p.room)) + '</b><span class="cvw">Prayer</span></span></div>';
}
const calEarlierWords = n => S.calEarlier ? 'Hide the days that have gone'
  : 'Show earlier this week' + (n ? ', ' + n + (n === 1 ? ' booking' : ' bookings') : '');
function calendarGridHTML(scope, pub, iso){
  /* Only the office answers an ask or adds a booking from here, and never
     through a shared link, which has no reader to be anybody. */
  const office = !pub && isAdmin();
  const week = calendarWeek(scope, pub, iso);
  /* On a phone the days are one under the other, so by Friday today was four
     screens down. The days that have gone fold away there, and come back when
     they are asked for. A computer shows all seven, as it did. */
  const thisWeek = week.some(d => d.day.iso === TODAY_ISO);
  const over = d => thisWeek && d.day.iso < TODAY_ISO;
  const prayer = d => pub ? [] : calendarPrayer(d.day.iso, scope);
  const earlier = week.filter(over).reduce((n, d) => n + d.items.length, 0);
  return (week.some(over) ? '<button class="btn ghost calearlier" data-calearlier="' + earlier + '" aria-expanded="' +
      (S.calEarlier ? 'true' : 'false') + '">' + calEarlierWords(earlier) + '</button>' : '') +
    '<div class="cal' + (S.calEarlier ? '' : ' fromtoday') + '">' + week.map(d =>
    '<div class="calday' + (d.day.iso === TODAY_ISO ? ' today' : over(d) ? ' dayover' : '') + '">' +
      '<div class="calhd"><b>' + d.day.key + '</b><span class="tnum">' + d.day.num + ' ' + d.day.mon + '</span>' +
      (d.day.iso === TODAY_ISO ? '<i>today</i>' : '') +
      (office ? '<span class="spacer"></span>' +
        '<button class="dayadd" data-quickopen="' + d.day.iso + '" ' +
        'title="Add a booking on ' + esc(longDate(d.day.iso)) + '" ' +
        'aria-label="Add a booking on ' + esc(longDate(d.day.iso)) + '">+</button>' : '') +
      '</div>' +
      (d.items.length || prayer(d).length ? d.items.concat(prayer(d)).sort((a, b) => a.from - b.from).map(b =>
          b.prayer ? calendarPrayerHTML(b) :
          calendarItemHTML(b, pub) +
          (office && b.status === 'pending' && S.answerOpen === b.id
            ? answerPanelHTML(b) : '')).join('')
                      : '<div class="calnone">—</div>') +
      (office && S.quickDay === d.day.iso ? quickAddHTML(d.day.iso) : '') +
    '</div>').join('') + '</div>';
}
/* The share sheet the phone or the laptop already has: WhatsApp, AirDrop,
   Messages, Mail, Files. If the browser has no share sheet, the same button
   copies the link instead — it never leaves somebody with nothing.         */
const SHARE_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" ' +
  'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="M12 3v12M12 3 8 7M12 3l4 4"/>' +
  '<path d="M5 11v8a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-8"/></svg>';

function shareCalendarHTML(){
  const scope = calendarScope();
  const mine = scope.kind === 'person';
  const url = calendarUrl(scope);
  const days = weekOf(S.calDay || TODAY_ISO);
  const subject = mine ? 'My room bookings at Spurgeons Road' : 'Room calendar for Spurgeons Road';
  const body = (mine ? 'Here are the rooms I have booked this week.' :
    'Here is the room calendar for Spurgeons Road, ' + shortDate(days[0]) + ' to ' +
    shortDate(days[6]) + '.') + '\n\n' + url + '\n\nIt needs no account and it is read only.\n';
  return '<div class="card stack topline"><div class="row"><h2>Share this calendar</h2>' +
    '<span class="spacer"></span><span class="pill flat">read only</span>' +
    '<button class="btn ghost sm" data-toggleshare="1">Hide</button></div>' +
    '<p class="muted">' + (mine
      ? 'One link to the week you are looking at. Your own meetings, nobody else\u2019s. '
      : 'One link to the whole building\u2019s week, for the noticeboard or a group chat. ') +
    '</p>' +
    (!url
      ? '<div class="row"><button class="btn" data-makecal="1">Make a link</button></div>'
      : '<div class="invite"><span class="qrbox sm" data-qrcal="1"></span>' +
      '<span class="iv"><code class="ivurl">' + esc(url) + '</code>' +
      '<span class="row"><button class="btn shareb" data-sharecal="1">' + SHARE_ICON + 'Share</button>' +
      '<button class="btn ghost sm" data-copycal="1">Copy the link</button>' +
      '<button class="btn ghost sm" data-stopcal="1">Stop it</button>' +
      '<a class="btn ghost sm" href="mailto:?subject=' + encodeURIComponent(subject) +
        '&body=' + encodeURIComponent(body) + '">Email it</a>' +
      '<button class="btn ghost sm" data-opencal="1">See what they see</button></span></span></div>') +
    '</div>';
}

function viewCalendar(){
  const scope = calendarScope();
  const mine = scope.kind === 'person';
  const day = S.calDay || TODAY_ISO;
  const days = weekOf(day);
  const thisWeek = days.indexOf(TODAY_ISO) >= 0;
  const week = calendarWeek(scope, false, day);
  const total = week.reduce((n, d) => n + d.items.length, 0);
  const waiting = week.reduce((n, d) => n + d.items.filter(b => b.status === 'pending').length, 0);
  const prayers = week.reduce((n, d) => n + calendarPrayer(d.day.iso, scope).length, 0);
  const span = shortDate(days[0]) + ' – ' + shortDate(days[6]) +
    (dateOf(days[0]).getFullYear() !== dateOf(TODAY_ISO).getFullYear()
      ? ' ' + dateOf(days[0]).getFullYear() : '');
  const prev = shiftIso(days[0], -7), next = shiftIso(days[0], 7);

  return '<div class="stack">' +
    '<div class="dashhead"><div class="band"><h1>' + (mine ? 'My calendar' : 'Calendar') + '</h1><p class="sub">' +
    total + ' booking' + (total === 1 ? '' : 's') + (thisWeek ? ' this week' : ' that week') +
    (waiting ? ', ' + waiting + ' waiting for the office' : '') +
    (prayers ? ', and ' + prayers + (prayers === 1 ? ' time' : ' times') + ' of prayer' : '') + '.</p></div>' +
    '<span class="spacer"></span>' +
    '<button class="btn ' + (S.showShare ? '' : 'ghost ') + 'shareb" data-toggleshare="1" ' +
    'aria-expanded="' + (S.showShare ? 'true' : 'false') + '">' + SHARE_ICON +
    (S.showShare ? 'Hide sharing' : 'Share') + '</button></div>' +

    /* any week the building has had, and any week it is booked for \u2014 for
       everybody, not only the office                                        */
    '<div class="card plain daypick">' +
      '<button class="btn ghost sm" data-calday="' + prev + '"' +
        (prev < EARLIEST_ISO() ? ' disabled' : '') + '>' + arrow('left') + esc(shortDate(prev)) + '</button>' +
      '<span class="dpnow"><b>' + esc(span) + '</b>' +
        '<span>' + (thisWeek ? 'this week' : longDate(days[0]).replace(/^\w+ /, 'week of ')) + '</span></span>' +
      '<button class="btn ghost sm" data-calday="' + next + '"' +
        (next > shiftIso(LATEST_ISO(), 6) ? ' disabled' : '') + '>' + esc(shortDate(next)) + arrow('right') + '</button>' +
      '<span class="spacer"></span>' +
      (thisWeek ? '' : '<button class="btn ghost sm" data-calday="' + TODAY_ISO + '">This week</button>') +
      '<button class="btn' + (S.pickOpen ? '' : ' ghost') + ' sm" data-pickopen="1" aria-expanded="' +
        (S.pickOpen ? 'true' : 'false') + '">' + (S.pickOpen ? 'Close the calendar' : 'Pick a day') + '</button>' +
    '</div>' +
    (S.pickOpen ? '<div class="card stack">' + datePickerHTML(day) + '</div>' : '') +

    (total || (prayers && !isAdmin())
      ? calendarGridHTML(scope, false, day) +
        '<div class="row" style="gap:16px">' +
          '<span class="row" style="gap:6px"><i class="dot booked"></i>' +
            '<span class="dim">booked or in use</span></span>' +
          '<span class="row" style="gap:6px"><i class="dot waiting"></i><span class="dim">waiting for the office</span></span>' +
          /* only worth saying where a meeting has actually been and gone */
          (/\b(present|late|absent)\b/.test(calendarGridHTML(scope, false, day))
            ? '<span class="row" style="gap:6px"><i class="dot free"></i><span class="dim">present</span></span>' +
              '<span class="row" style="gap:6px"><i class="dot held"></i><span class="dim">late</span></span>' +
              '<span class="row" style="gap:6px"><i class="dot away"></i><span class="dim">absent</span></span>'
            : '') +
        '</div>'
      /* A week with nothing in it used to draw no grid at all, and the plus
         for adding a booking lives on the grid. So the one thing the office
         most wants on an empty week was the one thing an empty week could
         not show. Ruth, 26 December: "still cant see the plus button on the
         calendar." She had cleared the diary, so she had no week that could
         ever have one. The office gets the seven days whether or not
         anything is in them. */
      : isAdmin()
      ? '<div class="card plain stack"><h2>Nothing ' + (prayers ? 'booked ' : '') + 'in ' +
          (thisWeek ? 'your week' : 'that week') + '</h2>' +
        '<p class="muted">Add one with the + on any day below.</p></div>' +
        calendarGridHTML(scope, false, day)
      : '<div class="card plain stack"><h2>Nothing in ' + (thisWeek ? 'your week' : 'that week') + '</h2>' +
        (ROOMS.length
          ? '<button class="btn" data-nav="book">Request a room</button>' : '') + '</div>') +
    /* the sharing block is folded away until it is wanted \u2014 a page of bookings
       should be a page of bookings                                          */
    (S.showShare ? shareCalendarHTML() : '') +
  '</div>';
}

/* The same week, for somebody who opened the shared link and has no account. */
/* The calendar a shared link opens.
 *
 * Whoever opens it has no account and no data, so it is drawn from what the
 * API sent and nothing else. The API decides what that is: the room, the time
 * and what the room is for — never a name, never a scan, and never anything
 * still waiting for the office. There is nothing to strip out here, and so
 * nothing to forget to strip.
 */
function publicCalendarHTML(out){
  const days = (out && out.days) || [];
  const byDay = {};
  for (const d of days) (byDay[d.on] = byDay[d.on] || []).push(d);
  const dates = Object.keys(byDay).sort();

  return '<div class="row" style="margin-bottom:14px">' +
      '<img class="mark-block" src="kharis-logo.png" alt="">' +
      '<div style="flex:1 1 auto;min-width:0"><h1 style="font-size:var(--t-page)">Room calendar</h1>' +
      '<p class="muted">Spurgeons Road \u00b7 ' + days.length + ' booking' +
      (days.length === 1 ? '' : 's') + ' \u00b7 ' +
      esc((out && out.shows) || 'the whole building') + '</p></div></div>' +
    (dates.length
      ? '<div class="stack">' + dates.map(on =>
          '<div class="card stack"><h2>' + esc(longDate(on)) +
          (on === (out && out.today) ? ' \u00b7 today' : '') + '</h2>' +
          byDay[on].map(d =>
            '<div class="row"><b style="min-width:150px">' + esc(d.room) + '</b>' +
            '<span class="tnum">' + hhmm(d.from) + '\u2013' + hhmm(d.to) +
            (d.endsNextDay ? ' <span class="dim">next day</span>' : '') + '</span>' +
            '<span class="spacer"></span><span class="muted">' + esc(d.dept) + '</span></div>').join('') +
          '</div>').join('') + '</div>'
      : '<div class="note">Nothing is booked in the weeks this link covers.</div>') +
    '<p class="dim" style="margin-top:16px">Read only, and updated the moment a booking changes.</p>';
}

/* ================= the register ==========================================
   SEAtS's own line about rooms: "there are no rooms" usually means the rooms
   are booked, not used. So the register records a check-in at the door, and a
   booking with no check-in is an exception to review — never a claim that the
   room went unused.                                                          */
function filterBarHTML(f, total, shown){
  return '<div class="filters">' +
    '<input id="r-q" type="search" aria-label="Search the register" placeholder="Search room, group or person" value="' + esc(f.q) + '" autocomplete="off">' +
    '<select id="r-mark" aria-label="Show bookings with this mark"><option value="">Every mark</option>' +
      Object.keys(MARKS).map(k => '<option value="' + k + '"' + (f.mark === k ? ' selected' : '') + '>' +
        esc(MARKS[k].aria) + '</option>').join('') + '</select>' +
    '<select id="r-room" aria-label="Show bookings in this room"><option value="">Every room</option>' +
      ROOMS.map(r => '<option value="' + r.id + '"' + (f.room === r.id ? ' selected' : '') + '>' +
        esc(r.name) + '</option>').join('') + '</select>' +
    (f.q || f.mark || f.room ? '<button class="btn ghost sm" id="btn-clearfilter">Clear</button>' : '') +
    '<span class="count">' + (shown < total ? shown + ' of ' + total : total + ' booking' + (total === 1 ? '' : 's')) + '</span>' +
  '</div>';
}

/* Everything the portal knows about one booking. Any row opens, whatever its
   mark — a scheduled one has as much to say as an absent one. */
function bookingDetailHTML(b, isToday){
  /* The room may not be in the building any more. A retired room keeps its
     bookings — that is the whole reason a room is retired rather than
     deleted — so this has to open for one, and it used to throw on r.name and
     take the whole screen down with it. Ruth, 12 December: "when i press the
     booking im meant to see the details thats why this is there."
     Her first row read 'hb' rather than 'Hall B', which is roomName falling
     back to the slug, which is what a missing room looks like. */
  const r = roomById(b.room), k = markFor(b);
  const mins = b.checkInAt != null ? b.checkInAt - b.from : null;
  const who = personByName(b.by);
  const row = (label, value) => value
    ? '<div class="dt"><span>' + esc(label) + '</span><b>' + value + '</b></div>' : '';
  const plan = b.series ? SERIES.find(x => x.id === b.series) : null;
  const req = b.fromRequest ? REQUESTS.find(x => x.id === b.fromRequest) : null;
  return '<div class="regdetail">' +
    '<div class="dtgrid">' +
      row('Room', esc(roomName(b.room)) +
          (r ? ' <span class="dim">' + r.seats + ' seats</span>'
             : ' <span class="dim">no longer one of our rooms</span>')) +
      row('What it is for', esc(b.dept)) +
      row('Day', esc(b.when || longDate(S.regDay || TODAY_ISO))) +
      row('Time', hhmm(b.from) + ' – ' + hhmm(b.to) + ' <span class="dim">' +
          (Math.round((b.to - b.from) / 6) / 10) + ' hours</span>') +
      row('Booked by', esc(bookerName(b)) + (who && ROLE_LABEL[who.role] ? ' <span class="dim">' + esc(ROLE_LABEL[who.role].toLowerCase()) + '</span>' : '')) +
      row('Holder of the meeting', b.holder ? esc(b.holder) : '') +
      row('Also named on it', (b.guests || []).length ? (b.guests || []).map(esc).join(', ') : '') +
      row('Mark', markPill(k)) +
      row('Checked in', b.checkInAt != null
          ? hhmm(b.checkInAt) + (mins > S.graceMin ? ' <span class="dim">' + mins + ' minutes after the start</span>' : '')
          : (k === 'absent' ? '<span class="dim">nobody scanned</span>' : '<span class="dim">not yet</span>')) +
      row('Approved by', b.approvedBy ? esc(b.approvedBy) : (req && req.ruledBy ? esc(req.ruledBy) : '')) +
      row('Repeats', b.repeat ? 'every week' : '') +
      row('Part of a plan', plan ? esc(plan.dept) + ', every ' + esc(plan.weekday) + ' for ' + plan.weeks + ' weeks' : '') +
    '</div>' +
    (req && req.detail ? '<p class="reqdetail">“' + esc(req.detail) + '”</p>' : '') +
    (req && req.note ? '<p class="dim">Office note: “' + esc(req.note) + '”</p>' : '') +
    '<div class="row">' +
      (isToday && unlockedFor(b)
        ? '<button class="btn ghost sm" data-invite="' + b.id + '">Invite somebody</button>' : '') +
      (isToday ? '<button class="btn ghost sm" data-edit="' + b.id + '">Change</button>' : '') +
      '<button class="btn danger sm" data-regdel="' + b.id + '">Cancel this booking</button>' +
    '</div>' +
    (S.openInvite === b.id && unlockedFor(b) ? inviteBlockHTML(b) : '') +
  '</div>';
}

/* Nothing is selected most of the time, so the strip only speaks up when it is. */
function selectionBarHTML(shown){
  const ids = shown.map(b => b.id);
  const picked = ids.filter(id => S.regSel[id]);
  const all = ids.length > 0 && picked.length === ids.length;
  /* Only today's can still be put right, which is the rule on the row too. */
  const missed = (S.regDay || TODAY_ISO) === TODAY_ISO
    ? shown.filter(b => S.regSel[b.id] && markFor(b) === 'absent').map(b => b.id) : [];
  return '<div class="selbar' + (picked.length ? ' on' : '') + '">' +
    '<label class="rpick"><input type="checkbox" id="r-all"' + (all ? ' checked' : '') +
      ' aria-label="Select every booking shown"></label>' +
    (picked.length
      ? '<b>' + picked.length + ' selected</b>' +
        '<span class="spacer"></span>' +
        '<button class="btn ghost sm" id="btn-selnone">Clear</button>' +
        (missed.length ? '<button class="btn ghost sm" id="btn-selattend" data-ids="' + missed.join(',') +
          '">Mark ' + missed.length + ' present</button>' : '') +
        '<button class="btn danger sm" id="btn-seldel">Cancel ' + picked.length +
          ' booking' + (picked.length === 1 ? '' : 's') + '</button>'
      : '<span class="dim">Select all, or press a booking to open it</span>') +
  '</div>';
}

/* ---- a month, to go back through ----------------------------------------
   The portal's own calendar rather than the browser's: seven columns, a dot
   under any day that had bookings, and nothing clickable outside the year the
   building keeps.                                                          */
function datePickerHTML(selected){
  const sel = dateOf(selected);
  const open = dateOf(S.pickMonth || (selected.slice(0,7) + '-01'));
  const y = open.getFullYear(), m = open.getMonth();
  const first = new Date(y, m, 1);
  const lead = (first.getDay() + 6) % 7;                 // weeks start on Monday
  const days = new Date(y, m + 1, 0).getDate();
  const earliest = EARLIEST_ISO(), latest = LATEST_ISO();

  let cells = '';
  for (let i = 0; i < lead; i++) cells += '<span class="pday blank"></span>';
  for (let d = 1; d <= days; d++){
    const iso = y + '-' + pad2(m + 1) + '-' + pad2(d);
    const off = iso > latest || iso < earliest;
    /* On the log a dot means something was recorded that day, which the
       record answers; everywhere else it means something was booked. */
    const has = !off && (S.page === 'calendar'
      ? calendarDay(iso, calendarScope(), false).length > 0
      : S.page === 'logs' ? LOG_DAYS.indexOf(iso) >= 0
      : hasBookingsOn(iso));
    cells += '<button class="pday' + (iso === selected ? ' sel' : '') +
      (iso === TODAY_ISO ? ' today' : '') + (has ? ' has' : '') + '"' +
      (off ? ' disabled' : ' data-pickday="' + iso + '"') + '>' + d + '</button>';
  }
  const prev = isoOf(new Date(y, m - 1, 1)), next = isoOf(new Date(y, m + 1, 1));
  return '<div class="picker">' +
    '<div class="pickhead">' +
      '<button class="btn ghost sm" data-pickmonth="' + prev + '"' +
        (isoOf(new Date(y, m, 0)) < earliest ? ' disabled' : '') + ' aria-label="The month before">' + arrow('left') + '</button>' +
      '<b>' + MONTHS[m] + ' ' + y + '</b>' +
      '<button class="btn ghost sm" data-pickmonth="' + next + '"' +
        (isoOf(new Date(y, m + 1, 1)) > latest ? ' disabled' : '') + ' aria-label="The month after">' + arrow('right') + '</button>' +
      '<span class="spacer"></span>' +
      '<button class="btn ghost sm" data-pickday="' + TODAY_ISO + '">Today</button>' +
    '</div>' +
    '<div class="pgrid">' + ['M','T','W','T','F','S','S'].map(d =>
      '<span class="pdow">' + d + '</span>').join('') + cells + '</div>' +
    '<p class="dim">A dot means something ' +
    (S.page === 'logs' ? 'was recorded that day. ' : 'was booked that day. ') +
    (S.page === 'calendar' ? 'Picking one opens its week. ' : '') +
    'The portal keeps ' + HISTORY_DAYS() + ' days.</p></div>';
}

function viewRegister(){
  const f = S.reg;
  const day = S.regDay || TODAY_ISO;
  const isToday = day === TODAY_ISO;
  const matched = filterBookings(bookingsOn(day).slice().sort((a,b) => a.from - b.from), f);
  const shown = matched.slice(0, f.limit);

  // one block per person who booked something — nobody else appears
  const people = [];
  shown.forEach(b => {
    const who = bookerName(b);
    let g = people.find(p => p.name === who);
    if (!g){ g = { name:who, rows:[] }; people.push(g); }
    g.rows.push(b);
  });
  const tally = (rows, k) => rows.filter(b => markFor(b) === k).length;
  people.sort((a, b) => (tally(b.rows,'absent') - tally(a.rows,'absent')) || a.name.localeCompare(b.name));

  const block = g => {
    const att = tally(g.rows,'attended'), late = tally(g.rows,'late'), abs = tally(g.rows,'absent');
    return '<div class="regblock">' +
      '<div class="regwho"><span class="avatar sm">' +
        esc(initialsOf(g.name)) + '</span>' +
        '<b>' + esc(g.name) + '</b><span class="spacer"></span>' +
        (att  ? '<span class="chip ok">' + att  + ' present</span>' : '') +
        (late ? '<span class="chip warn">' + late + ' late</span>' : '') +
        (abs  ? '<span class="chip away">' + abs  + ' absent</span>' : '') +
      '</div>' +
      '<div class="reg">' + g.rows.map(b => {
        const k = markFor(b), running = isToday && b.from <= S.now && b.to > S.now;
        const mins = b.checkInAt != null ? b.checkInAt - b.from : null;
        const open = S.regOpen === b.id, picked = !!S.regSel[b.id];
        /* The whole row opens it, not only the two buttons inside it. The
           screen says 'press a booking to open it', and until 12 December
           pressing the mark, or the space beside it, or anywhere that was
           not one of those buttons did nothing at all. Ruth: "when i press
           one of the bookings, its still not working i cant see any
           details." */
        return '<div class="regrow' + (k === 'absent' ? ' exception' : running ? ' now' : '') +
          (open ? ' open' : '') + (picked ? ' picked' : '') +
          '" data-rowopen="' + b.id + '">' +
          '<label class="rpick"><input type="checkbox" data-regsel="' + b.id + '"' +
            (picked ? ' checked' : '') + ' aria-label="Pick this booking"></label>' +
          /* the row itself opens it — any booking, whatever its mark */
          '<button class="rbody" data-regopen="' + b.id + '" aria-expanded="' + (open ? 'true' : 'false') + '">' +
            '<span class="rt"><b>' + hhmm(b.from) + '</b>' + hhmm(b.to) +
              (running && k !== 'absent' ? '<span class="rnow">now</span>' : '') + '</span>' +
            '<span class="rr"><b>' + esc(roomName(b.room)) + '</b>' +
            '<span>' + esc(b.dept) +
            (b.checkInAt != null && (k === 'attended' || k === 'late')
              ? ' · in at ' + hhmm(b.checkInAt) + (mins > S.graceMin ? ', ' + mins + ' min late' : '') : '') +
            '</span></span>' +
          '</button>' +
          '<span class="ra">' +
          /* an unscanned room that is running now is the one thing that needs somebody */
          (k === 'scheduled' && running
            ? '<span class="tnum" style="color:var(--held-ink)" data-countdown="' + b.id + '">' +
              graceLeftText(b) + '</span>' +
              '<button class="btn ghost sm" data-adminscan="' + b.id + '">Check in</button>' +
              '<button class="btn danger sm" data-release="' + b.id + '">Release</button>'
            : markPill(k)) +
          (k === 'absent' && isToday
            ? '<button class="btn ghost sm" data-attend="' + b.id + '">Mark present</button>' : '') +
          '<button class="rchev" data-regopen="' + b.id + '" aria-expanded="' +
            (open ? 'true' : 'false') + '" aria-label="' +
            (open ? 'Hide the details' : 'See the details') + '">' +
            arrow('down') + '</button>' +
          '</span>' +
          (open ? bookingDetailHTML(b, isToday) : '') +
        '</div>';
      }).join('') + '</div></div>';
  };

  const prevDay = shiftIso(day, -1), nextDay = shiftIso(day, 1);
  const tallyAll = k => matched.filter(b => markFor(b) === k).length;

  return '<div class="stack">' +
    '<div class="dashhead"><div class="band"><h1>Register</h1><p class="sub">Who booked what, and who turned up.</p></div>' +
    '<span class="spacer"></span><button class="btn ghost" id="btn-exportreg">Export</button></div>' +

    /* the day being looked at, and the way to any other one */
    '<div class="card plain daypick">' +
      '<button class="btn ghost sm" data-pickday="' + prevDay + '"' +
        (prevDay < EARLIEST_ISO() ? ' disabled' : '') + '>' + arrow('left') + esc(shortDate(prevDay)) + '</button>' +
      '<span class="dpnow"><b>' + esc(longDate(day)) + '</b>' +
        '<span>' + matched.length + ' booking' + (matched.length === 1 ? '' : 's') +
        (tallyAll('absent') ? ' \u00b7 ' + tallyAll('absent') + ' absent' : '') + '</span></span>' +
      '<button class="btn ghost sm" data-pickday="' + nextDay + '"' +
        (nextDay > LATEST_ISO() ? ' disabled' : '') + '>' + esc(shortDate(nextDay)) + arrow('right') + '</button>' +
      '<span class="spacer"></span>' +
      (isToday ? '' : '<button class="btn ghost sm" data-pickday="' + TODAY_ISO + '">Back to today</button>') +
      '<button class="btn' + (S.pickOpen ? '' : ' ghost') + ' sm" data-pickopen="1" aria-expanded="' +
        (S.pickOpen ? 'true' : 'false') + '">' + (S.pickOpen ? 'Close the calendar' : 'Pick a day') + '</button>' +
    '</div>' +
    (S.pickOpen ? '<div class="card stack">' + datePickerHTML(day) + '</div>' : '') +

    '<div class="card stack">' +
      filterBarHTML(f, matched.length, shown.length) +
      selectionBarHTML(shown) +
      (people.length ? people.map(block).join('')
        : '<p class="muted">' + (bookingsOn(day).length
            ? 'Nothing on ' + esc(longDate(day)) + ' matches that.'
            : 'Nothing was booked on ' + esc(longDate(day)) + '.') + '</p>') +
      (matched.length > shown.length
        ? '<div class="morebar"><button class="btn ghost sm" id="btn-morereg">Show ' +
          Math.min(PAGE, matched.length - shown.length) + ' more</button></div>' : '') +
    '</div>' +
  '</div>';
}

/* ---- My day ---------------------------------------------------------------
   A week strip, then one card per booking: a coloured spine, what it is for,
   the room, the time, and the mark as a round symbol with its word under it. */
function sessionPrayerHTML(p){
  return '<li class="sess flat' + (p.to <= S.now ? ' dayover' : '') + '">' +
    '<span class="stime"><b>' + hhmm(p.from) + '</b>' + hhmm(p.to) + '</span>' +
    '<span class="sbody"><b>' + esc(roomName(p.room)) + '</b><span class="swhere">Prayer</span></span>' +
    '<span class="smark"><span class="pill ' + (p.waiting ? 'held">Waiting for the office' : 'free">Confirmed') +
    '</span></span></li>';
}
function sessionCardHTML(b){
  const k = markFor(b);
  const room = roomOf(b.room);
  // a room that has been retired cannot be checked into, so no button says it can
  const open = !room.gone && checkInOpen(b) && canCheckIn(b);
  const over = hasFinished(b);
  const running = !over && b.from <= S.now && b.status === 'in-use';
  const left = b.to - S.now;
  return '<li class="sess ' + (open ? 'ready' : MARKS[k].tone) + (over ? ' dayover' : '') + '">' +
    '<span class="stime"><b>' + hhmm(b.from) + '</b>' + hhmm(b.to) + '</span>' +
    '<span class="sbody"><b>' + esc(room.name) + '</b>' +
    '<span class="swhere">' + esc(b.dept) + (b.repeat ? ' · every week' : '') +
      (room.gone ? '. This room has been taken out of the portal' : '') +
      (b.checkInAt != null ? ' · in at ' + hhmm(b.checkInAt) : '') + '</span>' +
    (running
      ? '<span class="sleft"><i style="width:' +
          Math.round((S.now - b.from) / (b.to - b.from) * 100) + '%"></i></span>' +
        '<span class="swhere">' + esc(spanWords(left)) + ' left</span>' : '') +
    '</span>' +
    /* it is either a mark or a check-in button, never both */
    (open
      ? '<span class="sact"><button class="btn" data-nav="scan">Check in</button></span>'
      : '<span class="smark">' + markPill(k) + '</span>') +
    /* a room nobody checked in to went back to free, so there is nothing left
       to invite anybody to — the mark says it, and no button argues with it */
    /* The lock is only worth saying when it has cost somebody something: before
       the window, so they know when to come back, and after it, when they left
       it too late. A room already checked in has nothing closed about it — the
       tick says so, and a grey chip beside it is just noise.                 */
    (b.status === 'released' ? '' : (function(){
      if (unlockedFor(b)) return '<span class="sact"><button class="btn ghost sm" data-invite="' +
        b.id + '">Invite</button></span>';
      const st = checkInState(b);
      if (st === 'early') return '<span class="sact dim">opens ' + hhmm(checkInOpensAt(b)) + '</span>';
      if (st === 'over') return '<span class="sact dim">closed</span>';
      return '';                       // checked in, or still waiting on the office
    })()) +
    '</li>' +
    (S.openInvite === b.id && unlockedFor(b) ? '<li class="sessmore">' + inviteBlockHTML(b) + '</li>' : '');
}

/* The day as it runs, with a line across it where the clock has got to. */
function viewMyRegister(){
  const list = mine().concat(calendarPrayer(TODAY_ISO, { kind:'person' })).sort((a, b) => a.from - b.from);
  const notice = checkInNotice();
  const next = list.find(b => b.from > S.now && b.status !== 'released');
  const nowAt = list.findIndex(b => b.from > S.now);
  const here = '<li class="nowline"><b>' + hhmm(S.now) + '</b><span>now</span></li>';
  return '<div class="stack">' +
    '<div class="band"><h1>My day</h1>' +
    '<p class="sub">' + esc(S.dayLabel) + '. ' +
      (next ? 'Next is ' + esc(roomName(next.room)) + ' at ' + hhmm(next.from) + ', in ' +
              esc(spanWords(next.from - S.now)) + '.'
            : list.length ? 'Nothing more to come.' : '') + '</p></div>' +
    (notice
      ? (notice.kind === 'open'
          ? '<div class="note good"><strong>' + esc(roomName(notice.b.room)) +
            ' is open for checking in.</strong> Go to the room and scan the code by the door.</div>'
          : '<div class="note warn"><strong>' + esc(roomName(notice.b.room)) +
            ' went back to free.</strong> Nobody scanned in time, so anybody can take it. ' +
            'Scan at the door and it is yours again, as long as nobody else has it.</div>')
      : '') +
    (list.length
      ? '<ol class="sesslist">' + list.map((b, i) =>
          (i === nowAt ? here : '') + (b.prayer ? sessionPrayerHTML(b) : sessionCardHTML(b))).join('') + (nowAt < 0 ? here : '') + '</ol>'
      : '<div class="card plain stack"><p class="muted">Nothing booked today.' +
        (ROOMS.length ? '' : ' There are no rooms in the portal at the moment.') + '</p>' +
        (ROOMS.length
          ? '<button class="btn" data-nav="book" style="align-self:flex-start">Request a room</button>'
          : '') + '</div>') +

  '</div>';
}

/* ================= scheduled plans ======================================== */
/* The plans already made, lifted out of the screen that used to hold them.
 *
 * Ruth, 15 December: "scheduled booking should be in book a room inside, i
 * dont need two seperate." The making of a plan is the tick on the booking
 * form; this is the other half, seeing and ending the ones that exist, and
 * it belongs on the same screen.
 */
function plansHTML(){
  const mineSeries = SERIES.filter(sr => isAdmin() || sr.by === S.user.name);
  return '<div class="card stack"><h2>' + (isAdmin() ? 'Every plan in the building' : 'Your plans') + '</h2>' +
      (mineSeries.length ? mineSeries.map(sr => {
        const occ = seriesOccurrences(sr);
        /* Named `where`, not `roomName`. `const roomName = roomName(...)` is
           a const that calls itself: the local name shadows the function for
           the whole block, so the call on the right lands in the temporal
           dead zone and throws. This screen therefore died the moment there
           was one plan to list, and rendered perfectly while there were none
           — which is why it looked like it only happened sometimes. */
        const where = roomName(sr.room);
        return '<div class="stack" style="gap:10px"><div class="serieshead">' +
          '<b>' + esc(where) + ' · ' + esc(sr.dept) + '</b>' +
          '<span class="chip">Every ' + esc(sr.weekday) + '</span>' +
          '<span class="chip">' + hhmm(sr.from) + '–' + hhmm(sr.to) + '</span>' +
          '<span class="chip">' + sr.weeks + ' weeks</span>' +
          (isAdmin() ? '<span class="chip">' + esc(sr.by) + '</span>' : '') +
          '<span class="spacer"></span>' +
          '<button class="btn danger sm" data-endseries="' + sr.id + '">End the plan</button></div>' +
          '<div class="plan">' + occ.map(o =>
            '<div class="occ ' + (o.skipped || o.missing ? 'skip' : 'ok') + '"><span class="wk">Week ' + o.week + '</span>' +
            '<b>' + esc(o.date) + '</b><span>' +
            (o.missing ? 'not booked' : o.skipped ? 'skipped' : hhmm(sr.from) + '–' + hhmm(sr.to)) +
            '</span>' +
            (o.missing ? '' :
            '<button class="linkbtn" style="font-size:var(--t-note);margin-top:4px" data-skipweek="' + sr.id + ':' + o.week + '">' +
            (o.skipped ? 'put it back' : 'skip this week') + '</button>') +
            '</div>').join('') + '</div></div>';
      }).join('<hr style="border:0;border-top:1px solid var(--line-soft);margin:6px 0">')
        : '<p class="muted">No plans yet.</p>') + '</div>';
}

function viewSchedule(){
  const f = S.plan;
  const room = roomById(f.room);
  const mineSeries = SERIES.filter(sr => isAdmin() || sr.by === S.user.name);
  let preview = '';
  if (f.preview){
    const occ = f.preview;
    const clashes = occ.filter(o => o.clash).length;
    preview = '<div class="card stack"><div class="serieshead"><h2>Preview</h2>' +
      '<span class="spacer"></span>' +
      (clashes ? '<span class="pill gone">' + clashes + ' week' + (clashes === 1 ? '' : 's') + ' clash</span>'
               : '<span class="pill roomfree">every week is free</span>') + '</div>' +
      '<div class="plan">' + occ.map(o =>
        '<div class="occ ' + (o.clash ? 'clash' : 'ok') + '"><span class="wk">Week ' + o.week + '</span>' +
        '<b>' + esc(o.date) + '</b><span>' + (o.clash ? esc(o.clash) + ' has it' : hhmm(toMin(f.from)) + '–' + hhmm(toMin(f.to))) +
        '</span></div>').join('') + '</div>' +
      (clashes
        ? '<div class="note bad"><strong>This plan cannot be booked.</strong> A term goes through only ' +
          'if <strong>every</strong> week of it is free. Half a plan is worse than none, because the ' +
          'group turns up on a week that was quietly dropped. Move the time or the day, or ask an admin ' +
          'about the ' + (clashes === 1 ? 'week' : 'weeks') + ' in the way.</div>'
        : '<button class="btn" id="btn-bookseries">' +
          (needsApproval() ? 'Send all ' + occ.length + ' weeks to the office'
                           : 'Book all ' + occ.length + ' weeks') + '</button>') + '</div>';
  }

  return '<div class="stack">' +
    '<div class="band"><h1>Scheduled plan</h1>' +
    '<p class="sub">A regular group, booked once for the term. <strong>Every</strong> week of it has ' +
    'to be free.</p></div>' +

    '<div class="card stack"><h2>Set up a plan</h2>' +
      '<div class="grid-form">' +
        '<label class="field">Room' + roomSelectHTML('p-room', f) + '</label>' +
        '<label class="field">Every<select id="p-weekday">' + WEEKDAYS.map(d =>
          '<option' + (d === f.weekday ? ' selected' : '') + '>' + d + '</option>').join('') + '</select></label>' +
        '<label class="field">From' + timeOptionsHTML('p-from', f.from) + '</label>' +
        '<label class="field">Until' + timeOptionsHTML('p-to', f.to) +
          lengthNote(f.from, f.to) + '</label>' +
        '<label class="field">What it is for<input id="p-dept" list="deptlist" autocomplete="off" ' +
          'placeholder="Youth, Alpha, a term of Bible study\u2026" maxlength="40" value="' + esc(f.dept) + '"></label>' +
        '<label class="field">Weeks<input id="p-weeks" type="number" min="1" max="26" value="' + f.weeks + '"></label>' +
      '</div>' + datalistsHTML() +
      '<p class="dim">Starts ' + longDate(f.startDate || planStart()) + '. ' +
      (needsApproval() ? 'The plan goes to an admin, like every other booking.' : '') + '</p>' +
      '<button class="btn" id="btn-checkplan">Check every week</button></div>' +
    preview +

    plansHTML() +
 +

    '</div>';
}

/* ================= email ==================================================
   Email is not a place you visit. An address is captured when the account is
   made, the welcome email is sent and saved there and then, and everything
   after it is filed against the person it went to.                           */
/* ---------- a member asks for a room ---------- */
function viewAsk(){
  if (!ROOMS.length) return noRoomsHTML('Ask for a room', 'ask');
  const f = S.ask;
  const room = roomById(f.room) || ROOMS[0] || null;
  let result = '';
  if (S.askResult === 'sent'){
    result = '<div class="note good"><strong>Sent.</strong> It is with the church office now, and shows as ' +
      '<em>Waiting for the office</em> below. You will get an email either way.</div>';
  } else if (S.askResult === 'nodetail'){
    result = '<div class="note bad"><strong>Tell them what it is for.</strong> The office is reading this, ' +
      'not a computer. A sentence or two is enough.</div>';
  } else if (S.askResult === 'noroom'){
    result = '<div class="note bad"><strong>That is not one of our rooms.</strong> The rooms are: ' +
      (ROOMS.length ? ROOMS.map(r => esc(r.name)).join(', ') + '.'
                    : 'none yet. An admin adds them.') + '</div>';
  } else if (S.askResult === 'badtime'){
    result = '<div class="note bad"><strong>The end time has to be after the start.</strong></div>';
  }

  return '<div class="stack">' +
    '<div class="band"><h1>Ask for a room</h1>' +
    '<p class="sub">You cannot book a room yourself, so this goes to the church office. Say what it is for ' +
    'in your own words. That is what they will read.</p></div>' + result +

    '<div class="card stack"><div class="grid-form">' +
      '<label class="field">Room<input id="a-room" list="roomlist" autocomplete="off" ' +
        'placeholder="Type or pick a room" value="' + esc(f.typedRoom || (room ? room.name : '')) + '"></label>' +
      '<label class="field">Day<input id="a-day" type="text" value="' + esc(f.day) + '"></label>' +
      '<label class="field">From' + timeOptionsHTML('a-from', f.from) + '</label>' +
      '<label class="field">Until' + timeOptionsHTML('a-to', f.to) +
        lengthNote(f.from, f.to) + '</label>' +
      '<label class="field">Short name for it<input id="a-dept" maxlength="40" autocomplete="off" ' +
        'placeholder="Men’s breakfast" value="' + esc(f.dept) + '"></label>' +
      '<label class="field">Who will be running it<input id="a-holder" list="peoplelist" maxlength="40" ' +
        'autocomplete="off" placeholder="Write a name" value="' + esc(f.holder) + '"></label>' +
    '</div>' +
    '<label class="field">What it is for, for the office to read' +
      '<textarea id="a-detail" rows="4" maxlength="600" placeholder="How many of you, how often, anything ' +
      'they should know about setting the room up or clearing it away.">' + esc(f.detail) + '</textarea></label>' +
    datalistsHTML() +
    '<button class="btn" id="btn-ask">Send the request</button>' +
    '<p class="dim">The short name is what everybody else will see against the room. What you write to the ' +
    'office is seen only by them.</p></div>' +

    requestListHTML(myRequestsToday(), 'Your requests today') +
  '</div>';
}

/* ---------- a request, as the person who made it sees it ---------- */
function requestListHTML(list, title){
  if (!list.length) return '<div class="card plain stack"><h2>' + esc(title) + '</h2>' +
    '<p class="muted">Nothing asked for ' + (/today/i.test(title) ? 'today' : 'yet') + '.</p></div>';
  return '<div class="card stack"><h2>' + esc(title) + '</h2>' +
    '<div class="reqlist">' + list.map(q => {
      const r = REQ[q.status] || REQ.processing;
      return '<div class="reqrow ' + r.tone + '">' +
        '<span class="rq"><span class="rqtop"><b>' + esc(roomName(q.room)) + '</b>' +
        '<span class="kind">' + esc(q.dept) + '</span></span>' +
        '<span class="meta">' + esc(q.when) + ' \u00b7 ' + hhmm(q.from) + '\u2013' + hhmm(q.to) + '</span>' +
        (q.note ? '<span class="sidenote">\u201C' + esc(q.note) + '\u201D' +
          (q.ruledBy ? ', ' + esc(q.ruledBy) : '') + '</span>' : '') +
        '</span>' + reqPill(q.status) + '</div>';
    }).join('') + '</div></div>';
}

/* ================= invite ================================================= */
/* An invite goes wherever the person actually talks to people — WhatsApp,
   Messages, AirDrop, Mail — through the same share sheet the device already
   has. Copy and email stay for a browser without one.                       */
function inviteWords(b){
  const r = roomOf(b.room);
  return S.user.name + ' has invited you to ' + r.name + ' (' + b.dept + ') on ' +
    (b.when || longDate(TODAY_ISO)) + ', ' + hhmm(b.from) + '–' + hhmm(b.to) + '.';
}
function inviteBlockHTML(b){
  const url = inviteUrl(b);
  const guests = b.guests || [];
  const words = inviteWords(b);
  const subject = 'You are invited: ' + roomName(b.room) + ', ' + hhmm(b.from) + '–' + hhmm(b.to);
  return '<div class="card stack"><div class="row"><h2>Invite somebody</h2>' +
    '<span class="spacer"></span><span class="dim">' + guests.length + ' accepted</span></div>' +
    '<p class="muted">Anybody you send this to can see the booking and, once they accept, ' +
    '<strong>check the room in at the door</strong> like the holder of the meeting. Nobody else can, link or no link.</p>' +
    (!url
      ? '<div class="row"><button class="btn" data-makeinvite="' + b.id + '">Make an invite link</button>' +
        '<span class="dim">Made when you ask for one, and nobody can guess it.</span></div>'
      : '<div class="invite"><span class="qrbox sm" data-qrlink="' + b.id + '"></span>' +
      '<span class="iv"><code class="ivurl">' + esc(url) + '</code>' +
      '<span class="row">' +
        '<button class="btn shareb sm" data-shareinvite="' + b.id + '">' + SHARE_ICON + 'Share</button>' +
        '<button class="btn ghost sm" data-copyinvite="' + b.id + '">Copy the link</button>' +
        '<a class="btn ghost sm" href="mailto:?subject=' + encodeURIComponent(subject) +
          '&body=' + encodeURIComponent(words + '\n\nOpen this to accept and to check in at the door:\n' +
          url + '\n') + '">Email</a>' +
      '</span>' +
      (guests.length ? '<span class="chiprow" style="margin-top:4px">' +
        guests.map(g => '<span class="chip">' + esc(g) + '</span>').join('') + '</span>' : '') +
      '</span></div>') +
    (guests.length && !url
      ? '<span class="chiprow">' + guests.map(g => '<span class="chip">' + esc(g) + '</span>').join('') + '</span>'
      : '') +
    '</div>';
}

function viewInvite(){
  const b = S.inviteBooking;
  if (!b) return '<div class="card plain stack"><h2>That invite is not valid</h2>' +
    '<p class="muted">The link may be old, or the booking may have been cancelled.</p>' +
    '<button class="btn" data-nav="overview">Go to the portal</button></div>';

  const room = roomOf(b.room);
  const already = S.user && onBooking(b, S.user.name);
  const k = markFor(b);
  return '<div class="stack">' +
    '<div class="band"><h1>You are invited to ' + esc(room.name) + '</h1>' +
    '<p class="muted">' + esc(b.dept) + ' · ' + esc(b.when || S.dayLabel) + ', ' + hhmm(b.from) + '–' + hhmm(b.to) + '</p></div>' +

    '<div class="card stack"><div class="row">' +
      '<img class="thumb big" src="' + roomThumb(room) + '" alt="">' +
      '<span style="flex:1 1 200px;min-width:0" class="stack" >' +
        '<span class="chiprow"><span class="chip">Up to ' + room.seats + ' people</span></span>' +
        '<span class="muted">Booked by ' + esc(bookerName(b)) + '. On the day, whoever is there scans the code by the ' +
        'door and the room shows as in use to the whole church.</span>' +
      '</span></div>' +
      (!S.user
        ? '<div class="note">Sign in with your iKharis account to accept this invite.</div>' +
          '<button class="btn" data-signin="1">Sign in to accept</button>'
        : already
          ? (room.gone
              ? '<div class="note bad"><strong>You are on this booking.</strong> The room has since been ' +
                'taken out of the portal, so there is nothing to check in at the door.</div>' +
                '<div class="row"><button class="btn" data-nav="overview">Go to the portal</button></div>'
              : '<div class="note good"><strong>You are on this booking.</strong> You can check the room in at the door.</div>' +
                '<div class="row"><button class="btn" data-nav="scan">Scan at the room</button>' +
                '<button class="btn ghost" data-nav="overview">Go to the portal</button></div>')
          : '<div class="row"><button class="btn" data-acceptinvite="' + b.id + '">Accept the invite</button>' +
            '<button class="btn ghost" data-nav="overview">No thanks</button></div>') +
    '</div>' +
    (S.user && already ? '<div class="card plain stack"><h2>Right now</h2>' +
      '<div class="row">' + markPill(k) + '<span class="muted">' +
      (k === 'attended' || k === 'late' ? 'Somebody has already checked this room in.'
        : k === 'absent' ? 'Nobody checked in, so the room went back to free.'
        : 'Nothing to do yet.') + '</span></div></div>' : '') +
  '</div>';
}

/* ================= coming in to pray ======================================
 *
 * Two screens. One for anybody — say when you are coming, and see when
 * everybody else is, so prayer gathers rather than scatters. One for the
 * office — the numbers, the week, and every sign-up with what was written on
 * it.
 *
 * What is on the open screen is what the API was willing to tell this
 * person. A sign-up that is not theirs arrives with no name, no contact and
 * no focus, so the screen cannot show them even by accident — see
 * api/src/shape.js. The office's screen has the lot, because the office is
 * who it is for.
 */

const prayerDayLabel = iso => longDate(iso) + (iso === TODAY_ISO ? ' · today' : '');

/* One person's hour on the prayer calendar. A name only where there is one,
   which is their own and the office's. */
function prayerItemHTML(s){
  const running = s.on === TODAY_ISO && s.from <= S.now && s.to > S.now;
  return '<div class="cev ' + (running ? 'inuse' : 'book') + '">' +
    '<span class="cvt tnum">' + hhmm(s.from) + '–' + hhmm(s.to) +
      (running ? '<i>praying now</i>' : '') + '</span>' +
    '<span class="cvr"><b>' + esc(prayerRoomName(s)) + '</b>' +
    '<span class="cvw">' + (s.howMany > 1 ? s.howMany + ' people' : '1 person') +
      (s.name ? ' · ' + esc(s.name) : '') + '</span></span>' +
  '</div>';
}

function prayerGridHTML(iso){
  return '<div class="cal">' + prayerWeek(iso).map(d =>
    '<div class="calday' + (d.day.iso === TODAY_ISO ? ' today' : '') + '">' +
      '<div class="calhd"><b>' + d.day.key + '</b><span class="tnum">' + d.day.num + ' ' + d.day.mon + '</span>' +
      (d.day.iso === TODAY_ISO ? '<i>today</i>' : '') + '</div>' +
      (d.items.length ? d.items.map(prayerItemHTML).join('')
                      : '<div class="calnone">—</div>') +
    '</div>').join('') + '</div>';
}

/* The week, and the way to any other one. Shared by both prayer screens. */
function prayerWeekBarHTML(iso){
  const days = weekOf(iso);
  const thisWeek = days.indexOf(TODAY_ISO) >= 0;
  const span = shortDate(days[0]) + ' – ' + shortDate(days[6]);
  const prev = shiftIso(days[0], -7), next = shiftIso(days[0], 7);
  const week = prayerTotals(prayerWeek(iso).reduce((all, d) => all.concat(d.items), []));
  return '<div class="card plain daypick">' +
    '<button class="btn ghost sm" data-prayweek="' + prev + '">' + arrow('left') + esc(shortDate(prev)) + '</button>' +
    '<span class="dpnow"><b>' + esc(span) + '</b>' +
      '<span>' + (thisWeek ? 'this week' : 'that week') + ' · ' +
      week.people + (week.people === 1 ? ' person' : ' people') + '</span></span>' +
    '<button class="btn ghost sm" data-prayweek="' + next + '">' + esc(shortDate(next)) + arrow('right') + '</button>' +
    '<span class="spacer"></span>' +
    (thisWeek ? '' : '<button class="btn ghost sm" data-prayweek="' + TODAY_ISO + '">This week</button>') +
  '</div>';
}

/* Said once, on both screens, when the database has not had migration 0020
   run on it yet. Better than an empty week that looks like nobody came. */
function prayerNotOnHTML(){
  return '<div class="stack">' +
    '<div class="band"><h1>Not switched on yet</h1>' +
    '<p class="sub">The Hub is working; this one part of it is not set up.</p></div>' +
    '<div class="note warn"><strong>The prayer part of the database is not up to date.</strong> ' +
    'Somebody needs to run the newest files in <code>supabase/migrations/</code> in Supabase. ' +
    '<code>0020_come_and_pray.sql</code> and <code>0021_the_office_says_yes.sql</code>. ' +
    'It takes a minute, and nothing else in the Hub is affected in the meantime.</div>' +
  '</div>';
}

/* ---------- anybody: come and pray ---------- */

/* The day, in the portal's own month grid rather than the one the operating
   system draws. Ruth, 11 December: the grey Apple date box and the blue
   Apple clock belong to somebody else's application. */
function prayDatePickerHTML(selected){
  const open = dateOf(S.prayMonth || (selected.slice(0, 7) + '-01'));
  const y = open.getFullYear(), m = open.getMonth();
  const first = new Date(y, m, 1);
  const lead = (first.getDay() + 6) % 7;                 // weeks start on Monday
  const days = new Date(y, m + 1, 0).getDate();
  const latest = shiftIso(TODAY_ISO, 365);

  /* Every day is coloured for the room and the time already chosen, because
     that is what decides whether they can actually have it. Ruth, 11 December:
     "blank should be for sections that are fully booked or when theres service,
     red should be when the space is almost full, orange nearly full and green
     still good and available." Faded, so the grid still reads as a calendar
     rather than a traffic light. */
  const f = S.pray;
  const at = toMin(f.from), till = Math.max(toMin(f.to), at + 1);

  let cells = '';
  for (let i = 0; i < lead; i++) cells += '<span class="pday blank"></span>';
  for (let d = 1; d <= days; d++){
    const iso = y + '-' + pad2(m + 1) + '-' + pad2(d);
    const off = iso < TODAY_ISO || iso > latest;
    const has = !off && prayerOn(iso).length > 0;
    const load = off ? null : prayerRoomLoad(f.room, iso, at, till);
    const tone = load && load.known ? roomSpaceTone(load) : '';
    cells += '<button class="pday' + (iso === selected ? ' sel' : '') +
      (iso === TODAY_ISO ? ' today' : '') + (has ? ' has' : '') +
      (tone ? ' is-' + tone : '') + '"' +
      (tone ? ' title="' + esc(roomSpaceWords(load)) + '"' : '') +
      (off ? ' disabled' : ' data-praydate="' + iso + '"') + '>' + d + '</button>';
  }
  const prev = isoOf(new Date(y, m - 1, 1)), next = isoOf(new Date(y, m + 1, 1));
  return '<div class="picker">' +
    '<div class="pickhead">' +
      '<button class="btn ghost sm" data-praymonth="' + prev + '"' +
        (isoOf(new Date(y, m, 0)) < TODAY_ISO ? ' disabled' : '') + ' aria-label="The month before">' + arrow('left') + '</button>' +
      '<b>' + MONTHS[m] + ' ' + y + '</b>' +
      '<button class="btn ghost sm" data-praymonth="' + next + '"' +
        (isoOf(new Date(y, m + 1, 1)) > latest ? ' disabled' : '') + ' aria-label="The month after">' + arrow('right') + '</button>' +
      '<span class="spacer"></span>' +
      '<button class="btn ghost sm" data-praydate="' + TODAY_ISO + '">Today</button>' +
    '</div>' +
    '<div class="pgrid">' + ['M','T','W','T','F','S','S'].map(d =>
      '<span class="pdow">' + d + '</span>').join('') + cells + '</div>' +
    '</div>';
}

/* Quarter hours, all the way round the clock. A church prays at six in the
   morning and at eleven at night, so neither end is cut off.

   `limit` is for the finish time. Ruth, 11 December: "there's now no slots for
   as long as they want, this needs to be managed." So the list offers only
   finishes that make a booking the office would accept — at least a quarter
   of an hour after the start and no longer than the office allows. The API
   refuses the rest as well; a list is a kindness, not the rule. */
/* How long the two times make it, in a line under the box rather than on
   every row of the list. A finish on or before the start is a meeting that
   runs past midnight, which the Book screen has a tick for. */
function lengthNote(fromStr, toStr){
  const a = toMin(fromStr), b = toMin(toStr);
  if (a == null || b == null || a === b) return '';
  const mins = b > a ? b - a : (24 * 60 - a) + b;
  /* Ruth, 22 December: the plain-English time belongs in the end corner and
     the length in the middle, rather than both stacked down the left. */
  return '<span class="dim lengthsaid">' + esc(spanWords(mins)) +
         (b > a ? '' : ', past midnight') + '</span>';
}

/* The day the booking form is on, as an ISO date. The form has always kept
   it as whatever was in the box, which could be a long label or a date, so
   this is the one place that settles it. */
/* The most weeks anybody may plan in one go, the office included. Ruth,
   15 December: "i said max one can book is 4 weeks." The API holds it; this
   only offers it. */
const maxPlanWeeks = () => 4;

function bookDay(f){
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(String(f.day || '')) ? f.day : isoFromLabel(f.day);
  return iso || TODAY_ISO;
}

/* The small calendar on the booking form.
 *
 * The Register and the prayer screen each have one already, and both are
 * wired to their own screen's day. This is the same grid with the booking
 * form's own two attributes, so pressing a day here cannot move the
 * register underneath somebody.
 */
function bookDatePickerHTML(selected){
  const open = dateOf(S.bookMonth || (selected.slice(0, 7) + '-01'));
  const y = open.getFullYear(), m = open.getMonth();
  const lead = (new Date(y, m, 1).getDay() + 6) % 7;      // weeks start on Monday
  const days = new Date(y, m + 1, 0).getDate();
  const latest = shiftIso(TODAY_ISO, 365);

  /* A day is greyed out when the room cannot be had at that hour.
   *
   * It used to carry a dot meaning 'something is booked somewhere in the
   * building that day', which told nobody anything useful on a form about
   * one room at one time. Ruth, 15 December: "dots are a bit confusing for
   * this section so remove that, unless its unbookable for that day put it,
   * and make sure its greyed out on any day that is unbookable due to the
   * fact that it could hold another service on that day or time."
   *
   * Only where the Hub actually has the diary. Past the window it has
   * loaded it does not know, and a day greyed out on a guess is worse than
   * a day that turns out to be taken when they ask. */
  const f = S.form;
  const at = toMin(f.from), till = Math.max(toMin(f.to), at + 1);
  const room = roomById(f.room) ? f.room : null;

  let cells = '';
  for (let i = 0; i < lead; i++) cells += '<span class="pday blank"></span>';
  for (let d = 1; d <= days; d++){
    const iso = y + '-' + pad2(m + 1) + '-' + pad2(d);
    // nothing is booked in the past, so the past is not offered
    const gone = iso < TODAY_ISO || iso > latest;
    /* Today, with that hour already behind us. It was being blamed on the
       meeting that had it, which at 22:06 reads as nonsense: the room is
       free, the hour is not. Ruth, 15 December: "its 22:06 so i dont know
       whats going on." */
    const past = !gone && iso === TODAY_ISO && till <= S.now;
    const clash = !gone && !past && room && knowTheDiaryOn(iso)
      ? (clashFor(room, at, till, null, iso) || askedFor(room, at, till, null, iso))
      : null;
    /* A day is never shut because of the hour sitting in the form. Ruth, 15
       December: "my point is is that it is still disabled." Quite right.
       The hour is what has gone, not the day, and the day has to stay
       pickable or there is no way to pick it and then change the time. The
       form says what is wrong, underneath the times where it belongs. */
    const off = gone || !!clash;
    const why = past
      ? 'That hour has already gone today. Pick a later time.'
      : clash
      ? roomName(room) + ' is taken ' + hhmm(clash.from) + ' to ' + hhmm(endOf(clash)) +
        (clash.dept ? ' for ' + clash.dept : '') + '.'
      : '';
    cells += '<button type="button" class="pday' + (iso === selected ? ' sel' : '') +
      (iso === TODAY_ISO ? ' today' : '') + (clash ? ' taken' : '') + '"' +
      (why ? ' title="' + esc(why) + '"' : '') +
      (off ? ' disabled' : ' data-bookdate="' + iso + '"') + '>' + d + '</button>';
  }
  const prev = isoOf(new Date(y, m - 1, 1)), next = isoOf(new Date(y, m + 1, 1));
  return '<div class="picker">' +
    '<div class="pickhead">' +
      '<button type="button" class="btn ghost sm" data-bookmonth="' + prev + '"' +
        (isoOf(new Date(y, m, 0)) < TODAY_ISO ? ' disabled' : '') + ' aria-label="The month before">' + arrow('left') + '</button>' +
      '<b>' + MONTHS[m] + ' ' + y + '</b>' +
      '<button type="button" class="btn ghost sm" data-bookmonth="' + next + '"' +
        (isoOf(new Date(y, m + 1, 1)) > latest ? ' disabled' : '') + ' aria-label="The month after">' + arrow('right') + '</button>' +
      '<span class="spacer"></span>' +
      '<button type="button" class="btn ghost sm" data-bookdate="' + TODAY_ISO + '">Today</button>' +
    '</div>' +
    '<div class="pgrid">' + ['M','T','W','T','F','S','S'].map(d =>
      '<span class="pdow">' + d + '</span>').join('') + cells + '</div>' +
  '</div>';
}

/* How far apart the times in a list are.
 *
 * A quarter of an hour gives ninety six of them, and a list that long fills
 * the screen top to bottom when it opens. Ruth, 15 December: "im talking
 * about how large it is across the screen, its a height problem, can be
 * overwhelming for users." Half hours halve it.
 *
 * A quarter hour already saved on a booking is still offered and still
 * chosen — see below — so nothing anybody already has is moved by this.
 */
const TIME_STEP = 30;

function timeOptionsHTML(id, value, limit){
  const low = Math.max(0, (limit && limit.low) || 0);
  const high = Math.min(24 * 60 - 15,
    limit && limit.high != null ? limit.high : 24 * 60 - 15);
  const step = (limit && limit.step) || TIME_STEP;

  /* Times and nothing else.
   *
   * Every option used to carry how long it made the booking, so a day's
   * worth of them came with a column of '2 hours 45 minutes' beside it.
   * Ruth, 15 December: "make it clean." The length is said once, under the
   * box, by lengthNote. */
  const at = [];
  /* The shortest thing this list allows, even when it is not on the step:
     the prayer form's earliest finish is a quarter of an hour after the
     start, and that has to stay offerable. */
  if (low % step !== 0) at.push(low);
  for (let m = Math.ceil(low / step) * step; m <= high; m += step) at.push(m);
  /* And the very end of what is allowed, even when it is not on the step.
     The last finish of the day is 23:45, which no half hour lands on, and
     somebody praying until the end of the day has to be able to say so. */
  if (at[at.length - 1] !== high) at.push(high);

  let out = '';
  /* Both ways of saying it. The value is what gets typed into the box and
     what the API is sent; the label is what a person reads. */
  for (const m of at)
    out += '<option value="' + hhmm(m) + '" label="' + esc(amPm(m)) + '"></option>';

  /* A list to pick from, and a box to type in.
   *
   * It was a select, so the half hours were not suggestions but the whole
   * of what could be asked for: no 10:15, no 19:45, no quarter past
   * anything. Ruth, 20 December: "the times are a bit abnormal, a user is
   * restriced on times and cant pick the times they want."
   *
   * The same tidy half hours are still there to pick, and anything else can
   * be typed. What is typed is tidied into HH:MM when they leave the box,
   * and left alone if it is not a time at all — see tidyTime. A time
   * already on a booking that no half hour lands on needs no special case
   * now; it is simply what the box says. */
  /* And underneath, because whether a datalist shows its labels at all is
     up to the browser, and this is the half somebody actually reads. */
  const said = tidyTime(value) ? amPm(toMin(tidyTime(value))) : '';
  /* Each one hugs the outside corner of its own box: the start time to the
     left, the finish to the right, with the length centred between them.
     Ruth, 22 December, on both of them being on the right: "this should be in
     the other corner". */
  const corner = /-from$/.test(id) ? ' start' : ' end';
  return '<input id="' + id + '" list="' + id + '-times" class="timebox" ' +
           'inputmode="numeric" autocomplete="off" maxlength="5" ' +
           'placeholder="09:30" value="' + esc(value || '') + '"' +
           (said ? ' aria-describedby="' + id + '-said"' : '') + '>' +
         (said ? '<span class="timesaid' + corner + '" id="' + id + '-said">' +
           esc(said) + '</span>' : '') +
         '<datalist id="' + id + '-times">' + out + '</datalist>';
}

function viewPray(){
  if (!PRAYER_READY) return prayerNotOnHTML();
  const f = S.pray;
  const from = toMin(f.from), to = toMin(f.to);
  const load = prayerRoomLoad(f.room, f.day, from, Math.max(to, from + 1));
  const instead = roomsToPrayIn(f.day, from, to);
  const mineAhead = myPrayer()
    .filter(s => s.on >= TODAY_ISO && s.status !== 'cancelled')
    .sort((a, b) => (a.on === b.on ? a.from - b.from : a.on < b.on ? -1 : 1));

  const result =
      S.prayResult === 'done' && S.prayPost === 'sent'
      ? '<div class="note good"><strong>Thank you. The office has it.</strong> ' +
        'We have just emailed you. Somebody will answer, and you will hear either way.' +
        /* Ruth: say how many spaces are left every time somebody books. */
        (S.praySpaces ? '<br>' + esc(S.praySpaces) : '') + '</div>'
    : S.prayResult === 'done'
      ? '<div class="note warn"><strong>The office has it, but the email did not go out.</strong> ' +
        'Your request is saved and safe; it is the confirmation that failed.' +
        (S.praySpaces ? '<br>' + esc(S.praySpaces) : '') +
        (S.prayPost && S.prayPost !== 'not sent'
          ? '<br><span class="dim">' + esc(S.prayPost) + '</span>' : '') + '</div>'
    : S.prayResult ? '<div class="note bad"><strong>' + esc(S.prayResult) + '</strong></div>'
    : '';

  return '<div class="stack prayer">' +
    '<div class="prayhero">' +
      '<h1>Come and pray at Spurgeons</h1>' +
      '<p>Register now</p>' +
    '</div>' + result +

    '<div class="card stack prayform">' +
      '<div class="prayfield">' +
        '<span class="plabel">Which day</span>' +
        '<button class="daybtn" data-praypick="1" aria-expanded="' +
          (S.prayPick ? 'true' : 'false') + '">' +
          '<b>' + esc(longDate(f.day)) + '</b>' +
          '<span>' + (f.day === TODAY_ISO ? 'today' : 'change') + '</span></button>' +
      '</div>' +
      (S.prayPick ? '<div class="pickwrap">' + prayDatePickerHTML(f.day) + '</div>' : '') +
      /* What that day is like, said once they have chosen it. Green says
         nothing — a screen that comments on everything is a screen nobody
         reads. A room nobody can have is said once, under the room, which is
         the thing to change. */
      (!S.prayPick && prayDayNote(load) && roomTakesPrayer(load)
        ? '<p class="daynote ' + roomSpaceTone(load) + '">' +
          esc(prayDayNote(load)) + '</p>' : '') +

      '<div class="prayrow2">' +
        '<div class="prayfield"><label class="plabel" for="pr-from">From</label>' +
          /* Not so late in the evening that no legal finish is left: a start
             of 23:45 has nowhere to finish before midnight. */
          timeOptionsHTML('pr-from', f.from, { high: 24 * 60 - 30 }) + '</div>' +
        '<div class="prayfield"><label class="plabel" for="pr-to">Until</label>' +
          /* Only finishes that make a booking the office would accept: a
             quarter of an hour at the least, and no longer than the office
             allows. Ruth: the slots have to be managed. */
          /* Ruth, 11 December: "one can pray for more than four hours so
             dont restrict it." So the day runs to the end unless the office
             has deliberately set a shorter one, and the line only appears
             when there is something to say. */
          timeOptionsHTML('pr-to', f.to,
            { low: from + 15, high: from + S.prayMaxMin }) +
          lengthNote(f.from, f.to) +
          (S.prayMaxMin < 24 * 60
            ? '<span class="dim">Up to ' + esc(spanWords(S.prayMaxMin)) +
              ' at a time. Ask the office for longer.' + officeWaysHTML() + '</span>' : '') + '</div>' +
      '</div>' +

      '<div class="prayfield">' + (ROOMS.length
          ? '<label class="plabel" for="pr-room">Which room</label>'
          : '<span class="plabel">Which room</span>') +
        /* Ruth, 22 December, at an empty box under Which room: "if theres no
           room say theres no room so the user knows". A sign-up has to name a
           room \u2014 the office counts the spaces \u2014 so with none there is nothing
           to pick and the box said so by being empty, which says nothing. */
        (!ROOMS.length
          ? '<span class="pspace tight">There are no rooms at the moment, so there is ' +
            'nothing to come to yet. An admin puts them back.</span>'
          : '<select id="pr-room">' +
        ROOMS.map(r => {
          const l = prayerRoomLoad(r.id, f.day, from, Math.max(to, from + 1));
          /* Spaces, not seats — Ruth's word. And a room with a meeting in it
             says so on the list itself, so nobody picks it and then finds
             out. */
          const say = !l ? ''
            : l.meetings.length ? ' \u00b7 in use'
            : l.left <= 0 ? ' \u00b7 full'
            : l.taken ? ' \u00b7 ' + l.left + ' left'
            : '';
          return '<option value="' + esc(r.id) + '"' + (f.room === r.id ? ' selected' : '') +
            '>' + esc(r.name) + ' \u00b7 ' + r.seats + ' spaces' + say + '</option>';
        }).join('') + '</select>') +
        (load ? '<span class="pspace ' + roomSpaceTone(load) + '">' +
          esc(roomSpaceWords(load)) + '</span>' : '') +
        /* Saying no is half an answer. The other half is which rooms say yes. */
        (load && !roomTakesPrayer(load) && instead.length
          ? '<div class="row prayfree"><span class="dim">Free then</span>' +
            instead.map(l => '<button type="button" class="btn ghost sm" data-prayroom="' +
              esc(l.room.id) + '">' + esc(l.room.name) + '</button>').join('') + '</div>'
          : '') +
        /* Ruth, 11 December: the picture of the room somebody picks belongs on
           this page. Choosing a room is choosing a space, and a name and a
           number do not say whether it has windows. */
        (load && ((load.room.photos && load.room.photos.length) || load.room.usedFor)
          ? '<figure class="prayshot">' +
            (load.room.photos && load.room.photos.length
              ? '<img src="' + esc(load.room.photos[0]) + '" alt="' +
                esc(load.room.name) + '" loading="lazy">'
              : '') +
            (load.room.usedFor
              ? '<figcaption><b>What it is used for</b>' + esc(load.room.usedFor) +
                '</figcaption>'
              : '') + '</figure>'
          : '') +
      '</div>' +

      /* No 'their email' box. Ruth, 11 December: "the same email one used to
         login should be the same email to send it to, so this is not needed,
         it should be automatic." She is right — the address is already known,
         it was typed to get in, and asking for it again is asking somebody to
         prove who they already are. The office putting somebody else down is
         a different job and belongs on the office's own screen, not here. */

      '<div class="row"><button class="btn" id="btn-pray"' +
        (ROOMS.length && roomTakesPrayer(load) ? '' : ' disabled') + '>' +
        (isAdmin() ? 'Send it to the office' : 'Ask to come and pray') + '</button>' +
        (!ROOMS.length
          ? '<span class="dim">There are no rooms to come to.</span>'
          : roomTakesPrayer(load) ? ''
          : '<span class="dim">Pick a time or a room that is free first.</span>') +
      '</div>' +
    '</div>' +

    (mineAhead.length
      ? '<div class="card stack"><h2>Your prayer times</h2>' +
        '<div class="reqlist">' + mineAhead.map(s => {
          const tone = s.status === 'coming' ? 'free' : s.status === 'declined' ? 'gone' : 'held';
          const word = s.status === 'coming' ? 'Confirmed'
                     : s.status === 'declined' ? 'Not this time' : 'Waiting for the office';
          return '<div class="reqrow ' + tone + '"><span class="rq"><span class="rqtop">' +
          '<b>' + esc(prayerDayLabel(s.on)) + '</b>' +
          '<span class="kind">' + esc(prayerRoomName(s)) + '</span></span>' +
          '<span class="meta tnum">' + hhmm(s.from) + '\u2013' + hhmm(s.to) + '</span>' +
          (s.said ? '<span class="sidenote">The office: \u201C' + esc(s.said) + '\u201D' +
            (s.ruledBy ? ', ' + esc(s.ruledBy) : '') + '</span>' : '') +
          /* The room has been booked for a meeting since they were told yes.
             Better they read it here than find out at the door. */
          (s.roomInUse && s.status !== 'declined'
            ? '<span class="sidenote hot">That room has since been booked for a meeting. ' +
              'The office will be in touch. Please do not make the journey until ' +
              'they have.</span>'
            : '') +
          '</span>' +
          '<span class="pill ' + tone + '">' + word + '</span>' +
          /* Ruth, 11 December: "give people the ability to also cancel a
             booking so space can be freed up for other people." It was always
             there; now it says what it is for, which is the half that makes
             somebody actually press it. */
          (s.status === 'declined' ? ''
            : '<button class="btn ghost sm" data-unpray="' + s.id + '" ' +
              'title="Takes your name off and gives the space back">' +
              'Cancel, free the space</button>') +
          '</div>';
        }).join('') + '</div></div>'
      : '') +
  '</div>';
}

/* ---------- the office: who is coming to pray ---------- */
function viewPrayer(){
  if (!PRAYER_READY) return prayerNotOnHTML();
  if (!isAdmin()) return viewPray();

  const iso = S.prayDay || TODAY_ISO;
  const days = weekOf(iso);
  const thisWeek = days.indexOf(TODAY_ISO) >= 0;
  const inWeek = PRAYER.filter(s => s.on >= days[0] && s.on <= days[6]);
  const week = prayerTotals(inWeek);
  const ahead = prayerTotals(PRAYER.filter(s => s.on >= TODAY_ISO));
  const today = prayerTotals(PRAYER.filter(s => s.on === TODAY_ISO));

  /* Everything still waiting, whatever week it is for. An ask nobody has
     answered must not be able to hide behind the week arrows. */
  const waiting = PRAYER.filter(s => s.status === 'waiting' && s.on >= TODAY_ISO)
    .sort((a, b) => (a.on === b.on ? a.from - b.from : a.on < b.on ? -1 : 1));

  /* Prayer the diary has since taken the room out from under. These are the
     ones somebody turns up to a locked or a busy room for, so they come
     before everything else on the screen — ahead even of what is waiting for
     an answer, because these people have already been told yes. */
  const clashing = PRAYER.filter(s => s.roomInUse && s.on >= TODAY_ISO &&
      (s.status === 'coming' || s.status === 'waiting'))
    .sort((a, b) => (a.on === b.on ? a.from - b.from : a.on < b.on ? -1 : 1));

  const matched = prayerFiltered();
  const shown = matched.slice(0, S.prayLimit);

  const row = s => {
    const open = S.prayOpen === s.id;
    const tone = s.status === 'coming' ? '' : s.status === 'waiting' ? ' wait' : ' off';
    const word = s.status === 'coming' ? (s.howMany > 1 ? s.howMany + ' coming' : 'coming')
               : s.status === 'waiting' ? 'waiting for you'
               : s.status === 'declined' ? 'not this time' : 'cannot come';
    const pill = s.status === 'coming' ? 'free' : s.status === 'waiting' ? 'held' : 'gone';
    return '<div class="prayrow' + tone + (open ? ' open' : '') + '">' +
      '<span class="pwhen tnum"><b>' + esc(shortDate(s.on)) + '</b>' +
        hhmm(s.from) + '\u2013' + hhmm(s.to) + '</span>' +
      '<span class="pwho"><b>' + esc(s.name || 'Somebody') + '</b>' +
        '<span>' + esc(prayerRoomName(s)) +
        (s.roomInUse ? ' \u00b7 <b class="hot">room in use</b>' : '') + '</span></span>' +
      '<span class="pact">' +
        '<span class="pill ' + pill + '">' + word + '</span>' +
        '<button class="rchev" data-prayopen="' + s.id + '" aria-expanded="' +
          (open ? 'true' : 'false') + '" aria-label="' + (open ? 'Hide the details' : 'See the details') +
          '">' + arrow('down') + '</button>' +
      '</span>' +
      (open ? prayerDetailHTML(s) : '') +
    '</div>';
  };

  return '<div class="stack">' +
    '<div class="dashhead"><div class="band"><h1>Prayer</h1>' +
    '<p class="sub">Who has asked to come in and pray, so the building is open and somebody ' +
    'is here.</p></div>' +
    '<span class="spacer"></span>' +
    '<button class="btn ghost" id="btn-exportpray">Export</button></div>' +

    /* the numbers, up top */
    '<div class="stats">' +
      '<p class="stat"><b>' + today.people + '</b> coming today, at ' + today.times +
        (today.times === 1 ? ' time' : ' different times') + '</p>' +
      '<p class="stat"><b>' + week.people + '</b> ' + (thisWeek ? 'this week' : 'that week') + ', and ' +
        week.hours + ' hours of prayer</p>' +
      '<p class="dim">' + ahead.people + ' still to come, today included.' +
        (PRAYER_EVER ? ' ' + PRAYER_EVER.people + ' have signed up in all, over ' +
          PRAYER_EVER.signups + ' bookings.' : '') + '</p>' +
    '</div>' +

    /* the room has been booked out from under somebody */
    (clashing.length
      ? '<div class="card stack hotcard"><div class="row">' +
        '<h2>The diary has taken these rooms</h2>' +
        '<span class="spacer"></span><span class="dim">' + clashing.length +
        ' to sort out</span></div>' +
        '<p class="muted">A meeting has been booked in the same room at the same time. ' +
        'The meeting wins, so move these, or say no to them and tell them why. ' +
        'They have not been told anything yet.</p>' +
        '<div class="praylist">' + clashing.map(s => {
          const m = prayerRoomMeetings(s.room, s.on, s.from, s.to)[0];
          return '<div class="prayrow wait open">' +
            '<span class="pwhen tnum"><b>' + esc(shortDate(s.on)) + '</b>' +
              hhmm(s.from) + '\u2013' + hhmm(s.to) + '</span>' +
            '<span class="pwho"><b>' + esc(s.name || 'Somebody') + '</b>' +
              '<span>' + esc(prayerRoomName(s)) + ' \u00b7 ' +
              (s.status === 'coming' ? 'told they may come' : 'still waiting') +
              '</span></span>' +
            '<span class="pact"><span class="pill gone">' +
              (m ? esc('meeting ' + hhmm(m.from) + '\u2013' + endText(m) +
                       (m.dept ? ', ' + m.dept : ''))
                 : 'room booked') + '</span>' +
              '<button class="rchev" data-prayopen="' + s.id + '" aria-expanded="' +
                (S.prayOpen === s.id ? 'true' : 'false') + '" aria-label="See the details">' + arrow('down') + '</button>' +
            '</span>' +
            (S.prayOpen === s.id ? prayerDetailHTML(s) : '') +
          '</div>';
        }).join('') + '</div></div>'
      : '') +

    /* what needs an answer, before anything else on the screen */
    (waiting.length
      ? '<div class="card stack"><div class="row"><h2>Waiting for you</h2>' +
        '<span class="spacer"></span><span class="dim">they have been emailed that it is not ' +
        'confirmed yet</span></div>' +
        '<div class="praylist">' + waiting.map(s =>
          '<div class="prayrow wait open">' +
            '<span class="pwhen tnum"><b>' + esc(shortDate(s.on)) + '</b>' +
              hhmm(s.from) + '\u2013' + hhmm(s.to) + '</span>' +
            '<span class="pwho"><b>' + esc(s.name || 'Somebody') + '</b>' +
              '<span>' + esc(prayerRoomName(s)) +
              (s.contact ? ' \u00b7 ' + esc(s.contact) : '') + '</span></span>' +
            '<span class="pact">' +
              '<button class="btn sm" data-prayyes="' + s.id + '">Approve</button>' +
              '<button class="btn ghost sm" data-prayno="' + s.id + '">Not this time</button>' +
            '</span>' +
            '<div class="regdetail stack">' +
              '<label class="field">A word to go with your answer' +
                '<input id="pr-say-' + s.id + '" maxlength="300" placeholder="Needed if you are ' +
                'saying no. They get sent it." value=""></label>' +
            '</div>' +
          '</div>').join('') + '</div></div>'
      : '') +

    prayerRoomsHTML(iso) +
    prayerWeekBarHTML(iso) +
    prayerGridHTML(iso) +

    '<div class="card stack">' +
      '<div class="row">' +
        '<label class="field" style="flex:2 1 220px">Search' +
          '<input id="pr-q" placeholder="A name, a room or a day" value="' +
          esc(S.prayQ) + '"></label>' +
        '<label class="field" style="flex:1 1 150px">Showing' +
          '<select id="pr-show">' +
          ['coming,Confirmed','waiting,Waiting for you','declined,Not this time',
           'cancelled,Cannot come','all,Everything'].map(o => {
            const [v, label] = o.split(',');
            return '<option value="' + v + '"' + (S.prayShow === v ? ' selected' : '') + '>' +
              label + '</option>';
          }).join('') + '</select></label>' +
        '<span class="spacer"></span>' +
        '<span class="dim">' + shown.length + ' of ' + matched.length + '</span>' +
      '</div>' +
      (shown.length
        ? '<div class="praylist">' + shown.map(row).join('') + '</div>'
        : '<p class="muted">Nothing in ' + (thisWeek ? 'this week' : 'that week') +
          ' matches that.</p>') +
      (matched.length > shown.length
        ? '<div class="morebar"><button class="btn ghost sm" id="btn-morepray">Show ' +
          Math.min(PAGE, matched.length - shown.length) + ' more</button></div>' : '') +
    '</div>' +

    /* Ruth, 11 December: the slots have to be managed. The office manages
       them, so the number is here and not in anybody's code. */
  '</div>';
}

/* How full each room is, for the week on screen.
 *
 * Ruth, 11 December: 'the room should all be analysed based on the room
 * capacity and how many booked the room'. A room holds what it holds, and
 * the office needs to know before the morning rather than after it. Counted
 * at the busiest hour of the week, because an average hides the morning
 * everybody turns up to.
 */
function prayerRoomsHTML(iso){
  const days = weekOf(iso);
  const rows = ROOMS.map(r => {
    // the worst moment in the week for this room: every start time is tried
    let worst = null;
    days.forEach(day => {
      prayerOn(day).concat(PRAYER.filter(s => s.on === day && s.status === 'waiting'))
        .filter(s => s.room === r.id)
        .forEach(s => {
          const load = prayerRoomLoad(r.id, day, s.from, s.to);
          if (load && (!worst || load.taken > worst.load.taken)) worst = { day, load, at:s.from };
        });
    });
    return { room:r, worst };
  });
  const busy = rows.filter(x => x.worst && x.worst.load.taken > 0);
  if (!busy.length) return '';

  return '<div class="card stack"><h2>How full the rooms get</h2>' +
    '<div class="roomload">' + busy.map(x => {
      const l = x.worst.load;
      const pct = Math.min(100, Math.round((l.taken / l.spaces) * 100));
      const tone = roomSpaceTone(l);
      return '<div class="rl ' + tone + '">' +
        '<span class="rlname"><b>' + esc(x.room.name) + '</b>' +
        '<span>' + esc(shortDate(x.worst.day)) + ' \u00b7 ' + hhmm(x.worst.at) + '</span></span>' +
        '<span class="rlbar"><i style="width:' + pct + '%"></i></span>' +
        '<span class="rlnum tnum">' + l.taken + ' / ' + l.spaces + '</span>' +
        '<span class="rlsay">' + esc(roomSpaceWords(l, true)) + '</span>' +
      '</div>';
    }).join('') + '</div>' +
    '<p class="dim">Counted at the busiest moment of the week for each room, and everybody ' +
    'coming is counted, answered or not, because a space somebody is waiting on is not ' +
    'a space going spare.</p></div>';
}

/* One booking, opened out. Only what was actually filled in: the early form
   asked for a prayer focus, how many were coming and whether it was somebody's
   first time, and those rows are still here for the ones that have them. */
function prayerDetailHTML(s){
  const line = (label, value) => value
    ? '<span class="dt"><span>' + label + '</span><b>' + esc(value) + '</b></span>' : '';
  return '<div class="regdetail stack">' +
    '<div class="dtgrid">' +
      line('Day', longDate(s.on)) +
      '<span class="dt"><span>Time</span><b class="tnum">' + hhmm(s.from) + '\u2013' + hhmm(s.to) + '</b></span>' +
      line('Where', prayerRoomName(s)) +
      (s.howMany > 1 ? '<span class="dt"><span>How many</span><b>' + s.howMany + '</b></span>' : '') +
      (s.firstTime ? '<span class="dt"><span>Been before</span><b>First time</b></span>' : '') +
      line('Reach them on', s.contact) +
      line('Asked', s.at ? shortDate(String(s.at).slice(0, 10)) : '') +
    '</div>' +
    (s.focus ? '<div class="note"><strong>What they asked prayer for</strong><br>' +
      esc(s.focus) + '</div>' : '') +
    (s.said ? '<p class="dim">You answered: \u201C' + esc(s.said) + '\u201D' +
      (s.ruledBy ? ', ' + esc(s.ruledBy) : '') + '</p>' : '') +
    (s.note ? '<p class="dim">Office note: \u201C' + esc(s.note) + '\u201D' +
      (s.notedBy ? ', ' + esc(s.notedBy) : '') + '</p>' : '') +
    '<label class="field">Office note<span class="dim">Only the office sees this.</span>' +
      '<textarea id="pr-note-' + s.id + '" rows="2" maxlength="600" placeholder="What you did ' +
      'about it: rang them, opened the hall, put the heating on.">' + esc(s.note || '') +
      '</textarea></label>' +
    '<div class="row">' +
      '<button class="btn sm" data-praynote="' + s.id + '">Save the note</button>' +
      (s.status === 'coming'
        ? '<button class="btn ghost sm" data-unpray="' + s.id + '">Cancel their time</button>'
        : '<span class="dim">' +
          (s.status === 'waiting' ? 'Still waiting for an answer.'
           : s.status === 'declined' ? 'You said no to this one.'
           : 'They took their own name off.') + '</span>') +
    '</div>' +
  '</div>';
}
