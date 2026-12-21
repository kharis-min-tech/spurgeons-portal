

begin;

alter table public.people add column if not exists ikharis_grants jsonb;

commit;

-- What you should see: one row.
select table_name, column_name, data_type
  from information_schema.columns
 where table_schema = 'public'
   and table_name = 'people'
   and column_name = 'ikharis_grants';
