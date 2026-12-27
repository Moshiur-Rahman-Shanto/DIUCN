-- =====================================================================
--  CampusQ: complete Supabase schema
--  Run once: Supabase Dashboard > SQL Editor > New query > paste > Run
--
--  * Sign-up is limited to @diu.edu.bd by a trigger on auth.users, so it
--    cannot be bypassed from the browser or by calling the API directly.
--  * Every confirmed account gets a row in public.profiles.
--  * No Edge Functions are used. Everything is tables, triggers and RLS.
--  * Passwords are hashed by Supabase Auth in auth.users. They are never
--    copied into a public table.
-- =====================================================================

create schema if not exists extensions;
create schema if not exists private;
create extension if not exists pg_trgm with schema extensions;

-- ---------------------------------------------------------------------
-- 1. Accounts
-- ---------------------------------------------------------------------

create table private.allowed_email_domains (
  domain text primary key check (domain = lower(domain))
);
insert into private.allowed_email_domains values ('diu.edu.bd');

create table public.profiles (
  id                 uuid primary key references auth.users (id) on delete cascade,
  email              text not null unique,
  full_name          text not null check (char_length(full_name) between 2 and 80),
  student_id         text unique check (student_id ~ '^[0-9A-Za-z-]{3,24}$'),
  department         text check (char_length(department) <= 60),
  batch              text check (char_length(batch) <= 40),
  role               text not null default 'student'
                       check (role in ('student', 'teacher', 'alumni', 'admin')),
  requested_role     text check (requested_role in ('teacher', 'alumni')),
  status             text not null default 'active' check (status in ('active', 'suspended')),
  bio                text check (char_length(bio) <= 400),
  avatar_path        text,
  skills             text[] not null default '{}',
  interests          text[] not null default '{}',
  projects           text[] not null default '{}',
  courses            text[] not null default '{}',
  is_locked          boolean not null default false,
  -- teacher and alumni details
  designation        text check (char_length(designation) <= 80),
  organization       text check (char_length(organization) <= 100),
  country            text check (char_length(country) <= 60),
  office_hours       text check (char_length(office_hours) <= 160),
  link               text check (link ~* '^https://' and char_length(link) <= 300),
  accepting_requests boolean not null default false,
  created_at         timestamptz not null default now()
);
create index profiles_department_idx on public.profiles (department);
create index profiles_role_idx on public.profiles (role);

-- Contact details and personal settings. Only the owner can read this table;
-- other people see phone/address through the directory view if allowed.
create table public.user_settings (
  user_id               uuid primary key references public.profiles (id) on delete cascade,
  phone                 text check (char_length(phone) <= 24),
  address               text check (char_length(address) <= 160),
  show_phone            boolean not null default false,
  show_address          boolean not null default false,
  announcements_seen_at timestamptz not null default now(),
  study_abroad          text[] not null default '{}'
);

-- Reject every address outside the allowed domain (sign-up and email change).
create function private.enforce_email_domain()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.email is null or not exists (
    select 1 from private.allowed_email_domains d
    where d.domain = lower(split_part(new.email, '@', 2))
  ) then
    raise exception 'Only @diu.edu.bd email addresses can create an account'
      using errcode = 'check_violation';
  end if;
  return new;
end $$;

create trigger campusq_enforce_email_domain
  before insert or update of email on auth.users
  for each row execute function private.enforce_email_domain();

-- Create the account row once the email address is confirmed. Waiting for the
-- confirmation stops people from reserving someone else's student ID.
create function private.handle_confirmed_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_name text := left(trim(coalesce(new.raw_user_meta_data ->> 'full_name',
                                    new.raw_user_meta_data ->> 'name', '')), 80);
  v_sid  text := nullif(trim(new.raw_user_meta_data ->> 'student_id'), '');
begin
  if new.email_confirmed_at is null then return new; end if;

  if exists (select 1 from public.profiles where id = new.id) then
    update public.profiles set email = lower(new.email) where id = new.id;
    return new;
  end if;

  if char_length(v_name) < 2 then v_name := split_part(new.email, '@', 1); end if;
  if char_length(v_name) < 2 then v_name := 'Student'; end if;
  if v_sid is not null and (v_sid !~ '^[0-9A-Za-z-]{3,24}$'
     or exists (select 1 from public.profiles where student_id = v_sid)) then
    v_sid := null;   -- the site asks for it again after sign-in
  end if;

  insert into public.profiles (id, email, full_name, student_id, department, batch)
  values (new.id, lower(new.email), v_name, v_sid,
          nullif(left(trim(new.raw_user_meta_data ->> 'department'), 60), ''),
          nullif(left(trim(new.raw_user_meta_data ->> 'batch'), 40), ''));
  insert into public.user_settings (user_id) values (new.id);
  return new;
end $$;

create trigger campusq_handle_confirmed_user
  after insert or update of email, email_confirmed_at on auth.users
  for each row execute function private.handle_confirmed_user();

-- ---------------------------------------------------------------------
-- 2. Permission helpers (private schema: not reachable through the API)
-- ---------------------------------------------------------------------

create function private.is_member() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles
                 where id = auth.uid() and status = 'active')
$$;

create function private.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles
                 where id = auth.uid() and status = 'active' and role = 'admin')
$$;

create function private.is_staff() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles
                 where id = auth.uid() and status = 'active' and role in ('admin', 'teacher'))
$$;

-- ---------------------------------------------------------------------
-- 3. Social: follows, blocks, groups, posts
-- ---------------------------------------------------------------------

create table public.follows (
  follower_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  followee_id uuid not null references public.profiles (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (follower_id, followee_id),
  check (follower_id <> followee_id)
);
create index follows_followee_idx on public.follows (followee_id);

create table public.blocks (
  blocker_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  blocked_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
create index blocks_blocked_idx on public.blocks (blocked_id);

create table public.groups (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 3 and 80),
  description text check (char_length(description) <= 300),
  owner_id    uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now()
);

create table public.group_members (
  group_id  uuid not null references public.groups (id) on delete cascade,
  user_id   uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);
create index group_members_user_idx on public.group_members (user_id);

create table public.posts (
  id         uuid primary key default gen_random_uuid(),
  author_id  uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  group_id   uuid references public.groups (id) on delete cascade,
  body       text not null default '' check (char_length(body) <= 3000),
  image_path text,
  audience   text not null default 'campus' check (audience in ('campus', 'followers')),
  created_at timestamptz not null default now(),
  check (body <> '' or image_path is not null)
);
create index posts_created_idx on public.posts (created_at desc);
create index posts_author_idx on public.posts (author_id);
create index posts_group_idx on public.posts (group_id, created_at desc);

create table public.post_likes (
  post_id    uuid not null references public.posts (id) on delete cascade,
  user_id    uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

create table public.post_comments (
  id         uuid primary key default gen_random_uuid(),
  post_id    uuid not null references public.posts (id) on delete cascade,
  author_id  uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  body       text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index post_comments_post_idx on public.post_comments (post_id, created_at);

create function private.are_blocked(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.blocks
                 where (blocker_id = a and blocked_id = b) or (blocker_id = b and blocked_id = a))
$$;

create function private.in_group(g uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.group_members where group_id = g and user_id = auth.uid())
$$;

create function private.follows_user(target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.follows where follower_id = auth.uid() and followee_id = target)
$$;

-- A row may only point at a file inside the author's own folder, so nobody can
-- open someone else's file by attaching its path to their own post.
create function private.own_file(path text) returns boolean
language sql stable set search_path = '' as $$
  select path is null or path like auth.uid()::text || '/%'
$$;

create function private.add_group_owner() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.group_members (group_id, user_id) values (new.id, new.owner_id);
  return new;
end $$;
create trigger groups_add_owner after insert on public.groups
  for each row execute function private.add_group_owner();

-- ---------------------------------------------------------------------
-- 4. Academic: questions, notes, papers, videos, bookmarks
-- ---------------------------------------------------------------------

create table public.questions (
  id          uuid primary key default gen_random_uuid(),
  uploader_id uuid default auth.uid() references public.profiles (id) on delete set null,
  course      text not null check (course = upper(course) and char_length(course) between 3 and 20),
  semester    text not null check (char_length(semester) between 3 and 40),
  exam_type   text not null check (exam_type in ('Quiz', 'Midterm', 'Final', 'Lab', 'Other')),
  teacher     text check (char_length(teacher) <= 100),
  marks       smallint check (marks between 1 and 100),
  topics      text[] not null default '{}',
  body        text not null check (char_length(body) between 5 and 4000),
  file_path   text,
  is_verified boolean not null default false,
  verified_by uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now()
);
create index questions_course_idx on public.questions (course, created_at desc);
create index questions_topics_idx on public.questions using gin (topics);
create index questions_body_trgm_idx on public.questions using gin (body extensions.gin_trgm_ops);

create table public.notes (
  id          uuid primary key default gen_random_uuid(),
  uploader_id uuid default auth.uid() references public.profiles (id) on delete set null,
  course      text not null check (course = upper(course) and char_length(course) between 3 and 20),
  semester    text not null check (char_length(semester) between 3 and 40),
  chapter     text check (char_length(chapter) <= 100),
  title       text not null check (char_length(title) between 3 and 160),
  description text check (char_length(description) <= 1000),
  file_path   text not null,
  file_name   text not null check (char_length(file_name) <= 200),
  file_size   bigint not null check (file_size > 0),
  created_at  timestamptz not null default now()
);
create index notes_course_idx on public.notes (course, created_at desc);

create table public.note_ratings (
  note_id uuid not null references public.notes (id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  rating  smallint not null check (rating between 1 and 5),
  primary key (note_id, user_id)
);

create table public.note_comments (
  id         uuid primary key default gen_random_uuid(),
  note_id    uuid not null references public.notes (id) on delete cascade,
  author_id  uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  body       text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index note_comments_note_idx on public.note_comments (note_id, created_at);

create table public.papers (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  title      text not null check (char_length(title) between 5 and 300),
  authors    text check (char_length(authors) <= 400),
  domain     text not null check (char_length(domain) between 2 and 80),
  department text check (char_length(department) <= 60),
  link       text check (link ~* '^https://' and char_length(link) <= 400),
  privacy    text not null default 'campus' check (privacy in ('campus', 'private')),
  created_at timestamptz not null default now()
);
create index papers_domain_idx on public.papers (domain);

create table public.videos (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  title      text not null check (char_length(title) between 3 and 160),
  course     text check (char_length(course) <= 20),
  url        text not null check (url ~* '^https://' and char_length(url) <= 400),
  privacy    text not null default 'campus' check (privacy in ('campus', 'followers', 'private')),
  created_at timestamptz not null default now()
);
create index videos_owner_idx on public.videos (owner_id);

create table public.bookmarks (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  question_id uuid references public.questions (id) on delete cascade,
  note_id     uuid references public.notes (id) on delete cascade,
  post_id     uuid references public.posts (id) on delete cascade,
  created_at  timestamptz not null default now(),
  check (num_nonnulls(question_id, note_id, post_id) = 1),
  unique (user_id, question_id),
  unique (user_id, note_id),
  unique (user_id, post_id)
);

-- ---------------------------------------------------------------------
-- 5. Messages, notifications, announcements
-- ---------------------------------------------------------------------

create table public.messages (
  id           uuid primary key default gen_random_uuid(),
  sender_id    uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  recipient_id uuid not null references public.profiles (id) on delete cascade,
  body         text not null default '' check (char_length(body) <= 2000),
  image_path   text,
  read_at      timestamptz,
  created_at   timestamptz not null default now(),
  check (sender_id <> recipient_id),
  check (body <> '' or image_path is not null)
);
create index messages_pair_idx on public.messages (sender_id, recipient_id, created_at desc);
create index messages_inbox_idx on public.messages (recipient_id, sender_id, created_at desc);

create table public.notifications (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles (id) on delete cascade,
  actor_id   uuid references public.profiles (id) on delete cascade,
  kind       text not null,
  detail     text,
  link       text,
  read_at    timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);

create table public.announcements (
  id         uuid primary key default gen_random_uuid(),
  author_id  uuid default auth.uid() references public.profiles (id) on delete set null,
  category   text not null check (category in ('general', 'proctor', 'study', 'hackathon', 'activity')),
  title      text not null check (char_length(title) between 3 and 160),
  body       text check (char_length(body) <= 2000),
  link       text check (link ~* '^https://' and char_length(link) <= 400),
  event_date date,
  created_at timestamptz not null default now()
);
create index announcements_created_idx on public.announcements (created_at desc);

-- ---------------------------------------------------------------------
-- 6. Campus life: routine, deadlines, complaints, requests, rooms, reports
-- ---------------------------------------------------------------------

create table public.routine_entries (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  day        smallint not null check (day between 0 and 6),   -- 0 = Sunday
  start_time time not null,
  course     text not null check (char_length(course) between 2 and 40),
  room       text check (char_length(room) <= 30),
  teacher    text check (char_length(teacher) <= 80)
);
create index routine_user_idx on public.routine_entries (user_id, day, start_time);

create table public.deadlines (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  course     text not null check (char_length(course) between 2 and 40),
  type       text not null check (type in ('Assignment', 'Quiz', 'Lab report', 'Project', 'Presentation', 'Other')),
  title      text not null check (char_length(title) between 2 and 160),
  details    text check (char_length(details) <= 1000),
  due_at     timestamptz not null,
  is_done    boolean not null default false,
  created_at timestamptz not null default now()
);
create index deadlines_user_idx on public.deadlines (user_id, due_at);

create table public.complaints (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  category      text not null check (category in ('road', 'lighting', 'waterlogging', 'safety', 'traffic', 'other')),
  street        text not null check (char_length(street) between 2 and 100),
  landmark      text check (char_length(landmark) <= 100),
  incident_date date not null,
  details       text not null check (char_length(details) between 5 and 2000),
  photo_path    text,
  status        text not null default 'submitted' check (status in ('submitted', 'reviewing', 'resolved', 'rejected')),
  admin_note    text check (char_length(admin_note) <= 1000),
  created_at    timestamptz not null default now()
);
create index complaints_user_idx on public.complaints (user_id, created_at desc);

-- Meeting requests to teachers and mentorship requests to alumni
create table public.requests (
  id         uuid primary key default gen_random_uuid(),
  from_id    uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  to_id      uuid not null references public.profiles (id) on delete cascade,
  topic      text not null check (char_length(topic) between 3 and 120),
  message    text not null check (char_length(message) between 5 and 1000),
  status     text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
  reply      text check (char_length(reply) <= 1000),
  created_at timestamptz not null default now(),
  check (from_id <> to_id)
);
create index requests_to_idx on public.requests (to_id, created_at desc);
create index requests_from_idx on public.requests (from_id, created_at desc);

create table public.rooms (
  id         uuid primary key default gen_random_uuid(),
  code       text not null unique check (char_length(code) between 2 and 30),
  building   text not null check (char_length(building) <= 80),
  floor      text check (char_length(floor) <= 20),
  directions text check (char_length(directions) <= 600)
);

create table public.reports (
  id          uuid primary key default gen_random_uuid(),
  reporter_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  target_type text not null check (target_type in ('post', 'question', 'note', 'user')),
  target_id   uuid not null,
  reason      text not null check (reason in ('spam', 'copyright', 'harassment', 'wrong', 'other')),
  details     text check (char_length(details) <= 1000),
  status      text not null default 'open' check (status in ('open', 'closed')),
  created_at  timestamptz not null default now(),
  unique (reporter_id, target_type, target_id)
);

-- ---------------------------------------------------------------------
-- 7. People directory
--    Runs with the owner's rights on purpose, so it can hide columns:
--    a locked profile shows only name, photo and department to others, and
--    phone/address appear only when the owner turned them on.
-- ---------------------------------------------------------------------

create view public.directory with (security_barrier = true) as
select p.id, p.full_name, p.department, p.avatar_path, p.role, p.is_locked, p.created_at,
       case when v.full_view then p.student_id end         as student_id,
       case when v.full_view then p.batch end              as batch,
       case when v.full_view then p.bio end                as bio,
       case when v.full_view then p.skills    else '{}' end as skills,
       case when v.full_view then p.interests else '{}' end as interests,
       case when v.full_view then p.projects  else '{}' end as projects,
       case when v.full_view then p.designation end        as designation,
       case when v.full_view then p.organization end       as organization,
       case when v.full_view then p.country end            as country,
       case when v.full_view then p.office_hours end       as office_hours,
       case when v.full_view then p.link end               as link,
       p.accepting_requests,
       case when v.full_view and s.show_phone   then s.phone end   as phone,
       case when v.full_view and s.show_address then s.address end as address
from public.profiles p
left join public.user_settings s on s.user_id = p.id
cross join lateral (select (not p.is_locked or p.id = auth.uid()) as full_view) v
where p.status = 'active' and private.is_member();

-- ---------------------------------------------------------------------
-- 8. Functions the website calls
-- ---------------------------------------------------------------------

-- Computed columns
create function public.similar_count(q public.questions) returns integer
language sql stable set search_path = '' as $$
  select count(*)::int from public.questions o
  where o.course = q.course and o.id <> q.id
    and extensions.similarity(o.body, q.body) > 0.35
$$;

create function public.rating_avg(n public.notes) returns numeric
language sql stable set search_path = '' as $$
  select round(avg(r.rating), 1) from public.note_ratings r where r.note_id = n.id
$$;

create function public.rating_count(n public.notes) returns integer
language sql stable set search_path = '' as $$
  select count(*)::int from public.note_ratings r where r.note_id = n.id
$$;

-- Earlier questions that look like this one
create function public.similar_questions(p_course text, p_body text, p_exclude uuid default null)
returns table (id uuid, semester text, exam_type text, body text, score real)
language sql stable set search_path = '' as $$
  select o.id, o.semester, o.exam_type, o.body, extensions.similarity(o.body, p_body) as score
  from public.questions o
  where o.course = upper(p_course) and o.id is distinct from p_exclude
    and extensions.similarity(o.body, p_body) > 0.35
  order by score desc limit 8
$$;

create function public.question_facets()
returns table (course text, semesters text[], topics text[], total bigint)
language sql stable set search_path = '' as $$
  select q.course,
         array(select distinct x.semester from public.questions x where x.course = q.course order by 1),
         array(select distinct t from public.questions x, unnest(x.topics) t where x.course = q.course order by 1),
         count(*)
  from public.questions q group by q.course order by q.course
$$;

create function public.topic_trends(p_course text)
returns table (semester text, topic text, total bigint)
language sql stable set search_path = '' as $$
  select q.semester, t, count(*)
  from public.questions q, unnest(q.topics) t
  where q.course = p_course group by 1, 2 order by 3 desc, 2
$$;

create function public.my_conversations()
returns table (peer_id uuid, body text, has_image boolean, from_me boolean, created_at timestamptz, unread bigint)
language sql stable set search_path = '' as $$
  with m as (
    select case when x.sender_id = auth.uid() then x.recipient_id else x.sender_id end as peer, x.*
    from public.messages x where auth.uid() in (x.sender_id, x.recipient_id)
  )
  select * from (
    select distinct on (m.peer) m.peer, m.body, m.image_path is not null, m.sender_id = auth.uid(), m.created_at,
      (select count(*) from public.messages u
       where u.sender_id = m.peer and u.recipient_id = auth.uid() and u.read_at is null)
    from m order by m.peer, m.created_at desc
  ) t order by 5 desc
$$;

create function public.verify_question(p_id uuid, p_verified boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_staff() then raise exception 'Not allowed' using errcode = '42501'; end if;
  update public.questions
  set is_verified = p_verified, verified_by = case when p_verified then auth.uid() end
  where id = p_id;
end $$;

create function public.admin_update_user(p_user uuid, p_role text, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  if p_user = auth.uid() then raise exception 'You cannot change your own role or status'; end if;
  update public.profiles
  set role = p_role, status = p_status, requested_role = null
  where id = p_user;
end $$;

create function public.delete_my_account() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  delete from auth.users where id = auth.uid();
end $$;

-- ---------------------------------------------------------------------
-- 9. Automatic notifications
-- ---------------------------------------------------------------------

create function private.notify(p_user uuid, p_kind text, p_detail text, p_link text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_user is null or p_user = auth.uid() then return; end if;
  if auth.uid() is not null and private.are_blocked(p_user, auth.uid()) then return; end if;
  insert into public.notifications (user_id, actor_id, kind, detail, link)
  values (p_user, auth.uid(), p_kind, left(p_detail, 140), p_link);
end $$;

create function private.on_activity() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_owner uuid; v_text text;
begin
  case tg_table_name
    when 'post_likes' then
      select author_id, body into v_owner, v_text from public.posts where id = new.post_id;
      -- one notification per person per post, even if they like it again
      if not exists (select 1 from public.notifications where user_id = v_owner and actor_id = auth.uid()
                     and kind = 'like' and link = '#/post/' || new.post_id) then
        perform private.notify(v_owner, 'like', v_text, '#/post/' || new.post_id);
      end if;
    when 'post_comments' then
      select author_id into v_owner from public.posts where id = new.post_id;
      perform private.notify(v_owner, 'comment', new.body, '#/post/' || new.post_id);
    when 'note_comments' then
      select uploader_id into v_owner from public.notes where id = new.note_id;
      perform private.notify(v_owner, 'note_comment', new.body, '#/note/' || new.note_id);
    when 'follows' then
      if not exists (select 1 from public.notifications where user_id = new.followee_id
                     and actor_id = auth.uid() and kind = 'follow') then
        perform private.notify(new.followee_id, 'follow', null, '#/u/' || new.follower_id);
      end if;
    when 'requests' then
      if tg_op = 'INSERT' then
        perform private.notify(new.to_id, 'request', new.topic, '#/requests');
      elsif new.status <> old.status then
        perform private.notify(new.from_id, 'request_' || new.status, new.topic, '#/requests');
      end if;
    when 'questions' then
      if new.is_verified and not old.is_verified then
        perform private.notify(new.uploader_id, 'verified', new.body, '#/question/' || new.id);
      end if;
    when 'complaints' then
      if new.status <> old.status then
        perform private.notify(new.user_id, 'complaint_' || new.status, new.street, '#/complaints');
      end if;
  end case;
  return new;
end $$;

create trigger notify_like         after insert on public.post_likes    for each row execute function private.on_activity();
create trigger notify_comment      after insert on public.post_comments for each row execute function private.on_activity();
create trigger notify_note_comment after insert on public.note_comments for each row execute function private.on_activity();
create trigger notify_follow       after insert on public.follows       for each row execute function private.on_activity();
create trigger notify_request      after insert or update on public.requests for each row execute function private.on_activity();
create trigger notify_verified     after update on public.questions     for each row execute function private.on_activity();
create trigger notify_complaint    after update on public.complaints    for each row execute function private.on_activity();

-- ---------------------------------------------------------------------
-- 10. Row Level Security
-- ---------------------------------------------------------------------

do $$
declare t text;
begin
  foreach t in array array['profiles','user_settings','follows','blocks','groups','group_members','posts',
    'post_likes','post_comments','questions','notes','note_ratings','note_comments','papers','videos','bookmarks',
    'messages','notifications','announcements','routine_entries','deadlines','complaints','requests','rooms','reports']
  loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;
alter table private.allowed_email_domains enable row level security;

-- profiles: owner and admins. Everyone else uses the directory view.
create policy "read own or admin" on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select private.is_admin()));
create policy "update own" on public.profiles for update to authenticated
  using (id = (select auth.uid()) and status = 'active') with check (id = (select auth.uid()));

create policy "own settings" on public.user_settings for select to authenticated using (user_id = (select auth.uid()));
create policy "update own settings" on public.user_settings for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy "read" on public.follows for select to authenticated using ((select private.is_member()));
create policy "follow" on public.follows for insert to authenticated
  with check (follower_id = (select auth.uid()) and (select private.is_member())
              and not private.are_blocked(follower_id, followee_id));
create policy "unfollow" on public.follows for delete to authenticated using (follower_id = (select auth.uid()));

create policy "read own" on public.blocks for select to authenticated using (blocker_id = (select auth.uid()));
create policy "block" on public.blocks for insert to authenticated
  with check (blocker_id = (select auth.uid()) and (select private.is_member()));
create policy "unblock" on public.blocks for delete to authenticated using (blocker_id = (select auth.uid()));

create policy "read" on public.groups for select to authenticated using ((select private.is_member()));
create policy "create" on public.groups for insert to authenticated
  with check (owner_id = (select auth.uid()) and (select private.is_member()));
create policy "delete" on public.groups for delete to authenticated
  using (owner_id = (select auth.uid()) or (select private.is_admin()));

create policy "read" on public.group_members for select to authenticated using ((select private.is_member()));
create policy "join" on public.group_members for insert to authenticated
  with check (user_id = (select auth.uid()) and (select private.is_member()));
create policy "leave" on public.group_members for delete to authenticated using (user_id = (select auth.uid()));

create policy "read" on public.posts for select to authenticated using (
  author_id = (select auth.uid()) or (select private.is_admin())
  or ((select private.is_member())
      and not private.are_blocked(author_id, (select auth.uid()))
      and (audience = 'campus' or private.follows_user(author_id))
      and (group_id is null or private.in_group(group_id))));
create policy "create" on public.posts for insert to authenticated
  with check (author_id = (select auth.uid()) and (select private.is_member()) and private.own_file(image_path)
              and (group_id is null or private.in_group(group_id)));
create policy "delete" on public.posts for delete to authenticated
  using (author_id = (select auth.uid()) or (select private.is_admin()));

-- likes and comments are visible to whoever can see the post
create policy "read" on public.post_likes for select to authenticated
  using (exists (select 1 from public.posts p where p.id = post_id));
create policy "like" on public.post_likes for insert to authenticated
  with check (user_id = (select auth.uid()) and (select private.is_member())
              and exists (select 1 from public.posts p where p.id = post_id));
create policy "unlike" on public.post_likes for delete to authenticated using (user_id = (select auth.uid()));

create policy "read" on public.post_comments for select to authenticated
  using (exists (select 1 from public.posts p where p.id = post_id));
create policy "comment" on public.post_comments for insert to authenticated
  with check (author_id = (select auth.uid()) and (select private.is_member())
              and exists (select 1 from public.posts p where p.id = post_id));
create policy "delete" on public.post_comments for delete to authenticated
  using (author_id = (select auth.uid()) or (select private.is_admin()));

create policy "read" on public.questions for select to authenticated using ((select private.is_member()));
create policy "create" on public.questions for insert to authenticated
  with check (uploader_id = (select auth.uid()) and (select private.is_member()) and private.own_file(file_path));
create policy "delete" on public.questions for delete to authenticated
  using (uploader_id = (select auth.uid()) or (select private.is_admin()));

create policy "read" on public.notes for select to authenticated using ((select private.is_member()));
create policy "create" on public.notes for insert to authenticated
  with check (uploader_id = (select auth.uid()) and (select private.is_member()) and private.own_file(file_path));
create policy "delete" on public.notes for delete to authenticated
  using (uploader_id = (select auth.uid()) or (select private.is_admin()));

create policy "read" on public.note_ratings for select to authenticated using ((select private.is_member()));
create policy "rate" on public.note_ratings for insert to authenticated
  with check (user_id = (select auth.uid()) and (select private.is_member())
              and not exists (select 1 from public.notes n where n.id = note_id and n.uploader_id = (select auth.uid())));
create policy "change rating" on public.note_ratings for update to authenticated
  using (user_id = (select auth.uid()) and (select private.is_member())) with check (user_id = (select auth.uid()));

create policy "read" on public.note_comments for select to authenticated using ((select private.is_member()));
create policy "comment" on public.note_comments for insert to authenticated
  with check (author_id = (select auth.uid()) and (select private.is_member()));
create policy "delete" on public.note_comments for delete to authenticated
  using (author_id = (select auth.uid()) or (select private.is_admin()));

create policy "read" on public.papers for select to authenticated
  using (owner_id = (select auth.uid()) or (privacy = 'campus' and (select private.is_member())));
create policy "create" on public.papers for insert to authenticated
  with check (owner_id = (select auth.uid()) and (select private.is_member()));
create policy "delete" on public.papers for delete to authenticated
  using (owner_id = (select auth.uid()) or (select private.is_admin()));

create policy "read" on public.videos for select to authenticated using (
  owner_id = (select auth.uid())
  or ((select private.is_member()) and (privacy = 'campus' or (privacy = 'followers' and private.follows_user(owner_id)))));
create policy "create" on public.videos for insert to authenticated
  with check (owner_id = (select auth.uid()) and (select private.is_member()));
create policy "delete" on public.videos for delete to authenticated
  using (owner_id = (select auth.uid()) or (select private.is_admin()));

create policy "own" on public.bookmarks for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()) and (select private.is_member()));

-- messages: only the two people in the conversation. Admins have no access.
create policy "read own" on public.messages for select to authenticated
  using ((select auth.uid()) in (sender_id, recipient_id) and (select private.is_member()));
create policy "send" on public.messages for insert to authenticated
  with check (sender_id = (select auth.uid()) and private.own_file(image_path) and (select private.is_member())
              and not private.are_blocked(sender_id, recipient_id));
create policy "mark read" on public.messages for update to authenticated
  using (recipient_id = (select auth.uid())) with check (recipient_id = (select auth.uid()));

create policy "read own" on public.notifications for select to authenticated using (user_id = (select auth.uid()));
create policy "mark read" on public.notifications for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "clear" on public.notifications for delete to authenticated using (user_id = (select auth.uid()));

create policy "read" on public.announcements for select to authenticated using ((select private.is_member()));
create policy "publish" on public.announcements for insert to authenticated
  with check (author_id = (select auth.uid()) and (select private.is_admin()));
create policy "delete" on public.announcements for delete to authenticated using ((select private.is_admin()));

create policy "own" on public.routine_entries for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()) and (select private.is_member()));
create policy "own" on public.deadlines for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()) and (select private.is_member()));

create policy "read" on public.complaints for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));
create policy "submit" on public.complaints for insert to authenticated
  with check (user_id = (select auth.uid()) and (select private.is_member()) and private.own_file(photo_path));
create policy "admin updates status" on public.complaints for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

create policy "read" on public.requests for select to authenticated
  using ((select auth.uid()) in (from_id, to_id));
create policy "send" on public.requests for insert to authenticated
  with check (from_id = (select auth.uid()) and (select private.is_member())
              and not private.are_blocked(from_id, to_id)
              and exists (select 1 from public.directory d
                          where d.id = to_id and d.role in ('teacher', 'alumni') and d.accepting_requests));
create policy "answer" on public.requests for update to authenticated
  using (to_id = (select auth.uid()) and (select private.is_member())) with check (to_id = (select auth.uid()));
create policy "withdraw" on public.requests for delete to authenticated
  using (from_id = (select auth.uid()) and status = 'pending');

create policy "read" on public.rooms for select to authenticated using ((select private.is_member()));
create policy "admin" on public.rooms for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

create policy "read" on public.reports for select to authenticated
  using (reporter_id = (select auth.uid()) or (select private.is_admin()));
create policy "report" on public.reports for insert to authenticated
  with check (reporter_id = (select auth.uid()) and (select private.is_member()));
create policy "close" on public.reports for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

-- ---------------------------------------------------------------------
-- 11. Grants. Column lists stop users from setting role, status,
--     is_verified and similar fields themselves.
-- ---------------------------------------------------------------------

revoke all on all tables    in schema public from anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;
revoke all on all functions in schema private from public, anon, authenticated;

grant usage on schema public  to authenticated, service_role;
grant usage on schema private to authenticated;
grant execute on function private.is_member(), private.is_admin(), private.is_staff(),
  private.are_blocked(uuid, uuid), private.own_file(text), private.in_group(uuid), private.follows_user(uuid) to authenticated;
grant all on all tables in schema public to service_role;

grant select on all tables in schema public to authenticated;
grant delete on public.follows, public.blocks, public.groups, public.group_members, public.posts, public.post_likes,
  public.post_comments, public.questions, public.notes, public.note_comments, public.papers, public.videos,
  public.bookmarks, public.notifications, public.announcements, public.routine_entries, public.deadlines,
  public.requests, public.rooms to authenticated;

grant update (full_name, student_id, department, batch, requested_role, bio, avatar_path, skills, interests, projects,
  courses, is_locked, designation, organization, country, office_hours, link, accepting_requests)
  on public.profiles to authenticated;
grant update (phone, address, show_phone, show_address, announcements_seen_at, study_abroad)
  on public.user_settings to authenticated;
grant insert (followee_id)                                  on public.follows         to authenticated;
grant insert (blocked_id)                                   on public.blocks          to authenticated;
grant insert (name, description)                            on public.groups          to authenticated;
grant insert (group_id)                                     on public.group_members   to authenticated;
grant insert (group_id, body, image_path, audience)         on public.posts           to authenticated;
grant insert (post_id)                                      on public.post_likes      to authenticated;
grant insert (post_id, body)                                on public.post_comments   to authenticated;
grant insert (course, semester, exam_type, teacher, marks, topics, body, file_path) on public.questions to authenticated;
grant insert (course, semester, chapter, title, description, file_path, file_name, file_size) on public.notes to authenticated;
grant insert (note_id, user_id, rating), update (note_id, user_id, rating) on public.note_ratings to authenticated;
grant insert (note_id, body)                                on public.note_comments   to authenticated;
grant insert (title, authors, domain, department, link, privacy) on public.papers     to authenticated;
grant insert (title, course, url, privacy)                  on public.videos          to authenticated;
grant insert (question_id, note_id, post_id)                on public.bookmarks       to authenticated;
grant insert (recipient_id, body, image_path), update (read_at) on public.messages    to authenticated;
grant update (read_at)                                      on public.notifications   to authenticated;
grant insert (category, title, body, link, event_date)      on public.announcements   to authenticated;
grant insert (day, start_time, course, room, teacher)       on public.routine_entries to authenticated;
grant insert (course, type, title, details, due_at), update (is_done) on public.deadlines to authenticated;
grant insert (category, street, landmark, incident_date, details, photo_path), update (status, admin_note)
  on public.complaints to authenticated;
grant insert (to_id, topic, message), update (status, reply) on public.requests       to authenticated;
grant insert (code, building, floor, directions), update (code, building, floor, directions) on public.rooms to authenticated;
grant insert (target_type, target_id, reason, details), update (status) on public.reports to authenticated;

grant execute on function public.similar_count(public.questions), public.rating_avg(public.notes),
  public.rating_count(public.notes), public.similar_questions(text, text, uuid), public.question_facets(),
  public.topic_trends(text), public.my_conversations(), public.verify_question(uuid, boolean),
  public.admin_update_user(uuid, text, text), public.delete_my_account() to authenticated;
grant usage on schema extensions to authenticated;

-- ---------------------------------------------------------------------
-- 12. File storage
-- ---------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('avatars', 'avatars', true,   2097152, array['image/jpeg','image/png','image/webp']),
  ('uploads', 'uploads', false, 20971520, array['image/jpeg','image/png','image/webp','application/pdf',
     'application/vnd.ms-powerpoint','application/vnd.openxmlformats-officedocument.presentationml.presentation']),
  ('chat',    'chat',    false,  5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update
  set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- Everyone writes only inside a folder named after their own user id.
create policy "campusq upload" on storage.objects for insert to authenticated
  with check (bucket_id in ('avatars', 'uploads', 'chat')
              and (storage.foldername(name))[1] = (select auth.uid())::text
              and (select private.is_member()));
create policy "campusq delete own" on storage.objects for delete to authenticated
  using (bucket_id in ('avatars', 'uploads', 'chat') and (storage.foldername(name))[1] = (select auth.uid())::text);
-- A file is readable when the caller can read the row that uses it.
create policy "campusq read" on storage.objects for select to authenticated using (
  ((storage.foldername(name))[1] = (select auth.uid())::text and bucket_id in ('avatars', 'uploads', 'chat'))
  or (bucket_id = 'uploads' and (
        exists (select 1 from public.posts x      where x.image_path = objects.name)
     or exists (select 1 from public.questions x  where x.file_path  = objects.name)
     or exists (select 1 from public.notes x      where x.file_path  = objects.name)
     or exists (select 1 from public.complaints x where x.photo_path = objects.name)))
  or (bucket_id = 'chat' and exists (select 1 from public.messages x where x.image_path = objects.name)));
create index posts_image_idx on public.posts (image_path) where image_path is not null;
create index questions_file_idx on public.questions (file_path) where file_path is not null;
create index notes_file_idx on public.notes (file_path);
create index messages_image_idx on public.messages (image_path) where image_path is not null;

-- ---------------------------------------------------------------------
-- 13. Live updates for chat and notifications
-- ---------------------------------------------------------------------

alter publication supabase_realtime add table public.messages, public.notifications;

-- ---------------------------------------------------------------------
-- 14. Admin approval (same as update-approval.sql)
--     Uploads stay private to their owner and the admins until approved.
-- ---------------------------------------------------------------------

do $$
declare t text;
begin
  foreach t in array array['questions', 'notes', 'papers'] loop
    execute format('alter table public.%I
      add column if not exists status text not null default ''pending''
        check (status in (''pending'', ''approved'', ''rejected'')),
      add column if not exists review_note text check (char_length(review_note) <= 500),
      add column if not exists reviewed_by uuid references public.profiles (id) on delete set null,
      add column if not exists reviewed_at timestamptz', t);
    execute format('create index if not exists %I on public.%I (status, created_at)', t || '_status_idx', t);
  end loop;
end $$;

create or replace function private.approve_admin_upload() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if private.is_admin() then
    new.status := 'approved'; new.reviewed_by := auth.uid(); new.reviewed_at := now();
  end if;
  return new;
end $$;
drop trigger if exists approve_admin_upload on public.questions;
drop trigger if exists approve_admin_upload on public.notes;
drop trigger if exists approve_admin_upload on public.papers;
create trigger approve_admin_upload before insert on public.questions for each row execute function private.approve_admin_upload();
create trigger approve_admin_upload before insert on public.notes     for each row execute function private.approve_admin_upload();
create trigger approve_admin_upload before insert on public.papers    for each row execute function private.approve_admin_upload();

-- Who can read what
drop policy if exists "read" on public.questions;
create policy "read" on public.questions for select to authenticated using (
  (select private.is_member())
  and (status = 'approved' or uploader_id = (select auth.uid()) or (select private.is_admin())));
drop policy if exists "read" on public.notes;
create policy "read" on public.notes for select to authenticated using (
  (select private.is_member())
  and (status = 'approved' or uploader_id = (select auth.uid()) or (select private.is_admin())));
drop policy if exists "read" on public.papers;
create policy "read" on public.papers for select to authenticated using (
  owner_id = (select auth.uid())
  or (privacy = 'campus' and (select private.is_member()) and (status = 'approved' or (select private.is_admin()))));

-- Ratings and comments follow the note they belong to
drop policy if exists "read" on public.note_ratings;
create policy "read" on public.note_ratings for select to authenticated
  using (exists (select 1 from public.notes n where n.id = note_id));
drop policy if exists "rate" on public.note_ratings;
create policy "rate" on public.note_ratings for insert to authenticated
  with check (user_id = (select auth.uid()) and (select private.is_member())
    and exists (select 1 from public.notes n
                where n.id = note_id and n.status = 'approved' and n.uploader_id is distinct from (select auth.uid())));
drop policy if exists "read" on public.note_comments;
create policy "read" on public.note_comments for select to authenticated
  using (exists (select 1 from public.notes n where n.id = note_id));
drop policy if exists "comment" on public.note_comments;
create policy "comment" on public.note_comments for insert to authenticated
  with check (author_id = (select auth.uid()) and (select private.is_member())
    and exists (select 1 from public.notes n where n.id = note_id));

-- A file in the question bank or notes cannot be swapped after approval
drop policy if exists "campusq delete own" on storage.objects;
create policy "campusq delete own" on storage.objects for delete to authenticated using (
  bucket_id in ('avatars', 'uploads', 'chat')
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and not exists (select 1 from public.questions x where x.file_path = objects.name)
  and not exists (select 1 from public.notes x where x.file_path = objects.name));

-- Approve or reject
create or replace function public.review_submission(p_type text, p_id uuid, p_status text, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_owner uuid; v_title text; v_link text;
begin
  if not private.is_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  if p_status not in ('approved', 'rejected') then raise exception 'Unknown status'; end if;
  if p_status = 'rejected' and coalesce(trim(p_note), '') = '' then raise exception 'A reason is required'; end if;
  case p_type
    when 'question' then
      update public.questions set status = p_status, review_note = p_note, reviewed_by = auth.uid(), reviewed_at = now()
      where id = p_id returning uploader_id, body into v_owner, v_title;
      v_link := '#/question/' || p_id;
    when 'note' then
      update public.notes set status = p_status, review_note = p_note, reviewed_by = auth.uid(), reviewed_at = now()
      where id = p_id returning uploader_id, title into v_owner, v_title;
      v_link := '#/note/' || p_id;
    when 'paper' then
      update public.papers set status = p_status, review_note = p_note, reviewed_by = auth.uid(), reviewed_at = now()
      where id = p_id and privacy = 'campus' returning owner_id, title into v_owner, v_title;
      v_link := '#/panel';
    else raise exception 'Unknown type';
  end case;
  if not found then raise exception 'This item no longer exists'; end if;
  -- written directly: a review result must arrive even if the member blocked the admin
  if v_owner is not null and v_owner <> auth.uid() then
    insert into public.notifications (user_id, actor_id, kind, detail, link)
    values (v_owner, auth.uid(), 'upload_' || p_status, left(v_title, 140), v_link);
  end if;
end $$;

-- Search helpers count approved questions only
create or replace function public.similar_count(q public.questions) returns integer
language sql stable set search_path = '' as $$
  select count(*)::int from public.questions o
  where o.course = q.course and o.id <> q.id and o.status = 'approved'
    and extensions.similarity(o.body, q.body) > 0.35
$$;
create or replace function public.similar_questions(p_course text, p_body text, p_exclude uuid default null)
returns table (id uuid, semester text, exam_type text, body text, score real)
language sql stable set search_path = '' as $$
  select o.id, o.semester, o.exam_type, o.body, extensions.similarity(o.body, p_body) as score
  from public.questions o
  where o.course = upper(p_course) and o.id is distinct from p_exclude and o.status = 'approved'
    and extensions.similarity(o.body, p_body) > 0.35
  order by score desc limit 8
$$;
create or replace function public.question_facets()
returns table (course text, semesters text[], topics text[], total bigint)
language sql stable set search_path = '' as $$
  select q.course,
         array(select distinct x.semester from public.questions x where x.course = q.course and x.status = 'approved' order by 1),
         array(select distinct t from public.questions x, unnest(x.topics) t where x.course = q.course and x.status = 'approved' order by 1),
         count(*)
  from public.questions q where q.status = 'approved' group by q.course order by q.course
$$;
create or replace function public.topic_trends(p_course text)
returns table (semester text, topic text, total bigint)
language sql stable set search_path = '' as $$
  select q.semester, t, count(*)
  from public.questions q, unnest(q.topics) t
  where q.course = p_course and q.status = 'approved' group by 1, 2 order by 3 desc, 2
$$;

-- Approval replaces the old "verified" mark
drop trigger if exists notify_verified on public.questions;
drop function if exists public.verify_question(uuid, boolean);

revoke all on function private.approve_admin_upload() from public, anon, authenticated;
revoke all on function public.review_submission(text, uuid, text, text) from public, anon;
grant execute on function public.review_submission(text, uuid, text, text) to authenticated;

notify pgrst, 'reload schema';

-- ---------------------------------------------------------------------
-- 15. Campus map (same as update-map.sql)
--     Positions: OpenStreetMap contributors (ODbL). Offices: DIU layout plans.
-- ---------------------------------------------------------------------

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

-- ---------------------------------------------------------------------
-- 16. Medical center (same as update-medical.sql)
--     Doctors, online serials, pharmacy stock, ambulance, emergency, referrals.
-- ---------------------------------------------------------------------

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

-- ---------------------------------------------------------------------
-- 17. Blood bank + mental health (same as update-bloodbank.sql)
-- ---------------------------------------------------------------------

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

-- ---------------------------------------------------------------------
-- After you have signed up on the site, make yourself the first admin:
--   update public.profiles set role = 'admin' where email = 'your-id@diu.edu.bd';
-- ---------------------------------------------------------------------
