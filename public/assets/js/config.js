// 站点配置：拿到 Supabase 的 URL 和 anon key 后改这两行即可。
export const CONFIG = {
  SUPABASE_URL: 'https://jsmygrwmrowzkedqlozx.supabase.co',
  SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImpzbXlncndtcm93emtlZHFsb3p4Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTgyNzE4OTcsImV4cCI6MjExMzg0Nzg5N30.Z04qVWXGNcNdS6nHxWHtYvDWxmBMIJYhjhgg6vCaneY',

  SITE_NAME: '英华小论坛',
  SITE_TAGLINE: '英华同学自己的校园广场',

  // 免邮箱注册使用的占位邮箱域名（仅用于用户名映射，不会真的发信）
  NOEMAIL_DOMAIN: 'noemail.yinghua.local',

  // Cloudflare Turnstile 人机验证（公开 site key；secret 只配在 Supabase Auth 与 Pages secret 里）
  TURNSTILE_SITE_KEY: '0x4AAAAAAHCamzw5zQYmVWXL',

  // 'snow' 云端雪林壁纸风（默认）| 'paper' 英华纸张风 | 'glass' 深色玻璃风（eigate 同款）
  DEFAULT_THEME: 'snow',

  DEFAULT_BOARD: 'campus-life',
  MAX_IMAGE_MB: 25,
  MAX_IMAGES: 1,
  PAGE_SIZE: 10,
};