

const API = (function () {

  const LIVE = 'https://kharis-seats-api.itadmin-a94.workers.dev';
  const LOCAL = 'http://localhost:8787';

  /* Which API the page is talking to.
   *
   * On localhost it is the one running on this machine, which is what you
   * want while changing it. But the church's database sits behind port 6543,
   * and a network that blocks that port leaves the local API unable to reach
   * it at all — the page loads and nothing on it works, which looks like a
   * broken portal rather than a blocked port.
   *
   * So localhost can be pointed at the live API instead: open the page with
   * ?api=live, and it is remembered until ?api=local puts it back. Nothing is
   * automatic and nothing is silent — the choice is made in the address bar,
   * and the footer says which one is answering.
   *
   * It is no more dangerous than the usual arrangement: the local API writes
   * to the live church database too. It is the same building either way.
   */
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

  /* The pass this browser is signed in with. Kept in memory as well, so a
     browser that refuses storage still works for as long as the tab is open
     — a nuisance between visits, never a lost booking. */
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

 
  /* The devices this browser has already answered a code on, one per address.
   *
   * It used to be a single token, whoever signed in last. Which meant that
   * anybody who signs in as more than one person on the same machine — the
   * office testing what a member sees, most of all — threw away their own
   * token every time they swapped, and was asked for a code again on the way
   * back. The token belongs to a person as well as to a device, so it is
   * kept against the address that earned it.
   *
   * The token is no use to anybody else: the API checks it is this person's
   * and still live before it skips the code.
   */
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

  // For a lost laptop: every address this browser had been trusted for.
  function forgetKnown() {
    knownMap = {};
    try { localStorage.removeItem(KNOWN); localStorage.removeItem(KNOWN_OLD); }
    catch (e) { /* nothing was kept anyway */ }
  }

  
  async function call(method, path, body) {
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
    editRoom: (slug, r) => call('PATCH', '/rooms/' + slug, r),
    addPerson: p => call('POST', '/people', p),
    editPerson: (id, p) => call('PATCH', '/people/' + id, p),
    removePerson: id => call('DELETE', '/people/' + id),
    setPassword: (id, password) => call('POST', '/people/' + id + '/password', { password }),
    addDepartment: name => call('POST', '/departments', { name }),
    editDepartment: (id, d) => call('PATCH', '/departments/' + id, d),
    saveSettings: s => call('PATCH', '/settings', s),
    emails: limit => call('GET', '/emails?limit=' + (limit || 50)),
    logs: (kind, room) => call('GET', '/logs?kind=' + encodeURIComponent(kind || 'all') +
      (room ? '&room=' + encodeURIComponent(room) : '')),

   
    shareCalendar: scope => call('POST', '/share/calendar', scope || {}),
    shareInvite: id => call('POST', '/bookings/' + id + '/invite', {}),
    myLinks: () => call('GET', '/share/links'),
    stopLink: token => call('POST', '/shared/' + token + '/revoke', {}),

  
    doorCodes: () => call('GET', '/door-codes'),
    doorCards: () => call('GET', '/door-cards'),
    printCard: slug => call('POST', '/rooms/' + slug + '/card', {}),
    stopCard: slug => call('DELETE', '/rooms/' + slug + '/card'),

    /* Which building this page is actually talking to. Only ever asked on
       localhost, where it is a real question. */
    where: () => ({ base, local: onThisMachine }),
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = API;
