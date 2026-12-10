/* Spurgeons Hub — photographs of the rooms.
 *
 * A photograph is a file. It is written once to R2, served by something built
 * to serve files, and cached by the browser for a year. The database keeps
 * the key, the kind of picture and the size — enough to find one, nothing
 * anybody has to stream.
 *
 * The key is its own permission. It is sixteen random bytes, so the address
 * of a photograph cannot be worked out from anything; whoever has the link
 * can see the picture and nobody else can go looking. A photograph of Room 4
 * is not a secret, but the Rooms screen should not be a directory of the
 * inside of the building for anybody who finds the API.
 *
 * The browser shrinks pictures before it sends them. This checks the result
 * rather than trusting it: a phone photograph pasted in by hand would be
 * four megabytes, and four megabytes is not a thumbnail of a room.
 */

/* What a room photograph may be. */
const KINDS = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

/* Big enough for a room on a laptop screen, small enough that six of them
 * are not a problem. The browser aims well under this; the limit is here to
 * catch what the browser did not do. */
export const MAX_BYTES = 2 * 1024 * 1024;

export const newKey = () =>
  [...crypto.getRandomValues(new Uint8Array(16))]
    .map(b => b.toString(16).padStart(2, '0')).join('');

/* Take apart what the screen sent. Returns { bytes, type } or { bad }. */
export function readDataUrl(value) {
  const m = /^data:(image\/[a-z+]+);base64,([A-Za-z0-9+/=\s]+)$/.exec(String(value || ''));
  if (!m) return { bad: 'That is not a picture.' };
  const type = m[1];
  if (!KINDS[type]) {
    return { bad: 'A room photograph has to be a JPEG, a PNG or a WebP.' };
  }
  let raw;
  try {
    const clean = m[2].replace(/\s+/g, '');
    const bin = atob(clean);
    raw = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) raw[i] = bin.charCodeAt(i);
  } catch {
    return { bad: 'That picture could not be read.' };
  }
  if (!raw.length) return { bad: 'That picture is empty.' };
  if (raw.length > MAX_BYTES) {
    return { bad: 'That photograph is too big. Two megabytes is the limit.' };
  }
  return { bytes: raw, type };
}

/* Is there anywhere to put them? */
export const canStorePhotos = env => Boolean(env.PHOTOS);

/* Write one, and say what to record. */
export async function keep(env, value) {
  if (!canStorePhotos(env)) {
    throw new Error('The portal has nowhere to keep photographs yet.');
  }
  const out = readDataUrl(value);
  if (out.bad) return { bad: out.bad };

  const key = newKey();
  await env.PHOTOS.put(key, out.bytes, {
    httpMetadata: {
      contentType: out.type,
      // The key never changes and neither does what is behind it, so it can
      // be kept for as long as anybody likes.
      cacheControl: 'public, max-age=31536000, immutable',
    },
  });
  return { key, type: out.type, bytes: out.bytes.length };
}

/* Hand one back. The key is the permission, so there is nothing else to
 * check — but a key that is not sixteen bytes of hex was never one of ours
 * and is turned away without troubling R2. */
export async function serve(env, key) {
  if (!/^[0-9a-f]{32}$/.test(String(key || ''))) {
    return new Response('Not found', { status: 404 });
  }
  if (!canStorePhotos(env)) return new Response('Not found', { status: 404 });

  const object = await env.PHOTOS.get(key);
  if (!object) return new Response('Not found', { status: 404 });

  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set('etag', object.httpEtag);
  headers.set('cache-control', 'public, max-age=31536000, immutable');
  return new Response(object.body, { headers });
}

/* Take one away. R2 forgives a key that is not there, which is what we want:
 * tidying up after a half-finished upload should not itself fail. */
export async function forget(env, key) {
  if (!canStorePhotos(env) || !key) return;
  try { await env.PHOTOS.delete(key); } catch { /* already gone */ }
}

/* Where a photograph is read from. */
export const photoUrl = (env, key) =>
  (env.SEATS_API_URL || 'https://kharis-seats-api.itadmin-a94.workers.dev')
    .replace(/\/+$/, '') + '/photos/' + key;
