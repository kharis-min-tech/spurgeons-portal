/* Spurgeons Hub — letting the office take a meter or a supplier back off.
 *
 * Ruth, 31 December 2026, looking at a meter she had just typed wrong: "now
 * if i make a mistake i need to find a way to edit or remove it."
 *
 * Changing one was always possible. Removing one was not, and the two are
 * different jobs: a meter that has been read for a year and then taken out
 * of the wall is marked gone and keeps its readings, but a meter typed in
 * wrong two minutes ago should leave no trace of having existed.
 *
 * 0030 gave the API select, insert and update here and deliberately not
 * delete. What makes granting it safe is the schema rather than the code:
 *
 *   utility_readings.meter_id is 'on delete restrict'. A meter anybody has
 *   ever read cannot be deleted by anyone, the API included, so a reading
 *   can never be left belonging to nothing.
 *
 *   utility_bills.supplier_id is 'on delete restrict' too, so a supplier
 *   that has ever sent a bill is safe in the same way.
 *
 * Two are softer — utility_bills.meter_id and utility_meters.supplier_id
 * are 'on delete set null', which would quietly detach rather than refuse.
 * The API counts those itself and refuses in words before it tries, because
 * quietly detaching a bill from its meter is exactly the kind of thing
 * nobody notices until they are looking for it a year later.
 *
 * HOW TO RUN IT
 *   Supabase, SQL editor, paste the whole file, Run.
 */

begin;

grant delete on public.utility_meters    to seats_api;
grant delete on public.utility_suppliers to seats_api;

commit;
