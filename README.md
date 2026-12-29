# 英华小论坛

- 线上地址：https://yhbbs.pages.dev
- 代码仓库：https://github.com/baotaizsigy/yhbbs
- Supabase 项目：`jsmygrwmrowzkedqlozx`（东京区），schema 已应用

英华同学自己的校园论坛：广场、匿名表白墙、论坛板块、投票帖、图片、评论点赞、私信、管理后台。
前端是零构建的原生 HTML/CSS/JS 静态多页，后端用 Supabase（Auth + Postgres + Storage + RLS），托管在 Cloudflare Pages（含 2 个 Pages Functions 处理免邮箱注册和审批）。

导航交互：
- 向下滚动时顶栏从上方滑出隐藏，向上滑回来重新显示；
- 点顶栏头像 → 头像下移、左边主题按钮右移补位，展开「个人资料 / 退出登录」菜单（点空白或 Esc 收起）；
- 手机端（≤720px）：顶部只留校徽 logo + 主题/用户区，广场 / 表白墙 / 论坛 / 私信四个导航固定在屏幕底部（管理员多一个「管理」，带未读红点）；
- PC 端顶栏胶囊宽度 1040px，与下面卡片左右边缘完全对齐。

界面自带三套主题，顶栏主题按钮循环切换（也可用 `?theme=snow` / `?theme=paper` / `?theme=glass` 预览）：

- **snow**：云端雪林壁纸风（默认）——壁纸铺满背景 + 毛玻璃卡片 + 飘落花瓣/雪点粒子（`assets/img/wallpaper.jpg`）
- **paper**：英华纸张风——校徽酒红 `#7c2c34` + 校门绿 `#0e6c4d` + 米白纸张，宋体标题
- **glass**：深色玻璃风——参考 eigate.pages.dev，深底 + 蓝→薄荷渐变

校徽 `assets/img/crest.png`（顶栏、hero、登录页、页脚）与全称 logo `assets/img/logo.png`（关于页）来自学校 logo 素材；favicon/PWA 图标由校徽生成。

## 功能

| 模块 | 说明 |
| --- | --- |
| 开屏公告 | 每天首次打开网站弹出（localStorage + sessionStorage + cookie 三重记录当天日期，无痕/隐私模式同一天也只弹一次），倒计时读满（默认 3 秒）才能关闭；标题、内容、等待秒数、配图、启停都在后台「站点设置」改 |
| 广场 `/` | 最新/热门、搜索、点赞、举报、卡片分享；侧栏「小站公告」卡片只显示公告文字（不显示同学/帖子/评论数量） |
| 表白墙 `/confession.html` | 匿名发帖，每条帖子生成随机代号；员工后台可见真实作者 |
| 液态玻璃控件 | 接入青音液态玻璃 3.0.1（MIT，自托管 `assets/vendor/qglass/`）：`.btn`/`.icon-btn`/`.fb-btn` 按钮与最新/热门切换栏的滑动镜片，微光反光、常驻显示、磨砂 44%、厚度 65%（分层近似：CSS backdrop-filter 真实磨砂，不用 WebGL 折射）；键盘激活与 prefers-reduced-motion 均保留 |
| 论坛 `/forum.html` `/board.html?slug=` | 板块：华友杂谈（第一）、校园生活、情投一华、学习交流、社团活动、失物招领、意见建议（原「二手闲置」已下线） |
| 帖子 `/post.html?id=` | 正文、图片灯箱、投票（可改票）、评论/回复/点赞、作者编辑删除、版主移除/恢复/置顶、**分享**（复制链接 / 一键复制 3:4 分享图 PNG / 保存图片；分享图为标题+正文同一面板、作者行含头像〔匿名用文字头像〕、小二维码置左+右侧「扫码进入论坛 · 评论点赞更方便」提示，不显示点赞/评论数量，二维码纯本地生成零外链） |
| 发帖 `/compose.html` | 标题、正文、最多 1 张图（单张 ≤25MB，浏览器端自动压缩成 webp）、匿名开关、投票（2–10 选项） |
| 私信 `/messages.html` | 会话列表、未读数、4 秒轮询新消息、Enter 发送 |
| 用户 `/user.html?username=` | 资料、帖子、编辑头像/昵称/简介、发私信 |
| 登录/注册 | 邮箱+密码（Supabase Auth）；注册/登录都要填**班级+学号**并过 **Cloudflare Turnstile 人机验证**；免邮箱申请（`/api/apply`）；邮箱/用户名/昵称均不可重复 |
| 管理后台 `/admin.html` | **仅管理员可进**：未登录或非管理员访问自动跳回广场，进入前还要过 Turnstile 门禁；概览、举报、帖子、评论、免邮箱申请、用户（含班级/学号、封禁+原因）、敏感词、板块、站点设置、操作记录 |

## 目录

```
public/                 静态站点（CF Pages 输出目录）
  index.html confession.html forum.html board.html post.html compose.html
  messages.html user.html login.html register.html admin.html about.html 404.html
  assets/css/style.css      三套主题 + 全部组件样式 + 动效层
  assets/js/config.js       ← Supabase URL / anon key / 默认主题
  assets/js/core.js         客户端、登录态、顶栏、主题、弹层、上传、举报、卡片
  assets/js/feed.js         列表通用逻辑（筛选/排序/搜索/翻页）
  assets/js/fx.js           花瓣/雪点粒子画布（跟随主题变色，尊重减少动效）
  assets/js/{home,confession,forum,board,post,compose,messages,user,auth,admin,static,theme-init}.js
  assets/img/               crest.png 校徽、logo.png 全称 logo、wallpaper.jpg 壁纸、图标
  assets/vendor/supabase.js supabase-js v2 UMD（本地自带，不依赖外网 CDN）
  _headers manifest.webmanifest robots.txt
functions/api/apply.js    免邮箱注册申请（校验 + Turnstile + 限流 + service_role 建号，待审核）
functions/api/review.js   管理员审批（通过 / 拒绝并删除）
functions/api/verify-turnstile.js  后台入口 / 通用 Turnstile 服务端校验
functions/api/auth-rate.js        登录/注册 IP 限流（每 IP 15 分钟 3 次，登录+注册合并计数）
supabase/schema.sql       全部表、视图、触发器、RPC、RLS、Storage 策略、种子数据
supabase/migrations/      增量迁移（20261226_admin_ext.sql、20261227_guard_profile.sql、20261228_rate_boards_owner.sql、20261229_hardening.sql、20261230_notice.sql、20261231_settings_rpc.sql）
supabase/tests/           PGlite schema 行为测试 + 静态站自检脚本
scripts/apply-schema.mjs  用 Management API 执行 schema.sql
scripts/live-smoke.mjs    线上端到端回归（29 项）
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
5. 已有项目补迁移：`supabase/migrations/20261226_admin_ext.sql`（站点设置 + 操作记录 + 扩展统计）；完整 `schema.sql` 已包含，线上库也已执行。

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
2. 进 `/admin.html`：概览、举报、帖子、评论、免邮箱申请、用户、敏感词、板块、站点设置、操作记录都能管（见下文「管理后台」）。
3. 普通同学：有邮箱走「邮箱注册」；没邮箱在注册页切到「免邮箱申请」，填 用户名/密码/昵称/申请理由 → 管理员在后台「免邮箱申请」里通过或拒绝。
4. 免邮箱账号的登录方式：登录框填**用户名** + 密码（前端映射成 `用户名@noemail.yinghua.local` 走 Supabase Auth）；待审核账号可以登录，但发帖/评论/私信会被 RLS 拦住，页面顶部会显示「等待审核」。

## 账号与安全规则

- **人机验证（Cloudflare Turnstile）**：widget 建在 CF 账号下，域名 `yhbbs.pages.dev`，site key 写在 `public/assets/js/config.js` 的 `TURNSTILE_SITE_KEY`。
  - 注册 / 登录：由 Supabase Auth 校验（Dashboard → Auth 已开启 Turnstile，secret 存在 Supabase 配置里）；
  - 免邮箱申请 `/api/apply`、后台入口 `/api/verify-turnstile`：由 Pages Functions 用 `TURNSTILE_SECRET_KEY` 服务端校验；
  - 进入 `/admin` 每次都要过一次 Turnstile 门禁；
  - `TURNSTILE_BYPASS_TOKEN` 是给自动化回归脚本用的旁路令牌（不配置即关闭）。
- **班级 / 学号**：注册（邮箱注册与免邮箱申请）和登录都必填；存在独立私密表 `profile_private`，RLS 只允许本人和 staff 读取，公开接口查不到；登录时若账号登记过班级/学号，必须与输入的完全一致；后台「用户」「免邮箱申请」里可以看到；历史账号（如站长早期注册的）没有记录时不拦登录，可在「编辑资料」里补填。
- **唯一性**：邮箱唯一（Supabase Auth）；用户名唯一（`profiles.username` 唯一索引）；昵称唯一（`lower(display_name)` 唯一索引，注册前用 `is_display_name_available` RPC 预检 + 数据库兜底）。
- **封禁**：后台封禁时可填写原因（1 天 / 7 天 / 30 天 / 永久），原因会显示在对方页面顶部横幅；封禁（或待审核）账号不能发帖、评论、点赞、投票、私信、举报、上传图片、修改资料——全部由 RLS / 触发器 / RPC 在数据库层拦截。
- **后台访问控制**：`/admin` 仅 `role = admin` 可进；未登录或普通用户访问由页面脚本立即 `location.replace('/')` 跳回广场。
- **IP 限流**：每个 IP 15 分钟内最多登录 + 注册（含免邮箱申请）共 3 次。登录/邮箱注册提交前调 `/api/auth-rate` 记一次，免邮箱申请在 `/api/apply` 里共用同一张 `auth_rate_limits` 表；超限返回 429 并提示还需等待几分钟。
- **资料字段收敛（20261229 加固）**：`profiles` 表只对 `anon/authenticated` 开放白名单列（id, username, display_name, avatar_url, bio, role, approved, is_owner, created_at）；`apply_note / banned_until / ban_reason` 匿名不可读。自己的完整资料走 `get_my_profile()` RPC；管理员看全量走 `admin_profiles` 视图（`where public.is_admin()`，普通用户查返回空）；`site_settings` 隐藏 `updated_by`；`anon` 对 `messages/reports/post_likes/comment_likes/poll_votes/sensitive_words` 的 SELECT 全部收回；Storage `media` 只允许本人目录 list（公开图片仍走 public URL）。
- **安全响应头**：`_headers` 增加 CSP（白名单 self + Supabase 项目 + challenges.cloudflare.com）、HSTS、X-Frame-Options 等；密码最少 8 位（Supabase Auth 配置 + 前端/申请校验同步）。
- **站长标识**：`profiles.is_owner = true` 的账号在全站名字旁显示绿色「站长」徽章（帖子、评论、资料页、顶栏头像、后台用户表）；已为 `eirra` 设置。要换人执行 `update public.profiles set is_owner = true where username = 'xxx';`（`post_feed` / `comment_feed` 视图已带 `author_is_owner`，匿名帖仍然脱敏）。

## 管理后台（`/admin.html`）

- **概览**：用户、已发布帖子/评论、待处理举报、待审核申请、私信、已移除帖子/评论、封禁中用户、敏感词数量
- **举报**：按帖子 / 评论 / 用户 / 私信显示被举报内容，可删除目标、标记已处理、忽略
- **帖子**：搜索、移除 / 恢复、置顶 / 取消置顶、查看（含已移除的）
- **评论**：搜索、删除 / 恢复、跳转原帖
- **免邮箱申请**：通过（放行登录发帖）/ 拒绝并删除账号
- **用户**（仅 admin）：搜索、封禁（1 天 / 7 天 / 30 天 / 永久 + 原因）、解封、改角色（普通用户 / 版主 / 管理员）
- **敏感词**（仅 admin）：增删，触发器自动拦截帖子标题+正文、评论、私信
- **板块**（仅 admin）：新增、编辑（名称 / 描述 / 图标字 / 排序）、启用 / 停用
- **站点设置**（仅 admin）：首页广场副标题、小站公告（首页右侧卡片实时读取 `site_settings`）、开屏公告弹窗（启停 / 标题 / 内容 / 等待秒数 0–120 / 配图上传）；写入走 `admin_save_settings` RPC（仅管理员可调）
- **操作记录**（仅 admin）：最近 150 条管理动作审计（删除、封禁、改角色、审批、改设置等都有记录，存 `admin_logs`）
- 后台仅管理员（`role = admin`）可进入；版主（mod）在数据层仍可处理实习内容，但 `/admin` 页面会跳回广场

## 权限与安全（都在 `supabase/schema.sql`）

- 所有表开启 RLS；anon 只能读公开视图和公开数据；写操作要求登录 + 已审核 + 未封禁。
- 匿名帖/匿名评论通过 `post_feed` / `comment_feed` 视图脱敏：对普通同学 `author_id/author_username` 为 null，只给随机代号；作者本人和 staff 可看到真实身份。界面层匿名帖/匿名评论对所有人（含站长/管理员/作者）都只显示匿名代号 + 默认「匿」头像，不显示真实头像、管理员/站长徽章；staff 额外看到一枚「真实作者 @xxx」小提示用于管理。
- 触发器防越权：普通用户改 `profiles` 时无法改 `role / approved / banned_until / username`；改帖子时无法改 `like_count / comment_count / status（只能自己删，不能自己恢复）/ is_pinned`；点赞/评论计数由 `SECURITY DEFINER` 触发器维护，并防止被直接伪造。
- 敏感词触发器拦截帖子（标题+正文）、评论、私信；管理员在后台增删。
- 私信 RLS：只有收发双方 + staff 能读；接收方只能写 `read_at`；投票明细同理，聚合走 `get_poll` RPC。
- 未来需要动 schema 时直接重跑 `supabase/schema.sql`（幂等，不会清数据）。

本地验证：
- `supabase/tests/schema.test.mjs`：PGlite（WASM 版 Postgres）跑完整 schema + 24 项 RLS/触发器行为测试（`npm i && npm run test:schema`）；
- `supabase/tests/validate-site.py`：静态自检（HTML 资源引用、JS 导入导出、页面 id、CSS 花括号）；
- `scripts/live-smoke.mjs`：对真实 Supabase + CF Pages 跑 44 项端到端检查（注册/匿名/投票/评论/点赞/敏感词/私信/举报/上传/人机验证接口/免邮箱申请与审批/班级学号/IP 限流 3 次后 429/资料列白名单/admin_profiles 权限/anon 表面收缩/公告配置可读/非管理员不能改站点设置），结束时自动删除 `smk*` 测试账号；需要 `.dev.vars` 里有 `SB_PAT`、`SB_REF`（脚本临时关闭/恢复 Supabase Auth 人机验证）和 `TURNSTILE_BYPASS_TOKEN`（Pages 端旁路）。用法：`set -a; source .dev.vars; set +a; npm run smoke`。

## 常见问题

- **注册后登录提示邮箱没验证**：Supabase 关了 Confirm email 就不会出现；如果开着，点确认邮件里的链接。
- **密码长度**：现在最少 8 位（Supabase Auth 已设置 `password_min_length = 8`，前端/免邮箱申请接口同步校验）。
- **免邮箱申请提交报 500 / 「服务端未配置」**：Pages 项目还没设 `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` secret，或本地没建 `.dev.vars`。
- **管理员审批报 401/403**：登录态过期，重新登录；或调用者不是 admin（只有 admin 能审批，版主不行）。
- **人机验证转圈 / 加载失败**：检查 `config.js` 的 `TURNSTILE_SITE_KEY` 对应 widget 的域名列表包含当前访问域名；Pages 项目的 `TURNSTILE_SECRET_KEY` / `TURNSTILE_BYPASS_TOKEN` secret 是否设置后重新部署过（secret 改动需重新 deploy 才生效）。
- **页面提示「请先完成人机验证」**：等 Turnstile 小框自动打勾后再点提交；如果被重置（比如密码错了），重新等它跑完即可。
- **想换站名/默认主题**：改 `public/assets/js/config.js` 里的 `SITE_NAME`、`DEFAULT_THEME`（`snow` / `paper` / `glass`），以及各 HTML 的 `<title>`。
- **主题**：顶栏主题按钮循环切换 snow（默认壁纸）/ paper（英华纸张）/ glass（深色玻璃）；链接后加 `?theme=paper` 之类可强制预览并记住。
- **样式**：全部在 `public/assets/css/style.css`，三套主题各一节 token（`[data-theme="snow|paper|glass"]`），末尾「v2 视觉升级」是校徽 / hero / 动效 / 骨架屏，「v3」是顶栏滚动隐藏、头像下拉菜单、站长徽章、个人主页按钮下移，「v3.2」是移动端底部导航磨砂置顶 + 头像菜单重排 + 更多动效（页面/主题 View Transition 过场、点赞爱心飞散、数字滚动、hero 光扫与按钮呼吸光、回顶悬浮按钮、图片/图标悬停微动效）。
- **改板块**：后台「板块」可增删改停用；默认板块种子在 `supabase/schema.sql` 的 `insert into public.boards` 处。
- **动画**：`assets/js/fx.js`（飘落花瓣和雪点，切主题自动换配色，减少动效偏好下自动关闭）；CSS 里有卡片错峰进场、hover 抬升、按钮扫光、点赞心形弹跳、投票进度动画、骨架屏等。
