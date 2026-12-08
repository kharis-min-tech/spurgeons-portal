/* Spurgeons Portal — router, actions, QR and the camera scanner. */

S.page = 'calendar'; S.openRoom = null; S.bookResult = null; S.pending = null;
S.openMail = null; S.openInvite = null; S.inviteBooking = null; S.roomsFilter = 'all'; S.askResult = null;
S.pendingScan = null; S.openCode = null; S.showShare = false; S.pickOpen = false;
S.photoRoom = null; S.photoAt = 0;

const $ = id => document.getElementById(id);
const screens = ['screen-signin','screen-app','screen-foyer','screen-cal'];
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
  if (!nav.some(([k]) => k === S.page)) S.page = nav[0][0];

  $('daychip').textContent = S.dayLabel + ' · ' + hhmm(S.now);
  $('whoname').textContent = S.user.name + ' · ' + ROLE_LABEL[S.user.role];
  $('whoinit').textContent = S.user.name.split(' ').map(w => w[0]).join('').slice(0,2).toUpperCase();

  // the badge counts what still needs an answer, not everything ever asked
  const pending = openRequests().length + LATER.filter(b => b.status === 'pending').length;
  $('nav').innerHTML = nav.map(([k,label,group]) =>
    (group ? '<span class="grp">' + group + '</span>' : '') +
    '<button data-nav="' + k + '"' + (k === S.page ? ' aria-current="page"' : '') + '>' +
    icon(k) + '<span>' + label + '</span>' +
    (k === 'requests' && pending ? '<span class="badge">' + pending + '</span>' : '') +
    '</button>').join('');

  const a = document.activeElement;
  const keep = a && a.id && $('view').contains(a)
    ? { id:a.id, start:a.selectionStart, end:a.selectionEnd } : null;

  if (S.openRoom && !isAdmin()) S.openRoom = null;   // belt and braces
  const fn = (isAdmin() && S.page === 'rooms') ? viewAdminRooms : VIEWS[S.page];
  // a room tapped anywhere opens its day, not just on the Rooms page
  $('view').innerHTML = S.openRoom ? dayViewHTML(S.openRoom) : (fn ? fn() : viewRooms());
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

function go(p){
  closeDrawer();
  if (p === 'foyer'){ showFoyer(); return; }
  stopCamera();
  S.page = p; S.openRoom = null; S.openCode = null;
  if (p !== 'register'){ S.regDay = null; S.regOpen = null; S.regSel = {}; }
  if (p !== 'calendar') S.calDay = null;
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
    signinMsg('<div class="note"><strong>Sign in to check in to ' + esc(roomById(roomId).name) +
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

function openCalendarFromHash(){
  const m = /^#calendar-([a-z0-9]+)$/.exec(location.hash || '');
  if (!m) return false;
  const scope = calendarScopeFor(m[1]);
  if (!scope) return false;
  showPublicCalendar(scope);
  return true;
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
function scanConfirm(roomId, code, byAdmin){
  const room = roomById(roomId);
  if (!room){ toast('That code is not one of ours.', 'bad'); return false; }
  const nowSlot = Math.floor(Date.now() / (CODE_SECONDS * 1000));
  // a screen's code is good for this minute and the one before; a printed card never expires
  if (code && !isCardCode(roomId, code) &&
      code !== codeFor(roomId, nowSlot) && code !== codeFor(roomId, nowSlot - 1)){
    toast('That code has expired \u2014 the screen by the door shows a new one every minute. ' +
          'Point the camera at it again.', 'bad');
    return false;
  }
  const b = BOOKINGS.find(x => x.room === roomId && x.to > S.now && x.from <= S.now + S.openEarlyMin &&
                               (x.status === 'booked' || x.status === 'released'));
  if (!b){
    const early = BOOKINGS.find(x => x.room === roomId && x.status === 'booked' && x.from > S.now);
    toast(early
      ? 'Too early. Check-in for ' + room.name + ' opens at ' + hhmm(checkInOpensAt(early)) + '.'
      : 'Nothing is booked in ' + room.name + ' right now, so there is nothing to confirm.', 'bad');
    return false;
  }
  if (checkInState(b) === 'early'){
    toast('Too early. Check-in opens at ' + hhmm(checkInOpensAt(b)) + ', five minutes before the start.', 'bad');
    return false;
  }
  if (b.status === 'released' && clashFor(b.room, S.now, b.to, b.id)){
    toast(room.name + ' was released and somebody else has it now.', 'bad');
    return false;
  }
  if (!canCheckIn(b) && !byAdmin){
    toast(room.name + ' is booked by somebody else. Only the people named on that booking can check it in — ' +
          'the booker, the holder of the meeting, or anybody who accepted their invite.', 'bad');
    return false;
  }
  const wasLate = S.now > b.from + S.graceMin;
  tick();
  b.status = 'in-use';
  b.checkInAt = S.now;
  delete b.deadlineMs; delete b.warned;
  toast(byAdmin ? 'Confirmed on their behalf. The entry records that you did it.'
       : wasLate ? room.name + ' is in use, recorded as a late check-in.'
                 : room.name + ' is in use — everybody can see that now.', wasLate ? '' : 'good');
  render();
  return true;
}
function releaseNow(id){
  const b = BOOKINGS.find(x => x.id === id); if (!b) return;
  b.status = 'released'; delete b.deadlineMs; delete b.warned;
  toast(roomById(b.room).name + ' released. It shows as free to everybody.', 'bad');
  render();
}
function cancelBooking(id){
  let i = BOOKINGS.findIndex(x => x.id === id);
  if (i >= 0){
    const b = BOOKINGS[i];
    if (!isAdmin() && b.by !== S.user.name){
      toast('You cannot cancel somebody else’s booking. That belongs to an admin.', 'bad'); return;
    }
    BOOKINGS.splice(i, 1);
    if (S.bookResult && S.bookResult.b && S.bookResult.b.id === id) S.bookResult = null;
    toast(roomById(b.room).name + ' is free for others at once.', 'good');
    render(); return;
  }
  i = LATER.findIndex(x => x.id === id);
  if (i >= 0){
    const b = LATER[i]; LATER.splice(i, 1);
    toast(roomById(b.room).name + ' on ' + b.when + ' cancelled.', 'good');
    render();
  }
}
function handBack(id){
  const b = BOOKINGS.find(x => x.id === id); if (!b) return;
  b.to = S.now; b.status = 'released'; b.handedBack = true;
  toast('Handed back. ' + roomById(b.room).name + ' shows as free straight away.', 'good');
  render();
}
function skipWeek(id){
  const b = BOOKINGS.find(x => x.id === id) || LATER.find(x => x.id === id);
  if (!b) return;
  toast('This week dropped. The weekly booking carries on as normal next week.', 'good');
  cancelBooking(id);
}

function readForm(){
  const typedRoom = $('f-room').value;
  const r = resolveRoom(typedRoom);
  S.form = {
    room: r ? r.id : S.form.room, typedRoom,
    day: $('f-day').value, from: $('f-from').value, to: $('f-to').value,
    dept: ($('f-dept').value || '').trim(), holder: $('f-holder').value, repeat: $('f-repeat').checked
  };
  return S.form;
}
/* A typed room has to be a real one — rooms have a door code, a capacity and
   their own access rules, so they are created by an admin, not by typing.    */
function roomFromTyped(typed){
  const r = resolveRoom(typed);
  if (r) return r;
  toast('There is no room called \u201C' + String(typed).trim() + '\u201D. The rooms are: ' +
        ROOMS.map(x => x.name).join(', ') + '. An admin adds new ones.', 'bad');
  return null;
}
function tryBook(){
  const f = readForm();
  const room = roomFromTyped(f.typedRoom);
  if (!room) return;
  if (!f.dept){ toast('Say what the room is for \u2014 that is what everybody else sees against it.', 'bad'); return; }
  const from = toMin(f.from), to = toMin(f.to);
  if (to <= from){ S.bookResult = 'badtime'; render(); return; }
  const c = clashFor(room.id, from, to);
  if (c){
    S.bookResult = { clash:c }; render();
    toast('Refused — ' + c.dept + ' already has ' + room.name + '.', 'bad'); return;
  }
  noteHolder(S.user.name, f.holder);
  const strangerNote = (f.holder && !knownPerson(f.holder))
    ? ' ' + f.holder + ' has no Kharis account, so they cannot scan at the door — send them the invite link.'
    : '';

  /* The house rule: nothing is booked until the office says yes. A leader's
     booking is a request like a member's; an admin is the office, so theirs is
     booked as it is made, with their own name on the decision.              */
  if (needsApproval()){
    const q = { id: ++S.uid, room:room.id, when:f.day, from, to, dept:f.dept, by:S.user.name,
                holder: f.holder || undefined, repeat: f.repeat ? 'weekly' : undefined,
                status:'processing', note:'',
                detail:'Asked for from the ' + ROLE_LABEL[S.user.role].toLowerCase() + ' booking screen' +
                       (f.repeat ? ', every week' : '') + '.' };
    REQUESTS.unshift(q);
    requestEmail(q, 'sent');
    S.bookResult = { ok:true, b:q, day:f.day, sent:true };
    render();
    toast(room.name + ' has gone to the office. Nothing is booked until they answer.' +
          strangerNote, strangerNote ? 'bad' : '');
    return;
  }

  const b = { id: ++S.uid, room:room.id, from, to, dept:f.dept, by:S.user.name, status:'booked',
              holder: f.holder || undefined, repeat: f.repeat ? 'weekly' : undefined,
              approvedBy:S.user.name };
  if (f.day === S.dayLabel) BOOKINGS.push(b);
  else { b.when = f.day; LATER.push(b); }
  S.bookResult = { ok:true, b, day:f.day, sent:false };
  bookingEmail('booked',   Object.assign({ dayLabel:f.day }, b));
  bookingEmail('reminder', Object.assign({ dayLabel:f.day }, b));
  bookingEmail('checkin',  Object.assign({ dayLabel:f.day }, b));
  armDeadlines();
  render();
  toast(room.name + ' is yours. Everyone can see it now.' + strangerNote,
        strangerNote ? 'bad' : 'good');
}

/* ---------- a member asks, an admin answers ---------- */
function sendAsk(){
  const typed = $('a-room').value;
  const room = resolveRoom(typed);
  const from = toMin($('a-from').value), to = toMin($('a-to').value);
  S.ask = { room: room ? room.id : S.ask.room, typedRoom: typed, day: $('a-day').value,
            from: $('a-from').value, to: $('a-to').value, dept: ($('a-dept').value || '').trim(),
            holder: ($('a-holder').value || '').trim(), detail: ($('a-detail').value || '').trim() };
  if (!room){ S.askResult = 'noroom'; render(); return; }
  if (to <= from){ S.askResult = 'badtime'; render(); return; }
  if (!S.ask.detail){ S.askResult = 'nodetail'; render(); return; }

  const q = { id: ++S.uid, room: room.id, when: S.ask.day, from: from, to: to,
              dept: S.ask.dept || 'A meeting', by: S.user.name, holder: S.ask.holder,
              detail: S.ask.detail, status: 'processing', note: '' };
  REQUESTS.unshift(q);
  requestEmail(q, 'sent');
  noteHolder(S.user.name, S.ask.holder);
  S.ask = Object.assign({}, S.ask, { dept:'', detail:'', holder:'' });
  S.askResult = 'sent';
  render();
  toast('Sent to the office. It shows as Processing until somebody answers.', 'good');
}

function ruleRequest(id, status){
  const q = REQUESTS.find(x => x.id === id);
  if (!q || !isAdmin()) return;
  const field = document.querySelector('[data-note="' + id + '"]');
  q.note = field ? (field.value || '').trim() : (q.note || '');
  q.status = status;
  q.ruledBy = S.user.name;
  q.ruledDay = S.todayNum;

  if (status === 'approved'){
    // approving one of two overlapping asks refuses the other, for the same reason a clash is refused
    REQUESTS.filter(o => o.id !== id && o.status === 'processing' && o.room === q.room &&
                         o.when === q.when && q.from < o.to && q.to > o.from)
            .forEach(o => {
              o.status = 'declined'; o.ruledBy = S.user.name;
              o.note = o.note || 'Another group was given the room for that time.';
              requestEmail(o, 'declined');
            });
    const nb = { id: ++S.uid, room:q.room, from:q.from, to:q.to, dept:q.dept, by:q.by,
                 holder:q.holder || undefined, repeat:q.repeat || undefined,
                 status:'booked', fromRequest:q.id, approvedBy:S.user.name };
    if (q.when === S.dayLabel){ BOOKINGS.push(nb); armDeadlines(); }
    else { nb.when = q.when; LATER.push(nb); }
  }
  requestEmail(q, status);
  render();
  toast(status === 'approved' ? 'Approved, and ' + q.by + ' has been told.'
      : status === 'waiting'  ? 'On the waiting list. ' + q.by + ' has been told.'
      : 'Declined, with your note.', status === 'declined' ? 'bad' : 'good');
}

/* ---------- invites ---------- */
/* An invite link names somebody onto the booking. It does not let a stranger
   check a room in — accepting is what adds you, and only then can you scan.  */
function openInviteFromHash(){
  const m = /^#invite-(\d+)-([a-z0-9]+)$/.exec(location.hash || '');
  if (!m) return false;
  const b = bookingByInvite(m[1], m[2]);
  S.inviteBooking = b;
  if (S.user){ S.page = 'invite'; show('screen-app'); render(); }
  else { showInviteSignedOut(); }
  return true;
}
function showInviteSignedOut(){
  show('screen-app');
  $('nav').innerHTML = '';
  $('daychip').textContent = S.dayLabel;
  $('whoname').textContent = 'Not signed in';
  $('whoinit').textContent = '?';
  $('view').innerHTML = viewInvite();
  paintQRs();
}
function acceptInvite(id){
  const b = BOOKINGS.find(x => x.id === id) || LATER.find(x => x.id === id);
  if (!b || !S.user) return;
  b.guests = b.guests || [];
  if (b.guests.indexOf(S.user.name) < 0) b.guests.push(S.user.name);
  queueEmail('change', b.by, S.user.name + ' accepted your invite to ' + roomById(b.room).name,
    S.user.name + ' is now named on your booking of ' + roomById(b.room).name + ' (' + b.dept + ', ' +
    hhmm(b.from) + '\u2013' + hhmm(b.to) + ').\n\nThey can check the room in at the door if you cannot.' + signature);
  render();
  toast('Accepted. You can check ' + roomById(b.room).name + ' in at the door.', 'good');
}
/* The device's own share sheet, so an invite can go straight into WhatsApp,
   Messages, AirDrop or Mail. A browser without one copies instead.         */
function shareInvite(id){
  const b = BOOKINGS.find(x => x.id === id) || LATER.find(x => x.id === id);
  if (!b) return;
  const url = inviteUrl(b);
  const room = roomById(b.room).name;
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
    from: $('p-from').value, to: $('p-to').value, dept: ($('p-dept').value || '').trim(),
    weeks: Math.min(Math.max(+$('p-weeks').value || 1, 1), 26)
  });
  return S.plan;
}
function checkPlan(){
  const f = readPlan();
  const room = roomFromTyped(f.typedRoom);
  if (!room) return;
  if (!f.dept){ toast('Say what the plan is for.', 'bad'); return; }
  const from = toMin(f.from), to = toMin(f.to);
  if (to <= from){ S.plan.preview = null; render(); toast('The end time has to be after the start.', 'bad'); return; }

  // week 1 lands on the sample day, so only that week can be checked against real bookings
  S.plan.preview = [];
  for (let i = 0; i < f.weeks; i++){
    const c = i === 0 ? clashFor(room.id, from, to) : null;
    S.plan.preview.push({ week:i + 1, date:occurrenceDate(f.startDay, i), clash: c ? c.dept : null });
  }
  render();
  const n = S.plan.preview.filter(o => o.clash).length;
  toast(n ? 'Refused — ' + n + ' of those weeks is already booked. A plan is taken as a whole, so ' +
            'move the time, or ask an admin about the week in the way.'
          : 'Every one of those ' + f.weeks + ' weeks is free.', n ? 'bad' : 'good');
}
function bookSeries(){
  const f = S.plan, room = roomById(f.room);
  const from = toMin(f.from), to = toMin(f.to);
  /* A term is booked whole or not at all. Half a plan is worse than none:
     the group turns up on a week that was quietly dropped.                 */
  const clashing = (f.preview || []).filter(o => o.clash);
  if (clashing.length){
    toast('Not booked. ' + clashing[0].date + ' is already taken by ' + clashing[0].clash +
          ', and a plan only goes through if every week of it is free.', 'bad');
    return;
  }
  const skipped = [];
  const sr = { id:++S.uid, room:room.id, dept:f.dept, weekday:f.weekday, from, to,
               startDay:f.startDay, weeks:f.weeks, by:S.user.name, skipped };
  SERIES.push(sr);
  // week 1 is this sample day, so it becomes a real booking too
  if (skipped.indexOf(0) < 0 && f.weekday === 'Wednesday'){
    BOOKINGS.push({ id:++S.uid, room:room.id, from, to, dept:f.dept, by:S.user.name,
                    status: needsApproval() ? 'pending' : 'booked', series:sr.id, repeat:'weekly',
                    approvedBy: needsApproval() ? undefined : S.user.name });
  }
  if (needsApproval()){
    REQUESTS.unshift({ id:++S.uid, room:room.id, when:f.weekday + 's, from ' + occurrenceDate(f.startDay, 0),
                       from, to, dept:f.dept, by:S.user.name, status:'processing', note:'', series:sr.id,
                       detail:'A scheduled plan: every ' + f.weekday + ' for ' + (f.weeks - skipped.length) +
                              ' weeks, starting ' + occurrenceDate(f.startDay, 0) + '.' });
  }
  const booked = f.weeks - skipped.length;
  queueEmail('series', S.user.name,
    'Planned: ' + room.name + ' every ' + f.weekday + ' for ' + booked + ' weeks',
    room.name + ' is booked for ' + f.dept + ' every ' + f.weekday + ', ' + hhmm(from) + '\u2013' + hhmm(to) +
    '.\n\nFirst week: ' + occurrenceDate(f.startDay, 0) + '\nWeeks booked: ' + booked +
    (skipped.length ? '\nWeeks skipped because the room was taken: ' + skipped.map(i => occurrenceDate(f.startDay, i)).join(', ') : '') +
    '\n\nA reminder still goes out before each week, and each week still has to be checked in at the door.' + signature);
  S.plan.preview = null;
  armDeadlines(); render();
  toast(needsApproval()
    ? room.name + ': ' + booked + ' week' + (booked === 1 ? '' : 's') + ' sent to the office for approval.'
    : room.name + ' booked for ' + booked + ' week' + (booked === 1 ? '' : 's') + '.', 'good');
}
function endSeries(id){
  const i = SERIES.findIndex(x => x.id === id); if (i < 0) return;
  const sr = SERIES[i];
  if (!isAdmin() && sr.by !== S.user.name){ toast('Only an admin can end somebody else\u2019s plan.', 'bad'); return; }
  SERIES.splice(i, 1);
  for (let j = BOOKINGS.length - 1; j >= 0; j--) if (BOOKINGS[j].series === id) BOOKINGS.splice(j, 1);
  render();
  toast('Plan ended. Every week in it is free for somebody else.', 'good');
}
function toggleWeek(id, week){
  const sr = SERIES.find(x => x.id === id); if (!sr) return;
  sr.skipped = sr.skipped || [];
  const at = sr.skipped.indexOf(week);
  if (at >= 0) sr.skipped.splice(at, 1); else sr.skipped.push(week);
  render();
  toast(at >= 0 ? 'Week put back into the plan.' : 'That week is dropped. The rest of the plan carries on.', 'good');
}

/* ---------- an admin can put a mark right ----------
   A room the group was in, where the code would not scan, is marked attended
   by an admin. The record says who decided it.                              */
function markAttended(id){
  const b = BOOKINGS.find(x => x.id === id);
  if (!b || !isAdmin()) return;
  b.status = 'in-use';
  b.checkInAt = b.from;
  b.markedBy = S.user.name;
  delete b.deadlineMs; delete b.warned;
  queueEmail('change', b.by, 'Marked attended: ' + roomById(b.room).name,
    roomById(b.room).name + ' on ' + S.dayLabel + ' (' + b.dept + ', ' + hhmm(b.from) + '\u2013' + hhmm(b.to) +
    ') is now marked attended. ' + S.user.name + ' made that decision, and the reports will show it.' + signature);
  render();
  toast('Marked attended. ' + S.user.name + ' is recorded as the person who decided it.', 'good');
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
  const room = $('e-room').value, from = toMin($('e-from').value), to = toMin($('e-to').value), dept = $('e-dept').value.trim();
  if (to <= from){ toast('The end time has to be after the start.', 'bad'); return; }
  if (!mayBook(roomById(room), dept)){ toast(roomById(room).name + ' is ' + mayLine(roomById(room)).toLowerCase() + '.', 'bad'); return; }
  const c = clashFor(room, from, to, id);
  if (c){ toast('Refused — ' + c.dept + ' already has ' + roomById(room).name + '.', 'bad'); return; }
  Object.assign(b, { room, from, to, dept });
  bookingEmail('change', b, 'An admin moved your booking.');
  armDeadlines(); closeModal(); render();
  toast('Moved to ' + roomById(room).name + ', ' + hhmm(from) + '–' + hhmm(to) + '. The old slot is free.', 'good');
}
function addRoomModal(){
  openModal('<h2>Add a room</h2>' +
    '<div class="grid-form">' +
      '<label class="field">Name<input id="n-name" placeholder="Room 6"></label>' +
      '<label class="field">Seats<input id="n-seats" type="number" value="20" min="1"></label>' +
      '<label class="field">Facilities<input id="n-fac" placeholder="screen"></label>' +
      '<label class="field">Who may book<select id="n-may">' +
        '<option value="any">Any group leader</option><option value="admins">Admins only</option>' +
        '<option value="depts">Certain departments</option></select></label>' +
      '<label class="field">Departments<input id="n-depts" placeholder="Kids, Youth"></label>' +
    '</div>' +
    '<p class="dim">Every booking of it will wait for an admin, like every other room.</p>' +
    '<div class="row"><button class="btn" id="btn-saveroom">Add it</button>' +
    '<button class="btn ghost" data-closemodal="1">Cancel</button></div>');
}
/* ---------- deleting a booking ----------
   The one thing in the portal that cannot be undone, so it is always asked
   first, and it always says exactly what is about to go.                   */
function confirmDelete(ids){
  if (!isAdmin()){ toast('Only an admin can delete a booking.', 'bad'); return; }
  const day = S.regDay || TODAY_ISO;
  const rows = bookingsOn(day).filter(b => ids.indexOf(b.id) >= 0);
  if (!rows.length){ toast('Nothing selected.', 'bad'); return; }
  const list = rows.slice(0, 6).map(b =>
    '<div class="dt"><span>' + hhmm(b.from) + '–' + hhmm(b.to) + '</span><b>' +
    esc(roomById(b.room).name) + ' · ' + esc(b.dept) + ' <span class="dim">' + esc(b.by) + '</span></b></div>').join('');
  openModal('<h2>Delete ' + rows.length + ' booking' + (rows.length === 1 ? '' : 's') + '?</h2>' +
    '<p class="muted">From ' + esc(longDate(day)) + '. This cannot be undone, and the room goes back to ' +
    'free for anybody.</p>' +
    '<div class="dtgrid">' + list + '</div>' +
    (rows.length > 6 ? '<p class="dim">and ' + (rows.length - 6) + ' more</p>' : '') +
    '<div class="row"><button class="btn danger" data-dodelete="' + rows.map(b => b.id).join(',') + '">' +
    'Delete ' + (rows.length === 1 ? 'it' : 'them') + '</button>' +
    '<button class="btn ghost" data-closemodal="1">Keep ' + (rows.length === 1 ? 'it' : 'them') + '</button></div>');
}
function doDelete(ids){
  const n = deleteBookings(ids);
  ids.forEach(id => { delete S.regSel[id]; if (S.regOpen === id) S.regOpen = null; });
  closeModal(); armDeadlines(); render();
  toast(n + ' booking' + (n === 1 ? '' : 's') + ' deleted. The room is free for anybody now.', 'bad');
}

/* Taking a room out of the building. Anything already booked into it would be
   left pointing at nothing, so that is counted first and said out loud.    */
function confirmRoomDelete(id){
  const r = roomById(id);
  if (!r) return;
  if (!isAdmin()){ toast('Only an admin can remove a room.', 'bad'); return; }
  if (ROOMS.length === 1){ toast('That is the last room. The portal needs one.', 'bad'); return; }
  const today = BOOKINGS.filter(b => b.room === id && b.status !== 'released').length;
  const later = LATER.filter(b => b.room === id).length;
  const asked = REQUESTS.filter(q => q.room === id && q.status === 'processing').length;
  openModal('<h2>Remove ' + esc(r.name) + '?</h2>' +
    '<p class="muted">The room goes off every list, and off the door codes. This cannot be undone.</p>' +
    (today + later + asked
      ? '<div class="note bad"><strong>It is not empty.</strong> ' +
        [today ? today + ' booked today' : '', later ? later + ' later this week' : '',
         asked ? asked + ' still waiting for an answer' : ''].filter(Boolean).join(', ') +
        '. All of it goes with the room, and the people who booked it are not told automatically.</div>'
      : '<div class="note good">Nothing is booked into it.</div>') +
    '<div class="row"><button class="btn danger" data-dodelroom="' + r.id + '">Remove ' + esc(r.name) + '</button>' +
    '<button class="btn ghost" data-closemodal="1">Keep it</button></div>');
}
function doRoomDelete(id){
  const r = roomById(id);
  if (!r || !isAdmin()) return;
  const ids = BOOKINGS.filter(b => b.room === id).map(b => b.id)
    .concat(LATER.filter(b => b.room === id).map(b => b.id));
  deleteBookings(ids);
  REQUESTS = REQUESTS.filter(q => q.room !== id);
  SERIES = SERIES.filter(sr => sr.room !== id);
  ROOMS = ROOMS.filter(x => x.id !== id);
  if (S.openRoom === id) S.openRoom = null;
  if (S.openCode === id) S.openCode = null;
  closeModal(); armDeadlines(); render();
  toast(r.name + ' removed, with ' + ids.length + ' booking' + (ids.length === 1 ? '' : 's') + '.', 'bad');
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
    return [ b.when || longDate(day), roomById(b.room).name, b.dept, b.by, b.holder || '',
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

/* ---------- which departments run a room ---------- */
function openDeptPicker(roomId){
  const r = roomById(roomId);
  if (!r || !isAdmin()) return;
  openModal(deptPickerHTML(r));
}
function saveDepts(roomId){
  const r = roomById(roomId);
  if (!r || !isAdmin()) return;
  const picked = Array.prototype.slice
    .call(document.querySelectorAll('[data-dept]'))
    .filter(b => b.checked)
    .map(b => b.dataset.dept);
  const written = noteDepartment(($('dept-new') || {}).value);
  if (written && !picked.some(p => p.toLowerCase() === written.toLowerCase())) picked.push(written);
  if (!picked.length){
    toast('Tick at least one department, or choose a different answer to \u201Cwho may ask\u201D.', 'bad');
    return;
  }
  r.may = picked;
  closeModal(); saveState(); render();
  toast(r.name + ': ' + picked.join(', ') + '.', 'good');
}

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
  const room = r.photos || (r.photos = []);
  const space = MAX_ROOM_PHOTOS - room.length;
  if (space <= 0){
    toast(r.name + ' already has ' + MAX_ROOM_PHOTOS + ' photographs. Remove one first.', 'bad');
    return;
  }
  const take = Array.prototype.slice.call(files, 0, space);
  let added = 0;
  for (const f of take){
    try { room.push(await shrinkPhoto(f)); added++; }
    catch (e){ toast(f.name + ' ' + e.message + '.', 'bad'); }
  }
  if (!added) return;
  /* The store has a ceiling, and a silent failure would lose the lot on the
     next refresh — so a picture too many is handed back straight away.      */
  try { localStorage.setItem('spurgeons-portal-probe', JSON.stringify(snapshot())); localStorage.removeItem('spurgeons-portal-probe'); }
  catch (e){
    room.splice(room.length - added, added);
    redrawPhotos();
    toast('There is no room left in this browser for that. Remove a photograph somewhere first.', 'bad');
    return;
  }
  saveState(); redrawPhotos(); render();
  toast(added + ' photograph' + (added === 1 ? '' : 's') + ' added to ' + r.name + '.', 'good');
}

function dropPhoto(roomId, at){
  const r = roomById(roomId);
  if (!r || !isAdmin() || !r.photos) return;
  r.photos.splice(at, 1);
  if (!r.photos.length) delete r.photos;
  S.photoAt = Math.max(0, at - 1);
  saveState(); redrawPhotos(); render();
  toast('Photograph removed from ' + r.name + '.', 'bad');
}

/* ---------- printing ---------- */
function printCodes(only){
  const list = only ? [roomById(only)] : ROOMS;
  $('printsheet').innerHTML = list.map(r =>
    '<div class="pcard"><h2>' + esc(r.name) + '</h2>' +
    '<div class="qrbox" data-printqr="' + r.id + '"></div>' +
    '<p>Scan this when you arrive, to confirm you are using ' + esc(r.name) + '.<br>' +
    'If nobody scans within ' + S.graceMin + ' minutes, the room goes back to free.</p>' +
    '<p style="font-size:.8rem">Spurgeons Portal · Kharis Seats</p></div>').join('');
  // a card is printed once, so it carries the room's permanent token, never the minute
  $('printsheet').querySelectorAll('[data-printqr]').forEach(el => makeQR(el, cardPayloadFor(el.dataset.printqr), 190));
  setTimeout(() => window.print(), 120);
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

/* ---------- sign in ---------- */
function signinMsg(html){ $('signin-msg').innerHTML = html || ''; }
function resetSignin(){
  $('step-email').hidden = false; $('step-code').hidden = true; $('step-pass').hidden = true;
  $('in-pass').value = '';
  [0,1,2,3,4,5].forEach(i => { $('c' + i).value = ''; });
  signinMsg(''); S.pending = null;
}
function askForCode(acc, second){
  $('step-email').hidden = true; $('step-pass').hidden = true; $('step-code').hidden = false;
  $('code-sub').textContent = second
    ? 'Second step — we texted a 6-digit code to the mobile on your account'
    : 'We texted a 6-digit code to the contact on your account';
  ['4','9','2','1','7','3'].forEach((d,i) => { $('c' + i).value = d; });
  $('c5').focus();
}
function doSignIn(acc){
  S.user = acc;
  /* They scanned a door code and were sent here to sign in. Finish that scan,
     unless they took so long that the code behind it has gone stale.       */
  if (S.pendingScan){
    const q = S.pendingScan; S.pendingScan = null;
    history.replaceState(null, '', location.pathname);
    armDeadlines();
    show('screen-app');
    const ok = scanConfirm(q.room, q.code, false);
    S.page = ok ? 'myday' : (navFor()[0][0]);
    render();
    if (!ok) toast('Signed in. Scan the code by the door again — it changes every minute.', '');
    return;
  }
  // whatever is open for check-in has already had its email
  BOOKINGS.filter(b => b.by === acc.name && checkInOpen(b)).forEach(b => bookingEmail('checkin', b));
  S.page = S.inviteBooking ? 'invite' : navFor()[0][0];
  armDeadlines();
  show('screen-app');
  render();
  toast('Signed in as ' + acc.name + ' · ' + ROLE_LABEL[acc.role] + (acc.demo ? ' (demo account)' : ''), 'good');
}

/* ---------- events ---------- */
document.addEventListener('click', e => {
  const ak = e.target.closest('[data-askroom]');
  if (ak){
    const r = roomById(ak.dataset.askroom);
    // a member asks on their own screen; a leader has one request screen, the same one they book on
    const page = S.user && S.user.role === 'member' ? 'ask' : 'book';
    if (page === 'ask') S.ask = Object.assign({}, S.ask, { room:r.id, typedRoom:r.name });
    else S.form = Object.assign({}, S.form, { room:r.id, typedRoom:r.name });
    S.askResult = null; S.bookResult = null; S.openRoom = null; go(page);
    toast('Asking for ' + r.name + ' \u2014 say when, and what it is for.');
    return;
  }
  const t = e.target.closest('button');
  if (e.target.id === 'navscrim'){ closeDrawer(); return; }
  if (e.target.dataset && e.target.dataset.backdrop){ closeModal(); return; }
  if (!t) return;
  const d = t.dataset;

  if (d.demo){ $('in-email').value = d.demo; signinMsg(''); $('btn-send').click(); return; }
  if (d.signin){ show('screen-signin'); resetSignin(); $('in-email').focus(); return; }
  /* A wrong address, or the wrong demo account, should not need a page reload */
  if (d.signinback){ resetSignin(); $('in-email').focus(); $('in-email').select(); return; }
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
  if (d.approvelater){ const b = LATER.find(x => x.id === +d.approvelater); if (b){ b.status = 'booked';
      toast(roomById(b.room).name + ' approved for ' + b.dept + '.', 'good'); render(); } return; }
  if (d.declinelater){ const i = LATER.findIndex(x => x.id === +d.declinelater);
      if (i >= 0){ const b = LATER.splice(i,1)[0]; toast(b.dept + ' told their request was declined.', 'bad'); render(); } return; }
  if (d.regopen){ S.regOpen = (S.regOpen === +d.regopen) ? null : +d.regopen; render(); return; }
  if (d.regdel){ confirmDelete([+d.regdel]); return; }
  if (d.delroom){ confirmRoomDelete(d.delroom); return; }
  if (d.dodelroom){ doRoomDelete(d.dodelroom); return; }
  if (d.calday){
    S.calDay = (d.calday === TODAY_ISO) ? null : d.calday;
    render(); return;
  }
  if (d.pickday){
    // the same month grid serves both pages; it lands wherever it was opened
    if (S.page === 'calendar') S.calDay = (d.pickday === TODAY_ISO) ? null : d.pickday;
    else { S.regDay = (d.pickday === TODAY_ISO) ? null : d.pickday; S.reg.limit = PAGE; }
    S.pickMonth = d.pickday.slice(0,7) + '-01';
    render(); return;
  }
  if (d.pickmonth){ S.pickMonth = d.pickmonth; render(); return; }
  if (d.pickopen){
    S.pickOpen = !S.pickOpen;
    S.pickMonth = ((S.page === 'calendar' ? S.calDay : S.regDay) || TODAY_ISO).slice(0,7) + '-01';
    render(); return;
  }
  if (d.pickdepts){ openDeptPicker(d.pickdepts); return; }
  if (d.savedepts){ saveDepts(d.savedepts); return; }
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
          ? 'Nobody checked in, so ' + roomById(b.room).name + ' went back to free. There is nothing to ' +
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

  switch (t.id){
    case 'btn-send': {
      const acc = accountFor($('in-email').value);
      if (!acc){
        signinMsg('<div class="note bad">No account with that address. An Owner can add you on the People screen. ' +
          'To look round the portal, use the demo account above.</div>');
        return;
      }
      S.pending = acc; signinMsg('');
      if (acc.method === 'password'){ $('step-email').hidden = true; $('step-pass').hidden = false; $('in-pass').focus(); }
      else askForCode(acc, false);
      break;
    }
    case 'btn-pass': {
      const acc = S.pending;
      if (!acc) { resetSignin(); return; }
      if ($('in-pass').value !== acc.password){
        signinMsg('<div class="note bad">That password is not right.</div>'); return;
      }
      signinMsg(''); askForCode(acc, true);
      break;
    }
    case 'btn-again': toast('A new code has been sent.'); break;
    case 'btn-verify': {
      const code = [0,1,2,3,4,5].map(i => $('c' + i).value).join('');
      if (code.length < 6){ signinMsg('<div class="note bad">Type all six digits.</div>'); return; }
      if (!S.pending){ resetSignin(); return; }
      doSignIn(S.pending);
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
      stopCamera(); closeDrawer(); S.user = null; S.pending = null;
      S.inviteBooking = null; location.hash = '';
      saveState();                 // the bookings stay; only who is signed in goes
      resetSignin(); show('screen-signin');
      break;
    case 'btn-closecal':
      location.hash = '';
      if (S.user){ show('screen-app'); render(); } else { resetSignin(); show('screen-signin'); }
      break;
    case 'btn-leavefoyer': show('screen-app'); render(); break;
    case 'btn-check': tryBook(); break;
    case 'btn-ask': sendAsk(); break;
    case 'btn-checkplan': checkPlan(); break;
    case 'btn-bookseries': bookSeries(); break;
    case 'btn-exportreg': exportRegister(); break;
    case 'btn-camera': startCamera(); break;
    case 'btn-stopcam': stopCamera(); break;
    case 'btn-printcodes': printCodes(null); break;
    case 'btn-addroom': addRoomModal(); break;
    case 'btn-reset':
      openModal('<h2>Start the sample day again?</h2>' +
        '<p class="muted">Every booking, request, plan and room goes back to the way the portal ' +
        'was delivered, and anything you have changed since is lost. It cannot be undone.</p>' +
        '<div class="row"><button class="btn danger" id="btn-doreset">Start again</button>' +
        '<button class="btn ghost" data-closemodal="1">Keep what I have</button></div>');
      break;
    case 'btn-doreset':
      forgetState();
      location.hash = '';
      location.reload();
      break;
    case 'btn-saveroom': {
      const name = ($('n-name').value || '').trim();
      if (!name){ toast('Give the room a name.', 'bad'); return; }
      const mayKind = $('n-may').value;
      const depts = ($('n-depts').value || '').split(',').map(x => x.trim()).filter(Boolean);
      ROOMS.push({ id:'x' + (++S.uid), name, seats:+$('n-seats').value || 10,
        facilities: ($('n-fac').value || '').trim() || '—',
        may: mayKind === 'depts' ? (depts.length ? depts : ['Kids']) : mayKind });
      closeModal(); render(); toast(name + ' added. It is bookable straight away.', 'good');
      break;
    }
    case 'btn-export': exportRegister(); break;
  }
});

document.addEventListener('change', e => {
  const d = e.target.dataset || {};
  if (d.addphotos){ addPhotos(d.addphotos, e.target.files); e.target.value = ''; return; }
  if (['f-room','f-dept','f-day','f-from','f-to','f-holder','f-repeat'].includes(e.target.id)){
    readForm(); S.bookResult = null;
    if (['f-room','f-dept','f-holder'].includes(e.target.id)) return;   // keep the caret where it is
    render(); return;
  }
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
  if (e.target.id === 'f-grace'){
    S.graceMin = +e.target.value; armDeadlines(); render();
    toast('Grace period set to ' + S.graceMin + ' minutes for the whole building.', 'good'); return;
  }
  if (d.may){
    const r = roomById(d.may); const v = e.target.value;
    /* Choosing "certain departments" used to pick two at random on somebody's
       behalf. It asks instead, and nothing changes until they say so.      */
    if (v === 'depts'){ openDeptPicker(r.id); return; }
    r.may = v;
    render(); toast(r.name + ': ' + mayLine(r) + '.', 'good'); return;
  }
});

document.addEventListener('input', e => {
  if (e.target.id === 'r-q'){ S.reg.q = e.target.value; S.reg.limit = PAGE; render(); return; }
  if (/^c[0-5]$/.test(e.target.id || '') && e.target.value){
    const next = $('c' + (+e.target.id[1] + 1)); if (next) next.focus();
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
  }
});
document.addEventListener('submit', e => e.preventDefault());

/* ---------- tickers ---------- */
setInterval(() => {
  // the grace period: a warning first, then the release
  let dirty = false;
  BOOKINGS.filter(b => b.deadlineMs).forEach(b => {
    const left = graceLeft(b);
    if (!b.warned && left <= warnMinutes() * 60 && left > 0){
      b.warned = true; dirty = true;
      const room = roomById(b.room).name;
      bookingEmail('warning', b);
      if (S.user && (b.by === S.user.name || b.holder === S.user.name || isAdmin()))
        toast(room + ' frees itself in ' + warnMinutes() + ' minutes unless somebody scans.', 'bad');
    }
    if (left === 0 && b.status === 'booked'){
      b.status = 'released'; delete b.deadlineMs; dirty = true;
      const room = roomById(b.room).name;
      bookingEmail('released', b);
      toast(room + ' was released — nobody scanned within ' + S.graceMin +
            ' minutes. It is free for anybody now.', 'bad');
    }
  });
  if (dirty){ render(); return; }
  document.querySelectorAll('[data-countdown]').forEach(el => {
    const b = BOOKINGS.find(x => x.id === +el.dataset.countdown);
    el.textContent = graceLeftText(b);
  });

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

/* Whatever was done last time, picked up where it was left — including who
   was signed in, so refresh does not sign you out either.                   */
const restored = loadState();
if (restored){ S.user = restored; armDeadlines(); }

/* Two links reach the portal from outside: an invite, and the shared
   calendar. Anything else lands on the sign-in page — there is no front page
   to read first.                                                           */
function route(){
  if (openScanFromHash()) return;
  if (openInviteFromHash()) return;
  if (openCalendarFromHash()) return;
  if (S.user){ show('screen-app'); render(); } else { show('screen-signin'); }
}
window.addEventListener('hashchange', route);
route();
