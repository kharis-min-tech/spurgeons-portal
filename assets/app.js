/* Spurgeons Hub — router, actions, QR and the camera scanner. */

S.page = 'calendar'; S.openRoom = null; S.bookResult = null; S.pendingEmail = null;
S.openMail = null; S.openInvite = null; S.inviteBooking = null; S.roomsFilter = 'all'; S.askResult = null;
S.pendingScan = null; S.openCode = null; S.showShare = false; S.pickOpen = false;
S.photoRoom = null; S.photoAt = 0;

const $ = id => document.getElementById(id);
const screens = ['screen-signin','screen-app','screen-foyer','screen-door','screen-cal'];
function show(which){
  screens.forEach(s => { $(s).hidden = (s !== which); });
  window.scrollTo({ top:0, behavior:'instant' });
}

/* ---------- the check-in tick ----------
   Two short notes, built in the browser rather than loaded, so it still works
   in a church hall with no signal.

   A browser will not let a page make a sound until somebody has touched it,
   and it does not tell you it has refused — which is why nothing was heard on
   a check-in. Two things fix it: the audio is opened on the first touch of the
   page, whatever that touch was, and a scan waits for the sound card to be
   running before it schedules the notes rather than firing them into a
   suspended context, where they are simply dropped.                         */
let audioCtx = null;
function soundOn(){
  try { return localStorage.getItem('spurgeons-sound') !== 'off'; } catch (e){ return true; }
}
function setSound(on, announce){
  try { localStorage.setItem('spurgeons-sound', on ? 'on' : 'off'); } catch (e){}
  const b = $('btn-sound');
  if (b){
    b.setAttribute('aria-pressed', String(on));
    b.title = on ? 'Check-in sound is on' : 'Check-in sound is off';
    b.classList.toggle('muted-ctl', !on);
  }
  if (announce){ toast(on ? 'Check-in sound on.' : 'Check-in sound off.', 'good'); if (on) tick(); }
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
let toastTimer;
function toast(msg, kind){
  document.querySelectorAll('.toast').forEach(t => t.remove());
  const el = document.createElement('div');
  el.className = 'toast ' + (kind || '');
  el.setAttribute('role','status');
  el.textContent = msg;
  document.body.appendChild(el);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.remove(), 4600);
}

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
function render(){
  if (!S.user) return;
  pruneRequests();                 // answered more than a fortnight ago: gone
  const nav = navFor();
  if (!nav.some(([k]) => k === S.page)) S.page = homePage();

  $('daychip').textContent = S.dayLabel + ' · ' + hhmm(S.now);
  $('whoname').textContent = S.user.name + ' · ' + ROLE_LABEL[S.user.role];
  $('whoinit').textContent = S.user.name.split(' ').map(w => w[0]).join('').slice(0,2).toUpperCase();

  // the badge counts what still needs an answer, not everything ever asked
  const pending = openRequests().length + LATER.filter(b => b.status === 'pending').length;
  $('nav').innerHTML = navHTML(nav, pending);

  const a = document.activeElement;
  const keep = a && a.id && $('view').contains(a)
    ? { id:a.id, start:a.selectionStart, end:a.selectionEnd } : null;

  if (S.openRoom && !isAdmin()) S.openRoom = null;   // belt and braces
  const fn = (isAdmin() && S.page === 'rooms') ? viewAdminRooms : VIEWS[S.page];

  /* A screen that will not build must not leave the last one on the glass.
   *
   * The menu is painted a few lines above this, so when a view threw, the Hub
   * showed the new page highlighted in the menu and the old page underneath
   * it — a press that did nothing, silently, with nothing in the console the
   * person could see. Ruth, 12 December: "at times i click on sections like
   * scheduled booking but it dosent take me there i either need to refresh my
   * page or click multiple times."
   *
   * Whatever is wrong with one screen, the rest of the Hub still works, and
   * the person is told rather than left pressing. */
  let html;
  try {
    // a room tapped anywhere opens its day, not just on the Rooms page
    html = S.openRoom ? dayViewHTML(S.openRoom) : (fn ? fn() : viewRooms());
  } catch (e) {
    if (typeof console !== 'undefined' && console.error) console.error('screen', S.page, e);
    html = '<div class="stack"><div class="card stack">' +
      '<h2>That screen would not open</h2>' +
      '<p class="muted">Something on it is not what the Hub expected. Nothing is lost and ' +
      'nothing is booked or cancelled by this — every other screen still works.</p>' +
      '<p class="dim">' + esc(S.page + ': ' + String((e && e.message) || e)) + '</p>' +
      '<button class="btn ghost" data-nav="' + (isAdmin() ? 'calendar' : 'myday') +
      '" style="align-self:flex-start">Go back</button>' +
      '</div></div>';
  }
  $('view').innerHTML = html;
  paintQRs();

  saveState();                     // so a refresh does not throw the day away

  if (keep){                       // a filter box should not lose focus mid-word
    const el = $(keep.id);
    if (el){
      el.focus({ preventScroll:true });
      try { if (keep.start != null) el.setSelectionRange(keep.start, keep.end); } catch (e){}
    }
  }
}

/* The menu, in its groups.
 *
 * Prayer is the first group rather than a decorated one. It had a panel with
 * a light travelling round it for a day; Ruth, 11 December: 'remove the
 * moving effect, i dont like it'. Being first in the list is the emphasis.
 */
function navHTML(nav, pending){
  const groups = [];
  nav.forEach(([k, label, group]) => {
    if (group || !groups.length) groups.push({ name: group || '', items: [] });
    groups[groups.length - 1].items.push([k, label]);
  });

  return groups.map(g => {
    const buttons = g.items.map(([k, label]) =>
      '<button data-nav="' + k + '"' + (k === S.page ? ' aria-current="page"' : '') + '>' +
      icon(k) + '<span>' + label + '</span>' +
      (k === 'requests' && pending ? '<span class="badge">' + pending + '</span>' : '') +
      '</button>').join('');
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

function go(p){
  closeDrawer();
  if (p === 'foyer'){ showFoyer(); return; }
  stopCamera();
  S.page = p; S.openRoom = null; S.openCode = null;
  // The email record lives in the database, so it is fetched when it is
  // looked at rather than carried about.
  if (p === 'mail') refreshEmails().then(render);
  if (p === 'logs') refreshLogs().then(render);
  if (p === 'book'){
    openOnAnHourThatIsLeft();
    /* And again once the building has answered.
     *
     * S.now starts at 0 and is only the real time of day after the API has
     * said so. On a fresh load the move above asked whether 19:00 had gone
     * when it believed the time was midnight, decided it had not, and left
     * the form sitting on a dead hour until the clock arrived and the
     * warning with it. Ruth, 16 December, at 21:56: "bug." */
    refreshBuilding(scheduleWindow()).then(() => {
      if (S.page !== 'book') return;
      openOnAnHourThatIsLeft();
      render();
    });
  }
  if (p !== 'register'){ S.regDay = null; S.regOpen = null; S.regSel = {}; }
  if (p !== 'people'){ S.openPerson = null; S.peopleFind = ''; S.addingPerson = false; }
  if (p === 'pray') openPrayOnAnHourThatIsLeft();
  if (p === 'ask')  openAskOnAnHourThatIsLeft();
  if (p !== 'calendar') S.calDay = null;
  // Both prayer screens look at the same week, so moving between them keeps
  // it. Leaving prayer altogether puts it back to this week.
  if (p !== 'pray' && p !== 'prayer'){
    S.prayDay = null; S.prayOpen = null; S.prayResult = null; S.prayPick = false;
    S.praySpaces = '';
  }
  if (p !== 'register' && p !== 'calendar') S.pickOpen = false;
  render();
  $('view').focus({ preventScroll:true });
  window.scrollTo({ top:0, behavior:'instant' });
}

/* ---------- the shared calendar ----------
   The one link in the portal that works without an account. It is read only:
   the page it opens has no nav, nothing that books a room and no way to check
   one in.                                                                   */
/* A phone camera opens the door square as a link. This is where it lands:
   the room and the code are in the link, and everything else — is it their
   booking, is the window open, has the code expired — is checked here, the
   same way it is checked when the portal's own camera reads it.            */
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

/* A shared link, calendar or invite.
 *
 * The token is the whole of the permission and the API holds it: what the
 * link opens, what it shows and whether it still works are all decided there.
 * The portal used to work these tokens out for itself, which meant the link
 * was a formula anybody could run. Now it asks. */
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
      /* The API answers an invite link with the booking, shaped the way the
         screens read one: the room, the time, what it is for and who is
         inviting you. Never who else accepted, never a scan. */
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
    .then(() => toast('Calendar link copied. Anybody can open it — no account needed.', 'good'))
    .catch(() => toast('Your browser would not let the page copy. The link is on screen to select.', 'bad'));
  else toast('The link is on screen to select.', 'bad');
}
/* Hand the link to whatever this device already shares with — WhatsApp,
   AirDrop, Messages, Files. No share sheet here? Then copy it instead.      */
function shareCalendar(){
  const scope = calendarScope();
  const url = calendarUrl(scope);
  const title = scope.kind === 'person' ? 'My room bookings — Spurgeons Road'
                                        : 'Room calendar — Spurgeons Road';
  if (navigator.share){
    navigator.share({ title, text:title + ' (read only, no account needed)', url })
      .then(() => toast('Sent.', 'good'))
      .catch(err => { if (!err || err.name !== 'AbortError') copyCalendar(); });
    return;
  }
  copyCalendar();
  toast('This browser has no share sheet, so the link is copied instead — paste it anywhere.', '');
}

/* ---------- QR codes ---------- */
function makeQR(el, text, size){
  el.innerHTML = '';
  try {
    new QRCode(el, { text, width:size||160, height:size||160,
      colorDark:'#07060B', colorLight:'#ffffff', correctLevel:QRCode.CorrectLevel.M });
  } catch (e){
    el.textContent = text;
  }
}
function paintQRs(){
  document.querySelectorAll('[data-qrfor]').forEach(el => makeQR(el, payloadFor(el.dataset.qrfor)));
  document.querySelectorAll('[data-qrlink]').forEach(el => {
    const b = BOOKINGS.find(x => x.id === +el.dataset.qrlink) || LATER.find(x => x.id === +el.dataset.qrlink);
    if (b) makeQR(el, inviteUrl(b), 104);
  });
  document.querySelectorAll('[data-qrcal]').forEach(el => makeQR(el, calendarUrl(calendarScope()), 104));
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
  if (where && where.local && !S.saidAboutApi){
    S.saidAboutApi = true;
    toast('That is the API running on this machine. If it cannot reach the ' +
          'database \u2014 port 6543 is blocked on some networks \u2014 open this page ' +
          'as ?api=live to use the real one instead.', '');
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
        ? 'Too early. Check-in for ' + room.name + ' opens at ' + hhmm(checkInOpensAt(early)) + '.'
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

  /* The code goes to the API, which is the only thing that can tell whether
     it is right: the secret it is made from lives in the Worker and nowhere
     else. The portal used to check it here, against a code it worked out for
     itself from a string printed in the page source — which is to say it
     checked nothing.

     Everything else is checked at both ends: whether the window is open,
     whether this person is named on the booking, whether the office has
     answered it. The portal says so before the round trip so the usual
     refusals are instant, and the API is what actually decides. */
  return sendCheckIn(b, room, code, byAdmin, wasLate, null);
}

/* The scan itself, and the one question that sometimes goes with it.
 *
 * Ruth, 11 December: "a notification will come up saying 'are you the one
 * that booked it or someone else', only when the system is unsure or when it
 * knows its not the same person."
 *
 * The API decides when that is, and refuses the scan until it has an answer —
 * so the question cannot be skipped by anybody calling the API directly, and
 * the screen does not have to guess. The booker scanning their own booking is
 * asked nothing at all.
 */
async function sendCheckIn(b, room, code, byAdmin, wasLate, arrivedAs){
  const said = byAdmin
    ? 'Confirmed on their behalf. The entry records that you did it.'
    : arrivedAs === 'somebody-else'
      ? room.name + ' is open. The record says you opened it for them.'
      : wasLate ? room.name + ' is in use, recorded as a late check-in.'
                : room.name + ' is in use \u2014 everybody can see that now.';
  try {
    const out = await API.checkIn(b.id, {
      code: code || '', byHand: byAdmin === true,
      ...(arrivedAs ? { arrivedAs } : {}),
    });
    /* Here, and not when the code was typed.
     *
     * It used to sound the moment a scan was sent, which meant a refused
     * code, a scan too early and the 'who is at the door' question all made
     * the noise that says 'you are in' — and answering that question, or
     * taking a released room back, made no noise at all. Ruth, 15 December:
     * "sound is not working when one in checking in." The sound now means
     * the one thing it ought to: the API has let them in. */
    tick();
    await refreshBuilding();
    render();
    toast(said, wasLate && !arrivedAs ? '' : 'good');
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

/* Two answers, both of them true for somebody.
 *
 * The office books a room in its own name for a group leader, who arrives and
 * is both the right person and not the booker. And a guest who gets there
 * first is opening the room for somebody still on their way. The record has
 * to be able to tell those apart, so it asks rather than assuming.
 */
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

/* The office answering a booking that is waiting on it.
 *
 * This used to be two lines that set b.status = 'booked' on the array in
 * memory and said so in a toast. Nothing was sent anywhere. The office
 * approved a room, saw 'Room 2 approved for Youth', and the next refresh
 * brought it back still waiting — and the person who asked was never told,
 * because no email can be sent by a browser changing its own mind.
 *
 * Ruth found it on 12 December, from the other end: she could not see what
 * was waiting, and what she answered did not stay answered.
 */
function answerBooking(id, decision){
  const b = allKnownBookings().find(x => x.id === id);
  if (!b) return;
  const where = roomName(b.room);
  const note = (typeof document !== 'undefined' && document.querySelector)
    ? (document.querySelector('[data-bookingnote="' + id + '"]') || {}).value || ''
    : '';
  return thenRefresh(
    () => decision === 'approve' ? API.approve(id, { note }) : API.decline(id, { note }),
    decision === 'approve'
      ? where + ' is theirs. ' + (b.by || 'Whoever asked') + ' has been emailed.'
      : where + ' \u2014 told no. ' + (b.by || 'Whoever asked') + ' has been emailed your reason.',
    decision === 'approve' ? 'good' : 'bad');
}

/* ---------- people ----------
 *
 * The screen that was missing until 14 December. API.addPerson and
 * API.editPerson had been in api.js from the beginning with nothing calling
 * them, so there was no way in the whole Hub to make somebody an admin, or
 * to stop somebody signing in.
 *
 * Who may do what is the API's rule and it enforces it; these only ask.
 */
function savePerson(id){
  const p = PEOPLE.find(x => x.id === id);
  if (!p) return;
  const name = ($('p-name') || {}).value;
  const roleBox = $('p-role'), signsBox = $('p-signsin');
  const body = { name: (name || '').trim() || p.name };
  // Only an Owner may send these at all; the API says no to anybody else,
  // and the screen does not offer it.
  if (roleBox && !roleBox.disabled) body.role = roleBox.value;
  if (signsBox && !signsBox.disabled) body.signsIn = signsBox.checked === true;

  const becoming = body.role && body.role !== p.role ? body.role : null;
  return thenRefresh(
    () => API.editPerson(id, body),
    out => becoming
      ? (out && out.emailed
          ? p.name + ' is now ' + ROLE_LABEL[becoming] + '. They have been emailed.'
          : p.name + ' is now ' + ROLE_LABEL[becoming] + '. The email did not go \u2014 tell them.')
      : 'Saved.',
    'good');
}

/* Taking somebody out of the Hub. Asked first, because it cannot be undone
   and because the person is emailed when it happens. */
function confirmRemovePerson(id){
  const p = PEOPLE.find(x => x.id === id);
  if (!p) return;
  openModal('<h2>Remove ' + esc(p.name) + '?</h2>' +
    '<p class="muted">' + esc(p.name) + ' comes out of the Hub altogether. They ' +
    'cannot sign in, and their name goes off every list. It cannot be undone.</p>' +
    '<div class="note">They will be emailed to say their account has been closed.</div>' +
    '<p class="dim">Somebody who has booked a room before cannot be removed, because ' +
    'the register would lose who booked what. The Hub will say so if that is the case.</p>' +
    '<div class="row"><button class="btn danger" data-doremoveperson="' + p.id + '">' +
      'Yes, remove ' + esc(p.name) + '</button>' +
      '<button class="btn ghost" data-closemodal="1">Keep them</button></div>');
}

function removePerson(id){
  const p = PEOPLE.find(x => x.id === id);
  closeModal();
  if (!p) return;
  S.openPerson = null;
  return thenRefresh(
    () => API.removePerson(id),
    out => out && out.emailed
      ? p.name + ' has been removed. They have been emailed to say so.'
      : p.name + ' has been removed. The email did not go, so tell them yourself.',
    'bad');
}

function saveNewPerson(){
  const name = (($('np-name') || {}).value || '').trim();
  const email = (($('np-email') || {}).value || '').trim();
  const roleBox = $('np-role'), signsBox = $('np-signsin');
  if (!name){ toast('What is their name?', 'bad'); return; }
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)){
    toast('That does not look like an email address.', 'bad'); return;
  }
  const body = { name, email };
  if (roleBox) body.role = roleBox.value;
  if (signsBox && !signsBox.disabled) body.signsIn = signsBox.checked === true;
  const office = body.role === 'admin' || body.role === 'owner';
  return thenRefresh(
    () => API.addPerson(body),
    out => {
      S.addingPerson = false;
      return office
        ? (out && out.emailed
            ? name + ' added as ' + ROLE_LABEL[body.role] + '. They have been emailed.'
            : name + ' added as ' + ROLE_LABEL[body.role] + '. The email did not go \u2014 tell them.')
        : name + ' added.';
    },
    'good');
}

function releaseNow(id){
  const b = BOOKINGS.find(x => x.id === id); if (!b) return;
  return thenRefresh(() => API.release(id),
    roomName(b.room) + ' released. It shows as free to everybody.', 'bad');
}

function cancelBooking(id){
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
  return thenRefresh(() => API.release(id, { note: 'Finished early and handed the room back.' }),
    'Handed back. ' + roomName(b.room) + ' shows as free straight away.', 'good');
}

function skipWeek(id){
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
                      : 'There are no rooms yet \u2014 an admin adds them.'), 'bad');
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
  if (!room) return;
  if (!f.dept){ toast('Say what the room is for \u2014 that is what everybody else sees against it.', 'bad'); return; }
  const from = toMin(f.from), to = toMin(f.to);
  const overnight = looksOvernight(from, to) && S.form.overnight === true;
  if (looksOvernight(from, to) && !overnight){
    // Show the tick box rather than refusing outright.
    S.bookResult = 'badtime'; render(); return;
  }
  const on = dayFromForm(f.day);
  if (!on){ S.bookResult = 'badtime'; render(); return; }

  // Said here so the answer is instant for the usual case. The API checks it
  // again, and the database refuses it outright, so this is a courtesy and
  // never the thing that actually keeps two groups out of one room.
  /* A weekly booking is the same form with the tick on, so it is answered
     here rather than on a screen of its own. Ruth, 15 December: "put book a
     room and schedule booking all together and not seperate." */
  if (f.repeat){
    const weeks = +(($('f-weeks') || {}).value || 4);
    return thenRefresh(
      () => API.bookSeries({ room: room.id, startDate: on, from, to,
                             dept: f.dept, holder: f.holder || '', weeks }),
      out => {
        S.bookResult = null;
        const n = out.booked;
        const weekWord = n + (n === 1 ? ' week' : ' weeks');
        return (out.waiting
          ? room.name + ', ' + weekWord + ' sent to the office. Nothing is booked until they answer.'
          : room.name + ' booked for ' + weekWord + '.') +
          (out.skipped && out.skipped.length
            ? ' ' + out.skipped.length + ' already taken, so skipped.' : '');
      },
      'good');
  }

  /* Said here so the answer is instant. It used to be asked only about today
     — `on === TODAY_ISO` — which meant two groups could fill in the same hour
     next Saturday and neither was told anything until long afterwards. */
  const c = clashFor(room.id, from, to, null, on);
  if (c){
    S.bookResult = { clash:c }; render();
    toast('Refused \u2014 ' + c.dept + ' already has ' + room.name + '.', 'bad'); return;
  }
  const q = askedFor(room.id, from, to, null, on);
  if (q){
    S.bookResult = { clash:q }; render();
    toast('Somebody has already asked for ' + room.name + ' at that time, and the office ' +
          'has not answered them yet. Ask the office about the waiting list.', 'bad'); return;
  }

  noteHolder(S.user.name, f.holder);
  const strangerNote = (f.holder && !knownPerson(f.holder))
    ? ' ' + f.holder + ' has no Kharis account, so they cannot scan at the door \u2014 send them the invite link.'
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
      strangerNote || waiting ? 'bad' : 'good');
    /* The other half of 'prayer and the diary are one system'. Somebody was
       already down to pray in that room at that hour; the meeting wins, and
       they still have to be told. */
    if (out.prayerWarning) toast(out.prayerWarning, 'bad');
  } catch (e) {
    S.bookResult = e.body && /already taken/.test(e.message) ? { clash: true } : null;
    await refreshBuilding().catch(() => {});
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
    toast('Sent to the office. It shows as Processing until somebody answers.', 'good');
  } catch (e) {
    S.askResult = null;
    apiProblem(e);
    render();
  }
}

/* ---------- coming in to pray ----------
 *
 * One person praying is never a clash with another: two people in the same
 * room at the same hour is the point of the thing.
 *
 * The room is another matter. Ruth, 11 December: "people shouldn't come if the
 * rooms are in use, so the system should work together and not separate." So a
 * room with a church meeting in it is refused, and a room with no space left
 * is refused, and the API is what refuses them — this screen only says so
 * early, while somebody is still filling the form in.
 */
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
    room: $('pr-room').value,
  });
  return S.pray;
}

async function sendPray(){
  const f = readPray();
  if (!f.day){ S.prayResult = 'Which day are you coming?'; render(); return; }
  if (!f.room){ S.prayResult = 'Which room are you coming to?'; render(); return; }
  if (toMin(f.to) <= toMin(f.from)){
    S.prayResult = 'The finish time has to be after the start time.'; render(); return;
  }
  const span = toMin(f.to) - toMin(f.from);
  if (S.prayMaxMin < 24 * 60 && span > S.prayMaxMin){
    S.prayResult = 'That is ' + spanWords(span) + '. The longest one booking can be is ' +
      spanWords(S.prayMaxMin) + ' \u2014 ask the office if you would like longer.';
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
    /* Ruth: "every time a person books 'room 2' the system should say for
       example 2 more spaces left." Worked out by the API, counting this one,
       so it is what the next person will actually find. */
    S.praySpaces = (out && out.spaces && out.spaces.words) || '';
    await refreshBuilding();
    // The day and the time stay — somebody putting down two hours in a week
    // should not retype them.
    S.prayResult = 'done';
    render();
    toast((S.prayPost === 'sent'
      ? 'Sent to the office, and we have emailed you.'
      : 'Sent to the office \u2014 but the email did not go out. See the note on screen.') +
      (S.praySpaces ? ' ' + S.praySpaces : ''),
      S.prayPost === 'sent' ? 'good' : 'bad');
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
  if (decision === 'decline' && !note){
    toast('Say why first \u2014 they get sent it, and being told no with nothing after it ' +
          'is the thing people complain about.', 'bad');
    if (box && box.focus) box.focus();
    return;
  }
  const s = PRAYER.find(x => x.id === id);
  await thenRefresh(
    () => decision === 'approve' ? API.approvePrayer(id, { note })
                                 : API.declinePrayer(id, { note }),
    prayerAnswerSaid(s, decision),
    decision === 'approve' ? 'good' : '');
}

/* What the office is told once it has answered.
 *
 * Ruth, 11 December: "when i rejected it from the admins section it said on
 * the screen something like 'you rejected your booking', but that's a big
 * error and not true."
 *
 * It read 'Daniel Okoro told no, with your reason', which says the wrong
 * thing twice over: it reads as Daniel doing the telling, and with no verb to
 * hang it on a reader supplies their own. Worse, when the office answered a
 * booking it had put down itself, the only name in the sentence was the
 * reader's own — and 'rejected your booking' is exactly what that looks like.
 *
 * On its own, and not buried in the call, because wording is what went wrong
 * and wording is what the checks have to be able to read.
 */
function prayerAnswerSaid(s, decision){
  /* A toast is set as text rather than as HTML, so the name goes in as it is
     — escaping it here would put &#039; on the screen. */
  const who = (s && s.yours === true) ? 'your own prayer time'
            : (s && s.name) ? s.name + '\u2019s prayer time'
            : 'that prayer time';
  return decision === 'approve'
    ? 'Confirmed \u2014 ' + who + '. They have been emailed.'
    /* It no longer promises what the email no longer says: the line about the
       building being open and somebody being there to meet them came out of
       the letter this afternoon, and this was still announcing it. */
    : 'Not this time \u2014 ' + who + '. They have been emailed your reason.';
}

async function stopPraying(id){
  const s = PRAYER.find(x => x.id === id);
  const own = !!s && s.yours === true;

  /* The office taking somebody else off has to say why: they will have got
     up at five for it, and they are emailed what is written here. The box is
     the one already open on the row, so there is nothing extra to find. */
  if (isAdmin() && !own){
    const box = $('pr-note-' + id);
    const reason = box ? (box.value || '').trim() : '';
    if (!reason){
      S.prayOpen = id; render();
      toast('Write a line saying why first \u2014 they get sent it, so they are not ' +
            'turning up to a locked building.', 'bad');
      const put = $('pr-note-' + id);
      if (put && put.focus) put.focus();
      return;
    }
    await thenRefresh(() => API.stopPraying(id, { reason }),
      'Taken off the prayer list, and told why.', 'good');
    return;
  }

  await thenRefresh(() => API.stopPraying(id),
    'Your name is off the list. Come another time.', 'good');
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
  if (!rows.length){ toast('Nothing to export — nothing in that week matches.', 'bad'); return; }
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

async function ruleRequest(id, status){
  const q = REQUESTS.find(x => x.id === id);
  if (!q || !isAdmin()) return;
  const field = document.querySelector('[data-note="' + id + '"]');
  const note = field ? (field.value || '').trim() : '';

  // Saying no, or putting somebody on the waiting list, without a word of
  // explanation is the thing people complain about. The API insists, and the
  // screen says so before the round trip rather than after it.
  if (status !== 'approved' && !note){
    toast('Say why, so they know where they stand.', 'bad');
    if (field) field.focus();
    return;
  }
  if (status === 'approved' && !q.room){
    toast('They typed a room rather than picking one. Say which room they are getting.', 'bad');
    return;
  }

  const out = await thenRefresh(
    () => API.ruleRequest(id, { status, note, room: q.room }),
    status === 'approved' ? 'Approved, and ' + q.by + ' has been told.'
      : status === 'waiting' ? 'On the waiting list. ' + q.by + ' has been told.'
      : 'Declined, with your note.',
    status === 'declined' ? 'bad' : 'good');
  /* The room they have just been given may be one somebody is already down to
     pray in. The meeting wins; the office still has to tell them. */
  if (out && out.prayerWarning) toast(out.prayerWarning, 'bad');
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
  toast('This browser has no share sheet, so the link is copied instead \u2014 paste it anywhere.', '');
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
    toast('That week is not booked, so there is nothing to drop.', 'bad');
    return;
  }
  if (it.skipped){
    toast('A week that has been dropped is put back by booking it again on the Book screen.', '');
    return;
  }
  return thenRefresh(() => API.cancelBooking(it.booking.id, { reason: 'One week of a term dropped.' }),
    'That week is dropped. The rest of the plan carries on.', 'good');
}

/* ---------- an admin can put a mark right ----------
   A room the group was in, where the code would not scan, is marked attended
   by an admin. The record says who decided it.                              */
function markAttended(id){
  const b = BOOKINGS.find(x => x.id === id);
  if (!b || !isAdmin()) return;
  return thenRefresh(
    () => API.checkIn(id, { byHand: true, note: 'The code would not scan.' }),
    'Marked attended. ' + S.user.name + ' is recorded as the person who decided it.', 'good');
}

/* ---------- modals ---------- */
function closeModal(){
  const had = !!$('modal-root').innerHTML;
  $('modal-root').innerHTML = '';
  // a cancelled picker leaves a select showing something the room does not say
  if (had && S.user && S.page === 'rooms' && isAdmin()) render();
}
function openModal(html){
  $('modal-root').innerHTML = '<div class="backdrop" data-backdrop="1"><div class="modal" role="dialog" aria-modal="true">' +
    html + '</div></div>';
}
function editBooking(id){
  const b = BOOKINGS.find(x => x.id === id) || LATER.find(x => x.id === id);
  if (!b) return;
  if (!isAdmin() && b.by !== S.user.name){ toast('Only an admin can move somebody else’s booking.', 'bad'); return; }
  openModal('<h2>Change this booking</h2><p class="dim">The old slot frees itself the moment this is saved.</p>' +
    '<div class="grid-form">' +
      '<label class="field">Room<select id="e-room">' + ROOMS.map(r =>
        '<option value="' + r.id + '"' + (r.id === b.room ? ' selected' : '') + '>' + esc(r.name) + '</option>').join('') + '</select></label>' +
      '<label class="field">From<input id="e-from" type="time" value="' + hhmm(b.from) + '"></label>' +
      '<label class="field">Until<input id="e-to" type="time" value="' + hhmm(b.to) + '"></label>' +
      '<label class="field">For<input id="e-dept" type="text" value="' + esc(b.dept) + '"></label>' +
    '</div>' +
    '<div class="row"><button class="btn" data-savebooking="' + id + '">Save the change</button>' +
    '<button class="btn ghost" data-closemodal="1">Keep it as it is</button></div>');
}
function saveBooking(id){
  const b = BOOKINGS.find(x => x.id === id) || LATER.find(x => x.id === id);
  if (!b) return;
  const room = $('e-room').value, from = toMin($('e-from').value),
        to = toMin($('e-to').value), dept = $('e-dept').value.trim();
  if (to <= from){ toast('The end time has to be after the start.', 'bad'); return; }
  closeModal();
  return thenRefresh(
    () => API.changeBooking(id, { room, from, to, dept, on: b.on }),
    'Moved to ' + (roomName(room) || 'the new room') + ', ' +
    hhmm(from) + '\u2013' + hhmm(to) + '. The old slot is free.', 'good');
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
    '<p class="dim">Admins only means a group leader cannot book it or even ask for it — ' +
      'they are told to ring the office, rather than waiting a day to be told no. ' +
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
      '<label class="field">Facilities<input id="n-fac" placeholder="screen"></label>' +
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
    '<p class="dim">So somebody choosing a room knows what they are booking over. ' +
      'Everybody can see it.</p>' +
    '<label class="field">Photographs of the room *' +
      '<input id="n-photos" type="file" accept="image/*" multiple>' +
    '</label>' +
    '<p class="dim" id="n-photonote">At least one. Somebody choosing a room is choosing a space \u2014 ' +
      'a name and a seat count do not say whether it has windows or where the chairs are.</p>' +
    '<p class="dim">Whoever may book it, every booking still waits for an admin \u2014 ' +
      'the same as every other room.</p>' +
    '<div class="row"><button class="btn" id="btn-saveroom">Add it</button>' +
    '<button class="btn ghost" data-closemodal="1">Cancel</button></div>');
}
/* ---------- calling off a booking ----------
   Nothing is ever deleted. A booking the office calls off is cancelled, and
   it stays in the record with who did it and why, because the church has to
   be able to answer 'what happened to our room' a year later. The room goes
   back to free either way, which is what the person pressing it cares about.
                                                                            */
function confirmDelete(ids){
  if (!isAdmin()){ toast('Only an admin can call off a booking.', 'bad'); return; }
  const day = S.regDay || TODAY_ISO;
  const rows = bookingsOn(day).filter(b => ids.indexOf(b.id) >= 0);
  if (!rows.length){ toast('Nothing selected.', 'bad'); return; }
  const list = rows.slice(0, 6).map(b =>
    '<div class="dt"><span>' + hhmm(b.from) + '\u2013' + hhmm(b.to) + '</span><b>' +
    esc(roomById(b.room) ? roomName(b.room) : b.room) + ' \u00b7 ' + esc(b.dept) +
    ' <span class="dim">' + esc(b.by || '') + '</span></b></div>').join('');
  openModal('<h2>Call off ' + rows.length + ' booking' + (rows.length === 1 ? '' : 's') + '?</h2>' +
    '<p class="muted">From ' + esc(longDate(day)) + '. The room goes back to free for anybody. ' +
    'The booking itself stays on the record, with your name against it.</p>' +
    '<div class="dtgrid">' + list + '</div>' +
    (rows.length > 6 ? '<p class="dim">and ' + (rows.length - 6) + ' more</p>' : '') +
    '<label class="field">Why (the people who booked it will see this)' +
    '<input id="d-why" placeholder="The hall is needed for a funeral."></label>' +
    '<div class="row"><button class="btn danger" data-dodelete="' + rows.map(b => b.id).join(',') + '">' +
    'Call ' + (rows.length === 1 ? 'it' : 'them') + ' off</button>' +
    '<button class="btn ghost" data-closemodal="1">Keep ' + (rows.length === 1 ? 'it' : 'them') + '</button></div>');
}

async function doDelete(ids){
  const why = $('d-why') ? ($('d-why').value || '').trim() : '';
  closeModal();
  const n = await cancelBookings(ids, why);
  ids.forEach(id => { delete S.regSel[id]; if (S.regOpen === id) S.regOpen = null; });
  armDeadlines(); render();
  toast(n + ' booking' + (n === 1 ? '' : 's') + ' called off. The room is free for anybody now.', 'bad');
}

/* Taking a room out of the building. It is retired rather than deleted: a
   room that has had a year of meetings in it cannot be removed without taking
   that year's record with it, and the record is the point.                */
function confirmRoomDelete(id){
  const r = roomById(id);
  if (!r) return;
  if (!isAdmin()){ toast('Only an admin can retire a room.', 'bad'); return; }
  /* Ruth, 21 December: an admin may retire every room. The portal used to
     keep the last one back, which left a room in the building that nobody
     could take out. An empty building is a state the screens handle. */
  const today = BOOKINGS.filter(b => b.room === id && b.status !== 'released').length;
  const later = LATER.filter(b => b.room === id).length;
  const asked = REQUESTS.filter(q => q.room === id && q.status === 'processing').length;
  openModal('<h2>Retire ' + esc(r.name) + '?</h2>' +
    '<p class="muted">The room comes off every list and off the door codes, and nobody can book it ' +
    'again. What has already been booked into it stays exactly as it is \u2014 the room is not ' +
    'deleted, because deleting it would take the building\u2019s record with it.</p>' +
    (today + later + asked
      ? '<div class="note bad"><strong>It is not empty.</strong> ' +
        [today ? today + ' booked today' : '', later ? later + ' later' : '',
         asked ? asked + ' still waiting for an answer' : ''].filter(Boolean).join(', ') +
        '. Those still stand. Call them off first if they should not.</div>'
      : '<div class="note good">Nothing is booked into it.</div>') +
    '<div class="row"><button class="btn danger" data-dodelroom="' + r.id + '">Retire ' + esc(r.name) + '</button>' +
    '<button class="btn ghost" data-closemodal="1">Keep it</button></div>');
}

function doRoomDelete(id){
  const r = roomById(id);
  if (!r || !isAdmin()) return;
  if (S.openRoom === id) S.openRoom = null;
  if (S.openCode === id) S.openCode = null;
  closeModal();
  return thenRefresh(() => API.editRoom(id, { active: false }),
    r.name + ' retired. It is off every list, and nothing booked into it has been lost.', 'bad');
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
  if (!rows.length){ toast('Nothing to export \u2014 nothing on ' + longDate(day) + ' matches that.', 'bad'); return; }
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
    'Photograph removed from ' + r.name + '.', 'bad').then(() => redrawPhotos());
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

async function printCodes(only){
  const list = only ? [roomById(only)] : ROOMS;
  if (!isAdmin()){ toast('Only the church office prints door cards.', 'bad'); return; }

  toast(list.length === 1 ? 'Making a new card\u2026' : 'Making ' + list.length + ' new cards\u2026', '');
  const made = {};
  for (const r of list){
    try {
      const out = await API.printCard(r.id);
      made[r.id] = out.token;
    } catch (e) {
      toast('Could not make a card for ' + r.name + '. ' + e.message, 'bad');
      return;
    }
  }

  $('printsheet').innerHTML = list.map(r =>
    '<div class="pcard"><h2>' + esc(r.name) + '</h2>' +
    '<div class="qrbox" data-printqr="' + r.id + '"></div>' +
    '<p>Scan this when you arrive, to confirm you are using ' + esc(r.name) + '.<br>' +
    'If nobody scans within ' + S.graceMin + ' minutes, the room goes back to free.</p>' +
    '<p style="font-size:.8rem">Spurgeons Hub \u00b7 Spurgeons Road</p></div>').join('');
  $('printsheet').querySelectorAll('[data-printqr]').forEach(el =>
    makeQR(el, cardPayloadFor(el.dataset.printqr, made[el.dataset.printqr]), 190));
  toast(list.length === 1
    ? 'A new card. Any card printed for that room before has stopped working.'
    : 'New cards. Any printed before have stopped working \u2014 take the old ones down.', 'good');
  setTimeout(() => window.print(), 300);
}

/* ---------- camera scanner ---------- */
let camStream = null, camRAF = null;
async function startCamera(){
  const video = $('scanvideo'), state = $('scanstate');
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia){
    state.textContent = 'This browser will not give a web page the camera. Type the six letters under the QR instead.';
    return;
  }
  try {
    camStream = await navigator.mediaDevices.getUserMedia({ video:{ facingMode:'environment' }, audio:false });
  } catch (e){
    state.textContent = 'The camera was refused. Type the six letters under the QR instead.';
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

/* ---------- foyer ---------- */
function showFoyer(){
  $('foyer-day').textContent = S.dayLabel + ' · ' + hhmm(S.now);
  $('foyer-list').innerHTML = ROOMS.map(r => {
    const st = roomState(r.id);
    // a board in the foyer says booked or free and nothing else — no group, no name
    const txt = st.kind === 'free' ? (st.until ? 'Free until ' + hhmm(st.until) : 'Free all day')
                                   : 'Booked till ' + hhmm(st.until);
    /* two states and no more. An amber dot would tell the whole foyer that a
       room was booked and nobody turned up, which is nobody's business there. */
    return '<div class="frow ' + (st.kind === 'free' ? 'isfree' : 'isheld') + '">' +
      '<span class="dot ' + (st.kind === 'free' ? 'free' : 'booked') + '"></span>' +
      '<span class="fn">' + esc(r.name) + '</span><span class="fs">' + esc(txt) + '</span></div>';
  }).join('');
  show('screen-foyer');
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
  [0,1,2,3,4,5].forEach(i => { $('c' + i).value = ''; });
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
    ? 'Second step \u2014 we have emailed a 6-digit code to the address on your account'
    : 'If that address has an account, a 6-digit code is on its way to it.';
  [0,1,2,3,4,5].forEach(i => { $('c' + i).value = ''; });
  $('c0').focus();
}

/* While the portal has no email provider of its own, the API can be told to
   hand the code straight back instead of sending it. That is for building the
   thing, never for the church, and it says so on screen so nobody mistakes it
   for normal. */
function showCodeForTesting(code){
  if (!code) return;
  [0,1,2,3,4,5].forEach(i => { $('c' + i).value = code[i]; });
  signinMsg('<div class="note">Code <b>' + esc(code) + '</b>, filled in for you. ' +
    'The portal is set to show codes instead of emailing them \u2014 for building it, ' +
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
    if (!ok) toast('Signed in. Scan the code by the door again \u2014 it changes every minute.', '');
    return;
  }

  S.page = S.inviteBooking ? 'invite' : homePage();
  armDeadlines();
  show('screen-app');
  render();
  toast('Signed in as ' + person.name + ' \u00b7 ' + ROLE_LABEL[person.role], 'good');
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
    toast('Asking for ' + r.name + ' \u2014 say when, and what it is for.');
    return;
  }
  const t = e.target.closest('button');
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

  if (d.signin){ show('screen-signin'); resetSignin(); $('in-email').focus(); return; }
  /* A wrong address should not need a page reload */
  if (d.signinback){ resetSignin(); $('in-email').focus(); $('in-email').select(); return; }
  if (d.usemeant){ $('in-email').value = d.usemeant; signinMsg(''); $('btn-send').click(); return; }
  if (d.toggleshare){ S.showShare = !S.showShare; render(); return; }
  if (d.sharecal){ shareCalendar(); return; }
  if (d.copycal){ copyCalendar(); return; }
  if (d.opencal){ showPublicCalendar(calendarScope()); return; }
  if (d.nav){ go(d.nav); return; }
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
  if (d.personopen){ const n = +d.personopen;
      S.openPerson = (S.openPerson === n) ? null : n; render(); return; }
  if (d.personsave){ savePerson(+d.personsave); return; }
  if (d.personremove){ confirmRemovePerson(+d.personremove); return; }
  if (d.doremoveperson){ removePerson(+d.doremoveperson); return; }
  if (d.addperson){ S.addingPerson = d.addperson === '1'; render(); return; }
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
  if (d.praymonth){ S.prayMonth = d.praymonth; render(); return; }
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
  if (d.praynote){ savePrayerNote(+d.praynote); return; }
  if (d.arrived){ answerWhoArrived(d.arrived); return; }
  if (d.editroom){ editRoomModal(d.editroom); return; }
  if (d.saveroom){ saveRoomRules(d.saveroom); return; }
  if (d.regdel){ confirmDelete([+d.regdel]); return; }
  if (d.delroom){ confirmRoomDelete(d.delroom); return; }
  if (d.dodelroom){ doRoomDelete(d.dodelroom); return; }
  if (d.calday){
    S.calDay = (d.calday === TODAY_ISO) ? null : d.calday;
    reachDay(d.calday);
    render(); return;
  }
  if (d.pickday){
    // the same month grid serves both pages; it lands wherever it was opened
    if (S.page === 'calendar') S.calDay = (d.pickday === TODAY_ISO) ? null : d.pickday;
    else { S.regDay = (d.pickday === TODAY_ISO) ? null : d.pickday; S.reg.limit = PAGE; }
    // The portal is given a window of the building, not all of it. Asking for
    // a day outside that window fetches it rather than showing an empty day.
    reachDay(d.pickday);
    S.pickMonth = d.pickday.slice(0,7) + '-01';
    render(); return;
  }
  if (d.pickmonth){ S.pickMonth = d.pickmonth; render(); return; }
  if (d.pickopen){
    S.pickOpen = !S.pickOpen;
    S.pickMonth = ((S.page === 'calendar' ? S.calDay : S.regDay) || TODAY_ISO).slice(0,7) + '-01';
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
            'invite anybody to \u2014 scan at the door to take it back, if it is still free.'
        : checkInState(b) === 'early'
          ? 'Inviting opens at ' + hhmm(checkInOpensAt(b)) + ', five minutes before it starts \u2014 the same ' +
            'moment check-in does.'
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
          'Kharis sign-in is not answering just now.') +
          ' Use your email address below and we will send you a code.</div>');
        $('by-code').hidden = false;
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
      const code = [0,1,2,3,4,5].map(i => $('c' + i).value).join('');
      if (code.length < 6){ signinMsg('<div class="note bad">Type all six digits.</div>'); return; }
      if (!S.pendingEmail){ resetSignin(); return; }
      API.giveCode(S.pendingEmail, code).then(doSignIn).catch(signinProblem);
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
    case 'btn-seldel': confirmDelete(Object.keys(S.regSel).filter(k => S.regSel[k]).map(Number)); break;
    case 'btn-signout':
      stopCamera(); closeDrawer();
      API.signOut();                       // ends the pass where it matters
      S.user = null; S.pendingEmail = null;
      S.inviteBooking = null; location.hash = '';
      BOOKINGS = []; LATER = []; REQUESTS = []; PEOPLE = []; SERIES = [];
      PRAYER = []; PRAYER_EVER = null;
      saveView();                          // only how you were looking at it
      resetSignin(); show('screen-signin');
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
    case 'btn-savenewperson': saveNewPerson(); break;
    case 'btn-saveroom': {
      const name = ($('n-name').value || '').trim();
      if (!name){ toast('Give the room a name.', 'bad'); return; }
      const files = Array.prototype.slice.call(($('n-photos') || {}).files || []);
      if (!files.length){
        toast('Add at least one photograph of the room.', 'bad');
        $('n-photos').focus();
        return;
      }
      const mayKind = $('n-may').value;
      /* A room needs a short name of its own — it goes in the door code and in
         every link, so it is made from the name rather than a running number. */
      const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 20)
                   || ('room-' + Date.now().toString(36).slice(-4));
      /* The pictures are shrunk here rather than sent as they came off a
         phone: four megabytes each would be four megabytes in the church's
         database, for a picture nobody will ever look at closely. */
      $('n-photonote').textContent = 'Getting the photographs ready\u2026';
      Promise.all(files.slice(0, 6).map(f => shrinkPhoto(f)))
        .then(photos => {
          closeModal();
          return thenRefresh(() => API.addRoom({
            id: slug, name, seats: +$('n-seats').value || 10,
            facilities: ($('n-fac').value || '').trim(),
            may: mayKind,
            usedFor: (($('n-usedfor') || {}).value || '').trim(),
            photos,
          }), name + (mayKind === 'admins'
            ? ' added. Only the church office can book it.'
            : ' added. Anybody can ask for it.'), 'good');
        })
        .catch(e => toast('That photograph ' + (e.message || 'could not be used') + '.', 'bad'));
      break;
    }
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
  if (['f-room','f-dept','f-day','f-from','f-to','f-holder'].includes(e.target.id)){
    const keep = S.form.overnight;
    readForm(); S.form.overnight = keep; S.bookResult = null;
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
  if (e.target.id === 'f-logkind' || e.target.id === 'f-logroom'){
    S.logKind = ($('f-logkind') && $('f-logkind').value) || 'all';
    S.logRoom = ($('f-logroom') && $('f-logroom').value) || '';
    refreshLogs().then(render);
    return;
  }
  if (e.target.id === 'f-grace'){
    // The church's settings live in the church's database, not this browser.
    saveKeeping({ grace_minutes: +e.target.value },
      'Grace period set to ' + (+e.target.value) + ' minutes for the whole building.');
    return;
  }
});

function saveConfig(){
  const grace = +($('f-grace') && $('f-grace').value);
  const early = +($('f-early') && $('f-early').value);
  API.saveSettings({ grace_minutes: grace, open_early_minutes: early }).then(() => {
    S.graceMin = grace;
    S.openEarlyMin = early;
    armDeadlines();
    toast('Check-in is set for the whole building.', 'good');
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
  if (code.length !== 6){ toast('Type the six letters under the square.', 'bad'); return; }
  scanConfirm(roomId, code, false);
}

document.addEventListener('input', e => {
  if (e.target.id === 'f-scancode'){ S.scanCode = e.target.value; return; }
  if (e.target.id === 'r-q'){ S.reg.q = e.target.value; S.reg.limit = PAGE; render(); return; }
  if (e.target.id === 'pr-q'){ S.prayQ = e.target.value; S.prayLimit = PAGE; render(); return; }
  if (e.target.id === 'p-find'){ S.peopleFind = e.target.value; render(); return; }
  if (/^c[0-5]$/.test(e.target.id || '')){
    // Any change to the code, including rubbing a digit out, ends the last
    // attempt — so the complaint about it goes too.
    codeChanged();
    if (e.target.value){
      const next = $('c' + (+e.target.id[1] + 1)); if (next) next.focus();
    }
  }
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape'){ closeModal(); closeDrawer(); }
  if (e.key === 'Enter' && !e.target.closest('textarea')){
    if (e.target.id === 'in-email') $('btn-send').click();
    if (e.target.id === 'in-pass') $('btn-pass').click();
    if (/^c[0-5]$/.test(e.target.id || '')) $('btn-verify').click();
    if (['f-room','f-dept','f-day'].includes(e.target.id)){ e.preventDefault(); $('btn-check').click(); }
    if (['p-room','p-dept'].includes(e.target.id)){ e.preventDefault(); $('btn-checkplan').click(); }
    if (e.target.id === 'f-scancode'){ e.preventDefault(); typeCode(); }
  }
});
document.addEventListener('submit', e => e.preventDefault());

/* ---------- tickers ---------- */
setInterval(() => {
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
    why = 'The Hub could not reach Kharis just now.';
  }
  S.kharisOpen = open;
  S.kharisWhy = why;

  // Shown whenever the church has iKharis at all, working or not.
  $('btn-kharis').hidden = !configured;
  $('btn-usecode').hidden = !configured || !open;
  // The email box is already open when Kharis cannot take them.
  $('by-code').hidden = configured && open;

  if (configured && !open){
    signinMsg('<div class="note">' + esc(why || 'Kharis sign-in is not answering just now.') +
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
  $('in-email').focus();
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
    $('code-sub').textContent = 'First time here \u2014 we have emailed a 6-digit code to ' + back.verify;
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
