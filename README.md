# 英华小论坛

- 线上地址：https://yhbbs.pages.dev
- 代码仓库：https://github.com/baotaizsigy/yhbbs
- Supabase 项目：`jsmygrwmrowzkedqlozx`（东京区），schema 已应用

英华同学自己的校园论坛：广场、匿名表白墙、论坛板块、投票帖、图片、评论点赞、私信、管理后台。
前端是零构建的原生 HTML/CSS/JS 静态多页，后端用 Supabase（Auth + Postgres + Storage + RLS），托管在 Cloudflare Pages（含 2 个 Pages Functions 处理免邮箱注册和审批）。

界面自带两套主题，顶栏月亮/太阳按钮切换（也可用 `?theme=paper` / `?theme=glass` 预览）：

- **paper**：校园纸张暖色风（默认）——米白底、墨绿、朱红印章
- **glass**：深色玻璃风——参考 eigate.pages.dev，深底 + 蓝→薄荷渐变

## 功能

| 模块 | 说明 |
| --- | --- |
| 广场 `/` | 最新/热门、搜索、点赞、举报 |
| 表白墙 `/confession.html` | 匿名发帖，每条帖子生成随机代号；员工后台可见真实作者 |
| 论坛 `/forum.html` `/board.html?slug=` | 板块：校园生活、学习交流、社团活动、二手闲置、失物招领、意见建议 |
| 帖子 `/post.html?id=` | 正文、图片灯箱、投票（可改票）、评论/回复/点赞、作者编辑删除、版主移除/恢复/置顶 |
| 发帖 `/compose.html` | 标题、正文、最多 9 张图（浏览器端自动压缩）、匿名开关、投票（2–10 选项） |
| 私信 `/messages.html` | 会话列表、未读数、4 秒轮询新消息、Enter 发送 |
| 用户 `/user.html?username=` | 资料、帖子、编辑头像/昵称/简介、发私信 |
| 登录/注册 | 邮箱+密码（Supabase Auth）；免邮箱申请（`/api/apply`，管理员审批） |
| 管理后台 `/admin.html` | 概览、举报处理、帖子管理、免邮箱申请审批、用户封禁/角色、敏感词、板块 |

## 目录

```
public/                 静态站点（CF Pages 输出目录）
  index.html confession.html forum.html board.html post.html compose.html
  messages.html user.html login.html register.html admin.html about.html 404.html
  assets/css/style.css      两套主题 + 全部组件样式
  assets/js/config.js       ← 拿到 Supabase key 后改这里
  assets/js/core.js         客户端、登录态、顶栏、主题、弹层、上传、举报、卡片
  assets/js/feed.js         列表通用逻辑（筛选/排序/搜索/翻页）
  assets/js/{home,confession,forum,board,post,compose,messages,user,auth,admin,static}.js
  assets/vendor/supabase.js supabase-js v2 UMD（本地自带，不依赖外网 CDN）
  _headers manifest.webmanifest robots.txt assets/img/favicon.svg
functions/api/apply.js    免邮箱注册申请（校验 + 限流 + service_role 建号，待审核）
functions/api/review.js   管理员审批（通过 / 拒绝并删除）
supabase/schema.sql       全部表、视图、触发器、RPC、RLS、Storage 策略、种子数据
scripts/apply-schema.mjs  用 Management API 执行 schema.sql
scripts/deploy.sh         一键部署到 CF Pages
wrangler.toml             Pages 项目配置
```

## 上线步骤

### 1. Supabase

1. 新建一个 Supabase 项目（免费档即可），记下 **Project URL**、**anon public key**、**service_role key**。
2. 建表（二选一）：
   - Dashboard → SQL Editor → 粘贴 `supabase/schema.sql` 全文 → Run；
   - 或 `SUPABASE_ACCESS_TOKEN=sbp_xxx node scripts/apply-schema.mjs https://<ref>.supabase.co`。
3. Authentication → Sign In / Providers → Email：
   - 建议关闭 **Confirm email**，这样邮箱注册后可以直接登录（脚本会自动尝试关闭）；
   - 最小密码长度 6 位即可。
4. 其它不用配：`media` Storage 桶和策略由 schema.sql 自动创建。

### 2. 填前端配置

编辑 `public/assets/js/config.js`：

```js
SUPABASE_URL: 'https://<ref>.supabase.co',
SUPABASE_ANON_KEY: '<anon public key>',
```

### 3. 本地预览（可选）

```bash
cp .dev.vars.example .dev.vars      # 填入 SUPABASE_URL / SERVICE_ROLE_KEY / ANON_KEY
npm run dev                          # npx wrangler pages dev public → http://127.0.0.1:8788
```

纯静态看页面也可以 `cd public && python -m http.server 8000`，但免邮箱申请接口 `/api/apply` 需要 wrangler 或线上环境。

### 4. 部署到 Cloudflare Pages

```bash
export CLOUDFLARE_API_TOKEN=xxx      # 权限：Cloudflare Pages:Edit（+ Account:Read 以便自动找 account）
export CLOUDFLARE_ACCOUNT_ID=xxx     # 可选
npm run deploy                       # wrangler pages deploy public + functions → https://yhbbs.pages.dev
```

首次部署后设置 Functions 的 secrets（只需一次）：

```bash
npx wrangler@4.60.0 pages secret put SUPABASE_URL --project-name yhbbs
npx wrangler@4.60.0 pages secret put SUPABASE_SERVICE_ROLE_KEY --project-name yhbbs
npx wrangler@4.60.0 pages secret put SUPABASE_ANON_KEY --project-name yhbbs
# NOEMAIL_DOMAIN 可选，默认 noemail.yinghua.local
```

> 固定 `wrangler@4.60.0`：更新版本要求 Node >= 22.19，本机是 22.18。
> `SUPABASE_SERVICE_ROLE_KEY` 只放在 Pages secret 和本地 `.dev.vars` 里，前端代码和 git 里都不出现。

### 5. 第一次使用

1. 用**邮箱**在 `/register.html` 注册第一个账号 → 数据库触发器自动把它设为 **admin**。
2. 进 `/admin.html`：审批免邮箱申请、加敏感词、管板块和用户。
3. 普通同学：有邮箱走「邮箱注册」；没邮箱在注册页切到「免邮箱申请」，填 用户名/密码/昵称/申请理由 → 管理员在后台「免邮箱申请」里通过或拒绝。
4. 免邮箱账号的登录方式：登录框填**用户名** + 密码（前端映射成 `用户名@noemail.yinghua.local` 走 Supabase Auth）；待审核账号可以登录，但发帖/评论/私信会被 RLS 拦住，页面顶部会显示「等待审核」。

## 权限与安全（都在 `supabase/schema.sql`）

- 所有表开启 RLS；anon 只能读公开视图和公开数据；写操作要求登录 + 已审核 + 未封禁。
- 匿名帖/匿名评论通过 `post_feed` / `comment_feed` 视图脱敏：对普通同学 `author_id/author_username` 为 null，只给随机代号；作者本人和 staff 可看到真实身份。
- 触发器防越权：普通用户改 `profiles` 时无法改 `role / approved / banned_until / username`；改帖子时无法改 `like_count / comment_count / status（只能自己删，不能自己恢复）/ is_pinned`；点赞/评论计数由 `SECURITY DEFINER` 触发器维护，并防止被直接伪造。
- 敏感词触发器拦截帖子（标题+正文）、评论、私信；管理员在后台增删。
- 私信 RLS：只有收发双方 + staff 能读；接收方只能写 `read_at`；投票明细同理，聚合走 `get_poll` RPC。
- 未来需要动 schema 时直接重跑 `supabase/schema.sql`（幂等，不会清数据）。

本地验证：
- `supabase/tests/schema.test.mjs`：用 PGlite（WASM 版 Postgres）跑完整 schema + 20 项 RLS/触发器行为测试（`npm i && npm run test:schema`）；
- `scripts/live-smoke.mjs`：对真实 Supabase + CF Pages 跑 29 项端到端检查（注册/匿名/投票/评论/点赞/敏感词/私信/举报/上传/免邮箱申请与审批），结束时自动删除 `smk*` 测试账号。用法：`set -a; source .dev.vars; set +a; npm run smoke`（会临时占用「第一个用户即管理员」，请在没有真实用户时跑）。

## 常见问题

- **注册后登录提示邮箱没验证**：Supabase 关了 Confirm email 就不会出现；如果开着，点确认邮件里的链接。
- **免邮箱申请提交报 500 / 「服务端未配置」**：Pages 项目还没设 `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` secret，或本地没建 `.dev.vars`。
- **管理员审批报 401/403**：登录态过期，重新登录；或调用者不是 admin（只有 admin 能审批，版主不行）。
- **想换站名/默认主题**：改 `public/assets/js/config.js` 里的 `SITE_NAME`、`DEFAULT_THEME`，以及各 HTML 的 `<title>`。
- **样式**：全部在 `public/assets/css/style.css`，颜色圆角阴影都是 CSS 变量，`[data-theme="glass"]` 一节就是整套深色皮肤。
