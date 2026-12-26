-- ============================================================
-- 20261229 安全加固
-- 1) profiles 只公开白名单列（apply_note / banned_until / ban_reason 不再对匿名/普通用户可读）
-- 2) 自己的完整资料走 get_my_profile() RPC；管理员看全量走 admin_profiles 视图（仅 is_admin 可见）
-- 3) site_settings 隐藏 updated_by；收紧 anon 对 messages/reports/likes/votes/sensitive_words 的 SELECT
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