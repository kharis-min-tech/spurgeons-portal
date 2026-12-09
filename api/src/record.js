/* Spurgeons Hub — the record of who did what.
 *
 * Every change to a booking goes through here, in the same transaction as the
 * change itself. That is the point: there is no way to alter a booking and not
 * leave a record, because the two either both happen or neither does.
 *
 * The role is written down as it was at the time. Roles change; what somebody
 * was allowed to do when they did it must not.
 *
 * Nothing updates or deletes a row here, and the API's database login has no
 * permission to — see 0002_api_login.sql. A record that can be quietly edited
 * is not a record.
 */

export async function record(sql, { bookingId, requestId, action, who, note, changes }) {
  await sql`
    insert into public.booking_events (booking_id, request_id, action, actor_id, actor_role, note, changes)
    values (${bookingId ?? null}, ${requestId ?? null}, ${action},
            ${who?.id ?? null}, ${who?.role ?? 'system'},
            ${note ?? null}, ${changes ? sql.json(changes) : null})`;
}

/* What moved, for a 'changed' entry: { starts_at: { from: '19:00', to: '19:30' } }.
 * Only the fields that actually moved are listed. */
export function whatMoved(before, after) {
  const changes = {};
  for (const key of Object.keys(after)) {
    const was = before[key];
    const now = after[key];
    if (String(was ?? '') !== String(now ?? '')) changes[key] = { from: was ?? null, to: now ?? null };
  }
  return Object.keys(changes).length ? changes : null;
}
