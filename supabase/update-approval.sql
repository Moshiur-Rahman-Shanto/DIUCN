-- =====================================================================
--  Admin approval for questions, notes and research papers
--
--  Existing project: run this file once in the SQL Editor.
--  New project: schema.sql already contains it.
--  Safe to run more than once.
--
--  * Everything a member adds starts as "pending".
--  * Pending and rejected items, and their files, can be read only by the
--    person who added them and by admins. The database enforces this.
--  * Only admins can approve or reject. What an admin adds is approved.
--  * Items that were already in the bank also wait for approval.
-- =====================================================================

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
