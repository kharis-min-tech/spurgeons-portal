/* Spurgeons Hub — talking to the Hub API.
 *
 * Everything the portal knows now comes from here. The screens hold no data of
 * their own: they ask for the building, draw it, and ask again after anything
 * changes. Two people on two phones see the same building, which is the whole
 * point of the exercise.
 *
 * The pass lives in this browser and nowhere else. It is sent on every request
 * and is what the API uses to work out who is asking — so the rules about who
 * may do what are kept on the other side of this file, where nobody can edit
 * them by opening the developer tools.
 */

const API = (function () {
  /* Where the API is. Running from a file or from localhost, it is the Worker
     on this machine; published, it is the Worker beside the portal. */
  const base = (function () {
    const here = (typeof location !== 'undefined' && location.hostname) || '';
    if (here === 'localhost' || here === '127.0.0.1' || here === '') return 'http://localhost:8787';
    return 'https://kharis-seats-api.itadmin-a94.workers.dev';
  })();

  const PASS = 'kharis-seats-pass';

  /* What this device was given for answering a code, so it is not asked for
     one again. Not a pass: it cannot be used to do anything in the Hub. All
     it does is save typing a code every morning, and the API will only take
     it for the person who earned it. See api/src/auth.js and migration 0019.

     Kept beside the pass, and deliberately NOT cleared by signing out — that
     is the whole point. Signing out 'everywhere', which is what somebody asks
     for when they have lost a phone, clears it and the API forgets it too. */
  const KNOWN = 'kharis-seats-known-device';

  /* The pass, kept where a refresh does not lose it. Browsers can refuse
     storage — a private window, or settings somebody has tightened — and the
     portal has to carry on working for the length of the visit rather than
     breaking. */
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

  /* The device's own token, kept the same careful way the pass is. A browser
     that refuses storage simply gets asked for a code each time, which is a
     nuisance and not a fault. */
  let knownInMemory = null;
  function known(value) {
    if (value !== undefined) {
      knownInMemory = value;
      try { value === null ? localStorage.removeItem(KNOWN) : localStorage.setItem(KNOWN, value); }
      catch (e) { /* asked for a code every time, then */ }
      return value;
    }
    if (knownInMemory !== null) return knownInMemory;
    try { return (knownInMemory = localStorage.getItem(KNOWN)); } catch (e) { return null; }
  }

  /* Ask the API something.
   *
   * Throws an Error carrying the API's own sentence, because every refusal the
   * API gives is already written for a person to read. There is nothing to add
   * here, and anything added would be worse.
   */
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
      // The pass has run out or been cancelled. Whoever is holding the screen
      // is signed out, which the portal handles rather than hiding.
      if (res.status === 401 && token) { pass(null); err.signedOut = true; }
      throw err;
    }
    return out;
  }

  return {
    base,
    pass,
    signedIn: () => Boolean(pass()),
    call,

    get:   (p)    => call('GET', p),
    post:  (p, b) => call('POST', p, b || {}),
    patch: (p, b) => call('PATCH', p, b || {}),

    /* ---- signing in with iKharis ----------------------------------------
       The Hub asks iKharis who somebody is, rather than asking them. The
       portal's part is small: find out whether it is set up, and send the
       person there. Everything that matters happens between the two servers. */
    waysIn: () => call('GET', '/auth/ways'),
    kharisSignIn(returnTo) {
      const to = base + '/auth/sso/start' +
                 (returnTo ? '?return_to=' + encodeURIComponent(returnTo) : '');
      location.assign(to);
    },

    /* ---- signing in ------------------------------------------------------
       Three steps, and the API decides which comes next rather than the
       screen guessing from the address. */
    beginSignIn: email => call('POST', '/auth/begin', { email, remember: known() }),
    givePassword: (email, password) =>
      call('POST', '/auth/password', { email, password, remember: known() }),
    sendAgain: email => call('POST', '/auth/again', { email }),
    async giveCode(email, code) {
      const out = await call('POST', '/auth/verify', { email, code });
      pass(out.token);
      // A code answered on this device is a code not asked for again.
      if (out.remember) known(out.remember);
      return out.person;
    },
    async signOut(everywhere) {
      try { await call('POST', '/auth/signout', { everywhere: everywhere === true }); }
      catch (e) { /* going is going, whether or not the API heard */ }
      pass(null);
      // Only a lost phone forgets the device. An ordinary sign-out does not,
      // or tomorrow morning is a code again.
      if (everywhere === true) known(null);
    },
    whoAmI: () => call('GET', '/auth/me'),

    /* ---- the building ---------------------------------------------------- */
    state: (from, to) => call('GET', '/state' +
      (from && to ? '?from=' + encodeURIComponent(from) + '&to=' + encodeURIComponent(to) : '')),

    /* ---- bookings -------------------------------------------------------- */
    book: b => call('POST', '/bookings', b),
    changeBooking: (id, b) => call('PATCH', '/bookings/' + id, b),
    checkIn: (id, b) => call('POST', '/bookings/' + id + '/check-in', b || {}),
    release: (id, b) => call('POST', '/bookings/' + id + '/release', b || {}),
    cancelBooking: (id, b) => call('POST', '/bookings/' + id + '/cancel', b || {}),
    approve: (id, b) => call('POST', '/bookings/' + id + '/approve', b || {}),
    decline: (id, b) => call('POST', '/bookings/' + id + '/decline', b || {}),
    historyOf: id => call('GET', '/bookings/' + id + '/history'),

    /* ---- requests -------------------------------------------------------- */
    ask: q => call('POST', '/requests', q),
    ruleRequest: (id, q) => call('PATCH', '/requests/' + id, q),
    withdraw: (id, q) => call('POST', '/requests/' + id + '/withdraw', q || {}),

    /* ---- a term at a time ------------------------------------------------ */
    previewSeries: p => call('POST', '/recurring/preview', p),
    bookSeries: p => call('POST', '/recurring', p),
    endSeries: (id, b) => call('POST', '/recurring/' + id + '/cancel', b || {}),

    /* ---- the office ------------------------------------------------------ */
    addRoom: r => call('POST', '/rooms', r),
    editRoom: (slug, r) => call('PATCH', '/rooms/' + slug, r),
    addPerson: p => call('POST', '/people', p),
    editPerson: (id, p) => call('PATCH', '/people/' + id, p),
    setPassword: (id, password) => call('POST', '/people/' + id + '/password', { password }),
    addDepartment: name => call('POST', '/departments', { name }),
    editDepartment: (id, d) => call('PATCH', '/departments/' + id, d),
    saveSettings: s => call('PATCH', '/settings', s),
    emails: limit => call('GET', '/emails?limit=' + (limit || 50)),

    /* ---- links that carry their own permission ---------------------------
       The token is made by the API, from real randomness, and kept there.
       The browser used to work these out for itself from a string printed in
       the page source, which meant anybody could produce the invite link for
       any booking, and the whole building's calendar link was a constant. */
    shareCalendar: scope => call('POST', '/share/calendar', scope || {}),
    shareInvite: id => call('POST', '/bookings/' + id + '/invite', {}),
    myLinks: () => call('GET', '/share/links'),
    stopLink: token => call('POST', '/shared/' + token + '/revoke', {}),

    /* ---- the door --------------------------------------------------------
       The office is told this minute's codes; a member is refused. The code
       itself is made and checked by the API, never here. */
    doorCodes: () => call('GET', '/door-codes'),
    doorCards: () => call('GET', '/door-cards'),
    printCard: slug => call('POST', '/rooms/' + slug + '/card', {}),
    stopCard: slug => call('DELETE', '/rooms/' + slug + '/card'),
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = API;
