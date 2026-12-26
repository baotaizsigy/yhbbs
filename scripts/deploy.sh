#!/usr/bin/env bash
# 一键把 public/ 和 functions/ 部署到 Cloudflare Pages
# 需要环境变量：
#   CLOUDFLARE_API_TOKEN    （Pages:Edit + Account:Read 权限的 API Token）
#   CLOUDFLARE_ACCOUNT_ID   （可选；不给时 wrangler 会自动查，但 token 需带 Account:Read）
#   PAGES_PROJECT           （可选，默认 yinghua-bbs）
set -euo pipefail
cd "$(dirname "$0")/.."

PROJECT="${PAGES_PROJECT:-yinghua-bbs}"

if grep -q "YOUR_PROJECT_REF\|YOUR_ANON_KEY" public/assets/js/config.js; then
  echo "✗ public/assets/js/config.js 里还是占位符，先填 Supabase URL / anon key" >&2
  exit 1
fi
if [ -z "${CLOUDFLARE_API_TOKEN:-}" ]; then
  echo "✗ 缺少环境变量 CLOUDFLARE_API_TOKEN" >&2
  exit 1
fi

# 固定 wrangler 4.60.0：最新版要求 Node >= 22.19，本机 Node 22.18 用这个版本即可
WRANGLER="npx --yes wrangler@4.60.0"

echo "▸ 确保 Pages 项目存在：$PROJECT"
$WRANGLER pages project create "$PROJECT" --production-branch main >/dev/null 2>&1 || true

echo "▸ 部署 public/ + functions/ 到 '$PROJECT'"
$WRANGLER pages deploy public --project-name "$PROJECT" --branch main "$@"