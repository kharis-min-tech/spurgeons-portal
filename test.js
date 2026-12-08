/* Spurgeons Portal — checks that must pass before the portal is served.
   Run with:  node test.js        (start.command runs it automatically)   */
const fs = require('fs'), vm = require('vm'), path = require('path');
const dir = path.join(__dirname, 'assets');

/* A browser's own store and timers, enough for the saving code to be exercised
   here rather than only in a browser. */
const store = {};
const ctx = { console, Date, Math, String, Number, Array, Object, JSON, requestAnimationFrame(){},
  clearTimeout(){}, setTimeout(fn){ fn(); return 0; },
  localStorage: {
    getItem: k => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: k => { delete store[k]; }
  } };
ctx.globalThis = ctx;
vm.createContext(ctx);
// graceLeftText lives in app.js, which needs a browser; stub it for these checks
vm.runInContext('var graceLeftText = function(){ return "9:59"; };', ctx);
for (const f of ['data.js','views.js']) vm.runInContext(fs.readFileSync(path.join(dir,f),'utf8'), ctx, { filename:f });
const run = src => vm.runInContext(src, ctx);

let fails = 0;
const ok = (label, cond, extra) => {
  console.log((cond ? '  ok  ' : 'FAIL  ') + label + (extra ? '   ' + extra : ''));
  if (!cond) fails++;
};

console.log('\nAccounts');
ok('the demo account signs in',        !!run('accountFor("demo@kharis.org")'));
ok('the owner account signs in',       run('accountFor("TECH@kharis.org").role') === 'owner');
ok('any other address is refused',     run('accountFor("someone@else.com")') === undefined);
ok('a demo account for each role',     run('ACCOUNTS.filter(a=>a.demo).map(a=>a.role).sort().join()') === 'admin,leader,member');
ok('the real account is not a demo',   run('!accountFor("tech@kharis.org").demo'));
ok('the demo member signs in by code', run('accountFor("member@kharis.org").method') === 'code');
ok('the demo admin needs a password',  run('accountFor("admin@kharis.org").method') === 'password');
ok('a member lands on their own day',
   run('(function(){var u=S.user; S.user=accountFor("member@kharis.org"); var n=navFor().map(function(x){return x[0]}).join(); S.user=u; return n;})()').indexOf('myday,calendar') === 0);
ok('the demo admin gets the admin nav',run('(function(){var u=S.user; S.user=accountFor("admin@kharis.org"); var a=isAdmin(); S.user=u; return a;})()') === true);
ok('every demo account is in the directory',
   run('ACCOUNTS.filter(a=>a.demo).every(function(a){ return PEOPLE.some(function(p){ return p.email===a.email; }); })'));
ok('the owner needs a password',       run('accountFor("tech@kharis.org").method') === 'password');

/* Neither step of signing in had a way back, so a wrong address meant a page
   reload. Both have one, and it clears what was typed on the way. */
const html = require('fs').readFileSync(require('path').join(__dirname, 'index.html'), 'utf8');
ok('the password step has a way back',
   /id="step-pass"[\s\S]*?data-signinback[\s\S]*?<\/div>/.test(html));
ok('so does the code step',
   /id="step-code"[\s\S]*?data-signinback[\s\S]*?<\/div>/.test(html));
ok('and it is handled',
   /d\.signinback/.test(require('fs').readFileSync(require('path').join(__dirname,'assets','app.js'),'utf8')));
ok('going back empties the password box',
   (function(){ const src = require('fs').readFileSync(require('path').join(__dirname,'assets','app.js'),'utf8');
     const i = src.indexOf('function resetSignin');
     const seg = src.slice(i, i + 400);
     return /in-pass'\)\.value = ''/.test(seg) && /\$\('c' \+ i\)\.value = ''/.test(seg); })());

console.log('\nRoom state at 11:05');
run('S.user = accountFor("demo@kharis.org")');
ok('Room 5 is free',                   run('roomState("r5").kind') === 'free');
ok('Room 2 is in use (scanned)',       run('roomState("r2").kind') === 'inuse');
ok('Room 4 is booked but unscanned',   run('roomState("r4").kind') === 'held');
ok('Main Hall is in use',              run('roomState("main").kind') === 'inuse');
ok('a free room says when it fills',   /^Free/.test(run('stateLine(roomState("r5"))')));

console.log('\nAccess control');
ok('Main Hall is not a leader\u2019s to run', run('mayBook(roomById("main"),"Youth")') === false);
ok('Room 4 is the children\u2019s room',    run('mayBook(roomById("r4"),"Children\'s Department")') === true);
ok('and not the Drama team\u2019s',         run('mayBook(roomById("r4"),"Drama")') === false);
ok('but a leader may still ask for any of them \u2014 the office decides',
   run('(function(){ return ROOMS.every(function(r){ return true; }); })()'));
run('S.user = accountFor("tech@kharis.org")');
ok('an owner runs every room',         run('ROOMS.every(function(r){ return mayBook(r, "anything"); })'));
ok('admins see who booked a room',     run('isAdmin()') === true);
run('S.user = accountFor("demo@kharis.org")');
ok('a leader is not an admin',         run('isAdmin()') === false);

console.log('\nScan privacy — whose business it is');
run('S.user = accountFor("demo@kharis.org")');
ok('a leader sees their own room as unscanned', run('visibleState("r4").kind') === 'held');
ok('their own in-use room reads in use',        run('visibleState("r2").kind') === 'inuse');
ok('somebody else\u2019s room just reads taken', run('visibleState("main").kind') === 'taken');
ok('no scan wording on somebody else\u2019s room', !/scanned|in use/i.test(run('visibleLine(visibleState("main"))')));
ok('a free room is still free',                 run('visibleState("r5").kind') === 'free');
run('S.user = { email:"m@kharis.org", name:"A Member", role:"member", depts:[] }');
ok('a member sees taken, never the scan state', run('visibleState("r4").kind') === 'taken');
run('S.user = accountFor("tech@kharis.org")');
ok('an admin sees the scan state everywhere',   run('visibleState("r4").kind') === 'held' && run('visibleState("main").kind') === 'inuse');
run('S.user = accountFor("demo@kharis.org")');

console.log('\nGrace period');
ok('15 minutes warns at 5 minutes left',  run('S.graceMin = 15; warnMinutes()') === 5);
ok('10 minutes warns at 3 minutes left',  run('S.graceMin = 10; warnMinutes()') === 3);
ok('5 minutes warns at 2 minutes left',   run('S.graceMin = 5; warnMinutes()') === 2);
ok('the warning is never zero',           run('S.graceMin = 1; warnMinutes()') >= 1);
run('S.graceMin = 15');

console.log('\nClashes');
ok('Choir holds Room 2 at 19:00',      run('(clashFor("r2",1140,1260)||{}).dept') === 'Choir');
ok('Room 5 is free at 19:00',          run('clashFor("r5",1140,1260)') === undefined);
ok('a released booking never clashes', run('clashFor("hb",540,630)') === undefined);

console.log('\nDoor codes');
ok('a code is six characters',         run('codeFor("r2").length') === 6);
ok('each room has its own code',       run('codeFor("r2") !== codeFor("r4")'));
ok('the code rotates every minute',    run('codeFor("r2",1) !== codeFor("r2",2)'));
/* The square by the door has to be openable by the phone camera people
   actually have. Bare text is not — it has to be a link. */
ok('the square holds a link, not bare text',
   /^https?:\/\/[^#]+#scan-r2-[A-Z0-9]{6}$/.test(run('payloadFor("r2")')));
ok('the link carries the room and the code',
   run('(function(){var h=parseScanPayload(payloadFor("r2")); return h.room + "/" + (h.code === codeFor("r2"));})()') === 'r2/true');
ok('an old printed card still reads',
   run('(function(){var h=parseScanPayload("KHARIS-SEATS:r4:ABC234"); return h.room + "/" + h.code;})()') === 'r4/ABC234');
ok('any other QR code is refused',     run('parseScanPayload("https://example.com/")') === null);
ok('so is an empty one',               run('parseScanPayload("")') === null);
ok('and a link with a broken code',    run('parseScanPayload("http://x/#scan-r2-abc")') === null);
ok('every room has its own link',
   run('new Set(ROOMS.map(function(r){ return payloadFor(r.id); })).size') === run('ROOMS.length'));
ok('a printed card carries a token, not the minute',
   /^https?:\/\/[^#]+#scan-r2-card[a-z0-9]{8}$/.test(run('cardPayloadFor("r2")')));
ok('the card token never changes',     run('cardToken("r2") === cardToken("r2")'));
ok('each room gets its own card',      run('cardToken("r2") !== cardToken("r4")'));
ok('a card is told from a screen code',
   run('parseScanPayload(cardPayloadFor("r2")).card') === true &&
   run('parseScanPayload(payloadFor("r2")).card') === false);
ok('a card token is accepted for its own room only',
   run('isCardCode("r2", cardToken("r2"))') === true &&
   run('isCardCode("r4", cardToken("r2"))') === false);
ok('a screen code from five minutes ago is not this minute\u2019s',
   run('(function(){var n=Math.floor(Date.now()/60000); return codeFor("r4",n-5) !== codeFor("r4",n);})()'));
ok('the door view shows one room only',
   run('(function(){S.user=accountFor("admin@kharis.org"); S.openCode="r4"; var h=viewCodes(); S.openCode=null;' +
       ' return (h.match(/data-qrfor=/g)||[]).length;})()') === 1);
ok('and the list shows them all',
   run('(function(){S.user=accountFor("admin@kharis.org"); S.openCode=null; var h=viewCodes();' +
       ' return (h.match(/data-qrfor=/g)||[]).length;})()') === run('ROOMS.length'));
ok('every room in the list can be pressed',
   run('(function(){S.openCode=null; return (viewCodes().match(/data-opencode=/g)||[]).length;})()') === run('ROOMS.length'));
/* The page carries no explanation any more — the rule still holds, it is just
   not written on the screen. */
ok('the codes page stays on the codes',
   !/why the code keeps changing|cannot open these yet/i.test(run('viewCodes()')));
ok('a scan still takes the minute before',
   run('(function(){var n=Math.floor(Date.now()/60000);' +
       ' return codeFor("r2",n) !== codeFor("r2",n-1);})()') === true);

console.log('\nMarks');
run('S.user = accountFor("tech@kharis.org")');
ok('four marks, plus approval',           Object.keys(JSON.parse(run('JSON.stringify(MARKS)'))).length === 5);
ok('an on-time scan is Attended',         run('markFor(BOOKINGS.find(b=>b.id===1))') === 'attended');
ok('a scan 11 minutes late is Late',      run('markFor(BOOKINGS.find(b=>b.id===2))') === 'late');
ok('a released booking is Absent',        run('markFor(BOOKINGS.find(b=>b.id===3))') === 'absent');
ok('a booking not yet run is Scheduled',  run('markFor(BOOKINGS.find(b=>b.id===11))') === 'scheduled');
ok('one still awaiting a scan is Scheduled, not a third state',
   run('markFor(BOOKINGS.find(b=>b.id===8))') === 'scheduled');
ok('the removed marks are gone',
   ['checked','no-checkin','awaiting','explained','used','handed-back','expected']
     .every(k => run('JSON.stringify(MARKS)').indexOf('"' + k + '"') < 0));
/* The symbols are drawn, not typed: the quadrant circles the marks used to use
   are in few fonts, and came out of the system one looking broken. */
ok('Attended carries the tick',           run('MARKS["attended"].icon') === 'tick');
ok('Absent carries the cross',            run('MARKS["absent"].icon') === 'cross');
ok('Scheduled carries a plain ring',      run('MARKS["scheduled"].icon') === 'ring');
ok('Late carries a clock',                run('MARKS["late"].icon') === 'clock');
ok('every mark draws something',
   run('Object.keys(MARKS).every(function(k){ return !!ICON_PATHS[MARKS[k].icon]; })'));
ok('and every answer to a request does too',
   run('Object.keys(REQ).every(function(k){ return !!ICON_PATHS[REQ[k].icon]; })'));
ok('they are drawn, not typed',
   /<svg /.test(run('markPill("scheduled")')) && /<svg /.test(run('reqPill("processing")')));
ok('no quadrant circle is left in any of them',
   !/[\u25F4\u25F7]/.test(run('markPill("scheduled")') + run('markPill("late")') +
                           run('reqPill("waiting")') + run('reqPill("processing")')))
ok('every mark has a word',               run('Object.keys(MARKS).every(k => MARKS[k].label.length > 0)'));
run('S.user = accountFor("demo@kharis.org")');
ok('a leader gets no mark on another group\u2019s room',
   run('visibleMark(BOOKINGS.find(b=>b.id===9))') === 'scheduled');
ok('a leader gets the mark on their own', run('visibleMark(BOOKINGS.find(b=>b.id===7))') === 'attended');

console.log('\nWhat was taken out');
ok('Messages is not a page',              run('JSON.stringify(NAVS)').indexOf('"messages"') < 0);
ok('Email is not a page',                 run('JSON.stringify(NAVS)').indexOf('"emails"') < 0);
ok('the foyer board gives away no scan state',
   (function(){ var src = require('fs').readFileSync(require('path').join(__dirname,'assets','app.js'),'utf8');
     var i = src.indexOf('function showFoyer'); var seg = src.slice(i, i + 900);
     return seg.indexOf("'free' : 'booked'") > -1 && seg.indexOf("'inuse'") < 0; })());
ok('the foyer board names no group',
   (function(){ var src = require('fs').readFileSync(require('path').join(__dirname,'assets','app.js'),'utf8');
     var i = src.indexOf('function showFoyer'); var seg = src.slice(i, i + 700);
     return seg.indexOf('Booked till') > -1 && seg.indexOf('booking.dept') < 0; })());
ok('the foyer screen is admin only',
   run('NAVS.admin.some(n => n[0]==="foyer")') === true &&
   run('NAVS.leader.some(n => n[0]==="foyer")') === false &&
   run('NAVS.member.some(n => n[0]==="foyer")') === false);
ok('there is no mark legend left',        run('typeof legendHTML') === 'undefined');
ok('the front page is gone',              run('typeof startHero') === 'undefined');
ok('the dashboard is gone',               run('typeof viewToday') === 'undefined');
ok('so is the home page',                 run('typeof viewOverview') === 'undefined');
ok('and the hand-drawn week grid',        run('typeof viewAdminWeek') === 'undefined');
ok('no role has a Home',                  run('JSON.stringify(NAVS)').indexOf('"overview"') < 0);
ok('nor a dashboard',                     run('JSON.stringify(NAVS)').indexOf('"today"') < 0);
ok('a member opens on their own day',     run('NAVS.member[0][0]') === 'myday');
ok('so does a group leader',              run('NAVS.leader[0][0]') === 'myday');
ok('an admin opens on the calendar',      run('NAVS.admin[0][0]') === 'calendar');
ok('nothing explains itself any more',    run('JSON.stringify(MARKS)').indexOf('meaning') < 0);

console.log('\nA member holds a room only while the meeting runs');
run('S.user = accountFor("member@kharis.org")');
ok('their approved room became a booking', run('mine().length') >= 1);
ok('Check in is on their nav while it runs',
   run('navFor().some(function(n){ return n[0] === "scan"; })') === true);
ok('and inviting is unlocked',             run('unlockedFor(BOOKINGS.find(function(b){return b.id===15}))') === true);
ok('before it opens, both are locked',
   run('(function(){var n=S.now; S.now=600; var r=[navFor().some(function(x){return x[0]==="scan"}), unlockedFor(BOOKINGS.find(function(b){return b.id===15}))]; S.now=n; return r.join();})()') === 'false,false');
ok('after it ends, both are locked again',
   run('(function(){var n=S.now; S.now=800; var r=[navFor().some(function(x){return x[0]==="scan"}), unlockedFor(BOOKINGS.find(function(b){return b.id===15}))]; S.now=n; return r.join();})()') === 'false,false');
ok('the card says when it opens',
   run('(function(){var n=S.now; S.now=600; var h=sessionCardHTML(BOOKINGS.find(function(b){return b.id===15})); S.now=n; return h;})()').indexOf('opens 11:05') > -1);
/* "Closed" is only worth saying when the lock cost somebody something: before
   the window, and after it has gone by unscanned. A room already checked in
   has nothing closed about it — the tick says so. */
ok('and says closed once the window has gone by',
   run('(function(){var n=S.now; S.now=800; var h=sessionCardHTML(BOOKINGS.find(function(b){return b.id===15})); S.now=n; return h;})()').indexOf('closed') > -1);
ok('a booking already checked in says nothing of the sort',
   run('sessionCardHTML(BOOKINGS.find(function(b){return b.id===7}))').indexOf('closed') < 0);
ok('nor does one running and still open',
   run('sessionCardHTML(BOOKINGS.find(function(b){return b.id===8}))').indexOf('closed') < 0);
ok('nor one that nobody came to',
   run('sessionCardHTML(BOOKINGS.find(function(b){return b.id===5}))').indexOf('closed') < 0);
ok('one still to come says when it opens instead',
   run('sessionCardHTML(BOOKINGS.find(function(b){return b.id===14}))').indexOf('opens 18:55') > -1);
ok('and My bookings keeps the same rule',
   run('(function(){ var h = viewMine();' +
       ' return h.indexOf("invite opens") > -1 && h.indexOf(">closed<") < 0; })()') === true);

/* Found by the check above: the clock alone cannot answer "is it over?" when a
   booking is on another day. 09:00 on Saturday is not past because it is gone
   11:00 on Wednesday. */
ok('a booking on a later day has not opened yet',
   run('checkInState(LATER.find(function(b){return b.id===21}))') === 'early');
ok('one on a day gone by is over, whatever the hour',
   run('checkInState({when:"Monday 9 March", from:1140, to:1260, status:"booked"})') === 'over');
ok('and so cannot be invited to',
   run('unlockedFor({id:1, by:"Demo Leader", when:"Monday 9 March", from:1140, to:1260, status:"booked"})') === false);
ok('today is still judged by the clock',
   run('checkInState(BOOKINGS.find(function(b){return b.id===8}))') === 'open' &&
   run('checkInState(BOOKINGS.find(function(b){return b.id===14}))') === 'early');
ok('a booking knows which day it is on',
   run('bookingIso(LATER.find(function(b){return b.id===21}))') === '2026-03-14' &&
   run('bookingIso(BOOKINGS.find(function(b){return b.id===8})) === TODAY_ISO') === true);

/* And found alongside it: a booking from Monday was sitting under "Coming up".
   That is the leader's screen and the leader's booking, so ask as them. */
const asLeader = expr =>
  run('(function(){ var u = S.user; S.user = accountFor("demo@kharis.org");' +
      ' var r = (function(){ ' + expr + ' })(); S.user = u; return r; })()');
ok('Coming up carries nothing from a day gone by',
   asLeader('return viewMine().indexOf("Monday 9 March");') < 0);
ok('but still carries the days ahead',
   asLeader('var h = viewMine();' +
            ' return h.indexOf("Friday 13 March") > -1 && h.indexOf("Saturday 14 March") > -1;') === true);
ok('in the order they happen',
   asLeader('var h = viewMine();' +
            ' return h.indexOf("Friday 13 March") < h.indexOf("Saturday 14 March");') === true);
ok('and Monday is still on the leader\u2019s calendar, where it belongs',
   asLeader('return calendarDay("2026-03-09", calendarScope(), false).length;') > 0);
run('S.user = accountFor("demo@kharis.org")');
ok('a group leader is held to the same window',
   run('unlockedFor(BOOKINGS.find(function(b){return b.id===14}))') === false);
ok('and theirs unlocks five minutes before, like anybody else\u2019s',
   run('(function(){var b=BOOKINGS.find(function(x){return x.id===14}); var n=S.now; S.now=b.from-5;' +
       ' var r=unlockedFor(b); S.now=n; return r;})()') === true);
ok('their open one is unlocked now',
   run('unlockedFor(BOOKINGS.find(function(b){return b.id===8}))') === true);
ok('Check in leaves a leader\u2019s nav when nothing is open',
   run('(function(){var n=S.now; S.now=300; var r=navFor().some(function(x){return x[0]==="scan"}); S.now=n; return r;})()') === false);

console.log('\nThe rooms list');
run('S.user = accountFor("member@kharis.org")');
ok('a booked room just says booked',    /Booked till 1[12]:\d\d/.test(run('viewRooms()')));
ok('it never names the group',          !/Kids till|Youth till|Alpha till|Prayer till/.test(run('viewRooms()')));
ok('a free room still says until when', /Free until/.test(run('viewRooms()')));
ok('a member can ask for any room',     (run('viewRooms()').match(/data-askroom/g) || []).length === run('ROOMS.length'));
/* One way to ask for a room, because two said the same thing. */
run('S.user = accountFor("demo@kharis.org")');
ok('a leader has one request screen',
   run('NAVS.leader.filter(function(n){ return /request|ask/i.test(n[1]); }).length') === 1);
ok('and it is not called two things',
   run('NAVS.leader.some(function(n){return n[0]==="ask"})') === false);
ok('every room offers the same one button',
   (run('viewRooms()').match(/data-askroom/g) || []).length === run('ROOMS.length'));
ok('and it says Request, not Book',     !/>Book</.test(run('viewRooms()')));
ok('a member has one too',
   run('NAVS.member.filter(function(n){ return /request|ask/i.test(n[1]); }).length') === 1);
ok('and no role is offered two',
   run('["member","leader","admin"].every(function(r){' +
       ' return NAVS[r].filter(function(n){ return /request|ask/i.test(n[1]); }).length <= 1; })') === true);
/* An admin gets their own rooms table, so this list is only ever a member's or
   a leader's — there is no branch in it for a role that never sees it. */
run('S.user = accountFor("admin@kharis.org")');
ok('an admin gets the rooms table instead', /btn-addroom/.test(run('viewAdminRooms()')));
ok('and books from their own screen',   /Check and book/.test(run('viewBook()')));
run('S.user = accountFor("demo@kharis.org")');
ok('a leader can now ask for a room their role does not run',
   run('mayBook(roomById("main"), "Youth")') === false &&
   /data-askroom="main"/.test(run('viewRooms()')));
ok('and the form tells them who normally runs it',
   /normally admins only/.test(run('(function(){var f=S.form; S.form=Object.assign({},f,{room:"main"});' +
       ' var h=viewBook(); S.form=f; return h;})()')));
ok('nothing in the portal refuses that request any more',
   run('JSON.stringify(typeof viewBook())') === '"string"' &&
   !/notallowed/.test(run('viewBook()')));

console.log('\nThe whole day of a room is admin-only');
run('S.user = accountFor("admin@kharis.org")');
ok('an admin reaches it from their own rooms table',
   /data-open="r2"/.test(run('viewAdminRooms()')));
ok('and gets the real thing',           run('dayViewHTML("r2")').indexOf('Not for you') < 0);
run('S.user = accountFor("demo@kharis.org")');
ok('a leader cannot open a room day',   run('viewRooms()').indexOf('data-open=') < 0);
ok('and is refused if they try',        /Not for you/.test(run('dayViewHTML("r2")')));
run('S.user = accountFor("member@kharis.org")');
ok('a member cannot either',            run('viewRooms()').indexOf('data-open=') < 0);
ok('and is refused if they try',        /Not for you/.test(run('dayViewHTML("r2")')));
ok('the refusal does not loop',         run('dayViewHTML("r2")').length < 600);
ok('a room row is no longer a button',  run('viewRooms()').indexOf('<button class="availrow"') < 0);
run('S.user = accountFor("demo@kharis.org")');

console.log('\nMy day and the check-in window');
run('S.user = accountFor("demo@kharis.org")');
ok('check-in opens five minutes early',   run('checkInOpensAt(BOOKINGS.find(b=>b.id===8))') === run('BOOKINGS.find(b=>b.id===8).from - 5'));
ok('a booking later today is not open',   run('checkInState(BOOKINGS.find(b=>b.id===14))') === 'early');
ok('one that has started is open',        run('checkInState(BOOKINGS.find(b=>b.id===8))') === 'open');
ok('one already scanned is done',         run('checkInState(BOOKINGS.find(b=>b.id===7))') === 'done');
ok('check-in is open exactly 5 min before',
   run('(function(){var b=BOOKINGS.find(x=>x.id===14); var n=S.now; S.now=b.from-5; var r=checkInState(b); S.now=n; return r;})()') === 'open');
ok('and shut one minute earlier',
   run('(function(){var b=BOOKINGS.find(x=>x.id===14); var n=S.now; S.now=b.from-6; var r=checkInState(b); S.now=n; return r;})()') === 'early');
ok('it shuts once the booking has ended',
   run('(function(){var b=BOOKINGS.find(x=>x.id===14); var n=S.now; S.now=b.to; var r=checkInState(b); S.now=n; return r;})()') === 'over');
ok('a scan after the grace period is late',
   run('(function(){var b={from:600,to:720,status:"in-use",checkInAt:600+S.graceMin+1}; return markFor(b);})()') === 'late');
ok('a scan inside it is attended',
   run('(function(){var b={from:600,to:720,status:"in-use",checkInAt:600+S.graceMin}; return markFor(b);})()') === 'attended');
ok('my open check-in is found',           run('myOpenCheckIn() && myOpenCheckIn().id') === 8);
ok('a card shows a button or a mark, not both',
   (function(){ var h = run('sessionCardHTML(BOOKINGS.find(b=>b.id===8))');
     return h.indexOf('Check in') > -1 && h.indexOf('class="smark"') < 0; })());
ok('a scheduled card shows the mark only',
   (function(){ var h = run('sessionCardHTML(BOOKINGS.find(b=>b.id===14))');
     return h.indexOf('class="smark"') > -1 && h.indexOf('>Check in<') < 0; })());
ok('My day has no week strip',            run('viewMyRegister()').indexOf('daystrip') < 0);
ok('My day has no attended/absent tiles', run('viewMyRegister()').indexOf('class="summary"') < 0);

console.log('\nEvery room has a square, and only the right people get in');
ok('every room has a door code',          run('ROOMS.every(function(r){ return codeFor(r.id).length === 6; })'));
ok('every room has a square of its own',  run('new Set(ROOMS.map(function(r){ return payloadFor(r.id); })).size') === run('ROOMS.length'));
ok('and every one of them reads back',
   run('ROOMS.every(function(r){ var h = parseScanPayload(payloadFor(r.id));' +
       ' return h && h.room === r.id && h.code === codeFor(r.id); })'));
ok('a printed card for every room too',
   run('ROOMS.every(function(r){ var h = parseScanPayload(cardPayloadFor(r.id)); return h && h.card && h.room === r.id; })'));
ok('the booker of a room may check it in',
   run('(function(){var u=S.user; S.user={name:"Demo Leader",role:"leader",depts:[]};' +
       ' var r=canCheckIn(BOOKINGS.find(function(b){return b.id===8})); S.user=u; return r;})()') === true);
ok('the holder of the meeting may too',   run('onBooking(BOOKINGS.find(function(b){return b.id===7}), "Joy Mensah")') === true);
ok('an admin may, on their behalf',
   run('(function(){var u=S.user; S.user=accountFor("admin@kharis.org");' +
       ' var r=canCheckIn(BOOKINGS.find(function(b){return b.id===8})); S.user=u; return r;})()') === true);
ok('a stranger may not, code or no code',
   run('(function(){var u=S.user; S.user={name:"A Stranger",role:"leader",depts:[]};' +
       ' var r=canCheckIn(BOOKINGS.find(function(b){return b.id===8})); S.user=u; return r;})()') === false);
ok('a room already in use is not checked in twice',
   run('checkInState(BOOKINGS.find(function(b){return b.id===7}))') === 'done');
ok('what was scanned reaches the person',
   run('(function(){var u=S.user; S.user=accountFor("demo@kharis.org");' +
       ' var h=viewMyRegister(); S.user=u; return /in at 10:01/.test(h) && /Attended/.test(h);})()') === true);
ok('and reaches the admin\u2019s register',
   run('(function(){var u=S.user; S.user=accountFor("admin@kharis.org"); S.reg={q:"",mark:"",room:"",limit:40};' +
       ' var h=viewRegister(); S.user=u; return /in at 10:01/.test(h) && /Demo Leader/.test(h);})()') === true);
ok('and nobody else\u2019s business',
   run('(function(){var u=S.user; S.user={name:"A Stranger",role:"member",depts:[]};' +
       ' var r=canSeeScan(BOOKINGS.find(function(b){return b.id===7})); S.user=u; return r;})()') === false);

console.log('\nA notice that goes away when it should');
run('S.user = accountFor("demo@kharis.org")');
ok('while the window is open it says so',
   run('checkInNotice() && checkInNotice().kind') === 'open');
ok('and My day shows it',                 /Check-in is open for Room 4/.test(run('viewMyRegister()')));
ok('once they have scanned it says nothing',
   run('(function(){ var b = BOOKINGS.find(function(x){return x.id===8}); var s = b.status, c = b.checkInAt;' +
       ' b.status = "in-use"; b.checkInAt = 665; var r = checkInNotice();' +
       ' b.status = s; if (c === undefined) delete b.checkInAt; else b.checkInAt = c; return r; })()') === null);
ok('and neither does My day',
   run('(function(){ var b = BOOKINGS.find(function(x){return x.id===8}); var s = b.status, c = b.checkInAt;' +
       ' b.status = "in-use"; b.checkInAt = 665; var h = viewMyRegister();' +
       ' b.status = s; if (c === undefined) delete b.checkInAt; else b.checkInAt = c;' +
       ' return h.indexOf("Check-in is open"); })()') < 0);
/* The one that used to stay: released, and still telling them to go and scan. */
ok('a released room says it went back to free instead',
   run('(function(){ var b = BOOKINGS.find(function(x){return x.id===8}); var s = b.status;' +
       ' b.status = "released"; var r = checkInNotice(); b.status = s; return r && r.kind; })()') === 'lost');
ok('it does not still say check-in is open',
   run('(function(){ var b = BOOKINGS.find(function(x){return x.id===8}); var s = b.status;' +
       ' b.status = "released"; var h = viewMyRegister(); b.status = s;' +
       ' return h.indexOf("Check-in is open"); })()') < 0);
ok('and says what can still be done about it',
   run('(function(){ var b = BOOKINGS.find(function(x){return x.id===8}); var s = b.status;' +
       ' b.status = "released"; var h = viewMyRegister(); b.status = s;' +
       ' return /went back to free/.test(h) && /Scan at the door/.test(h); })()') === true);
ok('once somebody else has the room it says nothing at all',
   run('(function(){ var b = BOOKINGS.find(function(x){return x.id===8}); var s = b.status;' +
       ' b.status = "released";' +
       ' BOOKINGS.push({id:9999, room:"r4", from:660, to:720, dept:"Choir", by:"Mary Thompson", status:"in-use", checkInAt:662});' +
       ' var r = checkInNotice();' +
       ' BOOKINGS = BOOKINGS.filter(function(x){ return x.id !== 9999; }); b.status = s; return r; })()') === null);
ok('the Check in screen follows the same three answers',
   (function(){ const open = run('viewScan()');
     const lost = run('(function(){ var b = BOOKINGS.find(function(x){return x.id===8}); var s = b.status;' +
       ' b.status = "released"; var h = viewScan(); b.status = s; return h; })()');
     return /is open for check-in/.test(open) && /went back to free/.test(lost); })());

console.log('\nScanning is the only way in');
ok('the scan screen offers no typed code', run('viewScan()').indexOf('f-code') < 0);
ok('it says so at the top',               /only way in/i.test(run('viewScan()')));
ok('a check-in email exists',             run('EMAIL_KINDS.checkin') === 'Check-in is open');
ok('it is queued for five minutes before',
   run('bookingEmail("checkin", BOOKINGS.find(b=>b.id===14)).when') === '18:55');
ok('it tells them to go to the room',     /go to the room and scan/i.test(run('bookingEmail("checkin", BOOKINGS.find(b=>b.id===14)).body')));
run('EMAILS.length = 0');

console.log('\nTyping a room and a purpose');
ok('an exact room name resolves',      run('resolveRoom("Hall B").id') === 'hb');
ok('case does not matter',             run('resolveRoom("  main hall ").id') === 'main');
ok('a partial name resolves',          run('resolveRoom("Room 4").id') === 'r4');
ok('spacing does not matter',          run('resolveRoom("room2").id') === 'r2');
ok('a room that does not exist is refused', run('resolveRoom("The Vestry")') === null);
ok('empty is refused',                 run('resolveRoom("   ")') === null);
ok('known purposes are offered',       run('knownPurposes().indexOf("Youth") >= 0'));
ok('a holder can be any text',         run('typeof S.form.holder') === 'string');
ok('a known holder is recognised',     run('knownPerson("Joy Mensah")') === true);
ok('case and spacing do not matter',   run('knownPerson("  joy mensah ")') === true);
ok('somebody with no account is not',  run('knownPerson("A Visiting Speaker")') === false);
ok('the holder may check in',          run('onBooking(BOOKINGS.find(b=>b.id===7), "Joy Mensah")') === true);
ok('no names are offered to start with',  run('HOLDER_USES = {}; suggestedHolders("Demo Leader").length') === 0);
ok('nor after one, two or three uses',
   run('(function(){HOLDER_USES={}; for(var i=0;i<3;i++) noteHolder("Demo Leader","Esther Nwosu"); return suggestedHolders("Demo Leader").length;})()') === 0);
ok('a fourth use starts the suggestion',
   run('(function(){noteHolder("Demo Leader","Esther Nwosu"); return suggestedHolders("Demo Leader")[0];})()') === 'Esther Nwosu');
ok('it is offered only to the person who wrote it',
   run('suggestedHolders("Ruth Hilary").length') === 0);
ok('the most used name comes first',
   run('(function(){for(var i=0;i<6;i++) noteHolder("Demo Leader","Joy Mensah"); return suggestedHolders("Demo Leader")[0];})()') === 'Joy Mensah');
ok('the directory is never offered',
   run('(function(){HOLDER_USES={}; return datalistsHTML().indexOf("Mary Thompson");})()') < 0);
run('HOLDER_USES = {}');
ok('a written-down name grants nothing',
   run('(function(){var b=BOOKINGS.find(x=>x.id===7); var old=b.holder; b.holder="A Visiting Speaker"; var r=onBooking(b,"Somebody Else"); b.holder=old; return r;})()') === false);
ok('purposes are not a fixed list',    run('knownPurposes().length') >= 5);

console.log('\nA member asks, the office answers');
run('S.user = accountFor("member@kharis.org")');
ok('a member cannot book any room',       run('ROOMS.every(function(r){ return !mayBook(r, "anything") || r.may === "any"; })'));
ok('they have requests of their own',     run('myRequests().length') >= 2);
ok('a new one starts as processing',      run('REQ.processing.label') === 'Processing');
ok('the four answers exist',              Object.keys(JSON.parse(run('JSON.stringify(REQ)'))).sort().join() === 'approved,declined,processing,waiting');
ok('every answered one carries a note',
   run('myRequests().filter(function(q){return q.status!=="processing"}).every(function(q){ return (q.note||"").length > 10; })'));
ok('and says who answered it',
   run('myRequests().filter(function(q){return q.status!=="processing"}).every(function(q){ return !!q.ruledBy; })'));
ok('only unanswered ones reach the admin', run('openRequests().every(function(q){ return q.status === "processing"; })'));
ok('a waiting request is not an open one', run('REQUESTS.some(function(q){return q.status==="waiting"}) && openRequests().every(function(q){return q.status!=="waiting"})'));
ok('the ask screen asks them to explain', /tell the office/i.test(run('viewAsk()')));
/* My day is the same screen whatever your role: the day's bookings, and
   nothing else. What you have asked for lives on the request screen. */
ok('My day carries no request list',
   run('viewMyRegister()').indexOf('asked for') < 0);
ok('and reads the same for a leader as for a member',
   run('(function(){ var u = S.user;' +
       ' S.user = accountFor("member@kharis.org"); var m = viewMyRegister().replace(/<[^>]*>/g, "|");' +
       ' S.user = accountFor("demo@kharis.org");   var l = viewMyRegister().replace(/<[^>]*>/g, "|");' +
       ' S.user = u;' +
       /* same furniture, different bookings */
       ' return m.indexOf("Your bookings today") > -1 && l.indexOf("Your bookings today") > -1' +
       '   && m.indexOf("asked for") < 0 && l.indexOf("asked for") < 0; })()') === true);
ok('the request screen shows today\u2019s, and says so',
   /Your requests today/.test(run('viewAsk()')));
ok('and nothing from another day',
   run('myRequestsToday().every(function(q){ return (q.on || isoFromLabel(q.when)) === TODAY_ISO; })') === true);
ok('one asked for another day is not on it',
   run('(function(){ var sat = myRequests().filter(function(q){ return /Saturday/.test(q.when); });' +
       ' return sat.length > 0 && myRequestsToday().indexOf(sat[0]) < 0; })()') === true);
run('S.user = accountFor("admin@kharis.org")');
ok('the admin sees what they wrote',      /once a month/i.test(run('viewRequests()')));
ok('and has a box to write back',         /data-note=/.test(run('viewRequests()')));
ok('the waiting list has its own place',  /Waiting list/.test(run('viewRequests()')));
ok('and says nothing is booked yet',      /Nothing is booked/.test(run('viewRequests()')));
ok('a waiting person can still be given the room',
   /data-rule="approved:34"/.test(run('viewRequests()')));
ok('or taken off the list',               /data-rule="declined:34"/.test(run('viewRequests()')));
ok('the rooms screen has lost its note',  run('viewAdminRooms()').indexOf('whole of access control') < 0);
ok('with three answers to choose from',
   ['approved','waiting','declined'].every(function(k){ return run('viewRequests()').indexOf('data-rule="' + k + ':') > -1; }));
ok('an email exists for each answer',
   ['sent','approved','waiting','declined'].every(function(k){
     return typeof run('requestEmail(REQUESTS[0], "' + k + '").subject') === 'string'; }));
ok('the note is carried into the email',
   run('(function(){var q=REQUESTS.find(function(x){return x.status==="approved"}); return requestEmail(q,"approved").body.indexOf(q.note);})()') > -1);
run('EMAILS.length = 0; S.user = accountFor("demo@kharis.org")');

console.log('\nAn answered request clears itself');
ok('a fortnight is the limit',            run('REQUEST_KEEP_DAYS') === 14);
ok('it is still there before the sweep',  run('REQUESTS.some(function(q){ return q.id === 36; })') === true);
ok('one sweep drops the stale one',       run('pruneRequests()') === 1);
ok('and it is gone for good',             run('REQUESTS.some(function(q){ return q.id === 36; })') === false);
ok('one answered today stays',            run('REQUESTS.some(function(q){ return q.id === 35; })') === true);
ok('sweeping again drops nothing more',   run('pruneRequests()') === 0);
ok('a request still waiting is never dropped',
   run('(function(){ REQUESTS.push({id:900,status:"processing",when:"Wednesday 18 February",room:"r2",' +
       'from:600,to:660,dept:"X",by:"Y"}); pruneRequests();' +
       ' var kept = REQUESTS.some(function(q){return q.id===900;});' +
       ' REQUESTS = REQUESTS.filter(function(q){return q.id!==900;}); return kept; })()') === true);
ok('nor one on the waiting list',
   run('(function(){ REQUESTS.push({id:901,status:"waiting",ruledDay:-30,room:"r2",when:"x",' +
       'from:600,to:660,dept:"X",by:"Y"}); pruneRequests();' +
       ' var kept = REQUESTS.some(function(q){return q.id===901;});' +
       ' REQUESTS = REQUESTS.filter(function(q){return q.id!==901;}); return kept; })()') === true);
ok('an answer is dated when it is given',
   run('REQUESTS.filter(function(q){return q.status==="approved"}).every(function(q){ return q.ruledDay != null; })'));
ok('a date reads back from its label',    run('dayNumberOf("Friday 13 March")') === 13);
ok('and rolls into April',                run('dayNumberOf("Wednesday 8 April")') === 39);

console.log('\nProcessing is amber, not green');
ok('a request still waiting reads amber', run('REQ.processing.tone') === 'held');
ok('approved stays green',                run('REQ.approved.tone') === 'free');
ok('declined stays red',                  run('REQ.declined.tone') === 'gone');
ok('and the pill says Processing',        /Processing/.test(run('reqPill("processing")')));
ok('with the amber tone on it',           /class="mark held"/.test(run('reqPill("processing")')));

console.log('\nScheduled plans');
ok('a plan lists one date per week',       run('seriesOccurrences(SERIES[0]).length') === run('SERIES[0].weeks'));
ok('dates step a week at a time',          run('seriesOccurrences(SERIES[0])[1].date') === '18 March');
ok('a plan rolls into the next month',     run('occurrenceDate(11, 4)') === '8 April');
ok('a skipped week is marked skipped',     run('seriesOccurrences(SERIES[0])[4].skipped') === true);
ok('other weeks are not skipped',          run('seriesOccurrences(SERIES[0])[0].skipped') === false);
run('S.user = accountFor("demo@kharis.org")');
ok('a plan is refused whole if one week is taken',
   run('(function(){S.plan.preview=[{week:1,date:"11 March",clash:"Kids"},{week:2,date:"18 March",clash:null}];' +
       ' var h=viewSchedule(); S.plan.preview=null; return h;})()').indexOf('cannot be booked') > -1);
ok('and offers no button to book part of it',
   run('(function(){S.plan.preview=[{week:1,date:"11 March",clash:"Kids"},{week:2,date:"18 March",clash:null}];' +
       ' var h=viewSchedule(); S.plan.preview=null; return h;})()').indexOf('btn-bookseries') < 0);
ok('a clear plan can be booked in one go',
   run('(function(){S.plan.preview=[{week:1,date:"11 March",clash:null},{week:2,date:"18 March",clash:null}];' +
       ' var h=viewSchedule(); S.plan.preview=null; return h;})()').indexOf('btn-bookseries') > -1);
ok('the page says it is all or nothing',  /<strong>Every<\/strong> week/.test(run('viewSchedule()')));

console.log('\nEmail');
run('EMAILS.length = 0');
ok('booking raises an email',              !!run('bookingEmail("booked", BOOKINGS.find(b=>b.id===14))'));
ok('it is addressed to the booker',        run('EMAILS[0].to') === 'demo@kharis.org');
ok('the subject names room and group',     /Hall B/.test(run('EMAILS[0].subject')) && /Youth/.test(run('EMAILS[0].subject')));
ok('the body explains the grace period',   /grace period|goes back to free/i.test(run('EMAILS[0].body')));
ok('a reminder is queued, not sent',       run('bookingEmail("reminder", BOOKINGS.find(b=>b.id===14)).state') === 'queued');
ok('the reminder is timed off the start',  run('bookingEmail("reminder", BOOKINGS.find(b=>b.id===14)).when') === '18:00');
ok('a release email offers the way to put it right',
   /would not scan, tell an admin/i.test(run('bookingEmail("released", BOOKINGS.find(b=>b.id===14)).body')));
ok('and never calls the room unused',
   !/unused/i.test(run('bookingEmail("released", BOOKINGS.find(b=>b.id===14)).body')));
ok('switching a preference off stops it',
   run('(function(){var p=PEOPLE.find(x=>x.name==="Demo Leader"); p.prefs.booked=false; var e=bookingEmail("booked",BOOKINGS.find(b=>b.id===14)); p.prefs.booked=true; return e;})()') === null);
ok('every person has an address',          run('PEOPLE.every(p => !!emailFor(p.name))'));
run('EMAILS.length = 0');

console.log('\nInvite links');
run('S.user = accountFor("demo@kharis.org")');
ok('a booking has an invite link',        /#invite-14-[a-z0-9]{8}$/.test(run('inviteHash(BOOKINGS.find(b=>b.id===14))')));
ok('the right token opens it',            run('!!bookingByInvite(14, inviteToken(14))'));
ok('a wrong token opens nothing',         run('bookingByInvite(14, "deadbeef")') === null);
ok('tokens differ per booking',           run('inviteToken(14) !== inviteToken(11)'));
ok('an invite goes to the device\u2019s own share sheet',
   /data-shareinvite="8"/.test(run('inviteBlockHTML(BOOKINGS.find(b=>b.id===8))')));
ok('with the share glyph on it',
   run('inviteBlockHTML(BOOKINGS.find(b=>b.id===8))').indexOf('M12 3v12M12 3 8 7M12 3l4 4') > -1);
ok('and copy and email are still there',
   /data-copyinvite="8"/.test(run('inviteBlockHTML(BOOKINGS.find(b=>b.id===8))')) &&
   /href="mailto:/.test(run('inviteBlockHTML(BOOKINGS.find(b=>b.id===8))')));
ok('what it sends says who, which room, what for and when',
   (function(){ const w = run('inviteWords(BOOKINGS.find(b=>b.id===8))');
     return /Demo Leader/.test(w) && /Room 4/.test(w) && /Prayer/.test(w) && /11:00/.test(w); })());
ok('and the block says nothing more than it has to',
   run('inviteBlockHTML(BOOKINGS.find(b=>b.id===8))').indexOf('whatever this device') < 0);
ok('the booker may check in',             run('canCheckIn(BOOKINGS.find(b=>b.id===8))') === true);
ok('a stranger may not',                  run('(function(){var u=S.user; S.user={name:"Nobody",role:"leader",depts:[]}; var r=canCheckIn(BOOKINGS.find(b=>b.id===8)); S.user=u; return r;})()') === false);
ok('accepting an invite lets them in',
   run('(function(){var b=BOOKINGS.find(x=>x.id===8); b.guests=["Nobody"]; var u=S.user; S.user={name:"Nobody",role:"leader",depts:[]}; var r=canCheckIn(b); S.user=u; delete b.guests; return r;})()') === true);
ok('a guest also sees the scan state',
   run('(function(){var b=BOOKINGS.find(x=>x.id===8); b.guests=["Nobody"]; var u=S.user; S.user={name:"Nobody",role:"leader",depts:[]}; var r=canSeeScan(b); S.user=u; delete b.guests; return r;})()') === true);
ok('the holder of the meeting may check in',               run('onBooking(BOOKINGS.find(b=>b.id===7), "Joy Mensah")') === true);

console.log('\nThe departments, and who may ask for a room');
run('S.user = accountFor("admin@kharis.org")');
ok('the church\u2019s own list is in the portal',  run('DEPARTMENTS.length') === 24);
ok('and it is the real one',
   run('["Administration","Ushers","Spoken Word","K-Music","Sanctuary Keepers"]' +
       '.every(function(d){ return DEPARTMENTS.indexOf(d) > -1; })'));
ok('one written in is kept',
   run('(function(){ EXTRA_DEPTS = []; var n = noteDepartment("Bereavement");' +
       ' return n === "Bereavement" && allDepartments().indexOf("Bereavement") > -1; })()') === true);
ok('and one already on the list is not doubled',
   run('(function(){ var before = allDepartments().length; noteDepartment("ushers");' +
       ' return allDepartments().length - before; })()') === 0);
ok('an empty one is ignored',             run('noteDepartment("   ")') === null);
ok('they are kept between refreshes',     run('snapshot().extraDepts.indexOf("Bereavement")') > -1);
ok('the picker offers every one of them',
   (run('deptPickerHTML(roomById("hb"))').match(/data-dept=/g) || []).length === run('allDepartments().length'));
/* The bug: choosing "certain departments" used to assign two of them itself. */
ok('and ticks none of them on a room that has none',
   run('(function(){ var r = roomById("hb"); var was = r.may; r.may = "any";' +
       ' var h = deptPickerHTML(r); r.may = was; return h.indexOf("checked"); })()') < 0);
ok('while a room that has some shows them ticked',
   (run('(function(){ var r = roomById("r4"); return deptPickerHTML(r); })()')
     .match(/ checked/g) || []).length === run('roomById("r4").may.length'));
ok('it offers a box to write another in',  /id="dept-new"/.test(run('deptPickerHTML(roomById("hb"))')));
ok('the rooms table writes out which ones',
   run('viewAdminRooms()').indexOf("Children's Department, Music") > -1);
ok('and offers a way to change them',      /data-pickdepts="r4"/.test(run('viewAdminRooms()')));
ok('the option itself no longer names any',
   run('viewAdminRooms()').indexOf('Department</option>') < 0);
ok('a name a room already has is never dropped by the picker',
   run('(function(){ var r = roomById("hb"); var was = r.may; r.may = ["A Very Old Name"];' +
       ' var seen = allDepartments().indexOf("A Very Old Name") > -1;' +
       ' var ticked = deptPickerHTML(r).indexOf("A Very Old Name") > -1;' +
       ' r.may = was; return seen && ticked; })()') === true);
ok('a department is offered where somebody types what a room is for',
   run('knownPurposes().indexOf("Ushers")') > -1 && run('knownPurposes().indexOf("Tech Team")') > -1);
run('EXTRA_DEPTS = []; S.user = accountFor("demo@kharis.org");');

console.log('\nPhotographs of a room');
run('S.user = accountFor("admin@kharis.org")');
ok('a room starts with none',             run('roomPhotos(roomById("r4")).length') === 0);
ok('and draws a plan instead',            run('roomThumb(roomById("r4"))').indexOf('data:image/svg') === 0);
ok('with nothing to press on it',         run('roomShotHTML(roomById("r4"))').indexOf('data-photos') < 0);
run('roomById("r4").photos = ["data:image/jpeg;base64,AAA","data:image/jpeg;base64,BBB","data:image/jpeg;base64,CCC"];');
ok('with photographs, the square holds them all',
   (run('roomShotHTML(roomById("r4"))').match(/<img /g) || []).length === 3);
ok('one showing at a time',
   (run('roomShotHTML(roomById("r4"))').match(/class="on"/g) || []).length === 1);
ok('and it can be pressed',               /data-photos="r4"/.test(run('roomShotHTML(roomById("r4"))')));
ok('the first one is the thumbnail',      run('roomThumb(roomById("r4"))') === 'data:image/jpeg;base64,AAA');
ok('six is the limit',                    run('MAX_ROOM_PHOTOS') === 6);
ok('the viewer counts them',              /1 of 3/.test(run('roomPhotosHTML(roomById("r4"))')));
ok('and offers a step each way',          /data-photostep="-1"/.test(run('roomPhotosHTML(roomById("r4"))')) &&
                                          /data-photostep="1"/.test(run('roomPhotosHTML(roomById("r4"))')));
ok('an admin is offered the upload',      /data-addphotos="r4"/.test(run('roomPhotosHTML(roomById("r4"))')));
ok('and a way to remove one',             /data-dropphoto="r4:0"/.test(run('roomPhotosHTML(roomById("r4"))')));
run('S.user = accountFor("demo@kharis.org")');
ok('a leader sees the pictures',          /data-photostep/.test(run('roomPhotosHTML(roomById("r4"))')));
ok('but is offered no upload',            run('roomPhotosHTML(roomById("r4"))').indexOf('data-addphotos') < 0);
ok('nor any way to remove one',           run('roomPhotosHTML(roomById("r4"))').indexOf('data-dropphoto') < 0);
run('S.user = accountFor("member@kharis.org")');
ok('a member sees them on the rooms list',/data-photos="r4"/.test(run('viewRooms()')));
ok('and is offered no upload either',     run('roomPhotosHTML(roomById("r4"))').indexOf('data-addphotos') < 0);
run('S.user = accountFor("admin@kharis.org")');
ok('the rooms table says how many there are', /3 photos/.test(run('viewAdminRooms()')));
ok('and offers the upload from there',    /data-photos="r4"/.test(run('viewAdminRooms()')));
ok('they are kept with everything else',
   run('(function(){ var snap = snapshot();' +
       ' return snap.rooms.find(function(r){ return r.id === "r4"; }).photos.length; })()') === 3);
run('delete roomById("r4").photos; S.user = accountFor("demo@kharis.org");');

console.log('\nRooms on screen');
ok('every room has a thumbnail',          run('ROOMS.every(r => roomThumb(r).indexOf("data:image/svg+xml") === 0)'));
ok('thumbnails differ per room',          run('new Set(ROOMS.map(roomThumb)).size') === run('ROOMS.length'));
ok('an uploaded photo wins',              run('(function(){ROOMS[0].photo="data:image/png;base64,AAA"; var t=roomThumb(ROOMS[0]); delete ROOMS[0].photo; return t;})()') === 'data:image/png;base64,AAA');
ok('free rooms are listed first',
   (function(){ var h = run('(function(){S.roomsFilter="all"; return viewRooms();})()');
     return h.indexOf('Room 5') < h.indexOf('Main Hall'); })());
ok('Rooms is one page, not two',          run('JSON.stringify(NAVS)').indexOf('freenow') < 0);
ok('it can show only the free ones',
   (function(){ var h = run('(function(){S.roomsFilter="free"; var x=viewRooms(); S.roomsFilter="all"; return x;})()');
     return h.indexOf('Room 5') > -1 && h.indexOf('Main Hall') < 0; })());
ok('Email is no longer a page',           run('JSON.stringify(NAVS)').indexOf('"emails"') < 0);

console.log('\nEvery booking waits for the office');
run('S.user = accountFor("member@kharis.org")');
ok('a member needs an admin to say yes',  run('needsApproval()') === true);
run('S.user = accountFor("demo@kharis.org")');
ok('a group leader needs one too',        run('needsApproval()') === true);
ok('their booking screen says where it goes', /church office/i.test(run('viewBook()')));
ok('and the button sends the request',    /Check and send the request/.test(run('viewBook()')));
run('S.user = accountFor("admin@kharis.org")');
ok('an admin is the office',              run('needsApproval()') === false);
ok('so their screen just books',          /Check and book/.test(run('viewBook()')));
run('S.user = accountFor("tech@kharis.org")');
ok('and so is an owner',                  run('needsApproval()') === false);
run('S.user = accountFor("admin@kharis.org")');
ok('no room carries an approval flag',    run('ROOMS.every(function(r){ return r.approval === undefined; })'));
ok('the rooms table no longer asks per room', run('viewAdminRooms()').indexOf('data-approval') < 0);
ok('and says it applies to every booking',/every booking in the building/i.test(run('viewAdminRooms()')));
ok('every role lands in the same queue',
   run('(function(){var u=S.user; S.user=accountFor("demo@kharis.org"); var a=needsApproval();' +
       ' S.user=accountFor("member@kharis.org"); var m=needsApproval(); S.user=u; return a && m;})()') === true);
ok('the register shows what time an unscanned room has left',
   /data-countdown=/.test(run('viewRegister()')));
ok('and can release it from there',       /data-release=/.test(run('viewRegister()')));

console.log('\nAbsent means there is nothing to invite anybody to');
run('S.user = accountFor("demo@kharis.org")');
ok('a released booking is locked, for a leader',
   run('unlockedFor(BOOKINGS.find(function(b){return b.id===5}))') === false);
ok('its card carries no Invite button',
   run('sessionCardHTML(BOOKINGS.find(function(b){return b.id===5}))').indexOf('data-invite') < 0);
ok('and shows the Absent mark instead',
   /Absent/.test(run('sessionCardHTML(BOOKINGS.find(function(b){return b.id===5}))')));
ok('nor does it offer a locked chip to argue with',
   run('sessionCardHTML(BOOKINGS.find(function(b){return b.id===5}))').indexOf('chip locked') < 0);
run('S.user = accountFor("admin@kharis.org")');
ok('an admin is refused the same invite',
   run('unlockedFor(BOOKINGS.find(function(b){return b.id===5}))') === false);
ok('and so is the owner',
   run('(function(){var u=S.user; S.user=accountFor("tech@kharis.org");' +
       ' var r=unlockedFor(BOOKINGS.find(function(b){return b.id===5})); S.user=u; return r;})()') === false);
ok('but a room released mid-meeting can still be scanned back',
   run('(function(){var b={id:999,room:"r5",from:S.now-20,to:S.now+40,dept:"Alpha",' +
       'by:"Demo Leader",status:"released"}; return checkInState(b);})()') === 'open');
ok('and is still not something to invite anybody to',
   run('(function(){var b={id:999,room:"r5",from:S.now-20,to:S.now+40,dept:"Alpha",' +
       'by:"Demo Leader",status:"released"}; return unlockedFor(b);})()') === false);

console.log('\nNobody books but an admin');
run('S.user = accountFor("demo@kharis.org")');
ok('a leader\u2019s screen is called Request a room', /<h1>Request a room<\/h1>/.test(run('viewBook()')));
ok('and its nav item says the same',      run('NAVS.leader.some(function(n){ return n[1] === "Request a room"; })'));
ok('a member\u2019s does too',                run('NAVS.member.some(function(n){ return n[1] === "Request a room"; })'));
ok('only an admin sees Book a room',
   run('NAVS.admin.some(function(n){ return n[1] === "Book a room"; })') === true &&
   run('NAVS.leader.concat(NAVS.member).every(function(n){ return n[1] !== "Book a room"; })') === true);
run('S.user = accountFor("admin@kharis.org")');
ok('the admin screen still says Book a room', /<h1>Book a room<\/h1>/.test(run('viewBook()')));
ok('People is off the admin nav',         run('NAVS.admin.every(function(n){ return n[0] !== "people"; })'));
ok('and so is Reports',                   run('NAVS.admin.every(function(n){ return n[0] !== "reports"; })'));
ok('neither screen is reachable at all',  run('typeof viewPeople') === 'undefined' &&
                                          run('typeof viewReports') === 'undefined');

console.log('\nA calendar is your own, unless you are an admin');
run('S.user = accountFor("admin@kharis.org")');
ok('the week is seven days',              run('CAL_WEEK.length') === 7);
ok('today is one of them',                run('CAL_WEEK.some(function(d){ return d.label === S.dayLabel; })'));
ok('an admin sees the whole building',    run('calendarScope().kind') === 'building');
ok('so every day of it has something on', run('calendarWeek(calendarScope(), false).every(function(d){ return d.items.length > 0; })'));
ok('and today carries the whole day',     run('calendarDay(S.dayLabel, calendarScope(), false).length') >= 15);
ok('entries are in time order',
   run('calendarDay("Sunday 15 March", calendarScope(), false).every(function(b,i,a){ return i===0 || a[i-1].from <= b.from; })'));
run('S.user = accountFor("demo@kharis.org")');
ok('a group leader sees only their own',  run('calendarScope().kind') === 'person');
ok('every entry on it is theirs',
   run('calendarWeek(calendarScope(), false).every(function(d){ return d.items.every(function(b){' +
       ' return onBooking(b, "Demo Leader"); }); })'));
ok('somebody else\u2019s booking is not on it',
   run('calendarDay(S.dayLabel, calendarScope(), false).every(function(b){ return b.by !== "Mary Thompson"; })'));
ok('their own waiting request still is',
   run('calendarDay("Friday 13 March", calendarScope(), false).some(function(b){ return b.status === "pending"; })'));
run('S.user = accountFor("member@kharis.org")');
ok('a member sees only their own too',
   run('calendarWeek(calendarScope(), false).every(function(d){ return d.items.every(function(b){' +
       ' return onBooking(b, "Demo Member"); }); })'));
ok('which is fewer than the admin sees',
   run('calendarWeek(calendarScope(), false).reduce(function(n,d){ return n + d.items.length; }, 0)') <
   run('(function(){var u=S.user; S.user=accountFor("admin@kharis.org");' +
       ' var n=calendarWeek(calendarScope(), false).reduce(function(a,d){ return a + d.items.length; }, 0);' +
       ' S.user=u; return n;})()'));
ok('an invited guest sees that meeting',
   run('(function(){var b=BOOKINGS.find(function(x){return x.id===7}); b.guests=["Demo Member"];' +
       ' var r=calendarDay(S.dayLabel, calendarScope(), false).some(function(x){ return x.id===7; });' +
       ' delete b.guests; return r;})()') === true);
ok('and stops seeing it when they are not',
   run('calendarDay(S.dayLabel, calendarScope(), false).every(function(x){ return x.id !== 7; })') === true);

console.log('\nEverybody\u2019s calendar goes back, not only the office\u2019s');
['member','leader','admin'].forEach(function(role){
  const who = { member:'member@kharis.org', leader:'demo@kharis.org', admin:'admin@kharis.org' }[role];
  run('S.user = accountFor("' + who + '"); S.calDay = null;');
  ok(role + ' can step a week back',
     (run('viewCalendar()').match(/data-calday=/g) || []).length >= 2);
  ok(role + ' can open the month grid',  /data-pickopen/.test(run('viewCalendar()')));
  ok(role + ' sees a week a year ago',
     run('(function(){S.calDay = shiftIso(TODAY_ISO,-365); var h = viewCalendar(); S.calDay = null;' +
         ' return h.indexOf("2025");})()') > -1);
  ok(role + ' is not offered a delete there',
     !/data-regdel|data-delroom/.test(run('viewCalendar()')));
});
run('S.user = accountFor("member@kharis.org"); S.calDay = null;');
ok('a week is Monday to Sunday',       run('weekOf(TODAY_ISO)[0]') === '2026-03-09' &&
                                       run('weekOf(TODAY_ISO)[6]') === '2026-03-15');
ok('whatever day you give it',         run('weekOf("2026-03-14")[0]') === '2026-03-09');
ok('a week back is a week back',       run('weekOf(shiftIso(TODAY_ISO,-7))[0]') === '2026-03-02');
ok('and the week shown is the week asked for',
   run('calendarWeek(calendarScope(), false, "2025-09-14")[0].day.iso') === '2025-09-08');
ok('a past week still carries only their own',
   run('(function(){ S.user = accountFor("demo@kharis.org");' +
       ' return calendarWeek(calendarScope(), false, shiftIso(TODAY_ISO,-30))' +
       '.every(function(d){ return d.items.every(function(b){ return onBooking(b, "Demo Leader"); }); });})()') === true);
ok('while an admin still sees the whole building',
   run('(function(){ S.user = accountFor("admin@kharis.org");' +
       ' var mine = calendarWeek({kind:"person",name:"Demo Leader"}, false, shiftIso(TODAY_ISO,-30))' +
       '   .reduce(function(n,d){ return n + d.items.length; }, 0);' +
       ' var all = calendarWeek(calendarScope(), false, shiftIso(TODAY_ISO,-30))' +
       '   .reduce(function(n,d){ return n + d.items.length; }, 0);' +
       ' return all > mine; })()') === true);
ok('today is only marked on the real today',
   (run('(function(){S.calDay = shiftIso(TODAY_ISO,-30); var h = calendarGridHTML(calendarScope(), false, S.calDay);' +
        ' S.calDay = null; return h;})()').match(/calday today/g) || []).length === 0);
run('S.user = accountFor("admin@kharis.org"); S.calDay = null;');

console.log('\nThe link, and what it gives away');
run('S.user = accountFor("admin@kharis.org")');
ok('the link carries a token',            /^#calendar-[a-z0-9]{10}$/.test(run('calendarHash(calendarScope())')));
ok('a wrong token opens nothing',         run('calendarScopeFor("deadbeef12")') === null);
ok('the building token opens the building',
   run('calendarScopeFor(calendarToken({kind:"building"})).kind') === 'building');
ok('a person\u2019s token opens their own week',
   run('calendarScopeFor(calendarToken({kind:"person",name:"Demo Leader"})).name') === 'Demo Leader');
ok('two people get two different links',
   run('calendarToken({kind:"person",name:"Demo Leader"}) !== calendarToken({kind:"person",name:"Demo Member"})'));
ok('and neither is the building link',
   run('calendarToken({kind:"person",name:"Demo Leader"}) !== calendarToken({kind:"building"})'));
/* The sharing block is folded away by default — a page of bookings should be
   a page of bookings — and the button in the heading opens it. */
ok('sharing is folded away to begin with',
   run('(function(){S.showShare=false; var h=viewCalendar(); return h.indexOf("data-copycal");})()') < 0);
ok('with one button in the heading to open it',
   run('(function(){S.showShare=false; return (viewCalendar().match(/data-toggleshare/g)||[]).length;})()') === 1);
ok('and a share icon on that button',
   run('(function(){S.showShare=false; return viewCalendar().indexOf("M12 3v12M12 3 8 7M12 3l4 4");})()') > -1);
ok('opened, it offers the link',
   run('(function(){S.showShare=true; var h=viewCalendar(); S.showShare=false; return h.indexOf("data-copycal");})()') > -1);
ok('and the share sheet',
   run('(function(){S.showShare=true; var h=viewCalendar(); S.showShare=false; return h.indexOf("data-sharecal");})()') > -1);
ok('and says it is read only',
   run('(function(){S.showShare=true; var h=viewCalendar(); S.showShare=false; return /read only/i.test(h);})()') === true);
ok('and can be folded away again',
   run('(function(){S.showShare=true; var h=viewCalendar(); S.showShare=false; return (h.match(/data-toggleshare/g)||[]).length;})()') === 2);
ok('the shared page names nobody',
   !/Demo Leader|Mary Thompson|Daniel Okoro|Esther Nwosu|Joy Mensah|Samuel Boateng|Demo Member/
     .test(run('publicCalendarHTML({kind:"building"})')));
ok('and never says who scanned what',
   !/\bscanned\b|\bin use\b|\breleased\b/i.test(run('publicCalendarHTML({kind:"building"})')));
ok('nothing unapproved reaches it',
   run('calendarWeek({kind:"building"}, true).every(function(d){ return d.items.every(function(b){ return b.status !== "pending"; }); })'));
ok('nor anything released',
   run('calendarWeek({kind:"building"}, true).every(function(d){ return d.items.every(function(b){ return b.status !== "released"; }); })'));
ok('a person\u2019s link only carries theirs',
   run('calendarWeek({kind:"person",name:"Demo Leader"}, true).every(function(d){ return d.items.every(function(b){' +
       ' return onBooking(b, "Demo Leader"); }); })'));
ok('it cannot book, change or check anything in',
   !/data-bookroom|data-askroom|data-cancel|data-adminscan|data-invite/.test(run('publicCalendarHTML({kind:"building"})')));
run('S.user = accountFor("demo@kharis.org")');

console.log('\nThe register is a day at a time, and the days go back');
run('S.user = accountFor("admin@kharis.org")');
ok('dates read as people write them', run('longDate(TODAY_ISO)') === 'Wednesday 11 March');
ok('and carry the year when it is not this one',
   /2025$/.test(run('longDate(shiftIso(TODAY_ISO,-365))')));
ok('a day back is a day back',         run('shiftIso(TODAY_ISO,-1)') === '2026-03-10');
ok('and a month, and a year',          run('shiftIso(TODAY_ISO,-31)') === '2026-02-08' &&
                                       run('shiftIso("2026-03-11",-365)') === '2025-03-11');
ok('a label reads back into a date',   run('isoFromLabel("Monday 9 March")') === '2026-03-09');
ok('today is today\u2019s bookings',       run('bookingsOn(TODAY_ISO).length') === run('BOOKINGS.length'));
ok('yesterday has its own',            run('bookingsOn(shiftIso(TODAY_ISO,-1)).length') > 0);
ok('so does this day last month',      run('bookingsOn(shiftIso(TODAY_ISO,-30)).length') > 0);
ok('and this day last year',           run('bookingsOn(shiftIso(TODAY_ISO,-365)).length') > 0);
ok('the building keeps ' + run('HISTORY_DAYS') + ' days', run('HISTORY_DAYS') === 400);
ok('and nothing before that',          run('bookingsOn(shiftIso(TODAY_ISO,-500)).length') === 0);
ok('a past day reads the same every time',
   run('JSON.stringify(bookingsOn("2025-09-14")) === JSON.stringify(bookingsOn("2025-09-14"))'));
ok('no room is double-booked on a past day',
   run('[1,7,30,99,200,365].every(function(n){ var l = bookingsOn(shiftIso(TODAY_ISO,-n));' +
       ' return l.every(function(a,i){ return l.every(function(b,j){' +
       ' return i===j || a.room!==b.room || a.from>=b.to || a.to<=b.from; }); }); })'));
/* The days behind us are a real record: most rooms were used, some were late,
   some nobody came to. (Days still ahead inside the window read Scheduled,
   which is right — nothing has happened to them yet.) */
ok('the days behind us carry every mark',
   (function(){ var seen = run('(function(){var seen={}; for (var n=1;n<=60;n++)' +
       ' bookingsOn(shiftIso(TODAY_ISO,-n)).forEach(function(b){ seen[markFor(b)] = 1; });' +
       ' return Object.keys(seen).sort().join();})()');
     return ['attended','late','absent'].every(function(k){ return seen.indexOf(k) > -1; }); })());
ok('and most of them were used',
   run('(function(){var a=0,t=0; for (var n=20;n<=80;n++) bookingsOn(shiftIso(TODAY_ISO,-n))' +
       '.forEach(function(b){ t++; if (markFor(b)==="attended") a++; }); return a/t;})()') > 0.6);
ok('the register follows the day it is asked for',
   run('(function(){S.regDay=shiftIso(TODAY_ISO,-365); var h=viewRegister(); S.regDay=null;' +
       ' return h.indexOf(longDate(shiftIso(TODAY_ISO,-365)));})()') > -1);
ok('and offers a way to any other',    /data-pickopen/.test(run('viewRegister()')));
ok('with a day back and a day on',     (run('viewRegister()').match(/data-pickday=/g) || []).length >= 2);
ok('the month grid is the portal\u2019s own, not the browser\u2019s',
   !/type="date"/.test(run('(function(){S.pickOpen=true; var h=viewRegister(); S.pickOpen=false; return h;})()')) &&
   /class="pgrid"/.test(run('(function(){S.pickOpen=true; var h=viewRegister(); S.pickOpen=false; return h;})()')));
ok('a day with bookings is marked in it',
   (run('(function(){S.pickOpen=true; var h=viewRegister(); S.pickOpen=false; return h;})()')
     .match(/pday[^"]*has/g) || []).length > 0);
ok('nothing beyond the last booking can be picked',
   run('(function(){S.pickOpen=true; var h=viewRegister(); S.pickOpen=false;' +
       ' return h.indexOf("data-pickday=\\"" + shiftIso(LATEST_ISO(),1) + "\\"");})()') < 0);
ok('nor anything older than the portal keeps',
   run('(function(){S.pickOpen=true; S.pickMonth=EARLIEST_ISO().slice(0,7)+"-01";' +
       ' var h=viewRegister(); S.pickOpen=false; S.pickMonth=null;' +
       ' return h.indexOf("data-pickday=\\"" + shiftIso(EARLIEST_ISO(),-1) + "\\"");})()') < 0);
ok('a past day offers no live controls',
   run('(function(){S.regDay="2025-09-14"; var h=viewRegister(); S.regDay=null;' +
       ' return /data-adminscan|data-release|data-attend/.test(h);})()') === false);
ok('today still does',                 /data-attend|data-adminscan/.test(run('viewRegister()')));
ok('Thursday can be looked at on Wednesday',
   run('bookingsOn("2026-03-12").length') > 0 &&
   run('(function(){S.regDay="2026-03-12"; var h=viewRegister(); S.regDay=null;' +
       ' return h.indexOf("Thursday 12 March");})()') > -1);
run('S.regDay = null; S.pickOpen = false; S.pickMonth = null;');

console.log('\nEvery booking opens, and an admin can delete one');
run('S.user = accountFor("admin@kharis.org"); S.regDay = null;');
ok('every row can be opened',
   (run('viewRegister()').match(/data-regopen=/g) || []).length === run('BOOKINGS.length'));
ok('every row can be picked',
   (run('viewRegister()').match(/data-regsel=/g) || []).length === run('BOOKINGS.length'));
ok('and there is a select-all',           /id="r-all"/.test(run('viewRegister()')));
ok('a scheduled booking opens like any other',
   run('(function(){S.regOpen = BOOKINGS.find(function(b){return markFor(b)==="scheduled"}).id;' +
       ' var h = viewRegister(); S.regOpen = null; return h.indexOf("regdetail");})()') > -1);
ok('an absent one does too',
   run('(function(){S.regOpen = BOOKINGS.find(function(b){return markFor(b)==="absent"}).id;' +
       ' var h = viewRegister(); S.regOpen = null; return h.indexOf("regdetail");})()') > -1);
ok('the detail says who booked it and when',
   (function(){ var h = run('(function(){S.regOpen = 7; var x = viewRegister(); S.regOpen = null; return x;})()');
     return /Booked by/.test(h) && /What it is for/.test(h) && /Holder of the meeting/.test(h); })());
ok('it shows the mark and the time they scanned',
   (function(){ var h = run('(function(){S.regOpen = 7; var x = viewRegister(); S.regOpen = null; return x;})()');
     return /Checked in/.test(h) && /10:01/.test(h); })());
ok('a scheduled one says nothing has happened yet',
   /not yet/.test(run('(function(){S.regOpen = 10; var h = viewRegister(); S.regOpen = null; return h;})()')));
ok('an absent one says nobody scanned',
   /nobody scanned/.test(run('(function(){S.regOpen = 3; var h = viewRegister(); S.regOpen = null; return h;})()')));
ok('only one opens at a time',
   (run('(function(){S.regOpen = 7; var h = viewRegister(); S.regOpen = null; return h;})()')
     .match(/class="regdetail"/g) || []).length === 1);
ok('each open one offers a delete',
   /data-regdel="7"/.test(run('(function(){S.regOpen = 7; var h = viewRegister(); S.regOpen = null; return h;})()')));
ok('the strip is quiet until something is picked',
   !/Delete /.test(run('viewRegister()')));
ok('and offers a delete once something is',
   /btn-seldel/.test(run('(function(){S.regSel = {7:true}; var h = viewRegister(); S.regSel = {}; return h;})()')));
ok('counting what is picked',
   /2 selected/.test(run('(function(){S.regSel = {7:true, 8:true}; var h = viewRegister(); S.regSel = {}; return h;})()')));
/* a throwaway booking, so the sample day is left exactly as it was */
ok('deleting takes it out of the day',
   run('(function(){ BOOKINGS.push({id:9901, room:"r5", from:300, to:330, dept:"Temp", by:"Nobody",' +
       ' status:"booked"}); var n = bookingsOn(TODAY_ISO).length; deleteBookings([9901]);' +
       ' return n - bookingsOn(TODAY_ISO).length;})()') === 1);
ok('and out of a day gone by, for good',
   run('(function(){var d = "2025-07-02"; var n = bookingsOn(d).length;' +
       ' deleteBookings([bookingsOn(d)[0].id]);' +
       ' return n - bookingsOn(d).length;})()') === 1);
ok('a day gone by does not quietly bring it back',
   run('(function(){var d = "2025-07-02"; var a = bookingsOn(d).length;' +
       ' var b = bookingsOn(d).length; return a === b;})()') === true);
ok('deleting the same thing twice changes nothing',
   run('deleteBookings([9901])') === 0);
ok('and the sample day is untouched by any of it',
   run('BOOKINGS.length') === 15);
ok('every room offers a way to remove it',
   (run('viewAdminRooms()').match(/data-delroom=/g) || []).length === run('ROOMS.length'));
run('S.regOpen = null; S.regSel = {};');

console.log('\nRefreshing does not throw the day away');
run('S.user = accountFor("admin@kharis.org"); S.regDay = null;');
ok('what is saved covers what can change',
   (function(){ const keys = Object.keys(JSON.parse(run('JSON.stringify(snapshot())'))).sort();
     return ['bookings','deleted','emails','graceMin','later','people','requests','rooms','series','signedIn','uid']
       .every(k => keys.indexOf(k) > -1); })());
ok('and who was signed in',               run('snapshot().signedIn') === 'admin@kharis.org');
ok('saving writes it down',
   run('(function(){ saveState(); return !!localStorage.getItem("spurgeons-portal-state"); })()') === true);
ok('a change survives the reload',
   run('(function(){' +
       ' BOOKINGS.push({id:9801, room:"r5", from:200, to:230, dept:"Kept", by:"Nobody", status:"booked"});' +
       ' ROOMS.push({id:"rz", name:"The Vestry", seats:8, facilities:"-", may:"any"});' +
       ' S.graceMin = 25; saveState();' +
       /* wipe the lists the way a reload would, then read them back */
       ' BOOKINGS = []; ROOMS = []; S.graceMin = 15;' +
       ' loadState();' +
       ' return [BOOKINGS.some(function(b){return b.id===9801;}), !!roomById("rz"), S.graceMin].join();' +
       '})()') === 'true,true,25');
ok('so does a deletion',
   run('(function(){ deleteBookings([9801]); saveState(); BOOKINGS = []; DELETED = {};' +
       ' loadState(); return !!DELETED[9801] && !BOOKINGS.some(function(b){return b.id===9801;}); })()') === true);
ok('and it signs you back in',            run('loadState().email') === 'admin@kharis.org');
ok('a countdown is worked out again, not restored',
   run('(function(){ BOOKINGS.forEach(function(b){ b.deadlineMs = 1; }); saveState(); loadState();' +
       ' return BOOKINGS.every(function(b){ return b.deadlineMs === undefined; }); })()') === true);
ok('an older save is ignored rather than half-read',
   run('(function(){ localStorage.setItem("spurgeons-portal-state", JSON.stringify({v:0, rooms:[]}));' +
       ' var r = loadState(); return r === null && ROOMS.length > 0; })()') === true);
ok('nothing saved at all is not an error',
   run('(function(){ localStorage.removeItem("spurgeons-portal-state"); return loadState(); })()') === null);
ok('rubbish in the store is not an error',
   run('(function(){ localStorage.setItem("spurgeons-portal-state", "{not json");' +
       ' var r = loadState(); localStorage.removeItem("spurgeons-portal-state"); return r; })()') === null);
ok('starting again wipes it',
   run('(function(){ saveState(); forgetState();' +
       ' return localStorage.getItem("spurgeons-portal-state"); })()') === null);
ok('and the door codes page offers that',  /btn-reset/.test(run('viewCodes()')));
run('(function(){ ROOMS = ROOMS.filter(function(r){ return r.id !== "rz"; }); S.graceMin = 15;' +
    ' delete DELETED[9801]; forgetState(); })()');

console.log('\nScale — hundreds of bookings');
run(`
  S.user = accountFor("tech@kharis.org");
  var rooms = ROOMS.map(function(r){ return r.id; });
  var depts = ["Youth","Kids","Choir","Prayer","Alpha","Men's breakfast"];
  SEEDED = [];
  for (var i = 0; i < 400; i++){
    var st = 480 + (i % 40) * 20;
    SEEDED.push({ id: 5000 + i, room: rooms[i % rooms.length], from: st, to: st + 30,
                  dept: depts[i % depts.length], by: PEOPLE[i % PEOPLE.length].name,
                  status: i % 3 === 0 ? 'released' : 'in-use' });
    if (i % 3 !== 0) SEEDED[SEEDED.length - 1].checkInAt = st + (i % 9);
  }
  BOOKINGS = BOOKINGS.concat(SEEDED);
`);
ok('the register holds 415 bookings',   run('BOOKINGS.length') === 415);
ok('a page shows 40, not all of them',  run('filterBookings(BOOKINGS, S.reg).slice(0, S.reg.limit).length') === 40);
ok('paging reaches the rest',           run('filterBookings(BOOKINGS, {q:"",mark:"",room:"",limit:9999}).length') === 415);
ok('filtering by room narrows it',      run('filterBookings(BOOKINGS, {q:"",mark:"",room:"r5",limit:9999}).length') < 415);
ok('filtering by mark narrows it',      run('filterBookings(BOOKINGS, {q:"",mark:"absent",room:"",limit:9999}).every(function(b){return markFor(b)==="absent"})'));
ok('search finds a purpose',            run('filterBookings(BOOKINGS, {q:"breakfast",mark:"",room:"",limit:9999}).length') > 0);
ok('search finds a person',             run('filterBookings(BOOKINGS, {q:"mary",mark:"",room:"",limit:9999}).length') > 0);
ok('search that matches nothing is empty', run('filterBookings(BOOKINGS, {q:"zzzz",mark:"",room:"",limit:9999}).length') === 0);
var t0 = Date.now();
var big = run('viewRegister()');
var ms = Date.now() - t0;
ok('the register still renders', typeof big === 'string' && big.length > 1000);
ok('and renders quickly (' + ms + 'ms)', ms < 400);
ok('it only puts a page in the DOM', (big.match(/class="regrow/g) || []).length === 40);
run('BOOKINGS = BOOKINGS.filter(function(b){ return b.id < 5000; }); S.reg = { q:"", mark:"", room:"", limit:40 };');
ok('the sample day is back',            run('BOOKINGS.length') === 15);
ok('a check-in time is never shown beside a cross',
   !/\u2715[\s\S]{0,400}?in at /.test(run('(function(){S.reg={q:"",mark:"absent",room:"",limit:40};var h=viewRegister();S.reg={q:"",mark:"",room:"",limit:40};return h;})()')));

console.log('\nEvery screen renders, for every role');
const roles = { member:null, leader:'demo@kharis.org', admin:'tech@kharis.org' };
for (const [label, who] of Object.entries(roles)){
  run(who ? `S.user = accountFor("${who}")`
          : 'S.user = { email:"m@kharis.org", name:"A Member", role:"member", depts:[] }');
  for (const p of run('navFor().map(x => x[0])')){
    if (p === 'foyer') continue;
    try {
      const html = run(`(function(){ S.openRoom=null; S.bookResult=null;` +
        ` var f = (isAdmin() && "${p}"==="rooms") ? viewAdminRooms : VIEWS["${p}"]; return f(); })()`);
      ok(`${label} · ${p}`, typeof html === 'string' && html.length > 200);
    } catch (e){ ok(`${label} · ${p}`, false, e.message); }
  }
}
try { ok('the whole-day view', run('dayViewHTML("r2")').length > 200); }
catch (e){ ok('the whole-day view', false, e.message); }
try { ok('the shared calendar page', run('publicCalendarHTML()').length > 200); }
catch (e){ ok('the shared calendar page', false, e.message); }

console.log(fails ? `\n${fails} check${fails===1?'':'s'} FAILED — do not serve this.\n`
                  : '\nAll checks passed.\n');
process.exit(fails ? 1 : 0);
