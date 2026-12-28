/* Spurgeons Hub — letting the API delete a room.
 *
 * Ruth, 28 December 2026: "add a remove button when admin wants room
 * actually gone completely."
 *
 * The switch closes a room and keeps it, which is what the office wants
 * nearly always. This is the other thing: a room added by mistake, or one
 * the church no longer has, off the database altogether. The API could not
 * do it, because 0002 gave it select, insert and update on rooms and
 * deliberately not delete.
 *
 * Granting it is safe here, and it is the schema that makes it safe rather
 * than the code:
 *
 *   bookings.room_id and recurring_bookings.room_id are 'on delete
 *   restrict'. A room anybody has ever booked cannot be deleted by anyone,
 *   the API included, and the register can never be left saying a meeting
 *   happened nowhere.
 *
 *   room_photos and door cards are 'on delete cascade', so a deleted room
 *   does not leave rows pointing at nothing.
 *
 * The API also refuses in words before trying, so the office is told why
 * rather than being shown a database error. That is the courtesy; this is
 * the rule.
 *
 * HOW TO RUN IT
 *   Supabase, SQL editor, paste the whole file, Run.
 */

begin;

grant delete on public.rooms to seats_api;

commit;
