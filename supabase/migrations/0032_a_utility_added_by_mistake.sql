/* Spurgeons Hub — letting the office take a utility back off the list.
 *
 * Ruth, 30 December 2026, at a utility she had just added: "give user the
 * chance to remove this." A list the office fills in itself is a list the
 * office will put something wrong into — a typo, a duplicate, a thing the
 * church turned out not to be billed for.
 *
 * 0030 gave the API select, insert and update on this table and deliberately
 * not delete, which is the house rule for anything that is a record of
 * something somebody did. A utility kind is not that. It is a label, and a
 * label added by mistake should go rather than sit there for ever.
 *
 * What makes this safe is the schema rather than the code: utility_suppliers,
 * utility_meters and utility_bills all point at this table and none of them
 * says 'on delete cascade'. So a kind anything is attached to cannot be
 * deleted by anybody, the API included — the database refuses. The API asks
 * first and says so in words, which is the courtesy; this is the rule.
 *
 * HOW TO RUN IT
 *   Supabase, SQL editor, paste the whole file, Run.
 */

begin;

grant delete on public.utility_kinds to seats_api;

commit;
