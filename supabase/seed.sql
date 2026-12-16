
begin;

do $$
begin
  if exists (select 1 from public.departments) then
    raise exception
      'This database is already set up. seed.sql is for a new one — clear it '
      'deliberately before reseeding.';
  end if;
end $$;

-- ------------------------------------------------------------------ settings
insert into public.settings (key, value) values
  ('grace_minutes',      '15'::jsonb),   -- how long an unscanned room is held
  ('open_early_minutes', '5'::jsonb),    -- check-in opens this early, never earlier
  ('remind_minutes',     '60'::jsonb),   -- reminder before the start
  ('request_keep_days',  '14'::jsonb),   -- an answered request is kept a fortnight
  ('timezone',           '"Europe/London"'::jsonb);

-- --------------------------------------------------------------- departments
-- The church's own list. Anything somebody later writes into a booking form is
-- added alongside these with source = 'written-in'.
insert into public.departments (name, source) values
  ('Administration','church'),        ('Children''s Department','church'),
  ('Design','church'),                ('Drama','church'),
  ('Hospitality','church'),           ('Host Team','church'),
  ('Tech Team','church'),             ('Guest Relations Team','church'),
  ('Production','church'),            ('Music','church'),
  ('Follow Up','church'),             ('New Believers','church'),
  ('Evangelism','church'),            ('Sanctuary Keepers','church'),
  ('Set-up','church'),                ('Social Media','church'),
  ('Sound','church'),                 ('Uniform','church'),
  ('Ushers','church'),                ('Welfare','church'),
  ('Photography','church'),           ('K-Music','church'),
  ('Security','church'),              ('Spoken Word','church');

-- -------------------------------------------------------------------- people
-- The Owner account, so there is somebody who can appoint the admins who then
-- add the rooms and everybody else. Only an Owner can appoint an admin.
insert into public.people (name, email, role, signs_in) values
  ('Ruth Hilary', 'tech@kharis.org', 'owner', true);

commit;
