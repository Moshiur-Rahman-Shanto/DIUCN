-- =====================================================================
--  Medical center: doctors, online serials, pharmacy stock,
--  ambulance, emergency numbers and referral hospitals
--
--  Existing project: run this file once in the SQL Editor.
--  New project: schema.sql already contains it.
--  Safe to run more than once.
--
--  * Everyone who is signed in can read the lists and book a serial.
--  * Only admins add or change doctors, schedules, medicines, etc.
--  * A serial's reason for visit is private: only the student who booked
--    it and the admins can read it. The database enforces this.
-- =====================================================================

create table if not exists public.doctors (
  id            uuid primary key default gen_random_uuid(),
  name          text not null check (char_length(name) between 2 and 100),
  name_bn       text check (char_length(name_bn) <= 100),
  specialty     text check (char_length(specialty) <= 100),
  specialty_bn  text check (char_length(specialty_bn) <= 100),
  degrees       text check (char_length(degrees) <= 200),
  room          text check (char_length(room) <= 30),
  phone         text check (char_length(phone) <= 24),
  photo_path    text,
  bio           text check (char_length(bio) <= 600),
  is_active     boolean not null default true,
  accepting     boolean not null default true,   -- taking online serials
  daily_limit   smallint check (daily_limit between 1 and 500),
  sort          smallint not null default 0,
  created_at    timestamptz not null default now()
);

create table if not exists public.doctor_schedules (
  id         uuid primary key default gen_random_uuid(),
  doctor_id  uuid not null references public.doctors (id) on delete cascade,
  day        smallint not null check (day between 0 and 6),   -- 0 = Sunday
  start_time time not null,
  end_time   time,
  room       text check (char_length(room) <= 30),
  note       text check (char_length(note) <= 120)
);
create index if not exists doctor_schedules_doctor_idx on public.doctor_schedules (doctor_id, day, start_time);

create table if not exists public.appointments (
  id         uuid primary key default gen_random_uuid(),
  doctor_id  uuid not null references public.doctors (id) on delete cascade,
  user_id    uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  date       date not null,
  serial     integer not null check (serial > 0),
  reason     text check (char_length(reason) <= 500),
  status     text not null default 'booked'
               check (status in ('booked', 'serving', 'done', 'missed', 'cancelled')),
  created_at timestamptz not null default now(),
  unique (doctor_id, date, serial)
);
create index if not exists appointments_doctor_date_idx on public.appointments (doctor_id, date, serial);
create index if not exists appointments_user_idx on public.appointments (user_id, date);

create table if not exists public.medicines (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (char_length(name) between 1 and 120),
  generic    text check (char_length(generic) <= 120),
  category   text check (char_length(category) <= 60),
  strength   text check (char_length(strength) <= 40),
  form       text check (char_length(form) <= 40),
  status     text not null default 'in_stock' check (status in ('in_stock', 'low', 'out')),
  quantity   integer check (quantity >= 0),
  note       text check (char_length(note) <= 300),
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index if not exists medicines_name_idx on public.medicines (name);

create table if not exists public.ambulances (
  id           uuid primary key default gen_random_uuid(),
  label        text not null check (char_length(label) between 2 and 60),
  driver       text check (char_length(driver) <= 80),
  phone        text not null check (char_length(phone) between 3 and 24),
  is_available boolean not null default true,
  note         text check (char_length(note) <= 200),
  sort         smallint not null default 0
);

create table if not exists public.emergency_contacts (
  id       uuid primary key default gen_random_uuid(),
  name     text not null check (char_length(name) between 2 and 80),
  name_bn  text check (char_length(name_bn) <= 80),
  phone    text not null check (char_length(phone) between 3 and 24),
  category text not null default 'medical'
             check (category in ('medical', 'ambulance', 'fire', 'police', 'security', 'other')),
  note     text check (char_length(note) <= 200),
  sort     smallint not null default 0
);

create table if not exists public.referral_hospitals (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 2 and 120),
  address     text check (char_length(address) <= 200),
  phone       text check (char_length(phone) <= 60),
  specialties text[] not null default '{}',
  distance    text check (char_length(distance) <= 40),
  map_link    text check (map_link ~* '^https://' and char_length(map_link) <= 400),
  note        text check (char_length(note) <= 300),
  sort        smallint not null default 0
);

-- ---------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['doctors','doctor_schedules','medicines','ambulances','emergency_contacts','referral_hospitals']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "read" on public.%I', t);
    execute format('drop policy if exists "admin" on public.%I', t);
    execute format('create policy "read" on public.%I for select to authenticated using ((select private.is_member()))', t);
    execute format('create policy "admin" on public.%I for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()))', t);
  end loop;
end $$;

alter table public.appointments enable row level security;
drop policy if exists "read own or admin" on public.appointments;
drop policy if exists "admin manage" on public.appointments;
create policy "read own or admin" on public.appointments for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));
create policy "admin manage" on public.appointments for delete to authenticated
  using ((select private.is_admin()));

-- ---------------------------------------------------------------------
-- Booking and queue functions (serials are handed out here, in order)
-- ---------------------------------------------------------------------
create or replace function public.book_appointment(p_doctor uuid, p_date date, p_reason text default null)
returns public.appointments language plpgsql security definer set search_path = '' as $$
declare d public.doctors; v_serial integer; v_row public.appointments; v_count integer;
begin
  if not private.is_member() then raise exception 'Not allowed' using errcode = '42501'; end if;
  select * into d from public.doctors where id = p_doctor and is_active;
  if not found then raise exception 'This doctor is not available'; end if;
  if not d.accepting then raise exception 'Online serials are closed for this doctor'; end if;
  if p_date < current_date then raise exception 'Choose today or a later date'; end if;
  if p_date > current_date + 30 then raise exception 'You can only book within 30 days'; end if;
  perform pg_advisory_xact_lock(hashtext(p_doctor::text || p_date::text));
  if exists (select 1 from public.appointments
             where doctor_id = p_doctor and date = p_date and user_id = auth.uid() and status in ('booked', 'serving')) then
    raise exception 'You already have a serial for this doctor that day';
  end if;
  select count(*) into v_count from public.appointments
    where doctor_id = p_doctor and date = p_date and status in ('booked', 'serving', 'done');
  if d.daily_limit is not null and v_count >= d.daily_limit then raise exception 'All serials for that day are full'; end if;
  select coalesce(max(serial), 0) + 1 into v_serial from public.appointments where doctor_id = p_doctor and date = p_date;
  insert into public.appointments (doctor_id, user_id, date, serial, reason)
  values (p_doctor, auth.uid(), p_date, v_serial, nullif(trim(p_reason), ''))
  returning * into v_row;
  return v_row;
end $$;

-- Counts only, so it is safe for anyone signed in (no names, no reasons).
create or replace function public.appointment_board(p_doctor uuid, p_date date)
returns table (now_serving integer, waiting integer, total integer)
language sql stable security definer set search_path = '' as $$
  select coalesce(max(serial) filter (where status = 'serving'),
                  max(serial) filter (where status = 'done'), 0)::int,
         count(*) filter (where status = 'booked')::int,
         count(*) filter (where status in ('booked', 'serving', 'done'))::int
  from public.appointments where doctor_id = p_doctor and date = p_date
$$;

create or replace function public.cancel_appointment(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.appointments set status = 'cancelled'
  where id = p_id and (
    (user_id = auth.uid() and status = 'booked')
    or (private.is_admin() and status in ('booked', 'serving')));
  if not found then raise exception 'This serial can''t be cancelled'; end if;
end $$;

create or replace function public.set_appointment_status(p_id uuid, p_status text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  if p_status not in ('booked', 'serving', 'done', 'missed', 'cancelled') then raise exception 'Unknown status'; end if;
  update public.appointments set status = p_status where id = p_id;
end $$;

-- Marks the one being seen as done and calls the next waiting serial.
create or replace function public.call_next(p_doctor uuid, p_date date)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_next integer;
begin
  if not private.is_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtext(p_doctor::text || p_date::text));
  update public.appointments set status = 'done' where doctor_id = p_doctor and date = p_date and status = 'serving';
  select serial into v_next from public.appointments
    where doctor_id = p_doctor and date = p_date and status = 'booked' order by serial limit 1;
  if v_next is not null then
    update public.appointments set status = 'serving' where doctor_id = p_doctor and date = p_date and serial = v_next;
  end if;
  return v_next;
end $$;

-- ---------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------
revoke all on public.doctors, public.doctor_schedules, public.appointments, public.medicines,
  public.ambulances, public.emergency_contacts, public.referral_hospitals from anon;
revoke all on public.appointments from authenticated;
revoke all on function public.book_appointment(uuid, date, text), public.appointment_board(uuid, date),
  public.cancel_appointment(uuid), public.set_appointment_status(uuid, text), public.call_next(uuid, date)
  from public, anon;
grant select on public.appointments to authenticated;
grant select, insert, update, delete on public.doctors, public.doctor_schedules, public.medicines,
  public.ambulances, public.emergency_contacts, public.referral_hospitals to authenticated;
grant delete on public.appointments to authenticated;   -- RLS limits this to admins
grant all on public.doctors, public.doctor_schedules, public.appointments, public.medicines,
  public.ambulances, public.emergency_contacts, public.referral_hospitals to service_role;
grant execute on function public.book_appointment(uuid, date, text), public.appointment_board(uuid, date),
  public.cancel_appointment(uuid), public.set_appointment_status(uuid, text), public.call_next(uuid, date) to authenticated;

-- ---------------------------------------------------------------------
-- A few national emergency numbers (Bangladesh). Add DIU's own medical
-- center and ambulance numbers from the Medical > Emergency page.
-- ---------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from public.emergency_contacts) then
    insert into public.emergency_contacts (name, name_bn, phone, category, sort) values
      ('National Emergency', 'জাতীয় জরুরি সেবা', '999', 'police', 1),
      ('Ambulance (National)', 'অ্যাম্বুলেন্স (জাতীয়)', '999', 'ambulance', 2),
      ('Fire Service', 'ফায়ার সার্ভিস', '999', 'fire', 3),
      ('Health Line (Shasthyo Batayon)', 'স্বাস্থ্য বাতায়ন', '16263', 'medical', 4);
  end if;
end $$;

notify pgrst, 'reload schema';
