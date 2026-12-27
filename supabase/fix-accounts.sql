-- Opens accounts that are stuck waiting for confirmation and creates any
-- missing profile. Run schema.sql first. Safe to run more than once.
update auth.users u
set email_confirmed_at = coalesce(u.email_confirmed_at, now()), email = u.email
where lower(u.email) like '%@diu.edu.bd'
  and (u.email_confirmed_at is null
       or not exists (select 1 from public.profiles p where p.id = u.id));

-- Check: every account should have a profile
select u.email, u.email_confirmed_at is not null as confirmed, p.id is not null as has_profile, p.role
from auth.users u left join public.profiles p on p.id = u.id order by u.created_at desc;
