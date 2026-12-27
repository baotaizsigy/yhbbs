-- ============================================================
-- 20261231 站点设置写操作收敛为 RPC（site_settings 对 authenticated 收回列级 SELECT 后，
-- 直接 upsert 需要全列 SELECT；改为 security definer 的 admin_save_settings 只允许管理员调用）
-- ============================================================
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
