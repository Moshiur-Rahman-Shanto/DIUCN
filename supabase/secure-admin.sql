-- =====================================================================
--  Lock the admin panel
--
--  Run in the SQL Editor after you have made yourself an admin.
--  Safe to run more than once.
--
--  1. The site gets one owner. Only the owner can add or remove admins,
--     and nobody can change or suspend the owner from the website.
--  2. An account with two-step sign-in has no access with a password
--     alone. The database checks this on every request.
--  3. Every role or status change is written to a log that the website
--     cannot read or edit.
--  4. The result at the end shows who the admins are and checks the rules.
-- =====================================================================

create table if not exists private.site_owner (
  only_one boolean primary key default true check (only_one),
  user_id  uuid not null references public.profiles (id) on delete restrict
);
create table if not exists private.admin_log (
  id         bigint generated always as identity primary key,
  changed_at timestamptz not null default now(),
  changed_by uuid,            -- empty when changed from the SQL Editor
  user_id    uuid not null,
  user_email text,
  old_role   text, new_role   text,
  old_status text, new_status text
);
alter table private.site_owner enable row level security;
alter table private.admin_log  enable row level security;
revoke all on private.site_owner, private.admin_log from public, anon, authenticated;

-- The owner is the only admin that exists now. With several admins, choose
-- one by putting the address between the quotes below.
do $$
declare
  v_email text := '';         -- example: 'your-id@diu.edu.bd'
  v_id    uuid;
  v_list  text;
begin
  select string_agg(email, ', ' order by created_at) into v_list from public.profiles where role = 'admin';
  if v_email <> '' then
    select id into v_id from public.profiles where email = lower(v_email) and role = 'admin';
    if v_id is null then raise exception '% is not an admin. Admins now: %', v_email, coalesce(v_list, 'none'); end if;
  elsif exists (select 1 from private.site_owner) then
    return;
  elsif v_list is null then
    raise exception 'There is no admin yet. Make yourself an admin first, then run this file again.';
  elsif v_list like '%,%' then
    raise exception 'Several admins exist (%). Write your own email in v_email in this file, then run it again.', v_list;
  else
    select id into v_id from public.profiles where role = 'admin';
  end if;
  insert into private.site_owner (user_id) values (v_id)
  on conflict (only_one) do update set user_id = excluded.user_id;
end $$;

-- Two-step sign-in: once a person has set it up, a password alone is not enough.
create or replace function private.session_ok() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
      or not exists (select 1 from auth.mfa_factors where user_id = auth.uid() and status = 'verified')
$$;
create or replace function private.is_member() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.session_ok() and exists (select 1 from public.profiles
    where id = auth.uid() and status = 'active')
$$;
create or replace function private.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.session_ok() and exists (select 1 from public.profiles
    where id = auth.uid() and status = 'active' and role = 'admin')
$$;
create or replace function private.is_staff() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.session_ok() and exists (select 1 from public.profiles
    where id = auth.uid() and status = 'active' and role in ('admin', 'teacher'))
$$;

-- Guards every role and status change, whichever way it arrives.
create or replace function private.guard_roles() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_owner uuid := (select user_id from private.site_owner);
begin
  if new.role is not distinct from old.role and new.status is not distinct from old.status then return new; end if;
  if auth.uid() is not null then
    if not private.is_admin() then
      raise exception 'Not allowed' using errcode = '42501';
    end if;
    if old.id = v_owner then
      raise exception 'The site owner cannot be changed from the website' using errcode = '42501';
    end if;
    if 'admin' in (old.role, new.role) and auth.uid() is distinct from v_owner then
      raise exception 'Only the site owner can change admins' using errcode = '42501';
    end if;
  end if;
  insert into private.admin_log (changed_by, user_id, user_email, old_role, new_role, old_status, new_status)
  values (auth.uid(), old.id, old.email, old.role, new.role, old.status, new.status);
  return new;
end $$;
drop trigger if exists guard_roles on public.profiles;
create trigger guard_roles before update on public.profiles
  for each row execute function private.guard_roles();

-- Nobody without an account can touch any table or function.
revoke all on all tables    in schema public from anon;
revoke all on all functions in schema public from public, anon;
revoke all on function private.session_ok(), private.guard_roles() from public, anon, authenticated;

-- Report: read this after running
select 'Site owner' as item, p.email as result
from private.site_owner o join public.profiles p on p.id = o.user_id
union all
select 'Other admins', coalesce(string_agg(email, ', '), 'none')
from public.profiles where role = 'admin' and id <> (select user_id from private.site_owner)
union all
select 'Owner has two-step sign-in', case when exists (
  select 1 from auth.mfa_factors f join private.site_owner o on o.user_id = f.user_id where f.status = 'verified')
  then 'yes' else 'NO: turn it on in the site settings' end
union all
select 'Tables without row security', coalesce(string_agg(c.relname, ', '), 'none (good)')
from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and not c.relrowsecurity
union all
select 'Tables open to visitors', coalesce(string_agg(distinct table_name::text, ', '), 'none (good)')
from information_schema.role_table_grants where table_schema = 'public' and grantee in ('anon', 'PUBLIC');

-- See who changed what:
--   select * from private.admin_log order by changed_at desc;
-- Lost the phone with the codes? This turns two-step sign-in off for one account:
--   delete from auth.mfa_factors where user_id = (select id from auth.users where email = 'your-id@diu.edu.bd');
