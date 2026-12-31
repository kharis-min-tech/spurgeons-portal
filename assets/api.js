

const API = (function () {

  const LIVE = 'https://kharis-seats-api.itadmin-a94.workers.dev';
  const LOCAL = 'http://localhost:8787';

 
  const WHICH = 'kharis-seats-api-choice';
  const base = (function () {
    const here = (typeof location !== 'undefined' && location.hostname) || '';
    const onThisMachine = here === 'localhost' || here === '127.0.0.1' || here === '';
    if (!onThisMachine) return LIVE;

    let asked = null;
    try {
      const q = new URLSearchParams(location.search).get('api');
      if (q === 'live' || q === 'local') {
        asked = q;
        localStorage.setItem(WHICH, q);
      } else {
        asked = localStorage.getItem(WHICH);
      }
    } catch (e) { /* a private window, or storage turned off */ }

    return asked === 'live' ? LIVE : LOCAL;
  })();

  const PASS = 'kharis-seats-pass';
  const onThisMachine = base === LOCAL;

 
  let inMemory = null;
  function pass(value) {
    if (value !== undefined) {
      inMemory = value;
      try { value === null ? localStorage.removeItem(PASS) : localStorage.setItem(PASS, value); }
      catch (e) { /* nothing kept between visits, which is a nuisance, not a fault */ }
      return value;
    }
    if (inMemory !== null) return inMemory;
    try { return (inMemory = localStorage.getItem(PASS)); } catch (e) { return null; }
  }

 
 
  const KNOWN = 'kharis-seats-known-devices';
  const KNOWN_OLD = 'kharis-seats-known-device';

  const address = e => String(e || '').trim().toLowerCase();

  let knownMap = null;
  function allKnown() {
    if (knownMap) return knownMap;
    knownMap = {};
    try {
      const raw = localStorage.getItem(KNOWN);
      const held = raw ? JSON.parse(raw) : null;
      if (held && typeof held === 'object' && !Array.isArray(held)) knownMap = held;
      // the single-token version this replaced; it cannot say whose it was
      localStorage.removeItem(KNOWN_OLD);
    } catch (e) { knownMap = {}; }
    return knownMap;
  }

  // A browser that refuses storage just gets asked for a code each time.
  function known(email, value) {
    const key = address(email);
    const held = allKnown();
    if (value === undefined) return (key && held[key]) || null;
    if (!key) return null;
    if (value === null) delete held[key]; else held[key] = value;
    try { localStorage.setItem(KNOWN, JSON.stringify(held)); }
    catch (e) { /* asked for a code every time, then */ }
    return value;
  }

 
  function forgetKnown() {
    knownMap = {};
    try { localStorage.removeItem(KNOWN); localStorage.removeItem(KNOWN_OLD); }
    catch (e) { /* nothing was kept anyway */ }
  }

  
  /* What is on its way. `watch.sending` runs when something is being saved, and
     `watch.quiet` once that and the reading that follows it have all come back,
     so a screen can say so without every button having to. */
  const watch = { sending() {}, quiet() {} };
  let onTheWay = 0;
  async function call(method, path, body) {
    onTheWay++;
    if (method !== 'GET') watch.sending();
    try { return await ask(method, path, body); }
    finally {
      onTheWay--;
      setTimeout(() => { if (!onTheWay) watch.quiet(); }, 0);
    }
  }

  async function ask(method, path, body) {
    const token = pass();
    let res;
    try {
      res = await fetch(base + path, {
        method,
        headers: Object.assign(
          body ? { 'content-type': 'application/json' } : {},
          token ? { authorization: 'Bearer ' + token } : {}),
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch (e) {
      const err = new Error('The portal cannot reach the church’s system. Check the connection.');
      err.offline = true;
      throw err;
    }

    let out = {};
    try { out = await res.json(); } catch (e) { /* an answer with no body */ }

    if (!res.ok) {
      const err = new Error(out.message || 'Something went wrong.');
      err.status = res.status;
      err.body = out;
     
      if (res.status === 401 && token) { pass(null); err.signedOut = true; }
      throw err;
    }
    return out;
  }

  return {
    base,
    pass,
    known,
    forgetKnown,
    signedIn: () => Boolean(pass()),
    call,
    watch,

    get:   (p)    => call('GET', p),
    post:  (p, b) => call('POST', p, b || {}),
    patch: (p, b) => call('PATCH', p, b || {}),

    waysIn: () => call('GET', '/auth/ways'),
    kharisSignIn(returnTo) {
      const to = base + '/auth/sso/start' +
                 (returnTo ? '?return_to=' + encodeURIComponent(returnTo) : '');
      location.assign(to);
    },

    beginSignIn: email => call('POST', '/auth/begin', { email, remember: known(email) }),
    givePassword: (email, password) =>
      call('POST', '/auth/password', { email, password, remember: known(email) }),
    sendAgain: email => call('POST', '/auth/again', { email }),
    async giveCode(email, code) {
      const out = await call('POST', '/auth/verify', { email, code });
      pass(out.token);
      // A code answered here is a code not asked for again, on this device,
      // for this address.
      if (out.remember) known(email, out.remember);
      return out.person;
    },
    async signOut(everywhere) {
      try { await call('POST', '/auth/signout', { everywhere: everywhere === true }); }
      catch (e) { /* going is going, whether or not the API heard */ }
      pass(null);
      
      if (everywhere === true) forgetKnown();
    },
    whoAmI: () => call('GET', '/auth/me'),

 
    state: (from, to) => call('GET', '/state' +
      (from && to ? '?from=' + encodeURIComponent(from) + '&to=' + encodeURIComponent(to) : '')),

    /* ---- bookings -------------------------------------------------------- */
    book: b => call('POST', '/bookings', b),
    changeBooking: (id, b) => call('PATCH', '/bookings/' + id, b),
    checkIn: (id, b) => call('POST', '/bookings/' + id + '/check-in', b || {}),
    openRoom: (slug, b) => call('POST', '/rooms/' + encodeURIComponent(slug) + '/open', b || {}),
    release: (id, b) => call('POST', '/bookings/' + id + '/release', b || {}),
    cancelBooking: (id, b) => call('POST', '/bookings/' + id + '/cancel', b || {}),
    approve: (id, b) => call('POST', '/bookings/' + id + '/approve', b || {}),
    decline: (id, b) => call('POST', '/bookings/' + id + '/decline', b || {}),
    historyOf: id => call('GET', '/bookings/' + id + '/history'),

    /* ---- requests -------------------------------------------------------- */
    ask: q => call('POST', '/requests', q),
    ruleRequest: (id, q) => call('PATCH', '/requests/' + id, q),
    withdraw: (id, q) => call('POST', '/requests/' + id + '/withdraw', q || {}),

    /* ---- coming in to pray ------------------------------------------------
       Not a booking. Nobody approves it and nothing is held against anybody
       else — see api/src/routes_prayer.js. */
    pray: p => call('POST', '/prayer', p),
    changePrayer: (id, p) => call('PATCH', '/prayer/' + id, p),
    stopPraying: (id, p) => call('POST', '/prayer/' + id + '/cancel', p || {}),
    approvePrayer: (id, p) => call('POST', '/prayer/' + id + '/approve', p || {}),
    declinePrayer: (id, p) => call('POST', '/prayer/' + id + '/decline', p || {}),

    /* ---- a term at a time ------------------------------------------------ */
    previewSeries: p => call('POST', '/recurring/preview', p),
    bookSeries: p => call('POST', '/recurring', p),
    endSeries: (id, b) => call('POST', '/recurring/' + id + '/cancel', b || {}),

    /* ---- the office ------------------------------------------------------ */
    addRoom: r => call('POST', '/rooms', r),
    deleteRoom: id => call('DELETE', '/rooms/' + id),
    editRoom: (slug, r) => call('PATCH', '/rooms/' + slug, r),
    setPassword: (id, password) => call('POST', '/people/' + id + '/password', { password }),
    addDepartment: name => call('POST', '/departments', { name }),
    editDepartment: (id, d) => call('PATCH', '/departments/' + id, d),
    saveSettings: s => call('PATCH', '/settings', s),
    emails: limit => call('GET', '/emails?limit=' + (limit || 50)),
    logs: (kind, room, day) => call('GET', '/logs?kind=' + encodeURIComponent(kind || 'all') +
      (room ? '&room=' + encodeURIComponent(room) : '') +
      (day ? '&day=' + encodeURIComponent(day) : '')),
    /* Which days of a month have anything in the record, for the dots. */
    logDays: (month, kind, room) => call('GET', '/logs/days?month=' + encodeURIComponent(month) +
      '&kind=' + encodeURIComponent(kind || 'all') +
      (room ? '&room=' + encodeURIComponent(room) : '')),

   
    /* ---- the Utility log --------------------------------------------------
       The office only, every one of them. The API says so; this is only how
       the screen asks. */
    utilities: kind => call('GET', '/utilities' + (kind ? '?kind=' + encodeURIComponent(kind) : '')),
    addKind: name => call('POST', '/utilities/kinds', { name }),
    removeKind: slug => call('DELETE', '/utilities/kinds/' + encodeURIComponent(slug)),
    addSupplier: s => call('POST', '/utilities/suppliers', s),
    editSupplier: (id, s) => call('PATCH', '/utilities/suppliers/' + id, s),
    addMeter: m => call('POST', '/utilities/meters', m),
    removeMeter: id => call('DELETE', '/utilities/meters/' + id),
    removeSupplier: id => call('DELETE', '/utilities/suppliers/' + id),
    editMeter: (id, m) => call('PATCH', '/utilities/meters/' + id, m),
    addReading: r => call('POST', '/utilities/readings', r),
    editReading: (id, r) => call('PATCH', '/utilities/readings/' + id, r),
    addBill: b => call('POST', '/utilities/bills', b),
    editBill: (id, b) => call('PATCH', '/utilities/bills/' + id, b),

    shareCalendar: scope => call('POST', '/share/calendar', scope || {}),
    shareInvite: id => call('POST', '/bookings/' + id + '/invite', {}),
    myLinks: () => call('GET', '/share/links'),
    stopLink: token => call('POST', '/shared/' + token + '/revoke', {}),

  
    doorCodes: () => call('GET', '/door-codes'),
    doorCards: () => call('GET', '/door-cards'),
    printCard: slug => call('POST', '/rooms/' + slug + '/card', {}),
    stopCard: slug => call('DELETE', '/rooms/' + slug + '/card'),

    where: () => ({ base, local: onThisMachine }),
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = API;
