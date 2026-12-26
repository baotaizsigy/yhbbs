-- ============================================================
-- 后台扩展：站点设置 + 操作记录 + 扩展统计
-- 可重复执行；对应前后台「站点设置 / 操作记录」面板与首页公告读取。
-- ============================================================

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
