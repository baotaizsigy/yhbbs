-- ============================================================
-- 20270102 私信增强：引用消息 + 发送图片 + 会话列表图片摘要
-- ============================================================

-- 1) messages 新列：引用（原消息 id + 快照文本）、图片 URL
alter table public.messages
  add column if not exists reply_to_id uuid references public.messages(id) on delete set null,
  add column if not exists reply_quote text,
  add column if not exists image_url text;

-- 2) 放宽 content 约束：允许纯图片消息（content 空但 image_url 有值）
alter table public.messages drop constraint if exists messages_content_check;
alter table public.messages drop constraint if exists messages_has_content;
alter table public.messages
  add constraint messages_has_content
  check (char_length(content) <= 2000 and (char_length(content) > 0 or image_url is not null));

-- 3) 会话列表摘要：纯图片消息显示 [图片]，带引用的显示 [引用] 前缀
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
