-- =====================================================================
--  Blood bank + mental health (wellbeing)
--
--  Existing project: run this once in the SQL Editor.
--  New project: schema.sql already contains it. Safe to run again.
--
--  * Any signed-in member can list themselves as a blood donor (opt-in).
--    Their number is shown to members so people can reach them.
--  * A counselor's availability is shown to everyone; session requests
--    and their notes are private to the student and the admins.
-- =====================================================================

create table if not exists public.blood_donors (
  user_id       uuid primary key default auth.uid() references public.profiles (id) on delete cascade,
  blood_group   text not null check (blood_group in ('A+','A-','B+','B-','AB+','AB-','O+','O-')),
  phone         text not null check (char_length(phone) between 3 and 24),
  area          text check (char_length(area) <= 80),
  available     boolean not null default true,
  last_donated  date,
  times_donated smallint not null default 0 check (times_donated between 0 and 500),
  note          text check (char_length(note) <= 200),
  updated_at    timestamptz not null default now(),
  created_at    timestamptz not null default now()
);

create table if not exists public.counselors (
  id            uuid primary key default gen_random_uuid(),
  name          text not null check (char_length(name) between 2 and 100),
  name_bn       text check (char_length(name_bn) <= 100),
  title         text check (char_length(title) <= 100),
  availability  text not null default 'by_appointment'
                  check (availability in ('available', 'busy', 'by_appointment', 'off')),
  room          text check (char_length(room) <= 30),
  phone         text check (char_length(phone) <= 24),
  schedule_note text check (char_length(schedule_note) <= 200),
  about         text check (char_length(about) <= 600),
  is_active     boolean not null default true,
  sort          smallint not null default 0,
  created_at    timestamptz not null default now()
);

create table if not exists public.counselor_requests (
  id             uuid primary key default gen_random_uuid(),
  counselor_id   uuid not null references public.counselors (id) on delete cascade,
  user_id        uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  preferred_time text check (char_length(preferred_time) <= 120),
  note           text check (char_length(note) <= 1000),
  status         text not null default 'pending' check (status in ('pending', 'scheduled', 'done', 'cancelled')),
  reply          text check (char_length(reply) <= 1000),
  created_at     timestamptz not null default now()
);
create index if not exists counselor_requests_user_idx on public.counselor_requests (user_id, created_at desc);
create index if not exists counselor_requests_counselor_idx on public.counselor_requests (counselor_id, created_at desc);

-- ---------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------
alter table public.blood_donors       enable row level security;
alter table public.counselors         enable row level security;
alter table public.counselor_requests enable row level security;

drop policy if exists "read" on public.blood_donors;
drop policy if exists "own" on public.blood_donors;
drop policy if exists "admin remove" on public.blood_donors;
create policy "read" on public.blood_donors for select to authenticated using ((select private.is_member()));
create policy "own" on public.blood_donors for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()) and (select private.is_member()));
create policy "admin remove" on public.blood_donors for delete to authenticated using ((select private.is_admin()));

drop policy if exists "read" on public.counselors;
drop policy if exists "admin" on public.counselors;
create policy "read" on public.counselors for select to authenticated using ((select private.is_member()));
create policy "admin" on public.counselors for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

drop policy if exists "read own or admin" on public.counselor_requests;
drop policy if exists "send" on public.counselor_requests;
drop policy if exists "owner withdraw" on public.counselor_requests;
drop policy if exists "admin answer" on public.counselor_requests;
create policy "read own or admin" on public.counselor_requests for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));
create policy "send" on public.counselor_requests for insert to authenticated
  with check (user_id = (select auth.uid()) and (select private.is_member())
    and exists (select 1 from public.counselors c where c.id = counselor_id and c.is_active));
create policy "owner withdraw" on public.counselor_requests for delete to authenticated
  using (user_id = (select auth.uid()) and status = 'pending');
create policy "admin answer" on public.counselor_requests for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

-- ---------------------------------------------------------------------
-- Grants (column lists stop people setting status/reply or someone else's row)
-- ---------------------------------------------------------------------
revoke all on public.blood_donors, public.counselors, public.counselor_requests from anon;
grant select on public.blood_donors, public.counselors, public.counselor_requests to authenticated;
grant insert (blood_group, phone, area, available, last_donated, times_donated, note, updated_at),
  update (blood_group, phone, area, available, last_donated, times_donated, note, updated_at),
  delete on public.blood_donors to authenticated;
grant insert, update, delete on public.counselors to authenticated;        -- RLS limits to admins
grant insert (counselor_id, preferred_time, note) on public.counselor_requests to authenticated;
grant update (status, reply) on public.counselor_requests to authenticated;
grant delete on public.counselor_requests to authenticated;                -- RLS: owner (pending) only
grant all on public.blood_donors, public.counselors, public.counselor_requests to service_role;

notify pgrst, 'reload schema';
