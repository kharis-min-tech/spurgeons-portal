-- Stop the Hub writing to the made-up people.
--
-- Their addresses end in '.invalid', which can never receive mail, so every
-- reminder and release notice to them bounces. A mail provider that sees an
-- address bounce stops sending to it and counts it against the sender — so
-- six invented people were spending the church's good name, and burying the
-- one real failure in the health check.
update public.people
   set email_prefs = '{"booked":false,"reminder":false,"checkin":false,"request":false,
                       "warning":false,"released":false,"change":false,"approval":false,
                       "series":false,"digest":false,"prayer":false,"waiting":false}'::jsonb
 where email like '%@demo.invalid';

select count(*) as "demo people now left alone" from public.people
 where email like '%@demo.invalid';
