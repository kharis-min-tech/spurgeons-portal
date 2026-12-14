-- Repair: people.ikharis_grants, for a database that never got migration 0015.
--
-- Ruth, 14 December, signing in with Kharis:
--   column "ikharis_grants" of relation "people" does not exist
--
-- The sign-in reaches iKharis, comes back with who you are, and then cannot
-- write down what iKharis said about you. 0015 is the migration that adds
-- that column and the church's database never had it run.
--
-- 0015 also added three columns to person_departments, and none of them
-- matter any more: migration 0016 drops that table altogether. So this is the
-- whole of what is missing, and nothing else from 0015 needs replaying.
--
-- `if not exists`, so running it twice does nothing the second time.

begin;

alter table public.people add column if not exists ikharis_grants jsonb;

commit;

-- What you should see: one row.
select table_name, column_name, data_type
  from information_schema.columns
 where table_schema = 'public'
   and table_name = 'people'
   and column_name = 'ikharis_grants';
