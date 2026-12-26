/* Spurgeons Hub — the plumbing every route shares.
 *
 * Answers, who is allowed to ask, and who is asking.
 */

/* The places the portal is served from. Anywhere else asking the API gets
 * nothing: a church booking system has no business answering a page somebody
 * else put up. New address, new line here. */
export const PORTAL_ORIGINS = [
  'https://spurgeons-portal.itadmin-a94.workers.dev',
  'http://localhost:8777',   // start.command
  'http://127.0.0.1:8777',
  'http://localhost:8787',   // wrangler dev, for poking at the API directly
];

export function corsHeaders(request) {
  const origin = request.headers.get('origin');
  if (!origin || !PORTAL_ORIGINS.includes(origin)) return {};
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-methods': 'GET, POST, PATCH, DELETE, OPTIONS',
    'access-control-allow-headers': 'content-type, authorization',
    'access-control-max-age': '86400',
    vary: 'origin',
  };
}

export const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body, null, 2), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      /* Never cached, anywhere. Not by Cloudflare's own edge, not by a
         browser, not by whatever sits between a church office and the
         internet. A cached answer here is somebody looking at yesterday's
         building and booking a room that is already taken — and it hides
         a deploy, which is how this was noticed. */
      'cache-control': 'no-store, no-cache, must-revalidate',
      pragma: 'no-cache',
      ...headers,
    },
  });

/* Something the person did wrong, said plainly. */
export const refuse = (message, status = 400, extra = {}) =>
  json({ ok: false, message, ...extra }, status);

/* What was sent, if it was sent as JSON and is an object. */
export async function bodyOf(request) {
  if (!/^application\/json/.test(request.headers.get('content-type') || '')) return {};
  try {
    const body = await request.json();
    return body && typeof body === 'object' && !Array.isArray(body) ? body : {};
  } catch {
    return {};
  }
}

/* The pass, out of the Authorization header. */
export function tokenFrom(request) {
  const header = request.headers.get('authorization') || '';
  const m = /^Bearer\s+([0-9a-f]{64})$/i.exec(header.trim());
  return m ? m[1].toLowerCase() : null;
}

/* The address asked for, tidied. '/health', '/health/' and '/Health' are
 * plainly the same request. */
export function routeOf(url) {
  const path = new URL(url).pathname.replace(/\/+$/, '') || '/';
  return path.toLowerCase();
}

export const isAdmin = who => !!who && (who.role === 'admin' || who.role === 'owner');

/* The onsite team. Ruth, 26 December: "a Viewer can see the bookings calendar
   (the onsite team) and a User make and cancel bookings." A viewer reads the
   building and asks for nothing: no booking, no request, no plan, no prayer
   sign-up. Everybody else above them books. */
export const isViewer = who => !!who && who.role === 'viewer';
export const mayBook = who => !!who && !isViewer(who);
