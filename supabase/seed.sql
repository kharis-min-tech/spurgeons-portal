
begin;

do $$
begin
  if exists (select 1 from public.departments) then
    raise exception
      'This database is already set up. seed.sql is for a new one — clear it '
      'deliberately before reseeding.';
  end if;
end $$;


insert into public.settings (key, value) values
  ('grace_minutes',      '15'::jsonb),  
  ('open_early_minutes', '5'::jsonb),    
  ('remind_minutes',     '60'::jsonb),   
  ('request_keep_days',  '14'::jsonb),  
  ('timezone',           '"Europe/London"'::jsonb);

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

insert into public.people (name, email, role, signs_in) values
  ('Ruth Hilary', 'tech@kharis.org', 'owner', true);

commit;
