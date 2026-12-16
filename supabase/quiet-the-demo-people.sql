
update public.people
   set email_prefs = '{"booked":false,"reminder":false,"checkin":false,"request":false,
                       "warning":false,"released":false,"change":false,"approval":false,
                       "series":false,"digest":false,"prayer":false,"waiting":false}'::jsonb
 where email like '%@demo.invalid';

select count(*) as "demo people now left alone" from public.people
 where email like '%@demo.invalid';
