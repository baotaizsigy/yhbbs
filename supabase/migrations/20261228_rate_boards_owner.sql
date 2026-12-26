-- ============================================================
-- 登录/注册 IP 限流表 + 站长标识 + 板块调整（去二手闲置，加华友杂谈/情投一华）
-- 可重复执行
-- ============================================================

-- 1) 登录 / 注册 / 免邮箱申请 尝试记录（每个 IP 15 分钟最多 3 次，登录注册合并计数）
create table if not exists public.auth_rate_limits (
  id bigint generated always as identity primary key,
  ip text not null,
  action text not null check (action in ('login', 'register', 'apply')),
  created_at timestamptz not null default now()
);
create index if not exists auth_rate_limits_ip_time_idx on public.auth_rate_limits (ip, created_at desc);
alter table public.auth_rate_limits enable row level security;
grant all on public.auth_rate_limits to service_role;
grant usage, select on all sequences in schema public to service_role;

-- 2) 站长标识（绿色「站长」徽章）
-- 允许 SQL Editor / service_role 直接维护（auth.role() 与 auth.uid() 同时为空 = 控制台上下文）
create or replace function public.guard_profile_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(auth.role(), '') = 'service_role' or (auth.role() is null and auth.uid() is null) then
    return new;
  end if;
  if public.is_admin() then
    new.id := old.id;
    new.username := old.username;
    new.created_at := old.created_at;
    new.is_owner := old.is_owner;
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
  new.is_owner := old.is_owner;
  return new;
end $$;

create or replace function public.guard_post_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('app.internal', true), '') = '1' then
    return new;
  end if;
  if coalesce(auth.role(), '') = 'service_role' or (auth.role() is null and auth.uid() is null) then
    return new;
  end if;
  if public.is_staff() then
    new.author_id := old.author_id;
    new.board_id := old.board_id;
    new.created_at := old.created_at;
    new.like_count := old.like_count;
    new.comment_count := old.comment_count;
    new.updated_at := now();
    return new;
  end if;
  if not public.is_active_user() then
    raise exception '账号暂不可用（待审核或已被限制）' using errcode = 'P0001';
  end if;
  new.author_id := old.author_id;
  new.board_id := old.board_id;
  new.created_at := old.created_at;
  new.like_count := old.like_count;
  new.comment_count := old.comment_count;
  new.is_pinned := old.is_pinned;
  if not (old.status = 'published' and new.status = 'removed') then
    new.status := old.status;
  end if;
  new.updated_at := now();
  return new;
end $$;

create or replace function public.guard_comment_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('app.internal', true), '') = '1' then
    return new;
  end if;
  if coalesce(auth.role(), '') = 'service_role' or (auth.role() is null and auth.uid() is null) then
    return new;
  end if;
  if public.is_staff() then
    new.author_id := old.author_id;
    new.post_id := old.post_id;
    new.created_at := old.created_at;
    new.like_count := old.like_count;
    return new;
  end if;
  if not public.is_active_user() then
    raise exception '账号暂不可用（待审核或已被限制）' using errcode = 'P0001';
  end if;
  new.author_id := old.author_id;
  new.post_id := old.post_id;
  new.created_at := old.created_at;
  new.like_count := old.like_count;
  new.status := old.status;
  return new;
end $$;

create or replace function public.guard_message_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(auth.role(), '') = 'service_role' or (auth.role() is null and auth.uid() is null) then
    return new;
  end if;
  new.sender_id := old.sender_id;
  new.receiver_id := old.receiver_id;
  new.content := old.content;
  new.created_at := old.created_at;
  return new;
end $$;

alter table public.profiles add column if not exists is_owner boolean not null default false;
update public.profiles set is_owner = true where username = 'eirra';

create or replace view public.post_feed with (security_invoker = true) as
select
  p.id,
  p.board_id,
  b.slug as board_slug,
  b.name as board_name,
  b.kind as board_kind,
  p.title,
  p.content,
  p.is_anonymous,
  p.images,
  p.status,
  p.is_pinned,
  p.like_count,
  p.comment_count,
  p.created_at,
  p.updated_at,
  case when p.is_anonymous and p.author_id is distinct from auth.uid() and not public.is_staff()
       then null else p.author_id end as author_id,
  case when p.is_anonymous and p.author_id is distinct from auth.uid() and not public.is_staff()
       then null else pr.username end as author_username,
  case when p.is_anonymous and p.author_id is distinct from auth.uid() and not public.is_staff()
       then ('匿名同学 #' || left(replace(p.id::text, '-', ''), 4)) else pr.display_name end as author_name,
  case when p.is_anonymous and p.author_id is distinct from auth.uid() and not public.is_staff()
       then null else pr.avatar_url end as author_avatar,
  case when p.is_anonymous and p.author_id is distinct from auth.uid() and not public.is_staff()
       then null else pr.role end as author_role,
  exists (select 1 from public.poll_options po where po.post_id = p.id) as has_poll,
  case when p.is_anonymous and p.author_id is distinct from auth.uid() and not public.is_staff()
       then false else coalesce(pr.is_owner, false) end as author_is_owner
from public.posts p
join public.boards b on b.id = p.board_id
join public.profiles pr on pr.id = p.author_id;

create or replace view public.comment_feed with (security_invoker = true) as
select
  c.id,
  c.post_id,
  c.reply_to_id,
  c.is_anonymous,
  c.status,
  c.like_count,
  c.created_at,
  c.content,
  case when c.is_anonymous and c.author_id is distinct from auth.uid() and not public.is_staff()
       then null else c.author_id end as author_id,
  case when c.is_anonymous and c.author_id is distinct from auth.uid() and not public.is_staff()
       then null else pr.username end as author_username,
  case when c.is_anonymous and c.author_id is distinct from auth.uid() and not public.is_staff()
       then ('匿名同学 #' || left(replace(c.id::text, '-', ''), 4)) else pr.display_name end as author_name,
  case when c.is_anonymous and c.author_id is distinct from auth.uid() and not public.is_staff()
       then null else pr.avatar_url end as author_avatar,
  case when c.is_anonymous and c.author_id is distinct from auth.uid() and not public.is_staff()
       then null else pr.role end as author_role,
  case when c.is_anonymous and c.author_id is distinct from auth.uid() and not public.is_staff()
       then false else coalesce(pr.is_owner, false) end as author_is_owner
from public.comments c
join public.profiles pr on pr.id = c.author_id;

-- 3) 板块调整：去掉「二手闲置」；新增「华友杂谈」（论坛第一位）和「情投一华」
delete from public.boards b
 where b.slug = 'market'
   and not exists (select 1 from public.posts p where p.board_id = b.id);
update public.boards
   set is_active = false
 where slug = 'market'
   and exists (select 1 from public.posts p where p.board_id = boards.id);

insert into public.boards (slug, name, description, kind, icon, sort_order, is_active)
values
  ('huayou', '华友杂谈', '天南海北随便聊，英华人的茶话会', 'forum', '谈', 1, true),
  ('qingtou-yihua', '情投一华', '找搭子、交朋友、心动的悄悄话', 'forum', '缘', 15, true)
on conflict (slug) do update
  set name = excluded.name,
      description = excluded.description,
      kind = excluded.kind,
      icon = excluded.icon,
      sort_order = excluded.sort_order,
      is_active = excluded.is_active;

update public.boards set sort_order = 10, is_active = true where slug = 'campus-life';
update public.boards set sort_order = 20, is_active = true where slug = 'study';
update public.boards set sort_order = 30, is_active = true where slug = 'clubs';
update public.boards set sort_order = 50, is_active = true where slug = 'lost-found';
update public.boards set sort_order = 60, is_active = true where slug = 'feedback';
