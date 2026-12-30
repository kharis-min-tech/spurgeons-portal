/* Spurgeons Hub — emptying the utility list.
 *
 * 0030 made public.utility_kinds and put eight rows in it: electricity, gas,
 * water, waste, heating oil, internet, phone and 'Something else'. Ruth, 30
 * December 2026, looking at that dropdown: "this should be empty, for them
 * to put it themselves."
 *
 * She is right, and the reason is the same one that made it a table rather
 * than a list in the code: the church knows what it is billed for and
 * nobody else does. A list that arrives already full is a list somebody has
 * to tidy before they can use it, and 'Heating oil' sitting there when the
 * building has no oil tank is a small lie on every screen it appears on.
 *
 * 0030 no longer puts them in, so a database made from scratch after this
 * starts empty and never needs this file. This is for the one that already
 * has them.
 *
 * Only the ones nobody has used go. A kind with a supplier, a meter or a
 * bill against it is a kind the church has said it uses, and deleting it
 * would take the row it is attached to with it — the database would refuse,
 * and rightly. So this leaves those alone.
 *
 * HOW TO RUN IT
 *   Supabase, SQL editor, paste the whole file, Run.
 */

begin;

delete from public.utility_kinds k
 where not exists (select 1 from public.utility_suppliers s where s.utility = k.slug)
   and not exists (select 1 from public.utility_meters    m where m.utility = k.slug)
   and not exists (select 1 from public.utility_bills     b where b.utility = k.slug);

commit;
