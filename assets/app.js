

S.page = 'hub'; S.openRoom = null; S.bookResult = null; S.pendingEmail = null;
S.openMail = null; S.openInvite = null; S.inviteBooking = null; S.roomsFilter = 'all'; S.askResult = null;
S.pendingScan = null; S.openCode = null; S.showShare = false; S.pickOpen = false; S.calEarlier = false;
S.photoRoom = null; S.photoAt = 0;
/* The log's own filters: what kind, which room, and which day of it. */
S.logKind = 'all'; S.logRoom = ''; S.logDay = '';
/* Answering an ask, and adding a booking, without leaving the week.
   Ruth, 26 December. answerOpen is the booking whose three answers are
   showing; quickDay is the day whose add box is open, and quick is what
   has been typed into it. */
S.answerOpen = null; S.quickDay = null; S.quick = {};

const $ = id => document.getElementById(id);
const screens = ['screen-signin','screen-app','screen-foyer','screen-door','screen-cal'];
/* Shown before any of them, and never shown again. Every screen starts
   hidden, so whatever the portal is waiting for, the page must not be blank
   while it waits. */
const BOOT = 'screen-boot';
function show(which){
  screens.forEach(s => { $(s).hidden = (s !== which); });
  if ($(BOOT)) $(BOOT).hidden = true;
  window.scrollTo({ top:0, behavior:'instant' });
}
/* What the wait is for, while it is still going on. */
function bootSaid(words){
  const el = $('boot-said');
  if (el && $(BOOT) && !$(BOOT).hidden) el.textContent = words;
}


let audioCtx = null;
function soundOn(){
  try { return localStorage.getItem('spurgeons-sound') !== 'off'; } catch (e){ return true; }
}
function setSound(on, announce){
  try { localStorage.setItem('spurgeons-sound', on ? 'on' : 'off'); } catch (e){}
  const b = $('btn-sound');
  if (b){
    b.setAttribute('aria-pressed', String(on));
    b.title = on ? 'The sound is on' : 'The sound is off';
    b.classList.toggle('muted-ctl', !on);
  }
  if (announce){ toast(on ? 'Sound on.' : 'Sound off.', 'good'); if (on) tick(); }
}
function audioOut(){
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    if (!audioCtx) audioCtx = new AC();
    return audioCtx;
  } catch (e){ return null; }
}
/* The first touch anywhere on the page is the moment the browser allows a
   sound to be started. Take it, whatever it was for. */
function unlockAudio(){
  const ctx = audioOut();
  if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
}
['pointerdown','touchstart','keydown'].forEach(ev =>
  document.addEventListener(ev, unlockAudio, { capture:true, passive:true }));

function playTick(ctx){
  const t0 = ctx.currentTime + 0.02;
  [[988, 0], [1319, 0.085]].forEach(pair => {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(pair[0], t0 + pair[1]);
    g.gain.setValueAtTime(0.0001, t0 + pair[1]);
    g.gain.exponentialRampToValueAtTime(0.22, t0 + pair[1] + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + pair[1] + 0.16);
    o.connect(g).connect(ctx.destination);
    o.start(t0 + pair[1]);
    o.stop(t0 + pair[1] + 0.18);
  });
}
function tick(){
  if (!soundOn()) return;
  const ctx = audioOut();
  if (!ctx) return;
  try {
    // scheduling into a suspended context plays nothing at all, so wait for it
    if (ctx.state === 'suspended') ctx.resume().then(() => playTick(ctx)).catch(() => {});
    else playTick(ctx);
  } catch (e){ /* a browser that will not make a sound is not a failure */ }
}

/* ---------- toast ---------- */
/* A message stays long enough to be read: longer ones for longer. */
const TOAST_LEAST_MS = 4600, TOAST_START_MS = 2000, TOAST_LETTER_MS = 65;
let toastTimer;
function toast(msg, kind){
  document.querySelectorAll('.toast').forEach(t => t.remove());
  const el = document.createElement('div');
  el.className = 'toast ' + (kind || '');
  el.textContent = msg;
  /* The box it goes in is always on the page and is what a screen reader
     listens to. One that arrives already full of words is often not read. */
  $('toasts').appendChild(el);
  clearTimeout(toastTimer);
  /* Long enough to read what it says, and gone at a press if it is in the way. */
  el.addEventListener('click', () => el.remove());
  toastTimer = setTimeout(() => el.remove(), Math.max(TOAST_LEAST_MS, TOAST_START_MS + String(msg).length * TOAST_LETTER_MS));
}

/* ---------- on its way ----------
   Whatever was pressed says so until the answer is back and drawn, and cannot
   be pressed again meanwhile. Done once, here, for every button that saves. */
let pressed = null, busyBtn = null;
document.addEventListener('click', e => {
  const t = e.target.closest && e.target.closest('button');
  if (t && t === busyBtn){ e.preventDefault(); e.stopImmediatePropagation(); return; }
  pressed = t || null;
}, true);
document.addEventListener('change', () => {
  pressed = null;
  if ($('e-miss')) $('e-miss').hidden = true;                    // it was about what has just been changed
}, true);

function nowSending(){
  const t = pressed;
  if (busyBtn || !t || !t.closest('#view, .modal')) return;      // signing in says its own
  if (!t.isConnected){ toast('Sending\u2026', ''); return; }
  busyBtn = t;
  t.dataset.was = t.innerHTML;
  t.style.minWidth = t.offsetWidth + 'px';                       // so nothing beside it moves
  t.setAttribute('aria-busy', 'true');
  if (t.textContent.trim().length > 1)
    t.textContent = t.dataset.busy || (/^Save/.test(t.textContent) ? 'Saving\u2026' : 'Sending\u2026');
}
function allBack(){
  const t = busyBtn;
  busyBtn = null; pressed = null;
  if (!t) return;
  t.innerHTML = t.dataset.was;
  t.style.minWidth = '';
  t.removeAttribute('aria-busy');
  delete t.dataset.was;
}
API.watch.sending = nowSending;
API.watch.quiet = allBack;

/* ---------- grace period ---------- */
/* Each unscanned booking that is already running gets a real deadline, so the
   countdown on screen is the same number the background job is working to.    */
function armDeadlines(){
  BOOKINGS.forEach(b => {
    if (b.status === 'booked' && b.from <= S.now && b.to > S.now){
      const minsLeft = (b.from + S.graceMin) - S.now;
      const was = b.deadlineMs;
      b.deadlineMs = Date.now() + Math.max(minsLeft, 0) * 60000;
      if (was && b.deadlineMs > was) b.warned = false;   // a longer grace period re-arms the warning
    } else {
      delete b.deadlineMs; delete b.warned;
    }
  });
}
function graceLeft(b){
  if (!b || !b.deadlineMs) return null;
  return Math.max(0, Math.round((b.deadlineMs - Date.now()) / 1000));
}
function graceLeftText(b){
  const s = graceLeft(b);
  if (s === null) return '—';
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2,'0');
}

/* ---------- render ---------- */
/* How to find a thing again once the screen has been drawn afresh: by its id,
   or by what it does. So the keyboard stays where it was, on a button too. */
function sameAgain(el){
  if (el.id) return '#' + CSS.escape(el.id);
  const mark = Array.prototype.find.call(el.attributes || [], x => x.name.startsWith('data-') && x.value &&
    !['data-was', 'data-busy'].includes(x.name));
  return mark ? '[' + mark.name + '="' + CSS.escape(mark.value) + '"]' : null;
}
/* A board that cannot reach the building goes on showing what it last knew,
   which is right for a minute and wrong for an hour. After a couple of tries
   it says how old it is. */
const MISSES_BEFORE_SAYING = 2;
function sayStale(){
  const words = (S.missed || 0) >= MISSES_BEFORE_SAYING && S.nowBase != null
    ? 'Not updated since ' + hhmm(S.nowBase) + '. Trying again every minute.' : '';
  ['stale', 'foyer-stale'].forEach(id => { $(id).textContent = words; $(id).hidden = !words; });
}
function render(){
  if (!S.user) return;
  pruneRequests();                 // answered more than a fortnight ago: gone
  /* The Utility log is the office's, and so is every page of it. The API
     refuses anybody else, and this is the screen keeping up with that rather
     than being what enforces it. */
  if (appOf(S.page) === 'utility' && !isAdmin()) S.page = 'hub';
  const nav = navFor();
  /* On the Hub's own front screen there is no menu at all: the grid has the
     width to itself, the way Microsoft's does. */
  $('screen-app').classList.toggle('athub', appOf(S.page) === 'hub');
  /* The sound is the chime when somebody checks in at a door, which is a
     booking and nothing to do with meters. Ruth, 31 December: "utility log
     shouldnt be included with this." It is still on, and still audible —
     the switch for it simply lives where the thing it switches happens. */
  $('btn-sound').hidden = appOf(S.page) !== 'seats';
  /* Standing on a page whose last room has just gone: moved off it, and told
     why. Silently landing somewhere else is the thing Ruth asked me not to
     do — "not just dissapear without explanation". */
  if (lockedPage(S.page)){ toast(lockedWhy(S.page), 'bad'); S.page = homePage(); }
  if (nav.length && !nav.some(([k]) => k === S.page)) S.page = homePage();

  $('daychip').textContent = S.dayLabel + ' · ' + hhmm(S.now);
  $('whoname').textContent = S.user.name + ' · ' + ROLE_LABEL[S.user.role];
  $('whoinit').textContent = S.user.name.split(' ').map(w => w[0]).join('').slice(0,2).toUpperCase();

  // the badge counts what still needs an answer, not everything ever asked
  const pending = openRequests().length + LATER.filter(b => b.status === 'pending').length;
  const inNav = document.activeElement && $('nav').contains(document.activeElement)
    ? sameAgain(document.activeElement) : null;
  $('nav').innerHTML = navHTML(nav, pending);
  if (inNav && $('nav').querySelector(inNav)) $('nav').querySelector(inNav).focus({ preventScroll:true });
  $('office').innerHTML = officeWaysHTML() ? 'The office' + officeWaysHTML() : '';
  sayStale();

  const a = document.activeElement;
  const keep = a && $('view').contains(a) && a !== $('view') && sameAgain(a)
    ? { sel:sameAgain(a), start:a.selectionStart, end:a.selectionEnd } : null;

  if (S.openRoom && !isAdmin()) S.openRoom = null;   // belt and braces
  const fn = (isAdmin() && S.page === 'rooms') ? viewAdminRooms : VIEWS[S.page];

  let html;
  try {
    // a room tapped anywhere opens its day, not just on the Rooms page
    html = S.openRoom ? dayViewHTML(S.openRoom) : (fn ? fn() : viewRooms());
  } catch (e) {
    if (typeof console !== 'undefined' && console.error) console.error('screen', S.page, e);
    html = '<div class="stack"><div class="card stack">' +
      '<h2>That screen would not open</h2>' +
      '<p class="muted">Something on it is not what the Hub expected. Nothing is lost and ' +
      'nothing is booked or cancelled by this. Every other screen still works.</p>' +
      '<p class="dim">' + esc(S.page + ': ' + String((e && e.message) || e)) + '</p>' +
      '<button class="btn ghost" data-nav="' + (isAdmin() ? 'calendar' : 'myday') +
      '" style="align-self:flex-start">Go back</button>' +
      '</div></div>';
  }
  const was = lanesNow();
  $('view').innerHTML = html;
  paintQRs();
  lanesMove(was);

  saveState();                     // so a refresh does not throw the day away
  if (!$('screen-app').hidden) rememberPlace();

  if (keep){                       // a filter box should not lose focus mid-word
    const el = $('view').querySelector(keep.sel);
    if (el){
      el.focus({ preventScroll:true });
      try { if (keep.start != null) el.setSelectionRange(keep.start, keep.end); } catch (e){}
    }
  }
}

/* A block on a day slides to where it now is, and a new one grows into place,
 * so a changed time or somebody else's booking is seen to happen. Nothing
 * moves when nothing changed, and nothing moves for anybody who has asked
 * for less movement. */
function lanesNow(){
  const out = { lanes:{}, blocks:{} };
  document.querySelectorAll('[data-lane]').forEach(el => { out.lanes[el.dataset.lane] = true; });
  document.querySelectorAll('[data-block]').forEach(el => {
    out.blocks[el.dataset.block] = { left: el.style.left, width: el.style.width };
  });
  return out;
}
function lanesMove(was){
  if (stillPictures()) return;
  document.querySelectorAll('[data-block]').forEach(el => {
    const old = was.blocks[el.dataset.block];
    const now = { left: el.style.left, width: el.style.width };
    const from = old || { left: now.left, width: '0%' };
    const lane = el.closest('[data-lane]');
    if (old ? (old.left === now.left && old.width === now.width)
            : !(lane && was.lanes[lane.dataset.lane])) return;
    el.animate([from, now], { duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)' });
  });
}

/* The menu, in its groups.
 *
 * Prayer is the first group rather than a decorated one. It had a panel with
 * a light travelling round it for a day; Ruth, 11 December: 'remove the
 * moving effect, i dont like it'. Being first in the list is the emphasis.
 */
/* A locked page is pressable on purpose: the press is how the reason gets
   told. It says why, and stays where it is. */
function pressLocked(k){
  toast(lockedWhy(k) || 'That is not open at the moment.', 'bad');
}

function navHTML(nav, pending){
  const groups = [];
  nav.forEach(([k, label, group]) => {
    if (group || !groups.length) groups.push({ name: group || '', items: [] });
    groups[groups.length - 1].items.push([k, label]);
  });

  return groups.map(g => {
    const buttons = g.items.map(([k, label]) => {
      /* A page with no room behind it stays in the menu, greyed, with a
         padlock on it. Pressing it says why rather than doing nothing. */
      const shut = lockedPage(k);
      return '<button data-' + (shut ? 'locked' : 'nav') + '="' + k + '"' +
        (shut ? ' class="locked" aria-disabled="true" title="' + esc(lockedWhy(k)) + '"' : '') +
        (k === S.page && !shut ? ' aria-current="page"' : '') + '>' +
        icon(k) + '<span>' + label + '</span>' +
        (shut ? '<span class="lockmark" aria-hidden="true">' + icon('lock') + '</span>' : '') +
        (k === 'requests' && pending ? '<span class="badge">' + pending + '</span>' : '') +
        '</button>';
    }).join('');
    return (g.name ? '<span class="grp">' + esc(g.name) + '</span>' : '') + buttons;
  }).join('');
}

function closeDrawer(){
  $('navwrap').classList.remove('open');
  $('navscrim').classList.remove('open');
  $('btn-burger').setAttribute('aria-expanded','false');
}
function toggleDrawer(){
  const open = !$('navwrap').classList.contains('open');
  $('navwrap').classList.toggle('open', open);
  $('navscrim').classList.toggle('open', open);
  $('btn-burger').setAttribute('aria-expanded', String(open));
}

/* A typed time, tidied when they leave the box.
 *
 * Tidying while they type fights them: '1' becomes '01:00' before they can
 * reach the 0 of 10:15. So it waits for change or blur, and anything that
 * is not a time at all leaves the box as it was rather than guessing. */
const TIME_BOXES = ['f-from','f-to','p-from','p-to','a-from','a-to','pr-from','pr-to'];
function tidyTimeBox(el){
  if (!el || !TIME_BOXES.includes(el.id)) return false;
  S.timesSet[el.id.split('-')[0]] = true;
  const tidy = tidyTime(el.value);
  if (tidy) el.value = tidy;
  return true;
}
document.addEventListener('blur', e => {
  if (tidyTimeBox(e.target)) {
    if (e.target.id.startsWith('f-')){ const k = S.form.overnight; readForm(); S.form.overnight = k; }
    else if (e.target.id.startsWith('p-')) readPlan();
    else if (e.target.id.startsWith('pr-')) readPray();
    render();
  }
}, true);

/* Every form that asks for a time, brought to the live one.
 *
 * Called from takeBuilding, which is the moment the clock arrives and the
 * only moment that always happens. Hooking it to opening a screen was not
 * enough: Ruth, 20 December, still looking at 06:00 at 11:51. On a fresh
 * load the screen is drawn before the API has answered, so the check ran
 * while S.now was still 0 and never ran again.
 *
 * Every form is left alone the instant anybody touches it. */
function formsFollowTheClock(){
  openOnAnHourThatIsLeft();
  openPrayOnAnHourThatIsLeft();
  openAskOnAnHourThatIsLeft();
}

/* An hour that has already gone is no way to greet somebody. Only a form
   nobody has touched is moved, so going back to a half-filled one keeps
   what was typed, and a clock of 0 means the API has not said what time it
   is yet, so nothing is decided on it. */
function openOnAnHourThatIsLeft(){
  if (!S.now || S.timesSet.f) return;
  if (!formIsUntouched(S.form)) return;
  S.form = Object.assign({}, S.form, openingSlot(120, '19:00'));
  S.bookResult = null;
}

/* The same for the other two forms that ask for a time. Ruth, 20 December:
   "these times should always be in accordance to the live time now." The
   prayer hour is an hour; the office's own ask is two, like a booking. */
function openPrayOnAnHourThatIsLeft(){
  if (!S.now || S.timesSet.pr || S.pray.room || S.pray.day) return;
  S.pray = Object.assign({}, S.pray, openingSlot(60, '06:00'));
  S.prayResult = null;
}
function openAskOnAnHourThatIsLeft(){
  if (!S.now || S.timesSet.a) return;
  if (S.ask.room || S.ask.typedRoom || S.ask.dept || S.ask.day) return;
  S.ask = Object.assign({}, S.ask, openingSlot(120, '10:00'));
}

/* Where somebody is, kept in the browser's own history, so Back on a phone goes
   to the screen before and not out of the Hub. The address never changes: the
   part after the # belongs to scans and shared links. */
const PLACE = ['page', 'room', 'code', 'wall'];
const placeNow = wall => ({ page:S.page, room:S.openRoom || null, code:S.openCode || null, wall:wall || null });
let placed = false;                // the first screen takes the entry it was opened on
function rememberPlace(wall){
  const now = placeNow(wall), was = history.state;
  if (was && was.page && PLACE.every(k => (was[k] || null) === now[k])) placed = true;
  else {
    history[placed && was && was.page ? 'pushState' : 'replaceState'](now, '');
    placed = true;
  }
}
function wentBack(e){
  const to = e.state;
  if (!S.user || !to || !to.page) return;
  /* A box or the menu is what Back closes first, and the screen stays put. */
  if ($('modal-root').innerHTML || $('navwrap').classList.contains('open')){
    closeModal(); closeDrawer();
    history.pushState(placeNow(), '');
    return;
  }
  S.doorScreen = null;
  show('screen-app');
  go(to.page, to);
}

function go(p, at){
  closeDrawer();
  if (p === 'foyer'){ showFoyer(); return; }
  stopCamera();
  S.page = p; S.openRoom = (at && at.room) || null; S.openCode = (at && at.code) || null;
  // The email record lives in the database, so it is fetched when it is
  // looked at rather than carried about.
  if (p === 'mail') refreshEmails().then(render);
  if (p === 'logs') refreshLogs().then(render);
  /* The Utility log lives in the database like everything else, so it is
     fetched when somebody looks at it rather than carried about. Leaving the
     app puts its half-filled forms away. */
  if (appOf(p) === 'utility') refreshUtilities().then(render);
  else shutUtilForms();
  if (p === 'book'){
    openOnAnHourThatIsLeft();
   
    refreshBuilding(scheduleWindow()).then(() => {
      if (S.page !== 'book') return;
      openOnAnHourThatIsLeft();
      render();
    });
  }
  if (p !== 'register'){ S.regDay = null; S.regOpen = null; S.regSel = {}; }
  if (p === 'pray') openPrayOnAnHourThatIsLeft();
  if (p === 'ask')  openAskOnAnHourThatIsLeft();
  if (p !== 'calendar') S.calDay = null;
  // Both prayer screens look at the same week, so moving between them keeps
  // it. Leaving prayer altogether puts it back to this week.
  if (p !== 'pray' && p !== 'prayer'){
    S.prayDay = null; S.prayOpen = null; S.prayResult = null; S.prayPick = false;
    S.praySpaces = '';
  }
  if (p !== 'register' && p !== 'calendar' && p !== 'logs') S.pickOpen = false;
  render();
  $('view').focus({ preventScroll:true });
  window.scrollTo({ top:0, behavior:'instant' });
}


function openScanFromHash(){
  const hit = parseScanPayload(location.hash || '');
  if (!hit) return false;
  const roomId = hit.room, code = hit.code;
  if (!roomById(roomId)) return false;
  if (!S.user){
    S.pendingScan = { room:roomId, code, at:Date.now() };
    resetSignin(); show('screen-signin');
    signinMsg('<div class="note"><strong>Sign in to check in to ' + esc(roomName(roomId)) +
      '.</strong> You scanned the code by the door; the portal needs to know who you are before it ' +
      'can put the room in use.</div>');
    return true;
  }
  history.replaceState(null, '', location.pathname);
  show('screen-app');
  const ok = scanConfirm(roomId, code, false);
  if (ok){ S.page = 'myday'; render(); } else render();
  return true;
}


function openSharedFromHash(){
  const m = /^#shared-([0-9a-f]{32})$/.exec(location.hash || '');
  if (!m) return false;
  openShared(m[1]);
  return true;
}

async function openShared(token){
  show('screen-cal');
  $('cal-body').innerHTML = '<div class="note">Opening\u2026</div>';
  try {
    const out = await API.get('/shared/' + token);
    if (out.kind === 'invite'){
      
      S.inviteBooking = { id: out.bookingId, room: out.roomId, when: out.on,
                          from: out.from, to: out.to, dept: out.dept,
                          by: out.from_whom, holder: out.holder, status: out.status,
                          ...(out.endsNextDay ? { endsNextDay: true } : {}) };
      S.inviteToken = token;
      if (S.user){ S.page = 'invite'; show('screen-app'); render(); }
      else showInviteSignedOut();
      return;
    }
    $('cal-body').innerHTML = publicCalendarHTML(out);
    history.replaceState(null, '', location.pathname + location.hash);
  } catch (e) {
    $('cal-body').innerHTML = '<div class="note warn"><strong>That link does not work any more.</strong> ' +
      'Whoever shared it can make another one.</div>';
  }
}
function showPublicCalendar(scope){
  $('cal-body').innerHTML = publicCalendarHTML(scope || calendarScope());
  show('screen-cal');
}
function copyCalendar(){
  const url = calendarUrl(calendarScope());
  if (navigator.clipboard) navigator.clipboard.writeText(url)
    .then(() => toast('Calendar link copied. Anybody can open it, no account needed.', 'good'))
    .catch(() => toast('Your browser would not let the page copy. The link is on screen to select.', 'bad'));
  else toast('The link is on screen to select.', 'bad');
}
/* Hand the link to whatever this device already shares with — WhatsApp,
   AirDrop, Messages, Files. No share sheet here? Then copy it instead.      */
function shareCalendar(){
  const scope = calendarScope();
  const url = calendarUrl(scope);
  const title = scope.kind === 'person' ? 'My room bookings at Spurgeons Road'
                                        : 'Room calendar for Spurgeons Road';
  if (navigator.share){
    navigator.share({ title, text:title + ' (read only, no account needed)', url })
      .then(() => toast('Sent.', 'good'))
      .catch(err => { if (!err || err.name !== 'AbortError') copyCalendar(); });
    return;
  }
  copyCalendar();
  toast('This browser has no share sheet, so the link is copied instead. Paste it anywhere.', '');
}

/* ---------- QR codes ---------- */
function makeQR(el, text, size, label){
  el.innerHTML = '';
  try {
    new QRCode(el, { text, width:size||160, height:size||160,
      colorDark:'#07060B', colorLight:'#ffffff', correctLevel:QRCode.CorrectLevel.M });
    /* The library draws a canvas and an image of the same square. A screen
       reader is told once what the square is for, and the canvas is quiet. */
    el.querySelectorAll('img').forEach(i => { i.alt = label || 'QR code'; });
    el.querySelectorAll('canvas').forEach(c => c.setAttribute('aria-hidden', 'true'));
  } catch (e){
    el.textContent = text;
  }
}
function paintQRs(){
  document.querySelectorAll('[data-qrfor]').forEach(el =>
    makeQR(el, payloadFor(el.dataset.qrfor), undefined, 'Door code for ' + roomName(el.dataset.qrfor)));
  document.querySelectorAll('[data-qrlink]').forEach(el => {
    const b = BOOKINGS.find(x => x.id === +el.dataset.qrlink) || LATER.find(x => x.id === +el.dataset.qrlink);
    if (b) makeQR(el, inviteUrl(b), 104, 'Invitation link for ' + roomName(b.room));
  });
  document.querySelectorAll('[data-qrcal]').forEach(el => makeQR(el, calendarUrl(calendarScope()), 104, 'Link to this calendar'));
}

/* ---------- booking actions ---------- */
/* Whatever the API refused, said where the person can see it.
   Every refusal it gives is already written for a person to read, so there is
   nothing to add here and anything added would be worse. */
function apiProblem(e){
  S.problem = e.message;
  toast(e.message, 'bad');
  /* Working on this machine, against an API on this machine, that cannot
     reach the church's database. The database sits behind port 6543 and a
     network that blocks that port makes the portal look broken when it is
     only blocked. Said once, with the way round it. */
  const where = API.where ? API.where() : null;
  // Not over an answer. A clash is the API working, and the reason is the thing to read.
  if (where && where.local && !S.saidAboutApi && !(e.status && e.status < 500)){
    S.saidAboutApi = true;
    toast('That is the API running on this machine. If it cannot reach the ' +
          'database, open this page as ?api=live to use the real one instead. ' +
          'Port 6543 is blocked on some networks.', '');
  }
  if (e.signedOut){ S.user = null; resetSignin(); show('screen-signin'); }
  return false;
}

/* Make sure the portal has been told about this day.
 *
 * It is given a few weeks either side of today, which covers everything most
 * people ever look at. The register can reach back as far as the church has
 * been running, so a day outside the window fetches a fortnight around it.
 */
let reachedFrom = null, reachedTo = null;
async function reachDay(iso){
  if (!iso || !S.user) return;
  if (reachedFrom && iso >= reachedFrom && iso <= reachedTo) return;
  const from = shiftIso(iso, -14), to = shiftIso(iso, 14);
  if (await refreshBuilding({ from, to })){
    reachedFrom = from; reachedTo = to;
    render();
  }
}

/* Do something, then ask for the building again so the screen shows what is
   actually true rather than what this browser hoped. */
async function thenRefresh(work, said, tone){
  try {
    const out = await work();
    await refreshBuilding(S.page === 'book' ? scheduleWindow() : undefined);
    render();
    if (said) toast(typeof said === 'function' ? said(out) : said, tone || 'good');
    return out || true;
  } catch (e) {
    await refreshBuilding(S.page === 'book' ? scheduleWindow() : undefined).catch(() => {});
    render();
    return apiProblem(e);
  }
}

async function scanConfirm(roomId, code, byAdmin){
  const room = roomById(roomId);
  if (!room){ toast('That code is not one of ours.', 'bad'); return false; }
  const b = BOOKINGS.find(x => x.room === roomId && x.to > S.now && x.from <= S.now + S.openEarlyMin &&
                               (x.status === 'booked' || x.status === 'released'));
  if (!b){
    if (byAdmin){
      const early = BOOKINGS.find(x => x.room === roomId && x.status === 'booked' && x.from > S.now);
      toast(early
        ? 'Too early. ' + room.name + ' opens for checking in at ' + hhmm(checkInOpensAt(early)) + '.'
        : 'Nothing is booked in ' + room.name + ' right now.', 'bad');
      return false;
    }
    /* The API is asked anyway, because it knows things this screen does not:
       a booking of theirs that was released and can still be taken back, and
       one they were invited onto. What it will not do, since 12 December, is
       make a booking out of a scan — Ruth: "they need to book it before they
       can, even if its empty." */
    const out = await thenRefresh(
      () => API.openRoom(roomId, { code: code || '' }),
      taken => taken && taken.already
        ? room.name + ' is already in use.'
        : room.name + ' is open' +
          (taken && taken.booking ? ' until ' + hhmm(taken.booking.to) + '.' : '.'),
      'good');
    if (out !== false) tick();
    return out !== false;
  }
  const wasLate = S.now > b.from + S.graceMin;

  
  return sendCheckIn(b, room, code, byAdmin, wasLate, null);
}


async function sendCheckIn(b, room, code, byAdmin, wasLate, arrivedAs){
  const said = byAdmin
    ? 'Confirmed on their behalf. The entry records that you did it.'
    : arrivedAs === 'somebody-else'
      ? room.name + ' is open. The record says you opened it for them.'
      : wasLate ? room.name + ' is in use, recorded as late.'
                : room.name + ' is in use. Everybody can see that now.';
  try {
    const out = await API.checkIn(b.id, {
      code: code || '', byHand: byAdmin === true,
      ...(arrivedAs ? { arrivedAs } : {}),
    });
   
    tick();
    await refreshBuilding();
    render();
    /* Whoever is standing at the door is told properly, not in a line at the
       foot of the screen that has gone before they look down. */
    if (byAdmin) toast(said, 'good');
    else openModal(youAreInHTML(BOOKINGS.find(x => x.id === b.id) || b, room, said), 'inmodal');
    return out !== false;
  } catch (e) {
    if (e.body && e.body.ask === 'who-arrived'){
      askWhoArrived(b, room, code, byAdmin, wasLate, e.body);
      return false;
    }
    await refreshBuilding().catch(() => {});
    render();
    return apiProblem(e);
  }
}


function askWhoArrived(b, room, code, byAdmin, wasLate, asked){
  const whose = asked.heldFor || asked.bookedBy || 'somebody else';
  openModal('<h2>Who is at the door?</h2>' +
    '<p class="muted">' + esc(room.name) + ' was booked by <b>' + esc(asked.bookedBy || 'somebody else') +
      '</b>' + (asked.heldFor ? ', and held for <b>' + esc(asked.heldFor) + '</b>' : '') +
      '. We ask because the register should say who actually walked in.</p>' +
    '<div class="row">' +
      '<button class="btn" data-arrived="the-booker">This booking is mine</button>' +
      '<button class="btn ghost" data-arrived="somebody-else">I am here for ' +
        esc(whose) + '</button>' +
    '</div>');
  S.arriving = { id: b.id, room: room.id, code, byAdmin, wasLate };
}

async function answerWhoArrived(arrivedAs){
  const a = S.arriving;
  closeModal();
  S.arriving = null;
  if (!a) return false;
  const b = BOOKINGS.find(x => x.id === a.id);
  const room = roomById(a.room);
  if (!b || !room) return false;
  return sendCheckIn(b, room, a.code, a.byAdmin, a.wasLate, arrivedAs);
}


function answerBooking(id, decision){
  const b = allKnownBookings().find(x => x.id === id);
  if (!b) return;
  const where = roomName(b.room);
  const box = (typeof document !== 'undefined' && document.querySelector)
    ? document.querySelector('[data-bookingnote="' + id + '"]') : null;
  const note = ((box || {}).value || '').trim();
  if (decision !== 'approve' && !note) return sayWhyFirst(box);
  return thenRefresh(
    () => decision === 'approve' ? API.approve(id, { note }) : API.decline(id, { note }),
    decision === 'approve'
      ? where + ' is theirs. ' + (b.by || 'Whoever asked') + ' has been emailed.'
      : where + ', told no. ' + (b.by || 'Whoever asked') + ' has been emailed your reason.',
    'good');
}







/* A no with nothing after it is the thing people complain about, so it is
   asked for at the box it goes in, and stays there until it is filled. */
function sayWhyFirst(box){
  if (!box || !box.insertAdjacentHTML) return;
  if (box.getAttribute('aria-invalid') !== 'true'){
    const id = 'miss-' + (box.dataset.note || box.dataset.bookingnote || box.id);
    box.setAttribute('aria-invalid', 'true');
    box.setAttribute('aria-describedby', id);
    box.insertAdjacentHTML('afterend', '<span class="fieldmiss" id="' + id +
      '">Say why first. They are sent it.</span>');
  }
  box.focus();
}

/* Are you sure. For the things that go the moment they are pressed and that
   the person cannot take back themselves: the room is somebody else's by the
   time they see their mistake. */
function areYouSure(o){
  S.sure = o.go;
  openModal('<h2>' + esc(o.ask) + '</h2><p class="muted">' + esc(o.why) + '</p>' +
    '<div class="row"><button class="btn danger" id="btn-sure" data-busy="One moment\u2026">' + esc(o.yes) + '</button>' +
    '<button class="btn ghost" data-closemodal="1">' + esc(o.no) + '</button></div>');
}
const whenWords = b => (b.when && b.when !== 'Today' && bookingIso(b) !== TODAY_ISO
  ? 'on ' + longDate(bookingIso(b)) : 'today') + ', ' + hhmm(b.from) + ' to ' + hhmm(b.to);

function releaseNow(id){
  const b = BOOKINGS.find(x => x.id === id); if (!b) return;
  return areYouSure({ ask: 'Release ' + roomName(b.room) + '?',
    why: b.dept + ' has it ' + whenWords(b) + '. It shows as free to everybody at once.',
    yes: 'Release it', no: 'Keep it booked', go: () => doReleaseNow(id) });
}
function doReleaseNow(id){
  const b = BOOKINGS.find(x => x.id === id); if (!b) return;
  return thenRefresh(() => API.release(id),
    roomName(b.room) + ' released. It shows as free to everybody.', 'good');
}

function cancelBooking(id){
  const b = BOOKINGS.find(x => x.id === id) || LATER.find(x => x.id === id);
  if (!b) return;
  return areYouSure({ ask: 'Cancel ' + roomName(b.room) + '?',
    why: b.dept + ', ' + whenWords(b) + '. The room goes back to free straight away. ' +
         (needsApproval() ? 'To get it back you would have to ask the office again.'
                          : 'To get it back you would have to book it again.'),
    yes: 'Cancel the booking', no: 'Keep it', go: () => doCancelBooking(id) });
}
function doCancelBooking(id){
  const b = BOOKINGS.find(x => x.id === id) || LATER.find(x => x.id === id);
  if (!b) return;
  if (S.bookResult && S.bookResult.b && S.bookResult.b.id === id) S.bookResult = null;
  const where = roomById(b.room) ? roomName(b.room) : 'The room';
  return thenRefresh(() => API.cancelBooking(id),
    b.on === TODAY_ISO ? where + ' is free for others at once.'
                       : where + ' on ' + b.when + ' cancelled.', 'good');
}

/* Finished early. The room shows free straight away, and the record says it
   was handed back rather than nobody turning up — which is a different thing
   and matters when somebody looks at the figures later. */
function handBack(id){
  const b = BOOKINGS.find(x => x.id === id); if (!b) return;
  return areYouSure({ ask: 'Hand ' + roomName(b.room) + ' back?',
    why: 'It is yours until ' + hhmm(b.to) + '. Once it is handed back anybody can have it, ' +
         'so make sure everybody is out.',
    yes: 'Hand it back', no: 'We are still in it', go: () => doHandBack(id) });
}
function doHandBack(id){
  const b = BOOKINGS.find(x => x.id === id); if (!b) return;
  return thenRefresh(() => API.release(id, { note: 'Finished early and handed the room back.' }),
    'Handed back. ' + roomName(b.room) + ' shows as free straight away.', 'good');
}

function skipWeek(id){
  const b = BOOKINGS.find(x => x.id === id) || LATER.find(x => x.id === id);
  if (!b) return;
  return areYouSure({ ask: 'Skip this week?',
    why: roomName(b.room) + ' ' + whenWords(b) + ' goes back to free. ' +
         'The other weeks carry on as they are.',
    yes: 'Skip this week', no: 'Keep it', go: () => doSkipWeek(id) });
}
function doSkipWeek(id){
  const b = BOOKINGS.find(x => x.id === id) || LATER.find(x => x.id === id);
  if (!b) return;
  return thenRefresh(() => API.cancelBooking(id, { reason: 'This week dropped.' }),
    'This week dropped. The weekly booking carries on as normal next week.', 'good');
}

function readForm(){
  const typedRoom = $('f-room').value;
  const r = resolveRoom(typedRoom);
  S.form = {
    room: r ? r.id : S.form.room, typedRoom,
    day: $('f-day').value, from: $('f-from').value, to: $('f-to').value,
    dept: purposeTyped($('f-dept').value), holder: $('f-holder').value,
    repeat: S.form.repeat === true,
    // kept, so changing anything else does not reset how many weeks they asked for
    weeks: $('f-weeks') ? +$('f-weeks').value : (S.form.weeks || 4),
    overnight: $('f-overnight') ? $('f-overnight').checked : false
  };
  return S.form;
}
/* A typed room has to be a real one — rooms have a door code, a capacity and
   their own access rules, so they are created by an admin, not by typing.    */
function roomFromTyped(typed){
  const r = resolveRoom(typed);
  if (r) return r;
  toast('There is no room called \u201C' + String(typed).trim() + '\u201D. ' +
        (ROOMS.length ? 'The rooms are: ' + ROOMS.map(x => x.name).join(', ') + '. An admin adds new ones.'
                      : 'There are no rooms yet. An admin adds them.'), 'bad');
  return null;
}
/* The day a form is showing, as a date the API understands. */
function dayFromForm(label){
  return /^\d{4}-\d{2}-\d{2}$/.test(String(label || '')) ? label : isoFromLabel(label);
}

/* Does this look like a meeting that runs past midnight?
 *
 * Only ever a question, never an assumption. 19:00 to 18:00 is a typo far
 * more often than it is a twenty-three hour booking, so the portal shows the
 * tick box and lets the person say which they meant. */
function looksOvernight(from, to){ return to <= from; }

async function tryBook(){
  const f = readForm();
  const room = roomFromTyped(f.typedRoom);
  if (!room){ $('f-room').focus(); return; }
  /* Said at the box and left there. A toast at the foot of the screen was
     gone before somebody on a phone had found the box it meant. */
  S.bookMiss = !f.dept;
  if (!f.dept){ render(); $('f-dept').focus(); return; }
  const from = toMin(f.from), to = toMin(f.to);
  const overnight = looksOvernight(from, to) && S.form.overnight === true;
  if (looksOvernight(from, to) && !overnight){
    // Show the tick box rather than refusing outright.
    S.bookResult = 'badtime'; render(); return;
  }
  const on = dayFromForm(f.day);
  if (!on){ S.bookResult = 'badtime'; render(); return; }


  if (f.repeat){
    const weeks = +(($('f-weeks') || {}).value || 4);
    /* The API books round a taken week only when it is told to, so it is told
       to only when the form has named the weeks that are left out. */
    const said = roomAnswer(f);
    S.bookResult = null;                     // not the last one's answer
    return thenRefresh(
      () => API.bookSeries({ room: room.id, startDate: on, from, to,
                             dept: f.dept, holder: f.holder || '', weeks,
                             ...(said && said.leavesOut ? { skipClashes: true } : {}) }),
      out => {
        const n = out.booked;
        const weekWord = n + (n === 1 ? ' week' : ' weeks');
        /* Left on the form as well. The toast goes, and without this the form
           went on to say the weeks they have just taken are taken. */
        const words = (out.waiting
          ? room.name + ', ' + weekWord + ' sent to the office. Nothing is booked until they answer.'
          : room.name + ' booked for ' + weekWord + '.') +
          (out.skipped && out.skipped.length
            ? ' ' + out.skipped.length + ' already taken, so skipped.' : '');
        S.bookResult = { ok:true, weeks:words };
        render();
        return words;
      },
      'good');
  }

  /* Said here so the answer is instant. It used to be asked only about today
     — `on === TODAY_ISO` — which meant two groups could fill in the same hour
     next Saturday and neither was told anything until long afterwards. */
  const c = holdsRoom(room.id, on, from, overnight ? to + DAY_END : to);
  if (c){
    /* The form has been saying so under the times, with what is free instead.
       A clash is refused, never flagged, so this takes them to it. */
    S.bookResult = null; render(); $('f-avail').focus();
    toast(c.status === 'pending'
      ? 'Somebody has already asked for ' + room.name + ' at that time, and the office ' +
        'has not answered them yet. Ask the office about the waiting list.'
      : 'Refused. ' + (c.dept || 'Somebody') + ' already has ' + room.name + '.', 'bad'); return;
  }

  noteHolder(S.user.name, f.holder);
  const strangerNote = (f.holder && !knownPerson(f.holder))
    ? ' ' + f.holder + ' has no iKharis account, so they cannot scan at the door. Send them the invite link.'
    : '';

  /* The house rule: nothing is booked until the office says yes. A leader's
     booking waits; an admin is the office, so theirs is booked as it is made
     with their own name on the decision. The API decides which, not this
     screen \u2014 it comes back saying what happened.                        */
  try {
    const out = await API.book({ room: room.id, on, from, to, dept: f.dept,
                                 holder: f.holder || '',
                                 ...(overnight ? { endsNextDay: true } : {}) });
    await refreshBuilding();
    const waiting = out.booking.status === 'pending';
    S.bookResult = { ok:true, b: out.booking, day: f.day, sent: waiting };
    armDeadlines();
    render();
    toast(waiting
      ? room.name + ' has gone to the office. Nothing is booked until they answer.' + strangerNote
      : room.name + ' is yours. Everyone can see it now.' + strangerNote,
      strangerNote ? 'warn' : 'good');
    /* The other half of 'prayer and the diary are one system'. Somebody was
       already down to pray in that room at that hour; the meeting wins, and
       they still have to be told. */
    if (out.prayerWarning) toast(out.prayerWarning, 'warn');
  } catch (e) {
    S.bookResult = null;                     // the form says what is free instead
    await refreshBuilding().catch(() => {});
    render();
    apiProblem(e);
  }

}

/* ---------- a member asks, an admin answers ---------- */
async function sendAsk(){
  const typed = $('a-room').value;
  const room = resolveRoom(typed);
  const from = toMin($('a-from').value), to = toMin($('a-to').value);
  S.ask = { room: room ? room.id : S.ask.room, typedRoom: typed, day: $('a-day').value,
            from: $('a-from').value, to: $('a-to').value, dept: ($('a-dept').value || '').trim(),
            holder: ($('a-holder').value || '').trim(), detail: ($('a-detail').value || '').trim() };
  if (to <= from){ S.askResult = 'badtime'; render(); return; }
  if (!S.ask.detail){ S.askResult = 'nodetail'; render(); return; }
  const on = dayFromForm(S.ask.day);
  if (!on){ S.askResult = 'badtime'; render(); return; }

  /* They may type a room the portal does not know. The office works out what
     they meant \u2014 refusing somebody because they used the wrong name for a
     room would be the portal being difficult. */
  try {
    await API.ask({
      room: room ? room.id : null,
      typedRoom: room ? '' : String(typed || '').trim(),
      on, from, to,
      dept: S.ask.dept || 'A meeting',
      holder: S.ask.holder, detail: S.ask.detail,
    });
    await refreshBuilding();
    noteHolder(S.user.name, S.ask.holder);
    S.ask = Object.assign({}, S.ask, { dept:'', detail:'', holder:'' });
    S.askResult = 'sent';
    render();
    toast('Sent to the office. It says so on your page until somebody answers.', 'good');
  } catch (e) {
    S.askResult = null;
    apiProblem(e);
    render();
  }
}


function readPray(){
  const from = toMin($('pr-from').value);
  /* Moving the start moves what a finish can be. Without this, somebody who
     had 07:00 and then set the start to 08:00 would be left holding a finish
     the list no longer offers — and told the finish was before the start, for
     something they never typed. */
  const to = Math.min(Math.max(toMin($('pr-to').value), from + 15),
                      Math.max(from + 15, Math.min(from + S.prayMaxMin, 24 * 60 - 15)));
  S.pray = Object.assign({}, S.pray, {
    from: $('pr-from').value,
    to: hhmm(to),
    room: ($('pr-room') || {}).value || '',
  });
  return S.pray;
}

async function sendPray(){
  const f = readPray();
  if (!f.day){ S.prayResult = 'Which day are you coming?'; render(); return; }
  if (!f.room){
    /* Asking which room, when the portal has none, is a question nobody can
       answer. Ruth, 22 December. */
    S.prayResult = ROOMS.length ? 'Which room are you coming to?'
      : 'There are no rooms at the moment, so there is nothing to come to yet.';
    render(); return;
  }
  if (toMin(f.to) <= toMin(f.from)){
    S.prayResult = 'The finish time has to be after the start time.'; render(); return;
  }
  const span = toMin(f.to) - toMin(f.from);
  if (S.prayMaxMin < 24 * 60 && span > S.prayMaxMin){
    S.prayResult = 'That is ' + spanWords(span) + '. The longest one booking can be is ' +
      spanWords(S.prayMaxMin) + '. Ask the office if you would like longer.';
    render(); return;
  }
  /* A room the church is using is not a room anybody can pray in. Said here
     so nobody waits on a round trip for an answer this browser already has —
     the API refuses it too, which is the one that counts. */
  const look = prayerRoomLoad(f.room, f.day, toMin(f.from), toMin(f.to));
  if (look && look.meetings.length){
    S.prayResult = roomInUseWords(look); render(); return;
  }
  if (look && look.left <= 0){
    S.prayResult = roomSpaceWords(look); render(); return;
  }
  try {
    /* Whoever is signed in is whoever is coming. The address they signed in
       with is the address the confirmation goes to — there is nothing to
       ask and nothing to type wrong. */
    const out = await API.pray({
      on: f.day, from: toMin(f.from), to: toMin(f.to), room: f.room,
    });
    /* The email goes out while they are still looking at the screen, so the
       screen can say whether it really went. A confirmation nobody got is
       worse than no confirmation at all. */
    S.prayPost = out && out.emailed ? 'sent'
               : (out && out.emailProblem) || 'not sent';
   
    S.praySpaces = (out && out.spaces && out.spaces.words) || '';
    await refreshBuilding();
    // The day and the time stay — somebody putting down two hours in a week
    // should not retype them.
    S.prayResult = 'done';
    render();
    toast((S.prayPost === 'sent'
      ? 'Sent to the office, and we have emailed you.'
      : 'Sent to the office, but the email did not go out. See the note on screen.') +
      (S.praySpaces ? ' ' + S.praySpaces : ''),
      S.prayPost === 'sent' ? 'good' : 'warn');
  } catch (e) {
    S.prayResult = null;
    apiProblem(e);
    render();
  }
}

/* The office answering. Yes needs nothing said; no has to say why, because
   they will have planned round it. */
async function rulePrayer(id, decision){
  const box = $('pr-say-' + id);
  const note = box ? (box.value || '').trim() : '';
  if (decision === 'decline' && !note) return sayWhyFirst(box);
  const s = PRAYER.find(x => x.id === id);
  await thenRefresh(
    () => decision === 'approve' ? API.approvePrayer(id, { note })
                                 : API.declinePrayer(id, { note }),
    prayerAnswerSaid(s, decision),
    decision === 'approve' ? 'good' : '');
}


function prayerAnswerSaid(s, decision){
  /* A toast is set as text rather than as HTML, so the name goes in as it is
     — escaping it here would put &#039; on the screen. */
  const who = (s && s.yours === true) ? 'your own prayer time'
            : (s && s.name) ? s.name + '\u2019s prayer time'
            : 'that prayer time';
  return decision === 'approve'
    ? 'Confirmed. ' + who + '. They have been emailed.'
    /* It no longer promises what the email no longer says: the line about the
       building being open and somebody being there to meet them came out of
       the letter this afternoon, and this was still announcing it. */
    : 'Not this time. ' + who + '. They have been emailed your reason.';
}

function stopPraying(id){
  const s = PRAYER.find(x => x.id === id);
  if (!s){ toast('That is not on the list any more.', 'bad'); return; }
  if (isAdmin() && s.yours !== true) return askWhyNoPrayer(s);

  return areYouSure({ ask: 'Take your name off the prayer list?',
    why: prayerRoomName(s) + ', ' + prayerDayLabel(s.on) + ', ' + hhmm(s.from) + ' to ' + hhmm(s.to) +
         '. Your space goes to somebody else.',
    yes: 'Take my name off', no: 'I am still coming',
    go: () => thenRefresh(() => API.stopPraying(id),
      'Your name is off the list. Come another time.', 'good') });
}

/* The office cancelling somebody else's. The reason is asked for in a box of
   its own, always empty: it used to be taken from the office's note beside the
   button, so whatever was written there for the office went to the person. */
function askWhyNoPrayer(s){
  openModal('<h2>Cancel ' + esc(s.name || 'this person') + '\u2019s time of prayer?</h2>' +
    '<p class="dim">' + esc(prayerRoomName(s)) + ', ' + esc(prayerDayLabel(s.on)) + ', ' +
      hhmm(s.from) + '\u2013' + hhmm(s.to) + '</p>' +
    '<label class="field">Why<span class="dim">They are sent this. Your office note is not sent.</span>' +
    '<textarea id="pr-why" rows="3" maxlength="600"></textarea></label>' +
    '<div class="row"><button class="btn danger" data-dounpray="' + s.id + '">Cancel their time</button>' +
    '<button class="btn ghost" data-closemodal="1">Keep it</button></div>');
}
async function cancelPrayer(id){
  const box = $('pr-why');
  const reason = box ? box.value.trim() : '';
  if (!reason) return sayWhyFirst(box);
  const out = await thenRefresh(() => API.stopPraying(id, { reason }), 'Cancelled, and they are sent your reason.', 'good');
  if (out && $('pr-why')) closeModal();
}

async function savePrayerNote(id){
  const box = $('pr-note-' + id);
  if (!box) return;
  await thenRefresh(() => API.changePrayer(id, { note: (box.value || '').trim() }),
    'Note saved against the sign-up, with your name on it.', 'good');
}

/* The week the office is looking at, as a spreadsheet. Names and what people
   asked prayer for are in it, because it is the office's own list and that is
   what it is for — which is also why it is a file they save, not a link. */
function exportPrayer(){
  const rows = prayerFiltered();
  if (!rows.length){ toast('Nothing to export. Nothing in that week matches.', 'bad'); return; }
  const head = ['Day','From','Until','Where','Name','How many','First time',
                'Reach them on','Asked prayer for','Still coming','Office note'];
  const body = rows.map(s => [
    ukDate(s.on), hhmm(s.from), hhmm(s.to), prayerRoomName(s), s.name || '',
    s.howMany, s.firstTime ? 'yes' : 'no', s.contact || '', s.focus || '',
    s.status === 'coming' ? 'yes' : 'no', s.note || '',
  ]);
  const csv = [head].concat(body).map(r => r.map(csvCell).join(',')).join('\r\n');
  const name = 'kharis-prayer-' + weekOf(S.prayDay || TODAY_ISO)[0] + '.csv';
  const url = URL.createObjectURL(new Blob(['\ufeff' + csv], { type:'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  toast(rows.length + ' sign-up' + (rows.length === 1 ? '' : 's') + ' exported to ' + name + '.', 'good');
}

/* Somebody on the waiting list has no note box beside them, so taking them off
   opens one. What was typed stays if the answer cannot be saved. */
function askWhyOff(q){
  openModal('<h2>Take ' + esc(q.by) + ' off the waiting list?</h2>' +
    '<p class="dim">' + esc(roomName(q.room)) + ', ' + esc(q.when) + ', ' + hhmm(q.from) + '\u2013' + hhmm(q.to) + '</p>' +
    '<label class="field">Why<span class="dim">They are sent it.</span>' +
    '<input class="reqnote" data-note="' + q.id + '" maxlength="200" autocomplete="off"></label>' +
    '<div class="row"><button class="btn danger" data-rule="declined:' + q.id + '">Take them off</button>' +
    '<button class="btn ghost" data-closemodal="1">Keep them on it</button></div>');
}

async function ruleRequest(id, status){
  const q = REQUESTS.find(x => x.id === id);
  if (!q || !isAdmin()) return;
  const field = document.querySelector('[data-note="' + id + '"]');
  const note = field ? (field.value || '').trim() : '';

  // Saying no, or putting somebody on the waiting list, without a word of
  // explanation is the thing people complain about. The API insists, and the
  // screen says so before the round trip rather than after it.
  if (status !== 'approved' && !note) return field ? sayWhyFirst(field) : askWhyOff(q);
  if (status === 'approved' && !q.room){
    toast('They typed a room rather than picking one. Say which room they are getting.', 'bad');
    return;
  }

  const out = await thenRefresh(
    () => API.ruleRequest(id, { status, note, room: q.room }),
    status === 'approved' ? 'Approved, and ' + q.by + ' has been told.'
      : status === 'waiting' ? 'On the waiting list. ' + q.by + ' has been told.'
      : 'Declined, with your note.',
    'good');
  if (out && $('modal-root').innerHTML) closeModal();
  /* The room they have just been given may be one somebody is already down to
     pray in. The meeting wins; the office still has to tell them. */
  if (out && out.prayerWarning) toast(out.prayerWarning, 'warn');
  return out;
}

/* ---------- invites ---------- */
/* An invite link names somebody onto the booking. It does not let a stranger
   check a room in — accepting is what adds you, and only then can you scan.  */

function showInviteSignedOut(){
  show('screen-app');
  $('nav').innerHTML = '';
  $('daychip').textContent = S.dayLabel;
  $('whoname').textContent = 'Not signed in';
  $('whoinit').textContent = '?';
  $('view').innerHTML = viewInvite();
  paintQRs();
}
/* Accepting an invite names you on the booking, which is what lets you scan
   at the door. The API does the naming \u2014 a screen saying 'I accepted' would
   be a screen letting itself into a room. */
function acceptInvite(id){
  const b = BOOKINGS.find(x => x.id === id) || LATER.find(x => x.id === id);
  if (!b || !S.user) return;
  const room = roomById(b.room) ? roomName(b.room) : 'the room';
  return thenRefresh(() => API.post('/bookings/' + id + '/accept-invite'),
    'Accepted. You can check ' + room + ' in at the door.', 'good');
}

/* The device's own share sheet, so an invite can go straight into WhatsApp,
   Messages, AirDrop or Mail. A browser without one copies instead.         */
function shareInvite(id){
  const b = BOOKINGS.find(x => x.id === id) || LATER.find(x => x.id === id);
  if (!b) return;
  const url = inviteUrl(b);
  const room = roomName(b.room);
  if (navigator.share){
    navigator.share({
      title: 'You are invited: ' + room + ', ' + hhmm(b.from) + '\u2013' + hhmm(b.to),
      text: inviteWords(b) + ' Open the link to accept and to check in at the door.',
      url
    }).then(() => toast('Sent.', 'good'))
      .catch(err => { if (!err || err.name !== 'AbortError') copyInvite(id); });
    return;
  }
  copyInvite(id);
  toast('This browser has no share sheet, so the link is copied instead. Paste it anywhere.', '');
}

function copyInvite(id){
  const b = BOOKINGS.find(x => x.id === id) || LATER.find(x => x.id === id);
  if (!b) return;
  const url = inviteUrl(b);
  if (navigator.clipboard) navigator.clipboard.writeText(url)
    .then(() => toast('Link copied. Anybody you send it to can accept and check in.', 'good'))
    .catch(() => toast('Your browser would not let the page copy. The link is on screen to select.', 'bad'));
  else toast('The link is on screen to select.', 'bad');
}

/* ---------- scheduled plans ---------- */
function readPlan(){
  const typedRoom = $('p-room').value;
  const r = resolveRoom(typedRoom);
  S.plan = Object.assign({}, S.plan, {
    room: r ? r.id : S.plan.room, typedRoom, weekday: $('p-weekday').value,
    from: $('p-from').value, to: $('p-to').value, dept: purposeTyped($('p-dept').value),
    weeks: Math.min(Math.max(+$('p-weeks').value || 1, 1), 26)
  });
  return S.plan;
}
/* A term can run well past the fortnight the rest of the portal asks for.
   Opening this screen asks for long enough to see every week of it. */
function scheduleWindow(){
  return { from: shiftIso(TODAY_ISO, -7), to: shiftIso(TODAY_ISO, 200) };
}

/* The date week one falls on, as the plan screen has it set. */
function planStart(){
  const picked = S.plan.startDate || (S.plan.startDay ? null : null);
  if (picked) return picked;
  // Otherwise the next time that weekday comes round, today included.
  const want = WEEKDAYS.indexOf(S.plan.weekday) + 1;          // Monday is 1
  let iso = TODAY_ISO;
  for (let i = 0; i < 7; i++){
    const d = dateOf(iso).getDay();
    if ((d === 0 ? 7 : d) === want) return iso;
    iso = shiftIso(iso, 1);
  }
  return TODAY_ISO;
}

/* Before committing to a term, see what it would do. The API works out every
   week and says which are already taken; nothing is booked by asking. */
async function checkPlan(){
  const f = readPlan();
  const room = roomFromTyped(f.typedRoom);
  if (!room) return;
  if (!f.dept){ toast('Say what the plan is for.', 'bad'); return; }
  const from = toMin(f.from), to = toMin(f.to);
  if (to <= from){ S.plan.preview = null; render(); toast('The end time has to be after the start.', 'bad'); return; }

  const startDate = planStart();
  try {
    const out = await API.previewSeries({ room: room.id, startDate, from, to,
                                          weeks: f.weeks, dept: f.dept });
    S.plan.startDate = startDate;
    S.plan.preview = out.weeks.map(w => ({
      week: w.week, date: longDate(w.on), on: w.on,
      clash: w.clash ? (w.clash.dept || 'another group') : null,
    }));
    render();
    const n = out.clashes.length;
    toast(n ? n + ' of those weeks is already booked. Move the time, or book the rest ' +
              'and leave those weeks out.'
            : 'Every one of those ' + f.weeks + ' weeks is free.', n ? 'bad' : 'good');
  } catch (e) {
    S.plan.preview = null;
    render();
    apiProblem(e);
  }
}

/* Book the term. If some weeks are taken, the portal says so and books
   nothing; asked again it books the rest, and the record says which weeks it
   left out and why. Half a plan booked quietly is worse than none — the group
   turns up on a week that was dropped without anybody saying. */
async function bookSeries(){
  const f = S.plan, room = roomById(f.room);
  if (!room) return;
  const from = toMin(f.from), to = toMin(f.to);
  const startDate = f.startDate || planStart();
  const clashing = (f.preview || []).filter(o => o.clash);

  const plan = { room: room.id, startDate, from, to, weeks: f.weeks, dept: f.dept,
                 skipClashes: clashing.length > 0 };

  try {
    const out = await API.bookSeries(plan);
    await refreshBuilding(scheduleWindow());
    S.plan.preview = null;
    armDeadlines(); render();
    const n = out.booked;
    toast((out.waiting
      ? room.name + ': ' + n + ' week' + (n === 1 ? '' : 's') + ' sent to the office for approval.'
      : room.name + ' booked for ' + n + ' week' + (n === 1 ? '' : 's') + '.') +
      (out.skipped.length ? ' ' + out.skipped.length + ' week' +
        (out.skipped.length === 1 ? ' was' : 's were') + ' already taken and left out.' : ''), 'good');
  } catch (e) {
    if (e.body && e.body.clashes){
      S.plan.preview = (f.preview || []).map(w => Object.assign({}, w, {
        clash: e.body.clashes.some(c => c.on === w.on) ? (w.clash || 'another group') : null,
      }));
      render();
    }
    apiProblem(e);
  }
}

function endSeries(id){
  const sr = SERIES.find(x => Number(x.id) === Number(id)); if (!sr) return;
  if (!isAdmin() && sr.by !== S.user.name){
    toast('Only an admin can end somebody else\u2019s plan.', 'bad'); return;
  }
  return areYouSure({ ask: 'End this plan?',
    why: roomName(sr.room) + ', every ' + sr.weekday + ' for ' + sr.dept +
         '. Every week still to come goes back to free. The weeks that have happened stay on the record.',
    yes: 'End the plan', no: 'Keep it', go: () => doEndSeries(id) });
}
function doEndSeries(id){
  return thenRefresh(() => API.endSeries(id),
    out => 'Plan ended. ' + (out.cancelled || 0) + ' week' +
           (out.cancelled === 1 ? '' : 's') + ' still to come ' +
           (out.cancelled === 1 ? 'is' : 'are') + ' free for somebody else. ' +
           'The weeks that have already happened stay on the record.', 'good');
}

/* Dropping one week of a term, or putting it back. A dropped week is a
   cancelled booking, which is why it is still in the record afterwards. */
function toggleWeek(id, week){
  const sr = SERIES.find(x => Number(x.id) === Number(id)); if (!sr) return;
  const weeks = seriesOccurrences(sr);
  const it = weeks.find(w => w.week === week);
  if (!it || !it.booking){
    toast('That week is not booked, so there is nothing to skip.', 'bad');
    return;
  }
  if (it.skipped){
    toast('A week that was skipped is put back by booking it again under Book a room.', '');
    return;
  }
  return areYouSure({ ask: 'Skip week ' + week + '?',
    why: roomName(sr.room) + ' on ' + it.date + ' goes back to free. The other weeks carry on as they are.',
    yes: 'Skip that week', no: 'Keep it',
    go: () => thenRefresh(() => API.cancelBooking(it.booking.id, { reason: 'One week of a term dropped.' }),
      'That week is dropped. The rest of the plan carries on.', 'good') });
}

/* ---------- an admin can put a mark right ----------
   A room the group was in, where the code would not scan, is marked attended
   by an admin. The record says who decided it.                              */
/* The same, for everybody ticked on the register at once. */
async function markSelected(ids){
  if (!isAdmin() || !ids.length) return;
  let n = 0, why = '';
  for (const id of ids){
    try { await API.checkIn(id, { byHand: true, note: 'The code would not scan.' }); n++; }
    catch (e){ why = e.message; }
  }
  S.regSel = {};
  await refreshBuilding().catch(() => {});
  armDeadlines(); render();
  toast(n + ' marked present.' + (n < ids.length ? ' ' + (ids.length - n) + ' could not be: ' + why : ''),
    n === ids.length ? 'good' : 'bad');
}

function markAttended(id){
  const b = BOOKINGS.find(x => x.id === id);
  if (!b || !isAdmin()) return;
  return thenRefresh(
    () => API.checkIn(id, { byHand: true, note: 'The code would not scan.' }),
    'Marked present. ' + S.user.name + ' is recorded as the person who decided it.', 'good');
}

/* ---------- modals ---------- */
let modalFrom = null;                    // what was pressed to open it
function closeModal(){
  const had = !!$('modal-root').innerHTML;
  $('modal-root').innerHTML = '';
  S.sure = null;
  // a cancelled picker leaves a select showing something the room does not say
  if (had && S.user && S.page === 'rooms' && isAdmin()) render();
  /* The keyboard goes back where it was. The screen may have been drawn again
     underneath, so the button is looked for by what it does. */
  if (had && modalFrom){
    const back = modalFrom.isConnected ? modalFrom : document.querySelector(modalFrom.sel);
    if (back && back.focus) back.focus({ preventScroll:true });
  }
  modalFrom = null;
}
function openModal(html, cls){
  const again = !!$('modal-root').innerHTML, a = document.activeElement;
  if (!again) modalFrom = null;
  if (!again && a && a.attributes && a !== document.body){
    const mark = a.id ? { name:'id', value:a.id }
      : Array.prototype.find.call(a.attributes, x => x.name.startsWith('data-') && x.value);
    if (mark){ modalFrom = a; a.sel = '[' + mark.name + '="' + mark.value + '"]'; }
  }
  $('modal-root').innerHTML = '<div class="backdrop" data-backdrop="1"><div class="modal' +
    (cls ? ' ' + cls : '') + (again ? ' again' : '') +
    '" role="dialog" aria-modal="true" aria-labelledby="modal-name" tabindex="-1">' +
    html.replace('<h2', '<h2 id="modal-name"') + '</div></div>';
  const box = document.querySelector('.modal');
  if (box && box.focus) box.focus({ preventScroll:true });
}
function editBooking(id){
  const b = BOOKINGS.find(x => x.id === id) || LATER.find(x => x.id === id);
  if (!b) return;
  if (!isAdmin() && b.by !== S.user.name){ toast('Only an admin can move somebody else’s booking.', 'bad'); return; }
  const on = bookingIso(b);
  openModal('<h2>Change this booking</h2><p class="dim">The old slot frees itself the moment this is saved.</p>' +
    '<div class="grid-form">' +
      '<label class="field">Room<select id="e-room">' + ROOMS.map(r =>
        '<option value="' + r.id + '"' + (r.id === b.room ? ' selected' : '') + '>' + esc(r.name) + '</option>').join('') + '</select></label>' +
      '<label class="field">Day<input id="e-day" type="date" min="' + (on < TODAY_ISO ? on : TODAY_ISO) + '" value="' + on + '"' +
        (b.status === 'in-use' ? ' disabled' : '') + '></label>' +
      '<label class="field">From<input id="e-from" type="time" value="' + hhmm(b.from) + '"></label>' +
      '<label class="field">Until<input id="e-to" type="time" value="' + hhmm(b.to) + '"></label>' +
      '<label class="field">For<input id="e-dept" type="text" maxlength="40" value="' + esc(b.dept) + '"></label>' +
    '</div>' +
    '<label class="tickrow" id="e-late"' + (b.endsNextDay ? '' : ' hidden') + '><input type="checkbox" id="e-overnight"' +
      (b.endsNextDay ? ' checked' : '') + '><span>It runs past midnight and finishes the next morning</span></label>' +
    '<p class="note bad" id="e-miss" role="alert" hidden></p>' +
    '<div class="row"><button class="btn" data-savebooking="' + id + '">Save the change</button>' +
    '<button class="btn ghost" data-closemodal="1">Keep it as it is</button></div>');
}
/* What was typed stays until it has been saved, and a refusal is said in the
   box it is about, not underneath it. */
async function saveBooking(id){
  const say = words => { $('e-miss').textContent = words; $('e-miss').hidden = false; };
  const room = $('e-room').value, on = $('e-day').value, dept = $('e-dept').value.trim(),
        from = toMin($('e-from').value), to = toMin($('e-to').value);
  if (!on || from == null || to == null) return say('It needs a day, a start and a finish.');
  if (!dept){ $('e-dept').focus(); return say('Say what the room is for.'); }
  const late = looksOvernight(from, to);
  $('e-late').hidden = !late;
  if (late && !$('e-overnight').checked){
    $('e-overnight').focus();
    return say('That finishes before it starts. Tick the box if it runs past midnight, or change the time.');
  }
  let out;
  try { out = await API.changeBooking(id, { room, on, from, to, dept, endsNextDay: late }); }
  catch (e) {
    if (e.signedOut || !$('e-miss')) return apiProblem(e);
    return say(e.message);
  }
  if ($('e-miss')) closeModal();
  await thenRefresh(async () => out, 'Saved. ' + roomName(room) + ', ' + longDate(on) + ', ' +
    hhmm(from) + '\u2013' + hhmm(to) + (late ? ' the next morning' : '') + '.', 'good');
  if (out.prayerWarning) toast(out.prayerWarning, 'warn');
}

/* Changing a room's own rules after it exists.
 *
 * Ruth, 11 December, wanting the Anyone box to mean something: the box only
 * ever appeared when a room was being made, so a hall made three weeks ago
 * could not be given back to the office without being made again.
 */
function editRoomModal(id){
  const r = roomById(id);
  if (!r) return;
  openModal('<h2>' + esc(r.name) + '</h2>' +
    '<label class="field">Who may book' +
      '<select id="e-may">' +
        '<option value="anyone"' + (r.bookableBy !== 'admins' ? ' selected' : '') + '>Anyone</option>' +
        '<option value="admins"' + (r.bookableBy === 'admins' ? ' selected' : '') + '>Admins only</option>' +
      '</select></label>' +
    '<p class="dim">Admins only means a member cannot book it or even ask for it. ' +
      'They are told to ring the office, rather than waiting a day to be told no. ' +
      'Nothing already booked is changed.</p>' +
    '<label class="field">What the room is used for' +
      '<textarea id="e-usedfor" rows="3" maxlength="400" placeholder="Kids’ church on ' +
      'Sunday mornings. Midweek youth.">' + esc(r.usedFor || '') + '</textarea></label>' +
    '<p class="dim">Everybody can see this, on the room and on Come and pray.</p>' +
    '<div class="row"><button class="btn" data-saveroom="' + esc(r.id) + '">Save</button>' +
    '<button class="btn ghost" data-closemodal="1">Keep it as it is</button></div>');
}

function saveRoomRules(id){
  const r = roomById(id);
  if (!r) return;
  const may = $('e-may').value;
  const usedFor = (($('e-usedfor') || {}).value || '').trim();
  closeModal();
  return thenRefresh(() => API.editRoom(id, { may, usedFor }),
    may === 'admins'
      ? r.name + ' is the office’s to book now. Nobody else can ask for it.'
      : r.name + ' is open to anybody to ask for.', 'good');
}

function addRoomModal(){
  openModal('<h2>Add a room</h2>' +
    '<div class="grid-form">' +
      '<label class="field">Name<input id="n-name" placeholder="Room 6"></label>' +
      '<label class="field">Seats<input id="n-seats" type="number" value="20" min="1"></label>' +
      /* Two answers, and both of them real. Ruth, 11 December: "put a anyone
         section and make it work !! dont just write it" — the old box offered
         three and the API read none of them, so every room was bookable by
         anybody whatever it said. 'Certain departments' went with the box,
         because it was the one that was never enforced either. */
      '<label class="field">Who may book<select id="n-may">' +
        '<option value="anyone">Anyone</option>' +
        '<option value="admins">Admins only</option></select></label>' +
    '</div>' +
    '<label class="field">What the room is used for' +
      '<textarea id="n-usedfor" rows="2" maxlength="400" placeholder="Kids\u2019 church on ' +
      'Sunday mornings. Midweek youth."></textarea></label>' +
    '<label class="field">Photographs of the room *' +
      '<input id="n-photos" type="file" accept="image/*" multiple>' +
    '</label>' +
    '<p class="dim" id="n-photonote"></p>' +
    /* A removed room keeps its short name, because the register still has to
       say where last month's meetings were. So the names of rooms nobody can
       see are still spoken for, and naming one of them brings that room back
       rather than making a new one. Said here, before she types, because the
       only other place it could be said is a refusal. */
    (RETIRED_ROOMS.length
      ? '<p class="dim">Removed rooms keep their names: ' +
        RETIRED_ROOMS.map(r => '<strong>' + esc(r.name) + '</strong>').join(', ') +
        '. Give this room one of those and that room comes back, with whatever ' +
        'was booked into it.</p>'
      : '') +
    '<div class="row"><button class="btn" id="btn-saveroom">Add it</button>' +
    '<button class="btn ghost" data-closemodal="1">Cancel</button></div>');
}
/* Adding a room.
 *
 * Ruth, 21 December: "theres an error when i try and create a room" —
 * "Cannot read properties of null (reading 'value')". The form was read in
 * two goes. The name and who may book it were taken while the modal was on
 * screen; the seats and what the room is used for were taken
 * afterwards, inside the call that sends the room — and that runs after
 * closeModal() has emptied the modal, so those boxes were no longer there to
 * read. $('n-seats') was null and the room was never sent.
 *
 * So the form is read once, in full, before anything is closed or sent. What
 * goes to the API is a plain object made here, not a set of boxes read later.
 */
function readNewRoomForm(){
  return {
    name:       ($('n-name').value || '').trim(),
    seats:      +$('n-seats').value || 10,
    may:        $('n-may').value,
    usedFor:    (($('n-usedfor') || {}).value || '').trim(),
    files:      Array.prototype.slice.call(($('n-photos') || {}).files || []),
  };
}

/* A booking put straight into the week.
 *
 * Ruth, 26 December: "Click an empty space on the calendar and a small box
 * appears ... Then press Add. The booking is automatically approved because
 * you're an admin."
 *
 * It goes through the same API call the Book a room form uses, so every rule
 * about clashes, hours and rooms is the one rule, decided in the one place.
 * An admin's booking comes back already approved, because the API has always
 * worked that way, and the emails go exactly as they do for any other
 * booking.
 *
 * The whole box is read before anything is sent, for the same reason the
 * room form is: closing it first and reading it afterwards reads a screen
 * that is no longer there.
 */
function readQuick(){
  const box = id => (document.getElementById(id) || {}).value || '';
  return {
    room:   box('q-room'),
    from:   tidyTime(box('q-from')) || box('q-from'),
    to:     tidyTime(box('q-to')) || box('q-to'),
    dept:   box('q-dept').trim(),
    holder: box('q-holder').trim(),
  };
}

function quickAdd(){
  const day = S.quickDay;
  if (!day) return;
  const q = readQuick();
  const say = said => { S.quick = Object.assign({}, S.quick, q, { said }); render(); };

  if (!q.room) return say('There are no rooms to book.');
  if (!q.from || !q.to) return say('What time does it start and finish?');
  /* Ruth, 26 December: "yes the purpose of booking should still be
     compulsory." It is the word everybody else sees against the room. */
  if (!q.dept) return say('Say what it is for. That is what everybody else sees against the room.');
  if (toMin(q.to) <= toMin(q.from)) return say('That finishes before it starts.');

  const room = roomById(q.room);
  S.quick = Object.assign({}, S.quick, q, { said: '' });
  return thenRefresh(
    () => API.book({ room: q.room, on: day, from: q.from, to: q.to,
                     dept: q.dept, holder: q.holder }),
    out => {
      S.quickDay = null;
      S.quick = {};
      const name = (room && room.name) || q.room;
      return out && out.booking && out.booking.status === 'pending'
        ? name + ' has gone to the office.'
        : name + ' is booked for ' + q.dept + ' on ' + longDate(day) + '.';
    },
    'good');
}

function saveNewRoom(){
  const form = readNewRoomForm();
  if (!form.name){ toast('Give the room a name.', 'bad'); return; }
  if (!form.files.length){
    toast('Add at least one photograph of the room.', 'bad');
    if ($('n-photos')) $('n-photos').focus();
    return;
  }
  /* A room needs a short name of its own — it goes in the door code and in
     every link, so it is made from the name rather than a running number. */
  const slug = form.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 20)
               || ('room-' + Date.now().toString(36).slice(-4));
  /* The pictures are shrunk here rather than sent as they came off a phone:
     four megabytes each would be four megabytes in the church's database, for
     a picture nobody will ever look at closely. */
  if ($('n-photonote')) $('n-photonote').textContent = 'Getting the photographs ready\u2026';
  return Promise.all(form.files.slice(0, 6).map(f => shrinkPhoto(f)))
    .then(photos => {
      closeModal();
      return thenRefresh(() => API.addRoom({
        id: slug, name: form.name, seats: form.seats,
        may: form.may, usedFor: form.usedFor, photos,
      }), out => {
        const who = form.may === 'admins'
          ? 'Only the church office can book it.' : 'Anybody can ask for it.';
        /* A room that was removed before is not new, and saying "added"
           would hide the fact that its old bookings are on the calendar
           again. */
        if (out && out.broughtBack) {
          return form.name + ' is back. It had been removed, so ' +
            (out.held ? out.held + (out.held === 1 ? ' booking' : ' bookings') +
                        ' already in it ' + (out.held === 1 ? 'is' : 'are') + ' showing again. '
                      : 'nothing was booked into it. ') + who;
        }
        return form.name + ' added. ' + who;
      }, 'good');
    })
    .catch(e => toast('That photograph ' + (e.message || 'could not be used') + '.', 'bad'));
}

/* ---------- calling off a booking ----------
   Nothing is ever deleted. A booking the office calls off is cancelled, and
   it stays in the record with who did it and why, because the church has to
   be able to answer 'what happened to our room' a year later. The room goes
   back to free either way, which is what the person pressing it cares about.
                                                                            */
function confirmDelete(ids){
  if (!isAdmin()){ toast('Only an admin can cancel somebody else\u2019s booking.', 'bad'); return; }
  const day = S.regDay || TODAY_ISO;
  const rows = bookingsOn(day).filter(b => ids.indexOf(b.id) >= 0);
  if (!rows.length){ toast('Nothing selected.', 'bad'); return; }
  const list = rows.slice(0, 6).map(b =>
    '<div class="dt"><span>' + hhmm(b.from) + '\u2013' + hhmm(b.to) + '</span><b>' +
    esc(roomById(b.room) ? roomName(b.room) : b.room) + ' \u00b7 ' + esc(b.dept) +
    ' <span class="dim">' + esc(b.by || '') + '</span></b></div>').join('');
  openModal('<h2>Cancel ' + rows.length + ' booking' + (rows.length === 1 ? '' : 's') + '?</h2>' +
    '<p class="muted">From ' + esc(longDate(day)) + '. The room goes back to free for anybody. ' +
    'The booking itself stays on the record, with your name against it.</p>' +
    '<div class="dtgrid">' + list + '</div>' +
    (rows.length > 6 ? '<p class="dim">and ' + (rows.length - 6) + ' more</p>' : '') +
    '<label class="field">Why (the people who booked it will see this)' +
    '<input id="d-why" placeholder="The hall is needed for a funeral."></label>' +
    '<div class="row"><button class="btn danger" data-dodelete="' + rows.map(b => b.id).join(',') + '">' +
    'Cancel ' + (rows.length === 1 ? 'the booking' : rows.length + ' bookings') + '</button>' +
    '<button class="btn ghost" data-closemodal="1">Keep ' + (rows.length === 1 ? 'it' : 'them') + '</button></div>');
}

/* Says what happened, not what was asked for. A room is only called free when
   it is: the office gives rooms away on the strength of this line. Whatever
   could not be cancelled stays ticked, so it can be tried again. */
function cancelledWords(gone, failed, why){
  const bookings = n => n + ' booking' + (n === 1 ? '' : 's');
  if (!failed) return bookings(gone) + ' cancelled. The room is free for anybody now.';
  return (gone ? bookings(gone) + ' cancelled. ' + failed : bookings(failed)) +
    ' could not be cancelled, and still ' + (failed === 1 ? 'has its' : 'have their') + ' room. ' + why;
}
async function doDelete(ids){
  const why = $('d-why') ? ($('d-why').value || '').trim() : '';
  closeModal();
  const out = await cancelBookings(ids, why);
  const gone = ids.filter(id => !out.failed.includes(id));
  gone.forEach(id => { delete S.regSel[id]; if (S.regOpen === id) S.regOpen = null; });
  armDeadlines(); render();
  toast(cancelledWords(gone.length, out.failed.length, out.why), out.failed.length ? 'bad' : 'good');
}

/* Taking a room out of the building. Nothing is deleted: a room that has had
   a year of meetings in it cannot be thrown away without taking that year's
   record with it, and the record is the point.
 *
 * Every word of this on screen is "remove", because that is what the button
 * on the Rooms screen says. It used to say Remove and then open a box asking
 * about retiring it, and the calendar then marked those meetings "retired".
 * Ruth, 21 December: "what does that even mean". One word, the plain one, all
 * the way through.                                                        */
/* Closing a room, and opening it again.
 *
 * Ruth, 28 December 2026: "add a toogle instead of giving admin to remove it
 * and create another one."
 *
 * Remove was a one-way door. The room left every screen the office has, and
 * the only way back was to make it again under its old short name and hope
 * the portal joined the two up. The switch is the same act with a way back:
 * off is closed, on is open, and the room never leaves the Rooms screen.
 *
 * Closing still asks first, because closing is what sends the letters.
 * Opening does not, because nothing is lost by it.
 */
function toggleRoomOpen(id){
  if (!isAdmin()){ toast('Only an admin can open or close a room.', 'bad'); return; }
  const r = roomOf(id);
  if (!r) return;
  if (r.open === false) return openRoomAgain(id);
  return confirmRoomClose(id);
}

function confirmRoomClose(id){
  const r = roomOf(id);
  if (!r) return;

  /* Two different things, and the office needs them apart before it presses
     anything. What is still waiting for an answer will be answered by this,
     because a closed room can never give anybody one. What has already been
     said yes to stands, and is the office's to call off. */
  const inRoom = BOOKINGS.concat(LATER).filter(b => b.room === id);
  const waiting = inRoom.filter(b => b.status === 'pending').length +
    REQUESTS.filter(q => q.room === id &&
      (q.status === 'processing' || q.status === 'waiting')).length;
  const standing = inRoom.filter(b =>
    b.status !== 'pending' && b.status !== 'cancelled' && b.status !== 'released').length;

  openModal('<h2>Close ' + esc(r.name) + '?</h2>' +
    '<p class="muted">Nobody can book it, and it comes off the door codes and off the foyer ' +
    'screen. It stays on this screen, and the switch turns it back on whenever you ' +
    'want it.</p>' +
    (waiting
      ? '<div class="note bad"><strong>' + waiting + ' still waiting for an answer.</strong> ' +
        (waiting === 1 ? 'It will be' : 'They will be') + ' turned down, and whoever asked ' +
        'will be emailed to say the room is closed and which rooms were free at their ' +
        'hour. Nobody is left waiting for a letter that cannot come.</div>'
      : '') +
    (standing
      ? '<div class="note"><strong>' + standing + ' already booked in.</strong> ' +
        (standing === 1 ? 'It stands' : 'They stand') + '. Call ' +
        (standing === 1 ? 'it' : 'them') + ' off yourself if ' +
        (standing === 1 ? 'it should' : 'they should') + ' not.</div>'
      : '') +
    (waiting + standing ? '' : '<div class="note good">Nothing is booked into it.</div>') +
    '<div class="row"><button class="btn danger" data-doroomclose="' + esc(r.id) + '">Close ' +
      esc(r.name) + '</button>' +
    '<button class="btn ghost" data-closemodal="1">Leave it open</button></div>');
}

function doRoomClose(id){
  const r = roomOf(id);
  if (!r || !isAdmin()) return;
  if (S.openRoom === id) S.openRoom = null;
  if (S.openCode === id) S.openCode = null;
  closeModal();
  return thenRefresh(() => API.editRoom(id, { active: false }),
    out => r.name + ' is closed. Nothing booked into it has been lost, and the switch ' +
      'opens it again.' +
      (out && out.told
        ? ' ' + out.told + (out.told === 1 ? ' ask was' : ' asks were') +
          ' turned down, and emailed.'
        : ''),
    'good');
}

/* Gone for good, which the switch deliberately is not.
 *
 * Ruth, 28 December 2026: "add a remove button when admin wants room
 * actually gone completely." Offered only on a room that is already closed,
 * so nothing live is ever one press from deletion, and refused by the
 * database the moment the register has anything in that room. */
function confirmRoomKill(id){
  if (!isAdmin()){ toast('Only an admin can remove a room.', 'bad'); return; }
  const r = roomOf(id);
  if (!r) return;
  const held = BOOKINGS.concat(LATER).filter(b => b.room === id).length;
  openModal('<h2>Remove ' + esc(r.name) + ' for good?</h2>' +
    '<p class="muted">The room and its photographs come off the database altogether.</p>' +
    (held
      ? '<div class="note bad"><strong>It will not go.</strong> The register has ' + held +
        (held === 1 ? ' booking' : ' bookings') + ' in this room, and deleting it would ' +
        'take that part of the record with it. Leave it closed instead, which keeps it ' +
        'off every list anyway.</div>'
      : '<div class="note">Nothing has ever been booked into it, so nothing is lost ' +
        'with it.</div>') +
    '<div class="row"><button class="btn danger" data-dokillroom="' + esc(r.id) + '">' +
      'Remove ' + esc(r.name) + ' for good</button>' +
    '<button class="btn ghost" data-closemodal="1">Keep it</button></div>');
}

function doRoomKill(id){
  const r = roomOf(id);
  if (!r || !isAdmin()) return;
  if (S.openRoom === id) S.openRoom = null;
  if (S.openCode === id) S.openCode = null;
  closeModal();
  return thenRefresh(() => API.deleteRoom(id),
    r.name + ' is gone. The short name is free for a new room.', 'good');
}

function openRoomAgain(id){
  const r = roomOf(id);
  if (!r || !isAdmin()) return;
  return thenRefresh(() => API.editRoom(id, { active: true }),
    r.name + ' is open. It can be booked again and it is back on the foyer screen.', 'good');
}

/* ---------- export ----------
   The register, as a spreadsheet. Whatever the filter bar is showing is what
   comes out, so a search for one group exports that group and nothing else. */
function csvCell(v){
  const t = String(v == null ? '' : v);
  return /[",\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
}
function exportRegister(){
  const day = S.regDay || TODAY_ISO;
  const rows = filterBookings(bookingsOn(day).slice().sort((a,b) => a.from - b.from), S.reg);
  if (!rows.length){ toast('Nothing to export. Nothing on ' + longDate(day) + ' matches that.', 'bad'); return; }
  const head = ['Day','Room','What it is for','Booked by','Holder','From','Until','Mark',
                'Checked in at','Minutes late','Approved by'];
  const body = rows.map(b => {
    const k = markFor(b);
    const late = (b.checkInAt != null && b.checkInAt > b.from + S.graceMin) ? b.checkInAt - b.from : '';
    return [ ukDate(b.on || day), roomName(b.room), b.dept, b.by, b.holder || '',
             hhmm(b.from), hhmm(b.to), MARKS[k].label,
             b.checkInAt != null ? hhmm(b.checkInAt) : '', late, b.approvedBy || '' ];
  });
  const csv = [head].concat(body).map(r => r.map(csvCell).join(',')).join('\r\n');
  const name = 'kharis-register-' + day + '.csv';
  const url = URL.createObjectURL(new Blob(['\ufeff' + csv], { type:'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  toast(rows.length + ' booking' + (rows.length === 1 ? '' : 's') + ' from ' + longDate(day) +
        ' exported to ' + name + '.', 'good');
}

let photoBeat = 0;
const stillPictures = () =>
  !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

/* ---------- photographs of a room ----------
   A phone photograph is three or four megabytes, and everything the portal
   keeps has to fit in one browser's store. So a picture is drawn onto a canvas
   at a sensible size first and kept as a JPEG — big enough to see the room,
   small enough that a dozen of them do not fill the drawer.                */
const PHOTO_MAX = 1000, PHOTO_QUALITY = 0.72;
function shrinkPhoto(file){
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onerror = () => reject(new Error('could not be read'));
    fr.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('is not a picture this browser can open'));
      img.onload = () => {
        const scale = Math.min(1, PHOTO_MAX / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * scale);
        c.height = Math.round(img.height * scale);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL('image/jpeg', PHOTO_QUALITY));
      };
      img.src = fr.result;
    };
    fr.readAsDataURL(file);
  });
}

function openPhotos(roomId){
  const r = roomById(roomId);
  if (!r) return;
  S.photoRoom = roomId; S.photoAt = 0;
  openModal(roomPhotosHTML(r));
}
function redrawPhotos(){
  const r = roomById(S.photoRoom);
  if (r && document.querySelector('.modal')) openModal(roomPhotosHTML(r));
}

async function addPhotos(roomId, files){
  const r = roomById(roomId);
  if (!r || !isAdmin()) return;
  const space = MAX_ROOM_PHOTOS - (r.photos || []).length;
  if (space <= 0){
    toast(r.name + ' already has ' + MAX_ROOM_PHOTOS + ' photographs. Remove one first.', 'bad');
    return;
  }
  const chosen = Array.prototype.slice.call(files || []).slice(0, space);
  if (!chosen.length) return;

  /* Shrunk here before they go. A phone photograph is four megabytes and a
     thumbnail of a room is forty; the difference is the church's storage and
     everybody's page load. The picture itself goes to R2 — it is a file, and
     it is no longer kept in this browser or in a database row. */
  toast('Getting the photographs ready\u2026');
  try {
    const photos = await Promise.all(chosen.map(f => shrinkPhoto(f)));
    await thenRefresh(() => API.post('/rooms/' + roomId + '/photos', { photos }),
      photos.length + ' photograph' + (photos.length === 1 ? '' : 's') + ' added to ' + r.name + '.',
      'good');
    redrawPhotos();
  } catch (e) {
    toast('That photograph ' + (e.message || 'could not be used') + '.', 'bad');
  }
}

function dropPhoto(roomId, at){
  const r = roomById(roomId);
  if (!r || !isAdmin() || !r.photos) return;
  const key = String(r.photos[at] || '').split('/').pop();
  if (!/^[0-9a-f]{32}$/.test(key)) return;
  S.photoAt = Math.max(0, at - 1);
  return thenRefresh(() => API.call('DELETE', '/rooms/' + roomId + '/photos/' + key),
    'Photograph removed from ' + r.name + '.', 'good').then(() => redrawPhotos());
}

/* ---------- printing ---------- */
/* Printing the cards by the doors.
 *
 * Each card carries a token the API makes and keeps as a hash: it is shown
 * here once, as it is printed, and never again. Printing a room's card again
 * stops the one before it, which is what a card left in a corridor needs.
 *
 * It used to carry a token worked out in this file from the room's name and a
 * fixed string, with no expiry at all — one look at the page source was a
 * permanent key to every door in the building.
 */
/* Saved where every screen and the nightly tidy see it. The API holds the
 * ranges and says what is out of them, so there is nothing to check here. */
async function saveKeeping(values, said){
  if (!isAdmin()){ toast('Only the church office changes these.', 'bad'); return; }
  try {
    await API.saveSettings(values);
  } catch (e) {
    toast(e.message, 'bad');
    return;
  }
  await refreshBuilding().catch(() => {});
  armDeadlines();
  render();
  toast(said, 'good');
}

/* Printing makes new cards, and a new card stops the one before it working. So
   it says so before, while the old ones are still good. */
function printCodes(only){
  const list = only ? [roomById(only)] : ROOMS;
  if (!isAdmin()){ toast('Only the church office prints door cards.', 'bad'); return; }
  const one = list.length === 1;
  return areYouSure({
    ask: one ? 'Print a new card for ' + list[0].name + '?' : 'Print new cards for all ' + list.length + ' rooms?',
    why: one ? 'The card on the door now stops working straight away. Put the new one up as soon as it is printed.'
             : 'Every card on a door now stops working straight away. Put the new ones up as soon as they are printed. ' +
               'If only one is lost or torn, print that one from its own page instead.',
    yes: one ? 'Print a new card' : 'Print all ' + list.length,
    no: one ? 'Keep the card we have' : 'Keep the cards we have', go: () => doPrintCodes(list) });
}
async function doPrintCodes(rooms){
  const made = {}, missed = [];
  for (const r of rooms){
    try { made[r.id] = (await API.printCard(r.id)).token; }
    catch (e) { missed.push(r.name + ': ' + e.message); }
  }
  /* The ones that were made are printed whatever happened to the rest: the old
     cards for those rooms have already stopped. */
  const list = rooms.filter(r => made[r.id]);
  if (!list.length){ toast('No cards were made. ' + missed[0], 'bad'); return; }

  $('printsheet').innerHTML = list.map(r =>
    '<div class="pcard"><h2>' + esc(r.name) + '</h2>' +
    '<div class="qrbox" data-printqr="' + r.id + '"></div>' +
    '<p>Scan this when you arrive, to confirm you are using ' + esc(r.name) + '.<br>' +
    'If nobody scans within ' + S.graceMin + ' minutes, the room goes back to free.</p>' +
    '<p style="font-size:var(--t-small)">Spurgeons Hub \u00b7 Spurgeons Road</p></div>').join('');
  $('printsheet').querySelectorAll('[data-printqr]').forEach(el =>
    makeQR(el, cardPayloadFor(el.dataset.printqr, made[el.dataset.printqr]), 190,
      'Door card for ' + roomName(el.dataset.printqr)));
  toast(missed.length
    ? 'Printing ' + list.length + '. These were not made, and their old cards still work. ' + missed.join('. ')
    : list.length === 1 ? 'A new card. The one before it has stopped working.'
    : 'New cards. The old ones have stopped working. Take them down.', missed.length ? 'warn' : 'good');
  setTimeout(() => window.print(), 300);
}

/* ---------- camera scanner ---------- */
let camStream = null, camRAF = null;
async function startCamera(){
  const video = $('scanvideo'), state = $('scanstate');
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia){
    state.textContent = 'This browser will not give a web page the camera. Type the code under the square instead.';
    return;
  }
  try {
    camStream = await navigator.mediaDevices.getUserMedia({ video:{ facingMode:'environment' }, audio:false });
  } catch (e){
    state.textContent = 'The camera was refused. Type the code under the square instead.';
    return;
  }
  video.srcObject = camStream;
  await video.play().catch(() => {});
  $('scanwrap').classList.add('on');
  $('btn-camera').hidden = true; $('btn-stopcam').hidden = false;
  state.textContent = 'Point the camera at the card by the door.';

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently:true });
  const tick = () => {
    if (!camStream) return;
    if (video.readyState === video.HAVE_ENOUGH_DATA && typeof jsQR === 'function'){
      canvas.width = video.videoWidth; canvas.height = video.videoHeight;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const found = jsQR(img.data, img.width, img.height, { inversionAttempts:'dontInvert' });
      if (found && found.data){
        const hit = parseScanPayload(found.data);
        if (hit){
          stopCamera();
          scanConfirm(hit.room, hit.code, false);
          return;
        }
        state.textContent = 'That is a QR code, but not a Kharis door code.';
      }
    }
    camRAF = requestAnimationFrame(tick);
  };
  camRAF = requestAnimationFrame(tick);
}
function stopCamera(){
  if (camRAF) cancelAnimationFrame(camRAF), camRAF = null;
  if (camStream){ camStream.getTracks().forEach(t => t.stop()); camStream = null; }
  const v = $('scanvideo'); if (v) v.srcObject = null;
  const w = $('scanwrap'); if (w) w.classList.remove('on');
  const b1 = $('btn-camera'), b2 = $('btn-stopcam');
  if (b1) b1.hidden = false; if (b2) b2.hidden = true;
  const st = $('scanstate'); if (st && st.textContent.startsWith('Point')) st.textContent = 'The camera is off.';
}

/* ---------- asking from a gap in the day ---------- */
/* Where along the gap they pressed, to the half hour. A keyboard has no
   where, so it takes the start of the gap. */
function laneMinute(el, x){
  const from = +el.dataset.from, to = +el.dataset.to, box = el.getBoundingClientRect();
  if (!x || !box.width) return from;
  const at = from + (x - box.left) / box.width * (to - from);
  return Math.min(Math.max(Math.floor(at / TIME_STEP) * TIME_STEP, from), to - SHORTEST_GAP);
}
function askFromLane(el, e){
  const [room, iso] = el.dataset.lanebook.split('|');
  const r = roomById(room);
  if (!r) return;
  const onForm = S.page === 'book';
  if (onForm) readForm();
  /* With a mouse it is the time the label was showing. Working it out a second
     time could land on the other side of the half hour. */
  const from = e && e.detail && e.pointerType === 'mouse' && el.dataset.at ? toMin(el.dataset.at)
    : laneMinute(el, e && e.detail ? e.clientX : 0);
  /* On the form the length they chose is kept. From the rooms it is an hour. */
  const was = toMin(S.form.to) - toMin(S.form.from);
  const long = onForm && was > 0 ? was : USUAL_LENGTH;
  S.form = Object.assign({}, S.form, { room:r.id, typedRoom:r.name, day:iso, overnight:false,
    from: hhmm(from), to: hhmm(Math.min(from + long, +el.dataset.to, LAST_TIME)) });
  S.timesSet.f = true;
  S.bookResult = null; S.askResult = null;
  if (onForm){ render(); $('f-avail').focus({ preventScroll:true }); return; }
  S.openRoom = null;
  go('book');
}
/* The time under the pointer, so nobody presses blind. */
document.addEventListener('pointermove', e => {
  const el = e.target.closest && e.target.closest('.lanegap');
  if (!el || e.pointerType === 'touch') return;
  const at = laneMinute(el, e.clientX), from = +el.dataset.from, to = +el.dataset.to;
  el.style.setProperty('--at', ((at - from) / (to - from) * 100) + '%');
  el.dataset.at = hhmm(at);
}, { passive:true });

/* ---------- foyer ---------- */
function showFoyer(){
  /* It is its own screen, not a page render() guards, so it checks for itself. */
  if (!ROOMS.length){ toast('There are no rooms to put on the board.', 'bad'); return; }
  drawFoyer();
  show('screen-foyer');
  rememberPlace('foyer');
}
function drawFoyer(){
  const was = lanesNow(), span = laneSpan(TODAY_ISO);
  $('foyer-day').textContent = S.dayLabel;
  $('foyer-clock').textContent = hhmm(S.now);
  $('foyer-list').innerHTML = laneHoursHTML(span) + ROOMS.map(r => {
    const st = roomState(r.id);
    // a board in the foyer says booked or free and nothing else — no group, no name
    // or that somebody is praying in it, which is nobody's name and saves walking in on them
    const txt = st.kind === 'free' ? freeWords(r.id, st.until)
                                   : 'Booked until ' + hhmm(st.until);
    /* two states and no more. An amber dot would tell the whole foyer that a
       room was booked and nobody turned up, which is nobody's business there. */
    return '<div class="frow ' + (st.praying ? 'isprayer' : st.kind === 'free' ? 'isfree' : 'isheld') + '">' +
      '<span class="dot ' + (st.praying ? 'quiet' : st.kind === 'free' ? 'free' : 'booked') + '"></span>' +
      '<span class="fn">' + esc(r.name) + '</span><span class="fs">' + esc(txt) + '</span>' +
      laneHTML(r, TODAY_ISO, span) + '</div>';
  }).join('');
  lanesMove(was);
}

/* One door's screen: the square, the code, and nothing else.
 *
 * Ruth, 15 December: "for the door codes make a thing where we can only see
 * this and the code alone, kind of like the foyer screen, so that when i put
 * it in a ipad or screen this is what users only see."
 *
 * It uses the same data-qrfor / data-codefor / data-rotbar attributes as
 * every other code on the Hub, so the ticker that rotates them every minute
 * keeps this one fresh too without knowing it exists. Left on a wall it just
 * goes on working.
 */
function showDoorScreen(roomId){
  const r = roomById(roomId);
  if (!r) return;
  S.doorScreen = r.id;
  $('door-room').textContent = r.name;
  $('door-qr').dataset.qrfor = r.id;
  $('door-code').dataset.codefor = r.id;
  $('door-code').textContent = codeFor(r.id);
  show('screen-door');
  rememberPlace('door');
  paintQRs();
}

function leaveDoorScreen(){
  S.doorScreen = null;
  show('screen-app');
  render();
}

/* ---------- sign in ---------- */
function signinMsg(html){ $('signin-msg').innerHTML = html || ''; }

/* Working, without words. */
function signinBusy(on){
  signinMsg(on ? '<span class="spin" role="status" aria-label="Working"></span>' : '');
}
function resetSignin(){
  $('step-email').hidden = false; $('step-code').hidden = true; $('step-pass').hidden = true;
  offerKharis();
  $('in-pass').value = '';
  $('in-code').value = '';
  signinMsg(''); S.pendingEmail = null;
}
/* Changing the code clears whatever the last try said.
 *
 * Somebody who mistypes a digit, sees 'that code is not right', and then
 * corrects it should not still be looking at the complaint while they do it.
 * The message belongs to the attempt, and the attempt is over the moment
 * they start changing the answer. */
function codeChanged(){
  const box = $('signin-msg');
  if (box && box.innerHTML && !/class="spin"/.test(box.innerHTML)) signinMsg('');
}

function askForCode(second){
  $('step-email').hidden = true; $('step-pass').hidden = true; $('step-code').hidden = false;
  /* Careful wording. The portal does not say whether an address belongs to
     anybody — that would hand out the church directory one guess at a time.
     But somebody who has no account should not be left staring at six empty
     boxes wondering what is broken, so the screen says what to do instead. */
  $('code-sub').textContent = second
    ? 'Second step. We have emailed a 6-digit code to the address on your account'
    : 'If that address has an account, a 6-digit code is on its way to it.';
  $('in-code').value = '';
  $('in-code').focus();
}

/* While the portal has no email provider of its own, the API can be told to
   hand the code straight back instead of sending it. That is for building the
   thing, never for the church, and it says so on screen so nobody mistakes it
   for normal. */
function showCodeForTesting(code){
  if (!code) return;
  $('in-code').value = code;
  signinMsg('<div class="note">Code <b>' + esc(code) + '</b>, filled in for you. ' +
    'The portal is set to show codes instead of emailing them. For building it, ' +
    'not for the church.</div>');
}

/* Everything that can go wrong while signing in says so in the same place.
   A near miss on the domain comes back with the address somebody probably
   meant, as one press rather than something to retype \u2014 the whole point is
   that they could not see the slip in the first place. */
function signinProblem(e){
  const meant = e && e.body && e.body.meant;
  signinMsg('<div class="note bad">' + esc(e.message) +
    (meant ? '<br><button class="linkbtn" id="btn-usemeant" data-usemeant="' + esc(meant) +
             '">Use ' + esc(meant) + '</button>' : '') + '</div>');
}

async function doSignIn(person){
  S.user = person;
  signinBusy(true);

  const got = await refreshBuilding();
  if (!got){
    S.user = null;
    signinMsg('<div class="note bad">' + esc(S.problem ||
      'The portal cannot reach the church\u2019s system.') + '</div>');
    return;
  }

  /* They scanned a door code and were sent here to sign in. Finish that scan,
     unless they took so long that the code behind it has gone stale.       */
  if (S.pendingScan){
    const q = S.pendingScan; S.pendingScan = null;
    history.replaceState(null, '', location.pathname);
    armDeadlines();
    show('screen-app');
    const ok = await scanConfirm(q.room, q.code, false);
    S.page = ok ? 'myday' : homePage();
    render();
    if (!ok) toast('Signed in. Scan the code by the door again. It changes every minute.', '');
    return;
  }

  S.page = S.inviteBooking ? 'invite' : homePage();
  armDeadlines();
  show('screen-app');
  render();                     // their name is in the corner; nothing needs announcing
  /* The dove, once, on the way in. The Hub is already drawn underneath it:
     when it clears there is nothing left to wait for. */
  if (S.page === 'hub') showArrival();
}

/* ---------- events ---------- */
document.addEventListener('click', e => {
  const ak = e.target.closest('[data-askroom]');
  if (ak){
    const r = roomById(ak.dataset.askroom);
    // One screen for everybody who is not the office.
    const page = 'book';
    S.form = Object.assign({}, S.form, { room:r.id, typedRoom:r.name });
    S.askResult = null; S.bookResult = null; S.openRoom = null; go(page);
    toast('Asking for ' + r.name + '. Say when, and what it is for.');
    return;
  }
  const t = e.target.closest('button');
  /* A press anywhere but inside it, or on the waffle itself, shuts it. */
  if (launcherOpen() && !e.target.closest('#applauncher') && !e.target.closest('[data-allapps]')) {
    showLauncher(false);
  }
  if (e.target.id === 'navscrim'){ closeDrawer(); return; }
  if (e.target.dataset && e.target.dataset.backdrop){ closeModal(); return; }
  /* Pressing a register row anywhere opens it. There are two buttons inside
     it that have their own jobs, and a checkbox that picks the row rather
     than opening it; everything else is the row. */
  if (!t){
    const row = e.target.closest('[data-rowopen]');
    if (row && !e.target.closest('.rpick')){
      const id = +row.dataset.rowopen;
      S.regOpen = (S.regOpen === id) ? null : id;
      render();
    }
    return;
  }
  const d = t.dataset;

  if (d.allapps){ showLauncher(); return; }
  if (d.signout){ signOutNow(); return; }
  if (d.signin){ show('screen-signin'); resetSignin(); $('in-email').focus(); return; }
  /* A wrong address should not need a page reload */
  if (d.signinback){ resetSignin(); $('in-email').focus(); $('in-email').select(); return; }
  if (d.usemeant){ $('in-email').value = d.usemeant; signinMsg(''); $('btn-send').click(); return; }
  if (d.toggleshare){ S.showShare = !S.showShare; render(); return; }

  /* ---- the Hub, and the Utility log on it ---- */
  if (d.openapp){ showLauncher(false); openApp(d.openapp); return; }
  if (d.utiladd){ shutUtilForms(); S.utilAdd = d.utiladd; render(); return; }
  if (d.utilcancel){ shutUtilForms(); render(); return; }
  if (d.utilagain){ refreshUtilities().then(render); return; }
  if (d.utilnewkind){ askNewKind(d.utilnewkind); return; }
  if (d.utildropkind){ dropKind(d.utildropkind); return; }
  if (d.utildropmeter){
    const m = meterById(+d.utildropmeter);
    askWhy2('Take ' + (m ? m.name : 'this meter') + ' off?',
      'Nothing has been read on it, so nothing is lost. A meter that has been ' +
      'read is marked gone instead, which keeps what it said.',
      () => thenUtil(() => API.removeMeter(+d.utildropmeter), 'Taken off.'));
    return;
  }
  if (d.utildropsupplier){
    const sp = supplierById(+d.utildropsupplier);
    askWhy2('Take ' + (sp ? sp.name : 'this supplier') + ' off?',
      'Nothing points at them, so nothing is lost. A supplier who has sent a bill ' +
      'is marked ended instead.',
      () => thenUtil(() => API.removeSupplier(+d.utildropsupplier), 'Taken off.'));
    return;
  }
  if (d.utilsavekind){ saveNewKind(d.utilsavekind); return; }
  if (d.utilreading){
    shutUtilForms();
    S.utilAdd = 'reading:' + d.utilreading;
    /* The button is on the overview too, and the form it opens lives on the
       meters screen. Pressing it there takes you to the meter rather than
       appearing to do nothing. */
    if (S.page !== 'meters') go('meters'); else render();
    return;
  }
  if (d.utilopen){
    const id = +d.utilopen;
    S.utilOpen = S.utilOpen === id ? null : id;
    render(); return;
  }
  if (d.utileditmeter){ shutUtilForms(); S.utilEdit = 'meter:' + d.utileditmeter; render(); return; }
  if (d.utileditsupplier){ shutUtilForms(); S.utilEdit = 'supplier:' + d.utileditsupplier; render(); return; }
  if (d.utilsavemeter){ saveMeter(d.utilsavemeter); return; }
  if (d.utilsavesupplier){ saveSupplier(d.utilsavesupplier); return; }
  if (d.utilsavereading){ saveReading(d.utilsavereading); return; }
  if (d.utilsavebill){ saveBill(); return; }
  if (d.utilpaid){
    thenUtil(() => API.editBill(+d.utilpaid, { paid: true }), 'Marked paid.');
    return;
  }
  if (d.utildropbill){ takeOutOfLog('bill', +d.utildropbill); return; }
  if (d.utildropreading){ takeOutOfLog('reading', +d.utildropreading); return; }
  if (d.utildroppic){ S.utilPhoto = null; keepingWhatIsTyped(render); return; }
  if (d.utilsure){
    const then = sureThen; sureThen = null;
    closeModal();
    if (then) then();
    return;
  }
  if (d.utilwhy){
    const why = ($('u-why') && $('u-why').value || '').trim();
    if (!why){ toast('Say why, in a few words.', 'bad'); $('u-why').focus(); return; }
    const then = whyThen; whyThen = null;
    closeModal();
    if (then) then(why);
    return;
  }
  if (d.sharecal){ shareCalendar(); return; }
  if (d.copycal){ copyCalendar(); return; }
  if (d.opencal){ showPublicCalendar(calendarScope()); return; }
  if (d.calearlier != null){
    S.calEarlier = !S.calEarlier;
    const cal = t.nextElementSibling;
    cal.classList.toggle('fromtoday', !S.calEarlier);
    t.setAttribute('aria-expanded', String(S.calEarlier));
    t.textContent = calEarlierWords(+d.calearlier);
    return;
  }
  if (d.lanebook){ askFromLane(t, e); return; }
  if (d.nav){ showLauncher(false); go(d.nav); return; }
  if (d.locked){ pressLocked(d.locked); return; }
  // the whole day of a room is an admin's view of the building, nobody else's
  if (d.open){ if (!isAdmin()) return; S.openRoom = d.open; render(); return; }
  if (d.close){ S.openRoom = null; render(); return; }
  if (d.cancel){ cancelBooking(+d.cancel); return; }
  if (d.skip){ skipWeek(+d.skip); return; }
  if (d.edit){ editBooking(+d.edit); return; }
  if (d.savebooking){ saveBooking(+d.savebooking); return; }
  if (d.handback){ handBack(+d.handback); return; }
  if (d.release){ releaseNow(+d.release); return; }
  if (d.adminscan){ const b = BOOKINGS.find(x => x.id === +d.adminscan); if (b) scanConfirm(b.room, null, true); return; }
  if (d.rule){ const parts = d.rule.split(':'); ruleRequest(+parts[1], parts[0]); return; }
  if (d.approvelater){ answerBooking(+d.approvelater, 'approve'); return; }
  if (d.declinelater){ answerBooking(+d.declinelater, 'decline'); return; }
  if (d.doorscreen){ showDoorScreen(d.doorscreen); return; }
  if (d.regopen){ S.regOpen = (S.regOpen === +d.regopen) ? null : +d.regopen; render(); return; }
  if (d.prayopen){ S.prayOpen = (S.prayOpen === +d.prayopen) ? null : +d.prayopen; render(); return; }
  if (d.praypick){ S.prayPick = !S.prayPick; render(); return; }
  if (d.bookmode){
      /* Read what is typed first, so switching between a booking and a
         weekly one keeps the room, the day and the times. */
      readForm();
      S.form = Object.assign({}, S.form, { repeat: d.bookmode === 'weekly' });
      S.bookResult = null; S.bookPick = false;
      render(); return;
  }
  if (d.bookpick){ readForm(); S.bookPick = !S.bookPick; render(); return; }
  if (d.bookmonth){ readForm(); S.bookMonth = d.bookmonth; render(); return; }
  /* Which day of the week a plan repeats on. It moves the first one to the
     next such day, so the date remains the only thing that decides the
     weekday. Picking the day it already falls on changes nothing. */
  if (d.weekday != null && d.weekday !== ''){
    readForm();
    S.form = Object.assign({}, S.form, { day: nextSuchDay(bookDay(S.form), +d.weekday) });
    S.bookResult = null;
    render(); return;
  }
  if (d.bookdate){
    /* Read what is already typed first, or choosing a day would throw away
       the room and the times they have just put in. */
    readForm();
    S.form = Object.assign({}, S.form, { day: d.bookdate });
    S.bookMonth = d.bookdate.slice(0, 7) + '-01';
    S.bookPick = false;
    S.bookResult = null;
    render(); return;
  }
  /* Another room at the same time, or the same room later on. */
  if (d.bookroom || d.booktime){
    readForm();
    const r = d.bookroom && roomById(d.bookroom);
    const [from, to] = (d.booktime || '').split('-');
    S.form = Object.assign({}, S.form, r ? { room:r.id, typedRoom:r.name } : { from, to, overnight:false });
    if (!r) S.timesSet.f = true;
    document.querySelectorAll('.toast').forEach(t => t.remove());   // answered, so not still refusing
    S.bookResult = null;
    render(); $('f-avail').focus({ preventScroll:true }); return;
  }
  if (d.praymonth){ S.prayMonth = d.praymonth; render(); return; }
  if (d.prayroom){
    S.pray = Object.assign({}, S.pray, { room:d.prayroom });
    S.prayResult = null;
    render(); $('pr-room').focus(); return;
  }
  if (d.praydate){
    S.pray = Object.assign({}, S.pray, { day:d.praydate });
    S.prayMonth = d.praydate.slice(0, 7) + '-01';
    S.prayPick = false; S.prayResult = null;
    reachDay(d.praydate);
    render(); return;
  }
  if (d.prayweek){
    S.prayDay = (d.prayweek === TODAY_ISO) ? null : d.prayweek;
    reachDay(d.prayweek);
    render(); return;
  }
  if (d.prayyes){ rulePrayer(+d.prayyes, 'approve'); return; }
  if (d.prayno){ rulePrayer(+d.prayno, 'decline'); return; }
  if (d.unpray){ stopPraying(+d.unpray); return; }
  if (d.dounpray){ cancelPrayer(+d.dounpray); return; }
  if (d.praynote){ savePrayerNote(+d.praynote); return; }
  if (d.arrived){ answerWhoArrived(d.arrived); return; }
  if (d.editroom){ editRoomModal(d.editroom); return; }
  if (d.saveroom){ saveRoomRules(d.saveroom); return; }
  if (d.regdel){ confirmDelete([+d.regdel]); return; }
  if (d.roomopen){ toggleRoomOpen(d.roomopen); return; }
  if (d.doroomclose){ doRoomClose(d.doroomclose); return; }
  if (d.killroom){ confirmRoomKill(d.killroom); return; }
  if (d.dokillroom){ doRoomKill(d.dokillroom); return; }
  if (d.calday){
    S.calDay = (d.calday === TODAY_ISO) ? null : d.calday;
    reachDay(d.calday);
    render(); return;
  }
  /* Pressing an ask on the week opens its answers; pressing it again, or
     anything else that is open, closes them. */
  if (d.answeropen !== undefined){
    const n = +d.answeropen;
    S.answerOpen = (!d.answeropen || S.answerOpen === n) ? null : n;
    S.quickDay = null;
    render(); return;
  }
  if (d.quickopen !== undefined){
    if (!d.quickopen || S.quickDay === d.quickopen){ S.quickDay = null; render(); return; }
    S.quickDay = d.quickopen;
    S.answerOpen = null;
    /* The start is already filled in, so the finish is the only time to
       think about. An hour, from the first hour of that day that has not
       already gone. */
    const from = quickStartFor(d.quickopen);
    S.quick = { room: (ROOMS[0] || {}).id || '', from: hhmm(from), to: hhmm(Math.min(from + USUAL_LENGTH, LAST_TIME)),
                dept: '', holder: '', said: '' };
    render(); return;
  }
  if (d.logday !== undefined){
    S.logDay = d.logday || '';
    refreshLogs().then(render);
    return;
  }
  if (d.pickday){
    // the same month grid serves all three pages; it lands wherever it was opened
    if (S.page === 'calendar') S.calDay = (d.pickday === TODAY_ISO) ? null : d.pickday;
    /* The log is a record of what happened, so a day on it means that day and
       nothing else — picking today is picking today, not clearing the filter.
       Every day has its own button. */
    else if (S.page === 'logs'){
      S.logDay = d.pickday;
      S.pickMonth = d.pickday.slice(0,7) + '-01';
      Promise.all([refreshLogs(), refreshLogDays(S.pickMonth)]).then(render);
      return;
    }
    else { S.regDay = (d.pickday === TODAY_ISO) ? null : d.pickday; S.reg.limit = PAGE; }
    // The portal is given a window of the building, not all of it. Asking for
    // a day outside that window fetches it rather than showing an empty day.
    reachDay(d.pickday);
    S.pickMonth = d.pickday.slice(0,7) + '-01';
    render(); return;
  }
  if (d.pickmonth){
    S.pickMonth = d.pickmonth;
    // the dots belong to the month on screen, so a new month is a new question
    if (S.page === 'logs'){ refreshLogDays(S.pickMonth).then(render); return; }
    render(); return;
  }
  if (d.pickopen){
    S.pickOpen = !S.pickOpen;
    const on = S.page === 'calendar' ? S.calDay : S.page === 'logs' ? S.logDay : S.regDay;
    S.pickMonth = (on || TODAY_ISO).slice(0,7) + '-01';
    if (S.pickOpen && S.page === 'logs'){ refreshLogDays(S.pickMonth).then(render); return; }
    render(); return;
  }
  if (d.photos){ openPhotos(d.photos); return; }
  if (d.photostep){
    const n = roomPhotos(roomById(S.photoRoom)).length;
    if (n) S.photoAt = ((S.photoAt || 0) + (+d.photostep) + n) % n;
    redrawPhotos(); return;
  }
  if (d.photoat){ S.photoAt = +d.photoat; redrawPhotos(); return; }
  if (d.dropphoto){ const p = d.dropphoto.split(':'); dropPhoto(p[0], +p[1]); return; }
  if (d.opencode){ S.openCode = d.opencode; render(); window.scrollTo({top:0,behavior:'instant'}); return; }
  if (d.closecode){ S.openCode = null; render(); return; }
  if (d.printone){ printCodes(d.printone); return; }
  if (d.invite){
    const b = BOOKINGS.find(x => x.id === +d.invite) || LATER.find(x => x.id === +d.invite);
    if (b && !unlockedFor(b)){
      toast(!canCheckIn(b)
        ? 'That booking is not yours to invite anybody to.'
        : b.status === 'released'
          ? 'Nobody checked in, so ' + roomName(b.room) + ' went back to free. There is nothing to ' +
            'invite anybody to. Scan at the door to take it back, if it is still free.'
        : checkInState(b) === 'early'
          ? 'Inviting opens at ' + hhmm(checkInOpensAt(b)) + ', ' + openEarlyWords() + ', the same ' +
            'moment checking in does.'
          : 'That meeting is over, so the room is no longer yours.', 'bad');
      return;
    }
    S.openInvite = (S.openInvite === +d.invite) ? null : +d.invite; render(); return;
  }
  if (d.acceptinvite){ acceptInvite(+d.acceptinvite); return; }
  if (d.shareinvite){ shareInvite(+d.shareinvite); return; }
  if (d.copyinvite){ copyInvite(+d.copyinvite); return; }
  if (d.endseries){ endSeries(+d.endseries); return; }
  if (d.skipweek){ const [a,w] = d.skipweek.split(':'); toggleWeek(+a, +w); return; }
  if (d.attend){ markAttended(+d.attend); return; }
  if (d.day){ S.day = +d.day; S.openInvite = null; render(); return; }
  if (d.roomfilter){ S.roomsFilter = d.roomfilter; S.openRoom = null; render(); return; }
  if (d.markfilter){
    S.reg.mark = S.reg.mark === d.markfilter ? '' : d.markfilter;
    S.reg.limit = PAGE; render(); return;
  }
  if (d.dodelete){ doDelete(d.dodelete.split(',').map(Number)); return; }
  if (d.closemodal){ closeModal(); return; }

  /* Links that carry their own permission. The API makes the token; the
     portal only asks for one and remembers what it was given. */
  if (d.makecal){
    const scope = calendarScope();
    thenRefresh(() => API.shareCalendar(scope.kind === 'person' ? { mine: true } : {})
      .then(out => { LINKS.calendar[scopeKey(scope)] = out.url; return out; }),
      'A link made. Anybody who opens it sees the week, read only.', 'good');
    return;
  }
  if (d.stopcal){
    const scope = calendarScope();
    const url = LINKS.calendar[scopeKey(scope)];
    const token = (/#shared-([0-9a-f]{32})$/.exec(url || '') || [])[1];
    if (!token) return;
    thenRefresh(() => API.stopLink(token)
      .then(out => { delete LINKS.calendar[scopeKey(scope)]; return out; }),
      'That link has stopped working. Make another when you need one.', 'good');
    return;
  }
  if (d.makeinvite){
    const id = d.makeinvite;
    thenRefresh(() => API.shareInvite(id)
      .then(out => { LINKS.invite[id] = out.url; return out; }),
      'An invite link made. Whoever accepts it can check the room in at the door.', 'good');
    return;
  }

  switch (t.id){
    case 'btn-usecode': showCodeWayIn(); break;
    case 'btn-backtokharis': signinMsg(''); offerKharis(); break;
    case 'btn-kharis':
      /* Never sent to a door that will not open. The Hub asked iKharis a few
         minutes ago; if it was shut then, say so here rather than handing
         somebody a 404 with no way back. */
      if (S.kharisOpen === false){
        signinMsg('<div class="note bad">' + esc(S.kharisWhy ||
          'iKharis sign-in is not answering just now.') +
          ' Use your email address below and we will send you a code.</div>');
        $('by-code').hidden = false;
        doorFurniture();
        $('in-email').focus();
        break;
      }
      signinBusy(true);
      API.kharisSignIn(S.page || null);
      break;
    case 'btn-send': {
      const email = $('in-email').value.trim();
      if (!email){ signinMsg('<div class="note bad">Type your email address.</div>'); return; }
      S.pendingEmail = email;
      signinBusy(true);
      API.beginSignIn(email).then(out => {
        signinMsg('');
        /* The demo account comes back already signed in. Nothing to type. */
        if (out.next === 'in' && out.token){
          API.pass(out.token);
          return doSignIn(out.person);
        }
        if (out.next === 'password'){
          $('step-email').hidden = true; $('step-pass').hidden = false; $('in-pass').focus();
        } else {
          askForCode(false);
          showCodeForTesting(out.code);
        }
      }).catch(signinProblem);
      break;
    }
    case 'btn-pass': {
      const email = S.pendingEmail;
      if (!email){ resetSignin(); return; }
      signinBusy(true);
      API.givePassword(email, $('in-pass').value).then(out => {
        signinMsg('');
        // Device already known: the password was the second thing.
        if (out.next === 'in' && out.token){
          API.pass(out.token);
          return doSignIn(out.person);
        }
        askForCode(true);
        showCodeForTesting(out.code);
      }).catch(signinProblem);
      break;
    }
    case 'btn-again': {
      if (!S.pendingEmail){ resetSignin(); return; }
      API.sendAgain(S.pendingEmail).then(out => {
        toast('A new code has been sent.');
        showCodeForTesting(out.code);
      }).catch(signinProblem);
      break;
    }
    case 'btn-verify': {
      const code = $('in-code').value;
      if (code.length < 6){ signinMsg('<div class="note bad">Type all six digits.</div>'); return; }
      if (!S.pendingEmail){ resetSignin(); return; }
      if (S.checkingCode) return;            // Enter and the sixth digit are one try
      S.checkingCode = true;
      signinBusy(true);
      API.giveCode(S.pendingEmail, code).then(doSignIn).catch(e => {
        signinProblem(e); $('in-code').select();
      }).finally(() => { S.checkingCode = false; });
      break;
    }
    case 'btn-burger': toggleDrawer(); break;
    case 'btn-sound':
      unlockAudio();
      setSound($('btn-sound').getAttribute('aria-pressed') !== 'true', true);
      break;
    case 'btn-morereg': S.reg.limit += PAGE; render(); break;
    case 'btn-clearfilter': S.reg = { q:'', mark:'', room:'', limit:PAGE }; render(); break;
    case 'btn-selnone': S.regSel = {}; render(); break;
    case 'btn-selattend': markSelected(t.dataset.ids.split(',').map(Number)); break;
    case 'btn-sure': {
      /* The box stays, saying so, until it is done. */
      const yes = S.sure; S.sure = null;
      const shut = () => { if ($('btn-sure')) closeModal(); };
      Promise.resolve(yes && yes()).then(shut, shut);
      break;
    }
    case 'btn-seldel': confirmDelete(Object.keys(S.regSel).filter(k => S.regSel[k]).map(Number)); break;
    case 'btn-signout':
      signOutNow();
      break;
    case 'btn-closecal':
      location.hash = '';
      if (S.user){ show('screen-app'); render(); } else { resetSignin(); show('screen-signin'); }
      break;
    case 'btn-leavefoyer': show('screen-app'); render(); break;
    case 'btn-check': tryBook(); break;
    case 'btn-ask': sendAsk(); break;
    case 'btn-pray': sendPray(); break;
    case 'btn-morepray': S.prayLimit += PAGE; render(); break;
    case 'btn-exportpray': exportPrayer(); break;
    case 'btn-checkplan': checkPlan(); break;
    case 'btn-bookseries': bookSeries(); break;
    case 'btn-exportreg': exportRegister(); break;
    case 'btn-camera': startCamera(); break;
    case 'btn-stopcam': stopCamera(); break;
    case 'btn-typecode': typeCode(); break;
    case 'btn-saveconfig': saveConfig(); break;
    case 'btn-printcodes': printCodes(null); break;
    /* How long the church keeps its own records is not a thing to change by
       mistake: shortening it deletes what is already past that age on the
       next nightly tidy, and nothing brings it back. Ruth, 12 December:
       "before the person saves put an are you sure button." */
    case 'btn-keep': {
      const askFor = +($('f-keep-request') || {}).value;
      const regFor = +($('f-keep-register') || {}).value;
      const days = n => n + (n === 1 ? ' day' : ' days');
      const shorter = (askFor < (S.requestKeepDays || 14)) || (regFor < (S.registerKeepDays || 400));
      openModal('<h2>Save how long things are kept?</h2>' +
        '<p class="muted">An answered request will be kept for <b>' + days(askFor) +
        '</b>, and the register for <b>' + days(regFor) + '</b>.</p>' +
        (shorter
          ? '<div class="note bad"><strong>That is shorter than it is now.</strong> ' +
            'Anything already older than that is deleted on the next nightly tidy, ' +
            'and it cannot be brought back.</div>'
          : '') +
        '<div class="row"><button class="btn" id="btn-dokeep">Yes, save it</button>' +
        '<button class="btn ghost" data-closemodal="1">Leave it as it is</button></div>');
      break;
    }
    case 'btn-dokeep': {
      const askFor = +($('f-keep-request') || {}).value;
      const regFor = +($('f-keep-register') || {}).value;
      closeModal();
      saveKeeping({ request_keep_days: askFor, register_keep_days: regFor },
        'Saved. The church keeps an answered request for ' + askFor +
        ' days and the register for ' + regFor + '.');
      break;
    }
    case 'btn-leavedoor': leaveDoorScreen(); break;
    case 'btn-addroom': addRoomModal(); break;
    case 'btn-saveroom': saveNewRoom(); break;
    case 'btn-quickadd': quickAdd(); break;
    case 'btn-export': exportRegister(); break;
  }
});

document.addEventListener('change', e => {
  if (e.target.id === 'f-scanroom'){ S.scanRoom = e.target.value; return; }
  const d = e.target.dataset || {};
  if (d.addphotos){ addPhotos(d.addphotos, e.target.files); e.target.value = ''; return; }
  if (e.target.id === 'f-overnight'){
    S.form.overnight = e.target.checked;
    if (e.target.checked) tryBook();
    return;
  }
  /* 'Other' is not a department. Picking it clears the box and leaves the
     caret there, which is the whole point of it. */
  if ((e.target.id === 'f-dept' || e.target.id === 'p-dept') &&
      e.target.value === OTHER_PURPOSE){
    e.target.value = '';
    e.target.focus();
    if (e.target.id === 'f-dept'){ const k = S.form.overnight; readForm(); S.form.overnight = k; }
    else readPlan();
    return;
  }
  /* Picking from the list fires this and never a blur, so the mark that
     says 'this time is theirs now' has to be set here as well. */
  if (TIME_BOXES.includes(e.target.id)) S.timesSet[e.target.id.split('-')[0]] = true;
  if (['f-room','f-dept','f-day','f-from','f-to','f-holder','f-weeks'].includes(e.target.id)){
    const keep = S.form.overnight;
    readForm(); S.form.overnight = keep; S.bookResult = null;
    if (e.target.id === 'f-room'){
      const was = lanesNow();
      $('f-avail').innerHTML = roomAnswerHTML(S.form);
      $('f-lane').innerHTML = bookLaneHTML(S.form);
      lanesMove(was);
    }
    if (['f-room','f-dept','f-holder'].includes(e.target.id)) return;   // keep the caret where it is
    render(); return;
  }
  if (['pr-from','pr-to','pr-room'].includes(e.target.id)){
    readPray(); S.prayResult = null;
    render(); return;
  }
  if (e.target.id === 'pr-show'){ S.prayShow = e.target.value; S.prayLimit = PAGE; render(); return; }
  if (['p-room','p-weekday','p-from','p-to','p-dept','p-weeks'].includes(e.target.id)){
    readPlan(); S.plan.preview = null;
    if (e.target.id === 'p-room' || e.target.id === 'p-dept') return;
    render(); return;
  }
  if (e.target.dataset.regsel){
    S.regSel[+e.target.dataset.regsel] = e.target.checked;
    if (!e.target.checked) delete S.regSel[+e.target.dataset.regsel];
    render(); return;
  }
  if (e.target.id === 'r-all'){
    const day = S.regDay || TODAY_ISO;
    const shown = filterBookings(bookingsOn(day).slice().sort((a,b) => a.from - b.from), S.reg)
                    .slice(0, S.reg.limit);
    if (e.target.checked) shown.forEach(b => { S.regSel[b.id] = true; });
    else shown.forEach(b => { delete S.regSel[b.id]; });
    render(); return;
  }
  if (e.target.id === 'r-mark'){ S.reg.mark = e.target.value; S.reg.limit = PAGE; render(); return; }
  if (e.target.id === 'r-room'){ S.reg.room = e.target.value; S.reg.limit = PAGE; render(); return; }
  /* The Utility log. */
  if (e.target.dataset && e.target.dataset.utilpic){
    const file = (e.target.files || [])[0];
    e.target.value = '';
    if (!file) return;
    shrinkPhoto(file)
      .then(picture => { S.utilPhoto = picture; keepingWhatIsTyped(render); })
      .catch(err => toast('That photograph ' + (err.message || 'could not be used') + '.', 'bad'));
    return;
  }
  if (e.target.id === 'u-kind'){
    S.utilKind = e.target.value;
    S.utilOpen = null;
    refreshUtilities().then(() => keepingWhatIsTyped(render));
    return;
  }
  if (e.target.id === 'u-billshow'){ S.utilBillShow = e.target.value; keepingWhatIsTyped(render); return; }
  /* The unit that goes with what the meter counts, offered once and never
     argued with: a gas meter in hundreds of cubic feet is a real thing. */
  if (e.target.id === 'u-m-kind'){
    const unit = $('u-m-unit');
    if (unit && !unit.value) unit.value = UTIL_UNITS[e.target.value] || '';
    return;
  }
  if (e.target.id === 'f-logkind' || e.target.id === 'f-logroom'){
    S.logKind = ($('f-logkind') && $('f-logkind').value) || 'all';
    S.logRoom = ($('f-logroom') && $('f-logroom').value) || '';
    /* The dots are under the same filter as the list, or they would offer
       days with nothing on them to see. */
    const also = S.pickOpen ? refreshLogDays(S.pickMonth || TODAY_ISO) : Promise.resolve();
    Promise.all([refreshLogs(), also]).then(render);
    return;
  }
});


/* ======================= the Utility log ==================================
   The Hub's second app. Everything it does goes through the API, which is
   the only thing standing between the log and somebody who is not the
   office — so there is no handler here that changes a number in memory and
   shows a toast. Ruth has been bitten by exactly that once already.        */

/* A box asking whether, before something goes. No reason is wanted — there
   is nothing to explain about a thing nobody has used — but a press that
   deletes should take two presses, not one. */
let sureThen = null;
function askWhy2(title, explain, done){
  sureThen = done;
  openModal('<h2>' + esc(title) + '</h2><p class="dim">' + esc(explain) + '</p>' +
    '<div class="row"><button class="btn danger" data-utilsure="1">Take it off</button>' +
    '<button class="btn ghost" data-closemodal="1">Keep it</button></div>');
}

/* A box asking why, before something is taken out of the log. What it does
   next is held here rather than written into the button, because a function
   will not fit in an attribute. */
let whyThen = null;
function askWhy(title, explain, done){
  whyThen = done;
  openModal('<h2>' + esc(title) + '</h2><p class="dim">' + esc(explain) + '</p>' +
    '<label class="field">Why<input id="u-why" maxlength="200" autocomplete="off"></label>' +
    '<div class="row"><button class="btn danger" data-utilwhy="1">Take it out</button>' +
    '<button class="btn ghost" data-closemodal="1">Leave it</button></div>');
  const box = $('u-why'); if (box && box.focus) box.focus();
}

/* Redraw without emptying a half-filled form.
 *
 * render() builds every screen from what the API last said, which is right
 * for a list and wrong for a box somebody is still typing in. Anything the
 * Utility log asks for is held, the screen is redrawn, and whatever came
 * back blank is filled in again. What the API now says always wins. */
function keepingWhatIsTyped(redraw){
  const held = {};
  document.querySelectorAll('#view [id^="u-"]').forEach(el => {
    if (el.type !== 'file') held[el.id] = el.value;
  });
  redraw();
  Object.keys(held).forEach(id => {
    const el = $(id);
    if (el && !el.value && held[id]) el.value = held[id];
  });
}

/* Do something to the log, then read the log back and redraw. The pair is
   the point: what ends up on the screen is what the API now holds, not what
   this browser hoped it would hold. */
async function thenUtil(work, said){
  try {
    const out = await work();
    await refreshUtilities();
    shutUtilForms();
    render();
    /* What it says back is usually good news. Where it is half good — the
       meter went in and the reading did not — the words say which and the
       colour agrees with them. */
    const words = typeof said === 'function' ? said(out) : said;
    if (words) toast(words.words || words, words.tone || 'good');
    return out || true;
  } catch (e) {
    await refreshUtilities().catch(() => {});
    render();
    return apiProblem(e);
  }
}

/* Going. One place that does it, because there are two ways to ask: the
 * button at the foot of the menu, and the person's own corner of the top
 * bar — which on the Hub's own screen is the only one there is, the menu
 * being hidden there. Ruth, 30 December, pointing at her initials and then
 * at the front door: "this should take you to this."
 */
function signOutNow(){
  stopCamera(); closeDrawer(); showLauncher(false);
  API.signOut();                       // ends the pass where it matters
  S.user = null; S.pendingEmail = null;
  S.inviteBooking = null; location.hash = '';
  BOOKINGS = []; LATER = []; REQUESTS = []; PEOPLE = []; SERIES = [];
  PRAYER = []; PRAYER_EVER = null;
  saveView();                          // only how you were looking at it
  resetSignin(); show('screen-signin');
}

/* The apps, from the waffle in the corner.
 *
 * Ruth, 30 December 2026: it should open where you are, "instead of taking
 * me back to the other page". So this is a panel, not a screen: whatever
 * you were doing is still behind it, and closing it leaves you there.
 */
function launcherOpen(){ return !$('applauncher').hidden; }
function showLauncher(open){
  const el = $('applauncher');
  const want = open === undefined ? !launcherOpen() : !!open;
  el.innerHTML = want ? launcherHTML() : '';
  el.hidden = !want;
  const button = document.querySelector('[data-allapps]');
  if (button) button.setAttribute('aria-expanded', String(want));
}

/* Pressing a tile on the Hub. Which page an app opens on is the app's own
   business — Kharis Seats opens somewhere different for the office than for
   somebody who books one room a month. */
/* ---------- signing in: the dove ----------
 *
 * Ruth, 30 December 2026: white first, then the Kharis dove, "bright,
 * luminous and shining"; the apps "orbiting the dove in a circular
 * formation... like planets", slowly and then faster; then "a soft, elegant
 * explosion" and "the dove and the applications transition naturally into
 * their correct positions within the dashboard".
 *
 * The last part is the whole point, and it is why this is in JavaScript
 * rather than only in the stylesheet. Nothing here fades out and lets the
 * Hub fade in behind it. Each app flying round the dove is MOVED to where
 * its own tile actually is, measured off the real screen at the moment it
 * sets off, and the dove is moved to the dove in the top bar. The Hub is
 * never a picture of a Hub: it is the real one, drawn before any of this
 * starts, with the arrival landing on it.
 *
 * Nothing here touches signing in, the routing or any screen. If every line
 * of it failed the person would simply be on the Hub, which is where they
 * were going.
 */
/* The whole thing, start to finish, is under three seconds. Ruth, 30
   December: "the apps are circling for like 2 minutes — only 5 seconds or 3
   seconds thats it nothing more." */
const ARRIVE = {
  handOff: 1400,   // when the first real app is taken off the ring
  each: 350,       // and the next
  show: 560,       // one app: in to the middle, held up, then placed
  away: 440,       // the dove going to its corner once they have gone
};
let arriveTimers = [];

/* Signing out and straight back in, without the page ever reloading, is an
   ordinary thing to do. Every flight above finishes holding its last frame,
   so without this the dove would start the second arrival already landed in
   the corner and the white would never come back. */
function arriveStop(){
  arriveTimers.forEach(clearTimeout);
  arriveTimers = [];
  arriveTravels.forEach(a => { try { a.cancel(); } catch (e) {} });
  arriveTravels = [];
  /* the apps themselves hold animations too, not just the five below */
  Array.prototype.slice.call(document.querySelectorAll('#arrive .arrive-app'))
    .forEach(el => { if (el.getAnimations) el.getAnimations().forEach(a => a.cancel()); });
  ['arrive', 'arrive-sheet', 'arrive-halo', 'arrive-dove', 'arrive-orbit'].forEach(id => {
    const el = $(id);
    if (el && el.getAnimations) el.getAnimations().forEach(a => a.cancel());
    if (el && el.style) el.style.animation = '';
  });
}
const arriveLater = (ms, fn) => { arriveTimers.push(setTimeout(fn, ms)); };

/* Where something is now, and where it has to end up: the middle of each.
   Nothing here is worth a thrown error — see arriveGuard below. */
const middleOf = el => {
  if (!el || !el.getBoundingClientRect) return { x: 0, y: 0, w: 0, h: 0 };
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height };
};

/* Nothing in the arrival may trap anybody on a white screen.
 *
 * Ruth, 30 December 2026, watching the apps go round and round and never
 * land: three of these elements carried a class and no id, so $('arrive-dove')
 * was null, measuring it threw, and the step that throws is the step that
 * schedules every step after it. The ring span on for ever.
 *
 * Two things stop that happening again. The ids are checked by test.js now.
 * And this: every piece of the arrival runs inside it, so if one of them
 * fails the rest still run and the person still ends up on the Hub, which
 * is where they were going. */
function arriveGuard(what, fn){
  try { fn(); }
  catch (e) {
    if (typeof console !== 'undefined' && console.error) console.error('arrival: ' + what, e);
    arriveDone();
  }
}

/* Move one thing from where it is to where it belongs. Returns false if the
   browser cannot animate like this, so the caller can simply stop. */
function flyTo(el, to, opts){
  if (!el || !el.animate) return false;
  const o = opts || {};
  const from = middleOf(el);
  if (!from.w || !to.w) return false;
  const step = (pt, scale) =>
    'translate(' + (pt.x - from.x).toFixed(1) + 'px,' + (pt.y - from.y).toFixed(1) + 'px) ' +
    'scale(' + scale.toFixed(3) + ')';
  const frames = [{ transform: 'translate(0,0) scale(1)', opacity: 1, offset: 0 }];
  if (o.via) {
    /* Held up in the middle for a moment, which is the whole of Ruth's
       "pick one app from the circle and show it": in, shown, placed. */
    frames.push({ transform: step(o.via, o.viaScale || 1), opacity: 1, offset: .32,
                  easing: 'cubic-bezier(.3,0,.2,1)' });
    frames.push({ transform: step(o.via, o.viaScale || 1), opacity: 1, offset: .5 });
  }
  frames.push({ transform: step(to, to.w / from.w), opacity: o.fade ? 0 : 1, offset: 1 });
  el.animate(frames, {
    duration: o.ms || ARRIVE.show,
    /* and out into place without overshooting: finding its place, not a bounce */
    easing: 'cubic-bezier(.22,.9,.26,1)',
    fill: 'forwards',
  });
  return true;
}

/* The white goes first, so every app lands on the real Hub rather than on a
   blank screen, and the glow softens because it is over the Hub now. */
function arriveUncover(){
  const sheet = $('arrive-sheet');
  if (sheet && sheet.animate) {
    sheet.animate([{ opacity:1 }, { opacity:0 }],
      { duration: 360, easing:'ease', fill:'forwards' });
  }
  const halo = $('arrive-halo');
  if (halo && halo.animate) {
    halo.animate([{ opacity:.95 }, { opacity:.72 }],
      { duration: 360, easing:'ease', fill:'forwards' });
  }
}

/* One app: taken off the ring, held up in the middle of the dove so it can
   be seen, then put where its own tile is on the Hub underneath. */
function arrivePeel(flyer, tile, heart){
  if (!flyer) return;
  const at = middleOf(flyer);
  /* Out of the ring before anything else. The ring is turning, and a
     position:fixed child of something with a transform on it is positioned
     against that thing rather than the window — it would go on spinning. */
  $('arrive').appendChild(flyer);
  /* Off the path, or it would go on being put back onto it. */
  if (flyer.getAnimations) flyer.getAnimations().forEach(a => a.cancel());
  flyer.style.offsetPath = 'none';
  flyer.style.position = 'fixed';
  flyer.style.margin = '0';
  flyer.style.left = (at.x - at.w / 2) + 'px';
  flyer.style.top = (at.y - at.h / 2) + 'px';
  flyer.style.transform = 'none';
  if (!tile) { flyer.style.opacity = '0'; return; }
  flyTo(flyer, middleOf(tile), { via: heart, viaScale: 1.5 });
}

/* The dove sees them all placed, then goes to its own place: the dove in
   the corner of the top bar. The light opens out as it goes. */
function arriveDoveAway(){
  /* Whatever is still going round goes with it: the apps that are coming
     are a promise, not a place to land. */
  Array.prototype.slice.call($('arrive-orbit').children).forEach(el => {
    if (el.animate) {
      el.animate([{ opacity:1 }, { opacity:0, transform:'scale(.7)' }],
        { duration: ARRIVE.away - 80, easing:'ease', fill:'forwards' });
    }
  });
  const halo = $('arrive-halo');
  if (halo && halo.animate) {
    halo.animate([
      { transform:'scale(1)', opacity:.72, offset:0 },
      { transform:'scale(.88)', opacity:.85, offset:.28 },
      { transform:'scale(2.2)', opacity:0, offset:1 },
    ], { duration: ARRIVE.away, easing:'cubic-bezier(.2,.7,.3,1)', fill:'forwards' });
  }
  const perch = document.querySelector('.topbar .brand img');
  if (perch) flyTo($('arrive-dove'), middleOf(perch), { fade: true, ms: ARRIVE.away });
}

/* Each app in turn, while the ring goes on turning behind them. */
function arrivePlace(){
  const orbit = $('arrive-orbit');
  const all = orbit ? Array.prototype.slice.call(orbit.children) : [];
  /* Only the apps that exist come off the ring. The ones that are coming go
     round with them and go with the dove — Ruth, 30 December: "put like
     multiple apps around the circle and then highlight the booking system
     and utility log." */
  const flyers = all.filter(f => f.dataset.real === '1');
  const tiles = Array.prototype.slice.call(document.querySelectorAll('#view .app .appicon'));
  const heart = middleOf($('arrive-dove'));

  arriveUncover();
  flyers.forEach((f, i) =>
    arriveLater(i * ARRIVE.each, () => arriveGuard('placing an app', () => arrivePeel(f, tiles[i], heart))));

  const last = Math.max(0, flyers.length - 1) * ARRIVE.each + ARRIVE.show;
  arriveLater(last, () => arriveGuard('the dove leaving', arriveDoveAway));
  arriveLater(last + 60, () => arriveGuard('the greeting', arriveSettle));
  /* The last word, whatever happened before it. */
  arriveLater(last + ARRIVE.away, arriveDone);
}

/* It has landed. The tiles take over from the things that flew to them, and
   the greeting comes up. */
function arriveSettle(){
  $('screen-app').classList.remove('arriving');
  const show = (el, wait) => {
    if (el && el.animate) {
      el.animate([{ opacity:0, transform:'translateY(8px)' }, { opacity:1, transform:'none' }],
        { duration: 420, delay: wait, easing:'ease', fill:'backwards' });
    }
  };
  show(document.querySelector('.hubhead'), 0);
  Array.prototype.slice.call(document.querySelectorAll('#view .app'))
    .forEach((t, i) => show(t, i * 70));
}

function arriveDone(){
  arriveTravels.forEach(a => { try { a.cancel(); } catch (e) {} });
  arriveTravels = [];
  $('arrive-orbit').classList.remove('onpath');
  $('screen-app').classList.remove('arriving');
  $('arrive').hidden = true;
  $('arrive-orbit').innerHTML = '';
  /* the apps were moved out of the ring to fly, so they are swept up here */
  Array.prototype.slice.call(document.querySelectorAll('#arrive .arrive-app'))
    .forEach(el => el.remove());
}

/* Can this browser send a thing round a shape rather than a circle?
   Where it cannot, the ring is used and nothing else changes. */
function canFollowAPath(){
  try {
    return !!(window.CSS && CSS.supports && CSS.supports('offset-path', 'path("M 0 0 L 1 1")'));
  } catch (e) { return false; }
}

/* One lap of the dove at ordinary speed. The apps start near this and wind
   up to about five times it, so by the time they are taken off they are
   going round the dove in under a second. See arriveWindUp. */
const LAP_MS = 4400;
let arriveTravels = [];

/* Put each app on the dove's outline, spaced evenly along it. A negative
   delay is what spaces them: it starts each one partway through the same
   lap, so they are apart without any of them having to jump to get there. */
function arriveTravel(apps){
  arriveTravels = [];
  apps.forEach((el, i) => {
    if (!el.animate) return;
    const run = el.animate(
      [{ offsetDistance: '0%' }, { offsetDistance: '100%' }],
      { duration: LAP_MS, iterations: Infinity, easing: 'linear',
        delay: -(i * LAP_MS / apps.length) });
    run.playbackRate = 1;
    arriveTravels.push(run);
  });
}

/* Slowly, and then quickly, without ever stopping. The speed is wound up
   over the first second rather than the path being redrawn, so there is no
   seam where one animation hands over to another. */
function arriveWindUp(){
  if (!arriveTravels.length || typeof requestAnimationFrame !== 'function') return;
  const began = Date.now(), over = 900, from = 1, to = 4.9;
  const step = () => {
    const through = Math.min(1, (Date.now() - began) / over);
    /* eased, so it gathers speed rather than ramping flatly */
    const rate = from + (to - from) * through * through;
    arriveTravels.forEach(a => { try { a.playbackRate = rate; } catch (e) {} });
    if (through < 1 && arriveTravels.length) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function showArrival(){
  /* Somebody who has asked their device for less movement is shown none of
     it. They are simply in. */
  if (stillPictures()) return;
  /* Everything the platform has goes round the dove, built and coming
     alike; only the built ones are marked, and only they come off it. */
  const apps = appsInOrbit();
  if (!apps.length) return;
  arriveStop();
  $('arrive-orbit').innerHTML = apps.map((a, i) =>
    '<span class="arrive-app' + (a.soon ? ' coming' : '') + '"' +
    (a.soon ? '' : ' data-real="1"') +
    ' style="--turn:' + Math.round(i * 360 / apps.length) + 'deg">' +
    appArt(a.tone) + '</span>').join('');
  /* The Hub holds itself back until the flight lands on it, so no tile is on
     the screen twice. */
  $('screen-app').classList.add('arriving');
  $('arrive').hidden = false;

  /* Round the dove's own shape where the browser can do it, round a circle
     where it cannot. Everything after this point is the same either way. */
  if (canFollowAPath()){
    $('arrive-orbit').classList.add('onpath');
    arriveTravel(Array.prototype.slice.call($('arrive-orbit').children));
    arriveWindUp();
  } else {
    $('arrive-orbit').classList.remove('onpath');
  }
  arriveLater(ARRIVE.handOff, () => arriveGuard('taking the apps off the ring', arrivePlace));
  /* and whatever happens, it is gone by then */
  arriveLater(ARRIVE.handOff + (apps.length + 1) * ARRIVE.each + ARRIVE.show + ARRIVE.away + 400,
    arriveDone);
}

/* How long the app's own icon stands on the screen while it opens. Long
   enough to see which app is coming, short enough that nobody waits for it:
   the app itself is drawn and its data asked for underneath, so when this
   lifts the screen behind it is ready. */
const SPLASH_MS = 1100;
let splashTimer = 0;
function showSplash(app){
  $('splash-art').innerHTML = appArt(app.tone);
  $('splash-name').textContent = app.name;
  $('splash').hidden = false;
  clearTimeout(splashTimer);
  splashTimer = setTimeout(() => { $('splash').hidden = true; }, SPLASH_MS);
}

function openApp(key){
  const app = appBy(key);
  if (!app || !mayOpenApp(app)){
    toast(app && app.soon ? app.name + ' is not built yet.' : 'That is not yours to open.', 'bad');
    return;
  }
  showSplash(app);
  go(app.opens());
}

/* Adding a utility of the church's own.
 *
 * Ruth, 30 December 2026: "let them create their own utility section by a +
 * symbol." It is asked for in a box rather than on the form, because the
 * form is usually half filled in by the time somebody finds the list does
 * not have their thing on it — and whatever they have typed has to still be
 * there afterwards. */
function askNewKind(forWhich){
  S.utilKindFor = forWhich || '';
  openModal(kindsBoxHTML());
  const box = $('u-kindname'); if (box && box.focus) box.focus();
}

/* Taking one off the list. It only reaches here for kinds nothing is using
   — the ones in use have no button — but the API checks again, because a
   screen is not what keeps anything safe. */
async function dropKind(slug){
  try {
    await API.removeKind(slug);
    await refreshUtilities();
    keepingWhatIsTyped(render);
    if (document.querySelector('.modal')) openModal(kindsBoxHTML());
    toast('Taken off the list.', 'good');
  } catch (e) { apiProblem(e); }
}

async function saveNewKind(forWhich){
  const name = ($('u-kindname') && $('u-kindname').value || '').trim();
  if (!name){ toast('What is it called?', 'bad'); $('u-kindname').focus(); return; }
  try {
    const out = await API.addKind(name);
    await refreshUtilities();
    /* Redrawn, and then the new one picked on the box the + was beside, with
       everything else on the form left exactly as it was typed. */
    keepingWhatIsTyped(render);
    const box = $(forWhich);
    if (box && out.kind) box.value = out.kind.slug;
    if (forWhich === 'u-kind'){ S.utilKind = (out.kind || {}).slug || ''; }
    /* The box stays open, with the new one now in the list under it, so
       somebody writing down three utilities does it in one go. */
    if (document.querySelector('.modal')) openModal(kindsBoxHTML());
    toast(out.already ? (out.kind.name + ' was already on the list.')
                      : (out.kind.name + ' added.'), 'good');
  } catch (e) { apiProblem(e); }
}

function shutUtilForms(){
  S.utilAdd = ''; S.utilEdit = null; S.utilPhoto = null;
}

/* A number a person typed. Commas and a stray £ are how people write them. */
const typedNumber = v => String(v == null ? '' : v).replace(/[,\s£]/g, '');

/* What the reading boxes hold, wherever they are being shown. */
function readingTyped(){
  const value = typedNumber($('u-r-value') && $('u-r-value').value);
  if (!value) return null;
  const body = {
    on: ($('u-r-on') && $('u-r-on').value) || TODAY_ISO,
    value,
    note: ($('u-r-note') && $('u-r-note').value || '').trim(),
  };
  if (S.utilPhoto) body.photo = S.utilPhoto;
  return body;
}

function saveMeter(which){
  const name = ($('u-m-name') && $('u-m-name').value || '').trim();
  if (!name){ toast('What is the meter called?', 'bad'); $('u-m-name').focus(); return; }
  const body = {
    name,
    utility: $('u-m-kind').value,
    unit: ($('u-m-unit') && $('u-m-unit').value || '').trim(),
    serial: ($('u-m-serial') && $('u-m-serial').value || '').trim(),
    where: ($('u-m-where') && $('u-m-where').value || '').trim(),
    supplier: ($('u-m-supplier') && $('u-m-supplier').value) || null,
  };
  if ($('u-m-status')) body.status = $('u-m-status').value;
  if (which !== 'new') return thenUtil(() => API.editMeter(+which, body), 'Saved.');

  /* A new meter, and its first reading if somebody typed one.
   *
   * Two things in turn, not one, and the order matters: the meter has to
   * exist before anything can be a reading of it. If the reading is refused
   * the meter still stands — it is already in — so the words say exactly
   * that rather than leaving somebody to guess which half happened. */
  const reading = readingTyped();
  return thenUtil(async () => {
    const out = await API.addMeter(body);
    if (reading && out.meter) {
      try {
        await API.addReading(Object.assign({ meter: out.meter.id }, reading));
        out.read = true;
      } catch (e) { out.readProblem = e.message; }
    }
    return out;
  }, out => out.readProblem
    ? { words: name + ' added. The reading was not: ' + out.readProblem, tone: 'bad' }
    : out.read ? name + ' added, with its first reading.' : name + ' added.');
}

function saveSupplier(which){
  const name = ($('u-s-name') && $('u-s-name').value || '').trim();
  if (!name){ toast('Who are they?', 'bad'); $('u-s-name').focus(); return; }
  const body = {
    name,
    utility: $('u-s-kind').value,
    account: ($('u-s-account') && $('u-s-account').value || '').trim(),
    phone: ($('u-s-phone') && $('u-s-phone').value || '').trim(),
    email: ($('u-s-email') && $('u-s-email').value || '').trim(),
    note: ($('u-s-note') && $('u-s-note').value || '').trim(),
  };
  if ($('u-s-status')) body.status = $('u-s-status').value;
  if (which === 'new') return thenUtil(() => API.addSupplier(body), name + ' added.');
  return thenUtil(() => API.editSupplier(+which, body), 'Saved.');
}

function saveReading(meterId){
  const m = meterById(+meterId);
  if (!m) return;
  const reading = readingTyped();
  if (!reading){ toast('What does the meter say?', 'bad'); $('u-r-value').focus(); return; }
  const body = Object.assign({ meter: +meterId }, reading);
  return thenUtil(() => API.addReading(body), out => {
    /* A reading that looks wrong is said out loud rather than quietly
       accepted. It is still written down: the office decides, not the log. */
    if (out && out.odd) return m.name + ' written down. ' + out.odd;
    return m.name + ' written down.';
  });
}

function saveBill(){
  const supplier = ($('u-b-supplier') && $('u-b-supplier').value) || '';
  if (!supplier){ toast('Who sent the bill?', 'bad'); $('u-b-supplier').focus(); return; }
  const amount = typedNumber($('u-b-amount') && $('u-b-amount').value);
  if (!amount){ toast('How much is the bill?', 'bad'); $('u-b-amount').focus(); return; }
  const from = ($('u-b-from') && $('u-b-from').value) || '';
  const to = ($('u-b-to') && $('u-b-to').value) || '';
  if (!from || !to){ toast('What period does the bill cover?', 'bad'); return; }
  const body = {
    utility: $('u-b-kind').value,
    supplier: +supplier,
    meter: ($('u-b-meter') && $('u-b-meter').value) || null,
    reference: ($('u-b-ref') && $('u-b-ref').value || '').trim(),
    from, to, amount,
    used: ($('u-b-used') && typedNumber($('u-b-used').value)) || '',
    due: ($('u-b-due') && $('u-b-due').value) || '',
    note: ($('u-b-note') && $('u-b-note').value || '').trim(),
  };
  if (S.utilPhoto) body.photo = S.utilPhoto;
  return thenUtil(() => API.addBill(body), 'Bill added.');
}

/* Taking something out of the log. It keeps the row and asks why, because
   'what did we think the meter said in March' has to stay answerable. */
function takeOutOfLog(what, id){
  const reading = what === 'reading';
  askWhy(reading ? 'Take this reading out' : 'Take this bill out',
    reading
      ? 'It stays in the log, marked as taken out, and stops counting towards ' +
        'what was used. Say why, so the next person reading this knows.'
      : 'It stays in the log, marked as taken out, and stops counting towards ' +
        'what the building cost. Say why.',
    why => thenUtil(() => reading ? API.editReading(id, { remove: true, why })
                                  : API.editBill(id, { remove: true, why }),
                    'Taken out.'));
}

function saveConfig(){
  const grace = +($('f-grace') && $('f-grace').value);
  const early = +($('f-early') && $('f-early').value);
  const email = $('f-officeemail').value.trim(), phone = $('f-officephone').value.trim();
  API.saveSettings({ grace_minutes: grace, open_early_minutes: early,
                     office_email: email, office_phone: phone }).then(() => {
    S.graceMin = grace;
    S.openEarlyMin = early;
    S.officeEmail = email; S.officePhone = phone;
    armDeadlines();
    render();
    toast('Saved for the whole building.', 'good');
  }).catch(apiProblem);
}

function typeCode(){
  const raw = ($('f-scancode') && $('f-scancode').value || S.scanCode || '').trim();
  S.scanCode = raw;
  const pasted = parseScanPayload(raw);
  if (pasted){ scanConfirm(pasted.room, pasted.code, false); return; }
  const roomId = ($('f-scanroom') && $('f-scanroom').value) || S.scanRoom || '';
  S.scanRoom = roomId;
  const code = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!roomId){ toast('Choose the room.', 'bad'); return; }
  if (code.length !== 6){ toast('The code is six letters and numbers, under the square.', 'bad'); return; }
  scanConfirm(roomId, code, false);
}

document.addEventListener('input', e => {
  if (e.target.id === 'f-scancode'){ S.scanCode = e.target.value; return; }
  if (e.target.id === 'f-dept' && S.bookMiss){
    S.bookMiss = false; e.target.removeAttribute('aria-invalid');
    if ($('f-dept-miss')) $('f-dept-miss').remove();
  }
  if (e.target.id === 'r-q'){ S.reg.q = e.target.value; S.reg.limit = PAGE; render(); return; }
  if (e.target.id === 'pr-q'){ S.prayQ = e.target.value; S.prayLimit = PAGE; render(); return; }
  if (e.target.id === 'in-code'){
    // Any change to the code, including rubbing a digit out, ends the last
    // attempt — so the complaint about it goes too.
    codeChanged();
    /* Typed, pasted with a space in the middle, or filled in by the phone. The
       sixth digit is the answer, so there is no button to go and find. */
    const code = e.target.value.replace(/\D/g, '').slice(0, 6);
    if (code !== e.target.value) e.target.value = code;
    if (code.length === 6) $('btn-verify').click();
  }
  if (e.target.getAttribute && e.target.getAttribute('aria-invalid') === 'true' && e.target.value.trim() &&
      e.target.id !== 'f-dept'){
    const miss = $(e.target.getAttribute('aria-describedby'));
    e.target.removeAttribute('aria-invalid'); e.target.removeAttribute('aria-describedby');
    if (miss) miss.remove();
  }
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape'){ closeModal(); closeDrawer(); showLauncher(false); }
  /* Tab goes round the open box and does not wander off behind it. */
  const box = e.key === 'Tab' && document.querySelector('.modal');
  if (box){
    const stops = Array.prototype.filter.call(
      box.querySelectorAll('a[href],button,input,select,textarea'), x => !x.disabled && x.offsetParent);
    const first = stops[0], last = stops[stops.length - 1], at = document.activeElement;
    if (!first) e.preventDefault();
    else if (e.shiftKey ? (at === first || at === box) : at === last){
      e.preventDefault(); (e.shiftKey ? last : first).focus();
    }
  }
  if (e.key === 'Enter' && !e.target.closest('textarea')){
    if (e.target.id === 'in-email') $('btn-send').click();
    if (e.target.id === 'in-pass') $('btn-pass').click();
    if (e.target.id === 'in-code') $('btn-verify').click();
    if (['f-dept','f-day'].includes(e.target.id)){ e.preventDefault(); $('btn-check').click(); }
    if (e.target.id === 'p-dept'){ e.preventDefault(); $('btn-checkplan').click(); }
    if (e.target.id === 'f-scancode'){ e.preventDefault(); typeCode(); }
  }
});
document.addEventListener('submit', e => e.preventDefault());

/* ---------- the clock, and what everybody else is doing ----------
   The screen used to keep the time it was opened at, so a board left in the
   foyer was wrong by lunch. The clock runs on by itself, and once a minute
   the portal asks what has changed.

   It never draws over somebody. A box with something typed in it, an open
   question or a tab nobody is looking at is left alone. */
const LIVE_PAGES = ['rooms','myday','mine','calendar','register','requests','prayer'];
function inTheMiddleOfSomething(){
  if (S.loading || $('modal-root').innerHTML || S.quickDay || S.pickOpen) return true;
  if (S.calDay || S.regDay || S.prayDay) return true;      // looking at another day
  return Array.prototype.some.call(document.querySelectorAll('#view input, #view textarea, #view select'),
    x => x === document.activeElement || (x.defaultValue !== undefined && x.type !== 'checkbox' && x.value !== x.defaultValue));
}
const MINUTE_MS = 60 * 1000;
let askedAt = Date.now(), minuteSeen = null;
function minuteTurned(){
  if (!S.user || !S.nowAt) return;
  const now = S.nowBase + Math.floor((Date.now() - S.nowAt) / MINUTE_MS);
  const foyer = !$('screen-foyer').hidden;
  const board = foyer || (!$('screen-app').hidden && LIVE_PAGES.includes(S.page));
  if (now === minuteSeen || now === S.now) return;
  minuteSeen = now;                        // once a minute, whatever comes back
  if (now < DAY_END) S.now = now;
  $('daychip').textContent = S.dayLabel + ' · ' + hhmm(S.now);
  if (document.hidden || !board || (!foyer && inTheMiddleOfSomething())) return;
  askedAt = Date.now();
  refreshBuilding().then(ok => {
    if (!S.user){ resetSignin(); show('screen-signin'); return; }
    sayStale();
    if (!ok){ if (foyer) drawFoyer(); return; }   // it will be asked again in a minute
    armDeadlines();
    if (foyer) drawFoyer();
    else if (!inTheMiddleOfSomething()) render();
  });
}
/* Back on the tab after a while: say what is true now, not in a minute. */
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && Date.now() - askedAt > MINUTE_MS){ minuteSeen = null; S.now = -1; minuteTurned(); }
});

/* ---------- tickers ---------- */
setInterval(() => {
  minuteTurned();
  /* The countdown on screen. The grace period itself is run by the Hub API,
     once a minute, whether or not anybody has the portal open — see
     api/src/sweep.js. A browser deciding when a room frees would mean the
     answer depended on who had a laptop open, and a Sunday morning with
     nobody watching would leave the room held all day.

     So this only counts, warns the person in front of it, and asks the API
     for the building again when a countdown reaches nothing. What comes back
     is what really happened. */
  let expired = false;
  BOOKINGS.filter(b => b.deadlineMs).forEach(b => {
    const left = graceLeft(b);
    if (!b.warned && left <= warnMinutes() * 60 && left > 0){
      b.warned = true;
      const room = roomById(b.room) ? roomName(b.room) : 'The room';
      if (S.user && (b.mine || isAdmin()))
        toast(room + ' frees itself in ' + warnMinutes() + ' minutes unless somebody scans.', 'bad');
    }
    if (left === 0 && b.status === 'booked'){
      delete b.deadlineMs;
      expired = true;
    }
  });
  /* A countdown reaching nothing means the API has very likely just let the
     room go. Ask, rather than deciding here. */
  if (expired){
    refreshBuilding().then(() => { armDeadlines(); render(); });
    return;
  }
  document.querySelectorAll('[data-countdown]').forEach(el => {
    const b = BOOKINGS.find(x => x.id === +el.dataset.countdown);
    el.textContent = graceLeftText(b);
  });

  /* The door codes on screen. They are the API's, so when the minute turns
     the portal asks for the new ones rather than working them out. Only the
     office is told them at all. */
  if (isAdmin() && (S.page === 'codes' || S.page === 'foyer') && codeSecondsLeft() <= 0 && !DOOR.asking){
    DOOR.asking = true;
    API.doorCodes()
      .then(out => { DOOR = { codes: out.codes, secondsLeft: out.secondsLeft, at: Date.now() }; render(); })
      .catch(() => { DOOR.asking = false; });
  }

  /* the pictures turn over, one square at a time rather than all at once, and
     they hold still for anybody who has asked for less movement */
  if (!stillPictures()){
    photoBeat++;
    document.querySelectorAll('.thumb.shot').forEach((el, i) => {
      const imgs = el.querySelectorAll('img');
      if (imgs.length < 2) return;
      if ((photoBeat + i * 2) % 5) return;              // every five seconds, staggered
      const at = Array.prototype.findIndex.call(imgs, x => x.classList.contains('on'));
      imgs[at < 0 ? 0 : at].classList.remove('on');
      imgs[(at + 1) % imgs.length].classList.add('on');
    });
  }

  // the rotating door code
  const left = codeSecondsLeft();
  document.querySelectorAll('[data-rotsec]').forEach(el => el.textContent = left + 's');
  document.querySelectorAll('[data-rotbar]').forEach(el => el.style.width = (left / CODE_SECONDS * 100) + '%');
  if (left === CODE_SECONDS){
    document.querySelectorAll('[data-codefor]').forEach(el => el.textContent = codeFor(el.dataset.codefor));
    paintQRs();
  }
}, 1000);

/* ---------- starting up ----------
   The portal holds no building of its own. It asks the API who is signed in,
   asks for the building, and draws it. A refresh does not sign anybody out,
   because the pass outlives the page — but a pass that has been cancelled
   puts somebody back on the sign-in screen straight away, which is the point
   of asking every time rather than trusting what the browser remembers.   */
loadView();

/* Two links reach the portal from outside: an invite, and the shared
   calendar. Anything else lands on the sign-in page — there is no front page
   to read first.                                                           */
function route(){
  if (openScanFromHash()) return;
  if (openSharedFromHash()) return;
  if (S.user){ show('screen-app'); render(); } else { show('screen-signin'); }
}

/* Coming back from iKharis.
 *
 * The pass arrives in the part of the address after the #, which browsers do
 * not send to any server. It is read once and wiped immediately, so it is not
 * left sitting in the address bar for whoever walks past the office screen.
 */
function takePassFromHash(){
  const hash = location.hash || '';
  if (!/^#kharis-/.test(hash)) return null;

  const q = new URLSearchParams(hash.slice(1));
  history.replaceState(null, '', location.pathname + location.search);

  if (q.get('kharis-pass')){
    API.pass(q.get('kharis-pass'));
    return { signedIn: true, to: q.get('to') || null };
  }
  if (q.get('kharis-barred'))  return { barred: q.get('kharis-barred') };
  if (q.get('kharis-verify'))  return { verify: q.get('kharis-verify'),
                                        why: q.get('why'), code: q.get('code') };
  if (q.get('kharis-failed'))  return { failed: q.get('kharis-failed') };
  return null;
}

/* Offer the iKharis button only when the Hub has somewhere to send people. */
/* Which ways in to show.
 *
 * Normally one: Kharis. The church has one identity system and the Hub uses
 * it, so there is nothing to choose between.
 *
 * If the Hub cannot reach iKharis, or it has not been set up, the email and
 * code box appears instead. One button that goes nowhere is a locked door,
 * and the church should not be shut out of its own room booking because
 * another system is having a bad morning.
 */
/* Which ways in to show, and whether the Kharis one goes anywhere today.
 *
 * The church has iKharis, so the Kharis button stays where people expect it.
 * Taking it off the screen when iKharis was having a bad morning made it look
 * as though the connection had been pulled out — Ruth, 14 December: "why did
 * you remove link to ikharis it needs to be connected." It was never removed,
 * and now it is never hidden either.
 *
 * What changes on a bad morning is what pressing it does. A door that will
 * not open says so, on the spot, with the email box already open underneath —
 * rather than sending somebody to a page that does not exist and leaving them
 * there with no way back.
 */
async function offerKharis(){
  let open = false, configured = true, why = '';
  try {
    const ways = await API.waysIn();
    open = ways.ikharis === true;
    configured = ways.configured !== false;
    why = ways.why || '';
  } catch (e) {
    open = false;
    why = 'The Hub could not reach iKharis just now.';
  }
  S.kharisOpen = open;
  S.kharisWhy = why;

  // Shown whenever the church has iKharis at all, working or not.
  $('btn-kharis').hidden = !configured;
  $('btn-usecode').hidden = !configured || !open;
  // The email box is already open when Kharis cannot take them.
  $('by-code').hidden = configured && open;
  doorFurniture();

  if (configured && !open){
    signinMsg('<div class="note">' + esc(why || 'iKharis sign-in is not answering just now.') +
              ' Use your email address below and we will send you a code.</div>');
  }
  if (!configured || !open) $('in-email').focus();
}

/* They asked for the other way in. One thing on screen at a time: the Kharis
   button goes while the email box is open, so the screen asks one question
   rather than offering two. Back puts it as it was. */
function showCodeWayIn(){
  $('by-code').hidden = false;
  $('btn-usecode').hidden = true;
  $('btn-kharis').hidden = true;
  doorFurniture();
  $('in-email').focus();
}

/* The two things on the front door that belong to the choice of how to get
   in, rather than to getting in.
 *
 * The word "or" stands between the two ways. Ruth, 29 December 2026: "when
 * i press 'continue with email' this or comes at the top, not meant to be
 * there". It was staying behind when the buttons either side of it went,
 * so it stood between nothing, at the top of the screen. It is only ever
 * shown when there are two things for it to be between.
 *
 * The padlock line is the same kind of thing. Ruth, on the email step:
 * "this shouldnt be there niw". It is a word about the door, and once
 * somebody is through it and typing their address it is only in the way.
 * It shows while the email box is shut, and goes the moment it opens. */
function doorFurniture(){
  $('or-line').hidden = $('btn-kharis').hidden || $('btn-usecode').hidden;
  $('safe-line').hidden = !$('by-code').hidden;
}

async function start(){
  const back = takePassFromHash();

  /* First time in with Kharis: a code to the address iKharis gave, once. */
  if (back && back.verify){
    route();
    await offerKharis();
    S.pendingEmail = back.verify;
    $('in-email').value = back.verify;
    askForCode(false);
    $('code-sub').textContent = 'First time here. We have emailed a 6-digit code to ' + back.verify;
    if (back.code) showCodeForTesting(back.code);
    else if (back.why) signinMsg('<div class="note">' + esc(back.why) + '</div>');
    return;
  }

  if (back && back.barred){
    route();
    signinMsg('<div class="note bad">' + esc(back.barred) + '</div>');
    offerKharis();
    return;
  }
  if (back && back.failed){
    route();
    signinMsg('<div class="note bad">' + esc(back.failed) + '</div>');
    offerKharis();
    return;
  }

  if (!API.signedIn()){ route(); offerKharis(); return; }

  bootSaid('Checking who you are\u2026');
  try {
    const me = await API.whoAmI();
    S.user = me.person;
  } catch (e) {
    // The pass has run out, been cancelled, or the API is unreachable. Either
    // way there is nothing to draw, so they sign in again.
    S.user = null;
    if (!e.signedOut && e.offline) {
      signinMsg('<div class="note bad">' + esc(e.message) + '</div>');
    }
    route();
    offerKharis();
    return;
  }

  bootSaid('Getting the building\u2026');
  const got = await refreshBuilding();
  if (!got){
    /* Being unable to reach the building is not the same as not being signed
       in, and signing somebody out because the API had a bad moment makes
       them do the whole thing again for nothing. The pass is kept; what
       went wrong is said on the screen. refreshBuilding has already signed
       them out if it was the pass that was refused. */
    if (!S.user){
      route(); offerKharis();
      signinMsg('<div class="note bad">' + esc(S.problem ||
        'The portal cannot reach the church\u2019s system.') + '</div>');
      return;
    }
    S.page = S.page || homePage();
    show('screen-app');
    render();
    toast(S.problem || 'The portal cannot reach the church\u2019s system just now.', 'bad');
    return;
  }

  if (back && back.to) S.page = back.to;
  armDeadlines();
  if (!S.page) S.page = homePage();
  route();
}

window.addEventListener('hashchange', route);
window.addEventListener('popstate', wentBack);

/* Skip to content moves focus, and leaves the address alone: the part after
   the # is how a scan, a shared calendar and iKharis sign-in arrive. */
document.addEventListener('click', e => {
  const skip = e.target.closest && e.target.closest('a.skiplink');
  if (!skip) return;
  e.preventDefault();
  $('view').focus();
});

/* Coming back with the browser's Back button.
 *
 * A browser keeps the whole page as it was — including 'Taking you to
 * Kharis…', which is then sitting there telling somebody something is
 * happening when nothing is. Clear it and put the sign-in screen back as it
 * was found. */
window.addEventListener('pageshow', e => {
  if (!e.persisted) return;
  if (S.user) return;
  signinMsg('');
  resetSignin();
});

start();
