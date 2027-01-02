-- ============================================================
-- 英华小论坛 · Supabase schema
-- 在 Supabase SQL Editor 里整份执行（或用 Management API 执行）。
-- 可重复执行：表用 if not exists，函数/触发器/策略先 drop 再建。
-- 权限模型：所有表都开 RLS；anon 只有公开读；写操作要登录 + 已审核 + 未封禁。
-- 管理员角色：profiles.role in ('user','mod','admin')；第一个注册的用户自动成为 admin。
-- ============================================================

-- ---------- 1. 表 ----------

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique check (username ~ '^[^[:space:]@/\\:*?"<>|]{2,16}$'),
  display_name text not null default '' check (char_length(display_name) <= 24),
  avatar_url text,
  bio text not null default '' check (char_length(bio) <= 200),
  role text not null default 'user' check (role in ('user', 'mod', 'admin')),
  approved boolean not null default true,
  apply_note text,
  banned_until timestamptz,
  ban_reason text,
  is_owner boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index if not exists profiles_username_lower_idx on public.profiles (lower(username));
create index if not exists profiles_role_idx on public.profiles (role);
create index if not exists profiles_approved_idx on public.profiles (approved) where approved = false;

create table if not exists public.boards (
  id bigint generated always as identity primary key,
  slug text not null unique check (slug ~ '^[a-z0-9-]{2,32}$'),
  name text not null check (char_length(name) between 1 and 20),
  description text not null default '' check (char_length(description) <= 120),
  kind text not null default 'forum' check (kind in ('forum', 'confession')),
  icon text not null default '' check (char_length(icon) <= 4),
  sort_order int not null default 100,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  board_id bigint not null references public.boards(id) on delete restrict,
  author_id uuid not null references public.profiles(id) on delete cascade,
  title text not null default '' check (char_length(title) <= 80),
  content text not null check (char_length(content) between 1 and 8000),
  is_anonymous boolean not null default false,
  images text[] not null default '{}' check (array_length(images, 1) is null or array_length(images, 1) <= 9),
  status text not null default 'published' check (status in ('published', 'removed')),
  is_pinned boolean not null default false,
  like_count int not null default 0,
  comment_count int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists posts_board_created_idx on public.posts (board_id, created_at desc);
create index if not exists posts_author_idx on public.posts (author_id, created_at desc);
create index if not exists posts_status_created_idx on public.posts (status, created_at desc);
create index if not exists posts_hot_idx on public.posts (like_count desc, comment_count desc, created_at desc);

create table if not exists public.poll_options (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  text text not null check (char_length(text) between 1 and 80),
  ord int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists poll_options_post_idx on public.poll_options (post_id, ord);

create table if not exists public.poll_votes (
  post_id uuid not null references public.posts(id) on delete cascade,
  option_id uuid not null references public.poll_options(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
create index if not exists poll_votes_option_idx on public.poll_votes (option_id);

create table if not exists public.comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  reply_to_id uuid references public.comments(id) on delete set null,
  content text not null check (char_length(content) between 1 and 2000),
  is_anonymous boolean not null default false,
  status text not null default 'published' check (status in ('published', 'removed')),
  like_count int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists comments_post_idx on public.comments (post_id, created_at);
create index if not exists comments_author_idx on public.comments (author_id, created_at desc);

create table if not exists public.post_likes (
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
create index if not exists post_likes_user_idx on public.post_likes (user_id);

create table if not exists public.comment_likes (
  comment_id uuid not null references public.comments(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (comment_id, user_id)
);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles(id) on delete cascade,
  receiver_id uuid not null references public.profiles(id) on delete cascade,
  content text not null default '' check (char_length(content) <= 2000),
  reply_to_id uuid references public.messages(id) on delete set null,
  reply_quote text,
  image_url text,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  check (sender_id <> receiver_id),
  check (char_length(content) > 0 or image_url is not null)
);
create index if not exists messages_pair_idx on public.messages (sender_id, receiver_id, created_at desc);
create index if not exists messages_receiver_unread_idx on public.messages (receiver_id) where read_at is null;

create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  target_type text not null check (target_type in ('post', 'comment', 'user', 'message')),
  target_id uuid not null,
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  reason text not null check (char_length(reason) between 1 and 40),
  detail text not null default '' check (char_length(detail) <= 500),
  status text not null default 'open' check (status in ('open', 'resolved', 'dismissed')),
  created_at timestamptz not null default now(),
  handled_by uuid references public.profiles(id) on delete set null,
  handled_at timestamptz
);
create index if not exists reports_status_idx on public.reports (status, created_at desc);

create table if not exists public.sensitive_words (
  id bigint generated always as identity primary key,
  word text not null unique check (char_length(word) between 1 and 30),
  created_at timestamptz not null default now()
);

-- 免邮箱申请限流记录（只允许 service_role 读写，前端不可见）
create table if not exists public.apply_attempts (
  id bigint generated always as identity primary key,
  ip text not null,
  created_at timestamptz not null default now()
);
create index if not exists apply_attempts_ip_idx on public.apply_attempts (ip, created_at desc);

-- ---------- 2. 权限辅助函数（security definer，避免 RLS 递归） ----------

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin');
$$;

create or replace function public.is_staff()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('admin', 'mod'));
$$;

create or replace function public.is_active_user()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and p.approved = true
      and (p.banned_until is null or p.banned_until < now())
  );
$$;

create or replace function public.is_username_available(p_username text)
returns boolean language sql stable security definer set search_path = public as $$
  select case
    when p_username is null then false
    when p_username !~ '^[^[:space:]@/\\:*?"<>|]{2,16}$' then false
    else not exists (
      select 1 from public.profiles p
      where lower(p.username) = lower(p_username)
        and p.id is distinct from auth.uid()
    )
  end;
$$;

-- ---------- 3. 对外的视图（匿名发帖在这里做脱敏） ----------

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

-- ---------- 4. 触发器函数 ----------

-- 新用户 → 自动建 profile；第一个 admin 自动上任
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_username text;
  v_display text;
  v_approved boolean;
  v_note text;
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

  if v_approved and not exists (select 1 from public.profiles where role = 'admin') then
    v_role := 'admin';
  end if;

  insert into public.profiles (id, username, display_name, approved, role, apply_note)
  values (new.id, v_username, left(v_display, 24), v_approved, v_role, v_note);

  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

-- 普通用户改资料时，不能顺手把自己改成 admin / 解封 / 改用户名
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

drop trigger if exists profiles_guard_update on public.profiles;
create trigger profiles_guard_update
before update on public.profiles
for each row execute function public.guard_profile_update();

-- 帖子：作者只能改正文；版主可改 status / is_pinned；内部计数更新放行
create or replace function public.guard_post_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('app.internal', true), '') = '1' then
    return new;
  end if;
  if coalesce(auth.role(), '') = 'service_role' then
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
  -- 作者可以删自己的帖子（通过设为 removed），但不能自己恢复
  if not (old.status = 'published' and new.status = 'removed') then
    new.status := old.status;
  end if;
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists posts_guard_update on public.posts;
create trigger posts_guard_update
before update on public.posts
for each row execute function public.guard_post_update();

-- 评论：同上
create or replace function public.guard_comment_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('app.internal', true), '') = '1' then
    return new;
  end if;
  if coalesce(auth.role(), '') = 'service_role' then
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

drop trigger if exists comments_guard_update on public.comments;
create trigger comments_guard_update
before update on public.comments
for each row execute function public.guard_comment_update();

-- 私信：接收方只能改 read_at
create or replace function public.guard_message_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(auth.role(), '') = 'service_role' then
    return new;
  end if;
  new.sender_id := old.sender_id;
  new.receiver_id := old.receiver_id;
  new.content := old.content;
  new.created_at := old.created_at;
  return new;
end $$;

drop trigger if exists messages_guard_update on public.messages;
create trigger messages_guard_update
before update on public.messages
for each row execute function public.guard_message_update();

-- 敏感词拦截（帖子标题+正文 / 评论 / 私信）
create or replace function public.check_sensitive_words()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_text text;
  v_hit text;
begin
  if tg_op = 'UPDATE' then
    if tg_table_name = 'posts' then
      if new.content is not distinct from old.content and new.title is not distinct from old.title then
        return new;
      end if;
    elsif new.content is not distinct from old.content then
      return new;
    end if;
  end if;

  if tg_table_name = 'posts' then
    v_text := coalesce(new.title, '') || ' ' || coalesce(new.content, '');
  else
    v_text := coalesce(new.content, '');
  end if;

  select w.word into v_hit
  from public.sensitive_words w
  where position(lower(w.word) in lower(v_text)) > 0
  limit 1;

  if v_hit is not null then
    raise exception '内容包含敏感词「%」，请修改后再发布', v_hit using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists posts_check_sensitive on public.posts;
create trigger posts_check_sensitive
before insert or update on public.posts
for each row execute function public.check_sensitive_words();

drop trigger if exists comments_check_sensitive on public.comments;
create trigger comments_check_sensitive
before insert or update on public.comments
for each row execute function public.check_sensitive_words();

drop trigger if exists messages_check_sensitive on public.messages;
create trigger messages_check_sensitive
before insert or update on public.messages
for each row execute function public.check_sensitive_words();

-- 计数同步
create or replace function public.sync_post_like_count()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform set_config('app.internal', '1', true);
  if tg_op = 'INSERT' then
    update public.posts set like_count = like_count + 1 where id = new.post_id;
    return new;
  end if;
  update public.posts set like_count = greatest(like_count - 1, 0) where id = old.post_id;
  return old;
end $$;

drop trigger if exists post_likes_sync on public.post_likes;
create trigger post_likes_sync
after insert or delete on public.post_likes
for each row execute function public.sync_post_like_count();

create or replace function public.sync_comment_like_count()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform set_config('app.internal', '1', true);
  if tg_op = 'INSERT' then
    update public.comments set like_count = like_count + 1 where id = new.comment_id;
    return new;
  end if;
  update public.comments set like_count = greatest(like_count - 1, 0) where id = old.comment_id;
  return old;
end $$;

drop trigger if exists comment_likes_sync on public.comment_likes;
create trigger comment_likes_sync
after insert or delete on public.comment_likes
for each row execute function public.sync_comment_like_count();

create or replace function public.sync_post_comment_count()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_post uuid;
begin
  perform set_config('app.internal', '1', true);
  v_post := case when tg_op = 'DELETE' then old.post_id else new.post_id end;
  update public.posts p
     set comment_count = (select count(*) from public.comments c where c.post_id = v_post and c.status = 'published')
   where p.id = v_post;

  if tg_op = 'UPDATE' and old.post_id is distinct from new.post_id then
    update public.posts p
       set comment_count = (select count(*) from public.comments c where c.post_id = old.post_id and c.status = 'published')
     where p.id = old.post_id;
  end if;
  return null;
end $$;

drop trigger if exists comments_sync_count on public.comments;
create trigger comments_sync_count
after insert or update of status, post_id or delete on public.comments
for each row execute function public.sync_post_comment_count();

-- 投票选项最多 10 个
create or replace function public.enforce_poll_limit()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.poll_options where post_id = new.post_id) >= 10 then
    raise exception '投票选项最多 10 个' using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists poll_options_limit on public.poll_options;
create trigger poll_options_limit
before insert on public.poll_options
for each row execute function public.enforce_poll_limit();

-- ---------- 5. RPC ----------

-- 投票 / 改票（写入投票结果，校验登录、状态、选项归属）
create or replace function public.vote_poll(p_post_id uuid, p_option_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_status text;
  v_opt_post uuid;
begin
  if auth.uid() is null then
    raise exception '请先登录' using errcode = 'P0001';
  end if;
  if not public.is_active_user() then
    raise exception '账号暂不可用（待审核或已被限制）' using errcode = 'P0001';
  end if;
  select status into v_status from public.posts where id = p_post_id;
  if v_status is null or v_status <> 'published' then
    raise exception '帖子不存在或已删除' using errcode = 'P0001';
  end if;
  select post_id into v_opt_post from public.poll_options where id = p_option_id;
  if v_opt_post is null or v_opt_post <> p_post_id then
    raise exception '投票选项无效' using errcode = 'P0001';
  end if;
  insert into public.poll_votes (post_id, option_id, user_id)
  values (p_post_id, p_option_id, auth.uid())
  on conflict (post_id, user_id)
  do update set option_id = excluded.option_id, created_at = now();
end $$;

-- 某个投票的聚合结果（不直接暴露谁投了什么）
create or replace function public.get_poll(p_post_id uuid)
returns table (option_id uuid, label text, ord int, votes int, mine boolean)
language sql stable security definer set search_path = public as $$
  select o.id,
         o.text,
         o.ord,
         (select count(*)::int from public.poll_votes v where v.option_id = o.id) as votes,
         exists (select 1 from public.poll_votes v where v.option_id = o.id and v.user_id = auth.uid()) as mine
  from public.poll_options o
  where o.post_id = p_post_id
  order by o.ord, o.id;
$$;

-- 我的会话列表（每个对话对象一条，带最后一条消息和未读数）
create or replace function public.get_my_conversations()
returns table (
  peer_id uuid, peer_username text, peer_display_name text, peer_avatar_url text,
  last_content text, last_at timestamptz, unread int
)
language sql stable security definer set search_path = public as $$
  with me as (select auth.uid() as uid),
  pairs as (
    select case when m.sender_id = (select uid from me) then m.receiver_id else m.sender_id end as peer_id,
           case
             when coalesce(m.image_url, '') <> '' and coalesce(m.content, '') = '' then '[图片]'
             when coalesce(m.image_url, '') <> '' then m.content || ' [图片]'
             else m.content
           end as content,
           m.created_at, m.read_at, m.receiver_id
    from public.messages m
    where (select uid from me) is not null
      and (m.sender_id = (select uid from me) or m.receiver_id = (select uid from me))
  ),
  latest as (
    select distinct on (peer_id) peer_id, content, created_at
    from pairs
    order by peer_id, created_at desc
  ),
  unread as (
    select peer_id, count(*)::int as n
    from pairs
    where receiver_id = (select uid from me) and read_at is null
    group by peer_id
  )
  select l.peer_id, pr.username, pr.display_name, pr.avatar_url,
         l.content, l.created_at, coalesce(u.n, 0) as unread
  from latest l
  join public.profiles pr on pr.id = l.peer_id
  left join unread u on u.peer_id = l.peer_id
  order by l.created_at desc;
$$;

-- 顶栏未读红点
create or replace function public.get_unread_count()
returns int language sql stable security definer set search_path = public as $$
  select count(*)::int from public.messages where receiver_id = auth.uid() and read_at is null;
$$;

-- 帖子所在的板块概览（板块页、首页侧栏）
create or replace function public.get_board_overview()
returns table (
  id bigint, slug text, name text, description text, kind text, icon text, sort_order int,
  post_count bigint, last_post_at timestamptz, last_post_title text
)
language sql stable security definer set search_path = public as $$
  select b.id, b.slug, b.name, b.description, b.kind, b.icon, b.sort_order,
         (select count(*) from public.posts p where p.board_id = b.id and p.status = 'published') as post_count,
         (select p.created_at from public.posts p where p.board_id = b.id and p.status = 'published' order by p.created_at desc limit 1) as last_post_at,
         (select p.title from public.posts p where p.board_id = b.id and p.status = 'published' order by p.created_at desc limit 1) as last_post_title
  from public.boards b
  where b.is_active = true
  order by b.sort_order, b.id;
$$;

-- 首页公告栏的公开统计
create or replace function public.site_stats()
returns json language sql stable security definer set search_path = public as $$
  select json_build_object(
    'users', (select count(*) from public.profiles where approved = true),
    'posts', (select count(*) from public.posts where status = 'published'),
    'comments', (select count(*) from public.comments where status = 'published')
  );
$$;

-- 管理后台概览
create or replace function public.admin_stats()
returns json language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_staff() then
    raise exception '无权限' using errcode = 'P0001';
  end if;
  return json_build_object(
    'users', (select count(*) from public.profiles),
    'posts', (select count(*) from public.posts where status = 'published'),
    'comments', (select count(*) from public.comments where status = 'published'),
    'open_reports', (select count(*) from public.reports where status = 'open'),
    'pending_apps', (select count(*) from public.profiles where approved = false),
    'messages', (select count(*) from public.messages)
  );
end $$;

-- ---------- 6. RLS ----------

alter table public.profiles enable row level security;
alter table public.boards enable row level security;
alter table public.posts enable row level security;
alter table public.poll_options enable row level security;
alter table public.poll_votes enable row level security;
alter table public.comments enable row level security;
alter table public.post_likes enable row level security;
alter table public.comment_likes enable row level security;
alter table public.messages enable row level security;
alter table public.reports enable row level security;
alter table public.sensitive_words enable row level security;
alter table public.apply_attempts enable row level security;

-- profiles
drop policy if exists "profiles_select_all" on public.profiles;
create policy "profiles_select_all" on public.profiles
  for select to anon, authenticated using (true);

drop policy if exists "profiles_update_self_or_admin" on public.profiles;
create policy "profiles_update_self_or_admin" on public.profiles
  for update to authenticated
  using (id = auth.uid() or public.is_admin())
  with check (id = auth.uid() or public.is_admin());

-- boards
drop policy if exists "boards_select_all" on public.boards;
create policy "boards_select_all" on public.boards
  for select to anon, authenticated using (true);

drop policy if exists "boards_admin_insert" on public.boards;
create policy "boards_admin_insert" on public.boards
  for insert to authenticated with check (public.is_admin());

drop policy if exists "boards_admin_update" on public.boards;
create policy "boards_admin_update" on public.boards
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "boards_admin_delete" on public.boards;
create policy "boards_admin_delete" on public.boards
  for delete to authenticated using (public.is_admin());

-- posts
drop policy if exists "posts_select_visible" on public.posts;
create policy "posts_select_visible" on public.posts
  for select to anon, authenticated
  using (status = 'published' or author_id = auth.uid() or public.is_staff());

drop policy if exists "posts_insert_own" on public.posts;
create policy "posts_insert_own" on public.posts
  for insert to authenticated
  with check (author_id = auth.uid() and public.is_active_user());

drop policy if exists "posts_update_own_or_staff" on public.posts;
create policy "posts_update_own_or_staff" on public.posts
  for update to authenticated
  using (author_id = auth.uid() or public.is_staff())
  with check (author_id = auth.uid() or public.is_staff());

drop policy if exists "posts_delete_own_or_staff" on public.posts;
create policy "posts_delete_own_or_staff" on public.posts
  for delete to authenticated using (author_id = auth.uid() or public.is_staff());

-- poll_options
drop policy if exists "poll_options_select_all" on public.poll_options;
create policy "poll_options_select_all" on public.poll_options
  for select to anon, authenticated using (true);

drop policy if exists "poll_options_insert_author" on public.poll_options;
create policy "poll_options_insert_author" on public.poll_options
  for insert to authenticated
  with check (
    public.is_active_user()
    and exists (select 1 from public.posts p where p.id = post_id and p.author_id = auth.uid())
  );

drop policy if exists "poll_options_delete_author_or_staff" on public.poll_options;
create policy "poll_options_delete_author_or_staff" on public.poll_options
  for delete to authenticated
  using (exists (select 1 from public.posts p where p.id = post_id and p.author_id = auth.uid()) or public.is_staff());

-- poll_votes（明细只给本人和版主，统计走 get_poll RPC）
drop policy if exists "poll_votes_select_own_or_staff" on public.poll_votes;
create policy "poll_votes_select_own_or_staff" on public.poll_votes
  for select to authenticated using (user_id = auth.uid() or public.is_staff());

-- comments
drop policy if exists "comments_select_visible" on public.comments;
create policy "comments_select_visible" on public.comments
  for select to anon, authenticated
  using (status = 'published' or author_id = auth.uid() or public.is_staff());

drop policy if exists "comments_insert_own" on public.comments;
create policy "comments_insert_own" on public.comments
  for insert to authenticated
  with check (
    author_id = auth.uid()
    and public.is_active_user()
    and exists (select 1 from public.posts p where p.id = post_id and p.status = 'published')
  );

drop policy if exists "comments_update_own_or_staff" on public.comments;
create policy "comments_update_own_or_staff" on public.comments
  for update to authenticated
  using (author_id = auth.uid() or public.is_staff())
  with check (author_id = auth.uid() or public.is_staff());

drop policy if exists "comments_delete_own_or_staff" on public.comments;
create policy "comments_delete_own_or_staff" on public.comments
  for delete to authenticated using (author_id = auth.uid() or public.is_staff());

-- post_likes
drop policy if exists "post_likes_select_all" on public.post_likes;
create policy "post_likes_select_all" on public.post_likes
  for select to anon, authenticated using (true);

drop policy if exists "post_likes_insert_own" on public.post_likes;
create policy "post_likes_insert_own" on public.post_likes
  for insert to authenticated with check (user_id = auth.uid() and public.is_active_user());

drop policy if exists "post_likes_delete_own" on public.post_likes;
create policy "post_likes_delete_own" on public.post_likes
  for delete to authenticated using (user_id = auth.uid());

-- comment_likes
drop policy if exists "comment_likes_select_all" on public.comment_likes;
create policy "comment_likes_select_all" on public.comment_likes
  for select to anon, authenticated using (true);

drop policy if exists "comment_likes_insert_own" on public.comment_likes;
create policy "comment_likes_insert_own" on public.comment_likes
  for insert to authenticated with check (user_id = auth.uid() and public.is_active_user());

drop policy if exists "comment_likes_delete_own" on public.comment_likes;
create policy "comment_likes_delete_own" on public.comment_likes
  for delete to authenticated using (user_id = auth.uid());

-- messages
drop policy if exists "messages_select_involved_or_staff" on public.messages;
create policy "messages_select_involved_or_staff" on public.messages
  for select to authenticated
  using (sender_id = auth.uid() or receiver_id = auth.uid() or public.is_staff());

drop policy if exists "messages_insert_own" on public.messages;
create policy "messages_insert_own" on public.messages
  for insert to authenticated
  with check (sender_id = auth.uid() and public.is_active_user());

drop policy if exists "messages_update_receiver" on public.messages;
create policy "messages_update_receiver" on public.messages
  for update to authenticated
  using (receiver_id = auth.uid())
  with check (receiver_id = auth.uid());

-- reports
drop policy if exists "reports_insert_own" on public.reports;
create policy "reports_insert_own" on public.reports
  for insert to authenticated with check (reporter_id = auth.uid() and public.is_active_user());

drop policy if exists "reports_select_own_or_staff" on public.reports;
create policy "reports_select_own_or_staff" on public.reports
  for select to authenticated using (reporter_id = auth.uid() or public.is_staff());

drop policy if exists "reports_update_staff" on public.reports;
create policy "reports_update_staff" on public.reports
  for update to authenticated using (public.is_staff()) with check (public.is_staff());

-- sensitive_words
drop policy if exists "sensitive_words_admin_all" on public.sensitive_words;
create policy "sensitive_words_admin_all" on public.sensitive_words
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- apply_attempts: 只有 service_role（绕过 RLS），不建任何策略

-- ---------- 7. 表 / 函数授权 ----------

grant select on public.profiles, public.boards, public.posts, public.poll_options, public.poll_votes,
  public.comments, public.post_likes, public.comment_likes, public.messages, public.reports,
  public.sensitive_words to anon, authenticated;
grant insert, update, delete on public.profiles, public.boards, public.posts, public.poll_options,
  public.poll_votes, public.comments, public.post_likes, public.comment_likes, public.messages,
  public.reports, public.sensitive_words to authenticated;
grant select on public.post_feed, public.comment_feed to anon, authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- service_role（CF Pages Functions 用 service key 调 REST / Auth Admin）显式给足权限
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant all on all functions in schema public to service_role;

revoke all on function public.vote_poll(uuid, uuid) from public;
revoke all on function public.get_poll(uuid) from public;
revoke all on function public.get_my_conversations() from public;
revoke all on function public.get_unread_count() from public;
revoke all on function public.admin_stats() from public;

grant execute on function public.vote_poll(uuid, uuid) to authenticated;
grant execute on function public.get_poll(uuid) to anon, authenticated;
grant execute on function public.get_my_conversations() to authenticated;
grant execute on function public.get_unread_count() to authenticated;
grant execute on function public.get_board_overview() to anon, authenticated;
grant execute on function public.site_stats() to anon, authenticated;
grant execute on function public.is_username_available(text) to anon, authenticated;
grant execute on function public.admin_stats() to authenticated;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.is_staff() to authenticated;
grant execute on function public.is_active_user() to authenticated;

-- ---------- 8. Storage：media 桶（头像 / 帖子图片） ----------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('media', 'media', true, 10485760,
        array['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
on conflict (id) do nothing;

drop policy if exists "media_public_read" on storage.objects;
create policy "media_public_read" on storage.objects
  for select to anon, authenticated using (bucket_id = 'media');

drop policy if exists "media_user_insert" on storage.objects;
create policy "media_user_insert" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'media'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "media_user_delete" on storage.objects;
create policy "media_user_delete" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'media'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- ---------- 8.5 后台扩展：站点设置 / 操作记录 / 扩展统计 ----------

create table if not exists public.site_settings (
  key text primary key check (key ~ '^[a-z0-9_]{2,40}$'),
  value jsonb not null default '{}'::jsonb,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);

create table if not exists public.admin_logs (
  id bigint generated always as identity primary key,
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null check (char_length(action) between 1 and 40),
  detail text not null default '' check (char_length(detail) <= 300),
  created_at timestamptz not null default now()
);
create index if not exists admin_logs_created_idx on public.admin_logs (created_at desc);

alter table public.site_settings enable row level security;
alter table public.admin_logs enable row level security;

drop policy if exists "site_settings_select_all" on public.site_settings;
create policy "site_settings_select_all" on public.site_settings
  for select to anon, authenticated using (true);

drop policy if exists "site_settings_admin_write" on public.site_settings;
create policy "site_settings_admin_write" on public.site_settings
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "admin_logs_select_staff" on public.admin_logs;
create policy "admin_logs_select_staff" on public.admin_logs
  for select to authenticated using (public.is_staff());

drop policy if exists "admin_logs_insert_staff" on public.admin_logs;
create policy "admin_logs_insert_staff" on public.admin_logs
  for insert to authenticated with check (actor_id = auth.uid() and public.is_staff());

grant select on public.site_settings to anon, authenticated;
grant select on public.admin_logs to authenticated;
grant insert, update, delete on public.site_settings to authenticated;
grant insert on public.admin_logs to authenticated;
grant all on public.site_settings, public.admin_logs to service_role;
grant usage, select on all sequences in schema public to authenticated;
grant usage, select on all sequences in schema public to service_role;

insert into public.site_settings (key, value) values
  ('announcement', to_jsonb('先发后审，友善发言。遇到违规内容点「举报」，管理员会处理。'::text)),
  ('home_tagline', to_jsonb('英华同学都在聊什么'::text))
on conflict (key) do nothing;

create or replace function public.admin_stats()
returns json language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_staff() then
    raise exception '无权限' using errcode = 'P0001';
  end if;
  return json_build_object(
    'users', (select count(*) from public.profiles),
    'posts', (select count(*) from public.posts where status = 'published'),
    'comments', (select count(*) from public.comments where status = 'published'),
    'open_reports', (select count(*) from public.reports where status = 'open'),
    'pending_apps', (select count(*) from public.profiles where approved = false),
    'messages', (select count(*) from public.messages),
    'removed_posts', (select count(*) from public.posts where status = 'removed'),
    'removed_comments', (select count(*) from public.comments where status = 'removed'),
    'banned_users', (select count(*) from public.profiles where banned_until is not null and banned_until > now()),
    'sensitive_words', (select count(*) from public.sensitive_words)
  );
end $$;

-- ---------- 8.6 班级/学号私密资料 + 昵称唯一 + 封禁拦截上传 ----------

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

-- ---------- 8.65 触发器兼容 SQL Editor 上下文（auth.role() 与 auth.uid() 同时为空时放行） ----------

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


-- ---------- 8.7 限流表 + 站长标识 + 板块调整视图 ----------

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
alter table public.profiles add column if not exists is_owner boolean not null default false;
update public.profiles set is_owner = true where username = 'eirra';

-- ---------- 8.8 安全加固（列级权限 / admin_profiles / storage read） ----------

-- 4) Storage media 桶不再允许匿名 list（仅本人目录可查）；公开读仍走 public URL
-- ============================================================

-- 1) profiles 列级权限
revoke all on public.profiles from anon, authenticated;
grant select (id, username, display_name, avatar_url, bio, role, approved, is_owner, created_at)
  on public.profiles to anon, authenticated;
grant update (display_name, avatar_url, bio, role, approved, is_owner, banned_until, ban_reason, apply_note)
  on public.profiles to authenticated;
grant all on public.profiles to service_role;

-- 2) 自己的完整资料（含封禁原因等自己可见的信息）
create or replace function public.get_my_profile()
returns jsonb language sql stable security definer set search_path = public as $$
  select to_jsonb(t) from (
    select p.id, p.username, p.display_name, p.avatar_url, p.bio, p.role, p.approved,
           p.is_owner, p.banned_until, p.ban_reason, p.created_at
    from public.profiles p
    where p.id = auth.uid()
  ) t;
$$;
revoke all on function public.get_my_profile() from public;
grant execute on function public.get_my_profile() to authenticated;

-- 3) 管理员专用视图：绕过列级权限一次性看全量（含私密班级学号、申请备注、封禁信息）
create or replace view public.admin_profiles as
select p.id, p.username, p.display_name, p.avatar_url, p.bio, p.role, p.approved, p.is_owner,
       p.banned_until, p.ban_reason, p.apply_note, p.created_at,
       pp.class_name, pp.student_no
from public.profiles p
left join public.profile_private pp on pp.id = p.id
where public.is_admin();
revoke all on public.admin_profiles from public;
grant select on public.admin_profiles to authenticated;

-- 4) site_settings 不暴露 updated_by
revoke select on public.site_settings from anon, authenticated;
grant select (key, value, updated_at) on public.site_settings to anon, authenticated;

-- 5) 缩小 anon 的 SELECT 面
revoke select on public.messages, public.reports, public.post_likes, public.comment_likes,
  public.poll_votes, public.sensitive_words from anon;

-- 6) Storage：不再允许匿名 list；登录用户仅自己的目录可查（公开图片仍走 /object/public/）
drop policy if exists "media_public_read" on storage.objects;
drop policy if exists "media_owner_read" on storage.objects;
create policy "media_owner_read" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'media'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
-- ---------- 9. 种子数据 ----------

insert into public.boards (slug, name, description, kind, icon, sort_order)
values
  ('confession', '表白墙', '想说又不敢当面说的话，匿名发在这里', 'confession', '♡', 0),
  ('huayou', '华友杂谈', '天南海北随便聊，英华人的茶话会', 'forum', '谈', 1),
  ('campus-life', '校园生活', '食堂、宿舍、吐槽和日常', 'forum', '校', 10),
  ('qingtou-yihua', '情投一华', '找搭子、交朋友、心动的悄悄话', 'forum', '缘', 15),
  ('study', '学习交流', '作业、考试、资料和互助答疑', 'forum', '学', 20),
  ('clubs', '社团活动', '社团招新、活动预告与回顾', 'forum', '社', 30),
  ('lost-found', '失物招领', '丢了东西来这里找找看', 'forum', '寻', 50),
  ('feedback', '意见建议', '对论坛和学校的建议都可以说', 'forum', '议', 60)
on conflict (slug) do nothing;

insert into public.sensitive_words (word)
values ('代考'), ('代写'), ('刷单'), ('博彩'), ('赌博'), ('色情'), ('约炮'), ('贷款')
on conflict (word) do nothing;

-- ---------- 10. 开屏公告默认配置 ----------
insert into public.site_settings (key, value) values (
  'notice',
  jsonb_build_object(
    'enabled', true,
    'title', '欢迎来到英华小论坛',
    'content', E'发帖前请先阅读站规：\n1. 友善发言，不辱骂、不人身攻击、不泄露他人隐私；\n2. 不发广告、代写代考、色情赌博等违法违规内容；\n3. 匿名不是护身符，请对自己的发言负责。',
    'image_url', '',
    'wait_seconds', 3
  )
) on conflict (key) do nothing;


-- ---------- 11. 站点设置 RPC ----------
create or replace function public.admin_save_settings(p_rows jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare
  r jsonb;
  v_key text;
  v_value jsonb;
begin
  if not public.is_admin() then
    raise exception '无权限' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_rows) <> 'array' then
    raise exception '参数错误' using errcode = 'P0001';
  end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    v_key := left(coalesce(r ->> 'key', ''), 40);
    if v_key !~ '^[a-z0-9_]{2,40}$' then
      raise exception '设置项名字不合法：%', v_key using errcode = 'P0001';
    end if;
    v_value := coalesce(r -> 'value', 'null'::jsonb);
    insert into public.site_settings (key, value, updated_by, updated_at)
    values (v_key, v_value, auth.uid(), now())
    on conflict (key) do update
      set value = excluded.value, updated_by = excluded.updated_by, updated_at = now();
  end loop;
end $$;

revoke all on function public.admin_save_settings(jsonb) from public;
grant execute on function public.admin_save_settings(jsonb) to authenticated;

-- 设置写入统一走 RPC，收回 authenticated 对 site_settings 的直接写权限
revoke insert, update, delete on public.site_settings from authenticated;

-- 完。第一个邮箱注册的用户会自动成为 admin（profiles.role = 'admin'）。
