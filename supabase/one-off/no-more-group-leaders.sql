/* Everybody who is not an admin or an owner is a member.
 *
 * Ruth, 22 December 2026: "theres no such thing as group leader anymore
 * everyone apart from admin and owner are members."
 *
 * The role never did anything. isLeader was written in both the portal and
 * the API and called from neither, so a group leader could do exactly what a
 * member could and no more. Taking the word away takes nothing away from
 * anybody.
 *
 * The portal has already stopped offering it, and the API refuses to set it.
 * This is for the rows written before that: anybody still stored as a group
 * leader reads as a member on screen, but the database should say so too.
 *
 * WHAT THIS TOUCHES
 *   public.people.role, and only where it says 'leader'
 *
 * Nobody loses anything, nobody gains anything, and no admin or owner is
 * touched. It prints who is about to change, then who changed.
 *
 * HOW TO RUN IT
 *   Supabase, SQL editor, paste the whole file, Run.
 */

begin;

select name, email, role as "was"
  from public.people
 where role = 'leader'
 order by name;

update public.people
   set role = 'member'
 where role = 'leader';

/* Nothing should be left, and the admins and owners should be as they were. */
select role, count(*)::bigint as people
  from public.people
 group by role
 order by role;

commit;

/* If the counts look wrong, run `rollback;` instead and nothing will have
   happened. */
