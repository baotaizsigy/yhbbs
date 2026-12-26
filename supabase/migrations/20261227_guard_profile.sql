-- ============================================================
-- 班级/学号私密资料 + 昵称唯一 + 封禁用户禁止上传/改资料
-- 可重复执行；对应「注册/登录必填班级学号」「昵称不可重复」
-- ============================================================

create table if not exists public.profile_private (
  id uuid primary key references public.profiles(id) on delete cascade,
  class_name text not null default '' check (char_length(class_name) <= 30),
  student_no text not null default '' check (char_length(student_no) <= 20),
  updated_at timestamptz not null default now()
);

alter table public.profile_private enable row level security;

drop policy if exists "profile_private_select_self_or_staff" on public.profile_private;
create policy "profile_private_select_self_or_staff" on public.profile_private
  for select to authenticated
  using (id = auth.uid() or public.is_staff());

drop policy if exists "profile_private_insert_self" on public.profile_private;
create policy "profile_private_insert_self" on public.profile_private
  for insert to authenticated
  with check (id = auth.uid());

drop policy if exists "profile_private_update_self_or_admin" on public.profile_private;
create policy "profile_private_update_self_or_admin" on public.profile_private
  for update to authenticated
  using (id = auth.uid() or public.is_admin())
  with check (id = auth.uid() or public.is_admin());

grant select, insert, update on public.profile_private to authenticated;
grant all on public.profile_private to service_role;

-- 昵称不可重复（不区分大小写）
create unique index if not exists profiles_display_name_lower_idx on public.profiles (lower(display_name));

create or replace function public.is_display_name_available(p_name text)
returns boolean language sql stable security definer set search_path = public as $$
  select case
    when p_name is null then false
    when char_length(trim(p_name)) < 1 or char_length(trim(p_name)) > 24 then false
    else not exists (
      select 1 from public.profiles p
      where lower(p.display_name) = lower(trim(p_name))
        and p.id is distinct from auth.uid()
    )
  end;
$$;
grant execute on function public.is_display_name_available(text) to anon, authenticated;

-- 新用户触发器：写入班级/学号到私密表（来自注册元数据）
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_username text;
  v_display text;
  v_approved boolean;
  v_note text;
  v_class text;
  v_student text;
  v_role text := 'user';
begin
  v_username := nullif(trim(new.raw_user_meta_data ->> 'username'), '');
  if v_username is null then
    v_username := split_part(new.email, '@', 1);
  end if;
  v_username := left(v_username, 16);

  v_display := nullif(trim(new.raw_user_meta_data ->> 'display_name'), '');
  if v_display is null then
    v_display := v_username;
  end if;

  v_approved := coalesce((new.raw_user_meta_data ->> 'approved')::boolean, true);
  v_note := nullif(trim(new.raw_user_meta_data ->> 'apply_note'), '');
  v_class := left(trim(coalesce(new.raw_user_meta_data ->> 'class_name', '')), 30);
  v_student := left(trim(coalesce(new.raw_user_meta_data ->> 'student_no', '')), 20);

  if v_approved and not exists (select 1 from public.profiles where role = 'admin') then
    v_role := 'admin';
  end if;

  insert into public.profiles (id, username, display_name, approved, role, apply_note)
  values (new.id, v_username, left(v_display, 24), v_approved, v_role, v_note);

  insert into public.profile_private (id, class_name, student_no)
  values (new.id, v_class, v_student)
  on conflict (id) do nothing;

  return new;
end $$;

-- 封禁 / 待审核用户改资料也拦截
create or replace function public.guard_profile_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(auth.role(), '') = 'service_role' then
    return new;
  end if;
  if public.is_admin() then
    new.id := old.id;
    new.username := old.username;
    new.created_at := old.created_at;
    return new;
  end if;
  if not public.is_active_user() then
    raise exception '账号暂不可用（待审核或已被限制）' using errcode = 'P0001';
  end if;
  new.id := old.id;
  new.username := old.username;
  new.created_at := old.created_at;
  new.role := old.role;
  new.approved := old.approved;
  new.banned_until := old.banned_until;
  new.ban_reason := old.ban_reason;
  new.apply_note := old.apply_note;
  return new;
end $$;

-- 封禁 / 待审核用户不能上传图片
drop policy if exists "media_user_insert" on storage.objects;
create policy "media_user_insert" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'media'
    and (storage.foldername(name))[1] = auth.uid()::text
    and public.is_active_user()
  );
