// 通过 Supabase Management API 执行 SQL（把 supabase/schema.sql 应用到项目）
// 用法：
//   SUPABASE_ACCESS_TOKEN=sbp_xxx node scripts/apply-schema.mjs https://xxxx.supabase.co
//   SUPABASE_ACCESS_TOKEN=sbp_xxx node scripts/apply-schema.mjs https://xxxx.supabase.co supabase/schema.sql
// 没有 Management Token 的话：打开 Supabase Dashboard → SQL Editor → 粘贴 schema.sql 整份执行。

import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const target = process.argv[2];
if (!target) {
  console.error('用法: SUPABASE_ACCESS_TOKEN=sbp_xxx node scripts/apply-schema.mjs https://<project-ref>.supabase.co [sql文件]');
  process.exit(1);
}
const refMatch = target.match(/([a-z0-9]{15,})\.supabase\./i) || target.match(/^([a-z0-9]{15,})$/i);
if (!refMatch) {
  console.error('无法从参数解析 project ref：' + target);
  process.exit(1);
}
const ref = refMatch[1];
const token = process.env.SUPABASE_ACCESS_TOKEN;
if (!token) {
  console.error('缺少环境变量 SUPABASE_ACCESS_TOKEN（Supabase 个人访问令牌 sbp_...）');
  process.exit(1);
}
const file = resolve(root, process.argv[3] || 'supabase/schema.sql');
const sql = readFileSync(file, 'utf8');

console.log(`▸ 执行 ${file} → project ${ref}（${sql.length} 字符）…`);
const res = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, {
  method: 'POST',
  headers: {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  },
  body: JSON.stringify({ query: sql }),
});
const text = await res.text();
if (!res.ok) {
  console.error(`✗ HTTP ${res.status}`);
  console.error(text.slice(0, 2000));
  process.exit(1);
}
console.log('✓ schema 已应用：', text.slice(0, 300));

// 顺手开启 email 自动确认（关闭 Confirm email），让邮箱注册后能直接登录
try {
  const cfgRes = await fetch(`https://api.supabase.com/v1/projects/${ref}/config/auth`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ mailer_autoconfirm: true }),
  });
  console.log(cfgRes.ok ? '✓ 已关闭邮箱确认（注册后直接可登录）' : `⚠ 未能自动改 auth 配置（HTTP ${cfgRes.status}），请到 Dashboard → Authentication → Providers → Email 关闭 Confirm email`);
} catch (e) {
  console.log('⚠ 跳过 auth 配置调整：', e.message);
}