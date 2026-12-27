-- =====================================================================
--  Campus map: places and the offices inside them
--
--  Existing project: run this file once in the SQL Editor.
--  New project: schema.sql already contains it.
--  Safe to run more than once. Starting data is added only when empty.
--
--  Positions: OpenStreetMap contributors (ODbL).
--  Offices: DIU department layout plans on daffodilvarsity.edu.bd.
--  A place without a position is listed until an admin puts it on the map.
-- =====================================================================

create table if not exists public.campus_places (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique check (char_length(name) between 2 and 80),
  name_bn     text check (char_length(name_bn) <= 80),
  kind        text not null default 'other'
                check (kind in ('academic', 'office', 'hall', 'food', 'sports', 'medical', 'prayer', 'transport', 'gate', 'other')),
  description text check (char_length(description) <= 600),
  lat         double precision check (lat between -90 and 90),
  lng         double precision check (lng between -180 and 180),
  created_at  timestamptz not null default now(),
  check ((lat is null) = (lng is null))
);
create table if not exists public.campus_offices (
  id       uuid primary key default gen_random_uuid(),
  place_id uuid not null references public.campus_places (id) on delete cascade,
  name     text not null check (char_length(name) between 2 and 100),
  name_bn  text check (char_length(name_bn) <= 100),
  level    text check (char_length(level) <= 10),
  room     text check (char_length(room) <= 30)
);
create index if not exists campus_offices_place_idx on public.campus_offices (place_id);

alter table public.campus_places  enable row level security;
alter table public.campus_offices enable row level security;
drop policy if exists "read"  on public.campus_places;
drop policy if exists "admin" on public.campus_places;
drop policy if exists "read"  on public.campus_offices;
drop policy if exists "admin" on public.campus_offices;
create policy "read"  on public.campus_places  for select to authenticated using ((select private.is_member()));
create policy "admin" on public.campus_places  for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "read"  on public.campus_offices for select to authenticated using ((select private.is_member()));
create policy "admin" on public.campus_offices for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

revoke all on public.campus_places, public.campus_offices from anon, authenticated;
grant select, insert, update, delete on public.campus_places, public.campus_offices to authenticated;
grant all on public.campus_places, public.campus_offices to service_role;

do $$
begin
  if exists (select 1 from public.campus_places) then return; end if;

  insert into public.campus_places (name, name_bn, kind, lat, lng) values
    ('Knowledge Tower',     'নলেজ টাওয়ার',         'academic',  23.876805, 90.319960),
    ('Basketball Ground',   'বাস্কেটবল মাঠ',        'sports',    23.875542, 90.321099),
    ('Savora',              'Savora',              'food',      23.875937, 90.322981),
    ('DIU Cafeteria',       'DIU ক্যাফেটেরিয়া',      'food',      23.875117, 90.321475),
    ('Lake',                'লেক',                 'other',     23.877308, 90.323513),
    ('Inspiration Building','ইন্সপিরেশন বিল্ডিং',    'academic',  null, null),
    ('Engineering Campus',  'ইঞ্জিনিয়ারিং ক্যাম্পাস', 'academic',  null, null),
    ('Admission Building',  'অ্যাডমিশন বিল্ডিং',     'office',    null, null),
    ('Campus Store',        'ক্যাম্পাস স্টোর',       'office',    null, null),
    ('GYM Building',        'জিম বিল্ডিং',          'medical',   null, null),
    ('Transport Pool',      'ট্রান্সপোর্ট পুল',       'transport', null, null);
  update public.campus_places set description = 'Inside Gate 2 and 3' where name = 'Admission Building';
  update public.campus_places set description = 'Behind the Scholars'' Home' where name = 'Transport Pool';

  insert into public.campus_offices (place_id, name, name_bn, level, room)
  select p.id, o.name, o.name_bn, o.level, o.room
  from (values
    ('Knowledge Tower', 'Safety & Security', 'নিরাপত্তা অফিস', 'G', null),
    ('Knowledge Tower', 'CC control room (Lost & Found)', 'সিসি কন্ট্রোল রুম (হারানো জিনিস)', 'G', null),
    ('Knowledge Tower', 'Registrar', 'রেজিস্ট্রার', '1', null),
    ('Knowledge Tower', 'Waiver and Scholarship', 'ওয়েভার ও স্কলারশিপ', '1', null),
    ('Knowledge Tower', 'International Affairs', 'ইন্টারন্যাশনাল অ্যাফেয়ার্স', '1', null),
    ('Knowledge Tower', 'Students'' Affairs (DSA)', 'স্টুডেন্টস অ্যাফেয়ার্স (DSA)', '1', null),
    ('Knowledge Tower', 'Career Development Center (CDC)', 'ক্যারিয়ার ডেভেলপমেন্ট সেন্টার (CDC)', '1', null),
    ('Knowledge Tower', 'Department of CSE', 'CSE ডিপার্টমেন্ট', '2', '205'),
    ('Knowledge Tower', 'HRDI', 'HRDI', '3', null),
    ('Knowledge Tower', 'Library', 'লাইব্রেরি', '4', null),
    ('Knowledge Tower', 'Vice Chancellor', 'উপাচার্য', '5', null),
    ('Knowledge Tower', 'Pro-Vice Chancellor', 'উপ-উপাচার্য', '5', null),
    ('Knowledge Tower', 'Blended Learning Center (BLC)', 'ব্লেন্ডেড লার্নিং সেন্টার (BLC)', '7', '705'),
    ('Knowledge Tower', 'Dean, Science and Information Technology', 'ডিন, সায়েন্স ও ইনফরমেশন টেকনোলজি', '7', '710'),
    ('Knowledge Tower', 'Department of Business Studies', 'বিজনেস স্টাডিজ ডিপার্টমেন্ট', '9', '909'),
    ('Knowledge Tower', 'Dean, Academic Affairs', 'ডিন, একাডেমিক অ্যাফেয়ার্স', '9', '917'),
    ('Knowledge Tower', 'Department of Architecture', 'আর্কিটেকচার ডিপার্টমেন্ট', '10', '1010'),
    ('Knowledge Tower', 'Department of ICE', 'ICE ডিপার্টমেন্ট', '11', '1107'),
    ('Knowledge Tower', 'Dean, Business and Entrepreneurship', 'ডিন, বিজনেস ও এন্ট্রাপ্রেনারশিপ', '11', '1115'),
    ('Knowledge Tower', 'Department of Development Studies', 'ডেভেলপমেন্ট স্টাডিজ ডিপার্টমেন্ট', '12', '1212'),
    ('Knowledge Tower', 'Department of Tourism and Hospitality', 'ট্যুরিজম ও হসপিটালিটি ডিপার্টমেন্ট', '13', '1304'),
    ('Inspiration Building', 'Accounts', 'অ্যাকাউন্টস', '1', null),
    ('Inspiration Building', 'Examinations', 'পরীক্ষা অফিস', '2', null),
    ('Inspiration Building', 'Treasurer', 'কোষাধ্যক্ষ', '3', '301'),
    ('Inspiration Building', 'Dean, Allied Health Sciences', 'ডিন, অ্যালায়েড হেলথ সায়েন্সেস', '3', null),
    ('Inspiration Building', 'Controller of Examinations', 'পরীক্ষা নিয়ন্ত্রক', '5', '501 (Ext)'),
    ('Engineering Campus', 'Department of Civil Engineering', 'সিভিল ইঞ্জিনিয়ারিং ডিপার্টমেন্ট', '1', '101'),
    ('Engineering Campus', 'Department of Textile Engineering', 'টেক্সটাইল ইঞ্জিনিয়ারিং ডিপার্টমেন্ট', '1', '204(A)'),
    ('Engineering Campus', 'Dean, Engineering', 'ডিন, ইঞ্জিনিয়ারিং', '2', '201'),
    ('Admission Building', 'Admission Office', 'ভর্তি অফিস', '1, 2', null),
    ('Campus Store', '1 Card Office', '1 Card অফিস', '2', null),
    ('Campus Store', 'Proctor', 'প্রক্টর অফিস', '3', null),
    ('GYM Building', 'Medical Center', 'মেডিকেল সেন্টার', '1', null),
    ('Transport Pool', 'Transport Office', 'পরিবহন অফিস', null, null)
  ) as o (place, name, name_bn, level, room)
  join public.campus_places p on p.name = o.place;
end $$;

notify pgrst, 'reload schema';
