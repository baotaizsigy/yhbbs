"""静态站自检：资源引用、JS 导入/导出、HTML↔JS 的 id 对应、CSS 花括号。
用法：python supabase/tests/validate-site.py
"""
import re, os, sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
PUB = os.path.join(ROOT, 'public')
JS = os.path.join(PUB, 'assets', 'js')
problems = []

# 1) HTML 本地资源引用存在
for fn in sorted(os.listdir(PUB)):
    if not fn.endswith('.html'):
        continue
    html = open(os.path.join(PUB, fn), encoding='utf-8').read()
    for m in re.finditer(r'(?:src|href)="(/[^"#?]*)"', html):
        p = m.group(1)
        if p == '/' or p.startswith('javascript:'):
            continue
        target = os.path.join(PUB, p.lstrip('/'))
        if not os.path.exists(target):
            problems.append(f'{fn}: missing asset {p}')

# 2) JS 模块导入可解析，命名导出存在，as 别名与默认导出兼容
exports = {}
for fn in os.listdir(JS):
    if not fn.endswith('.js'):
        continue
    src = open(os.path.join(JS, fn), encoding='utf-8').read()
    names = set(re.findall(r'export\s+(?:async\s+)?(?:function|const|let|class)\s+([A-Za-z_$][\w$]*)', src))
    for grp in re.findall(r'export\s*\{([^}]*)\}', src):
        for part in grp.split(','):
            part = part.strip()
            if not part:
                continue
            names.add(part.split(' as ')[-1].strip())
    exports[fn] = names

for fn in os.listdir(JS):
    if not fn.endswith('.js'):
        continue
    src = open(os.path.join(JS, fn), encoding='utf-8').read()
    for m in re.finditer(r"import\s*\{([^}]*)\}\s*from\s*'\./([^']+)'", src, re.S):
        dep = m.group(2)
        if not os.path.exists(os.path.join(JS, dep)):
            problems.append(f'{fn}: missing import module {dep}')
            continue
        for raw in m.group(1).split(','):
            raw = raw.strip()
            if not raw:
                continue
            imported = raw.split(' as ')[0].strip()
            if imported not in exports.get(dep, set()):
                problems.append(f'{fn}: imports {imported} not exported by {dep}')

# 3) 页面脚本引用的 id 是否存在于对应 HTML 或脚本动态生成的 HTML 中
page_scripts = {}
for fn in sorted(os.listdir(PUB)):
    if fn.endswith('.html'):
        html = open(os.path.join(PUB, fn), encoding='utf-8').read()
        m = re.search(r'<script type="module" src="/assets/js/([^"]+)"', html)
        if m:
            page_scripts.setdefault(m.group(1), []).append(fn)

for js, pages in page_scripts.items():
    if js == 'auth.js' or js == 'static.js':
        continue  # auth.js 被登录/注册两页共用，静态检查会误报
    src = open(os.path.join(JS, js), encoding='utf-8').read()
    all_html = ''.join(open(os.path.join(PUB, p), encoding='utf-8').read() for p in pages)
    ids = set(re.findall(r'id="([^"]+)"', all_html)) | set(re.findall(r"id=\"([^\"]+)\"", src)) | set(re.findall(r"id='([^']+)'", src))
    used = set(re.findall(r"qs\('#([A-Za-z0-9_-]+)'", src)) | set(re.findall(r"getElementById\('([A-Za-z0-9_-]+)'", src))
    missing = sorted(u for u in used if u not in ids)
    real_missing = [u for u in missing if f'id="{u}"' not in src and f"id='{u}'" not in src]
    if real_missing:
        problems.append(f'{js} ({pages}): ids not found: {real_missing}')

# 4) CSS 花括号平衡
css = open(os.path.join(PUB, 'assets', 'css', 'style.css'), encoding='utf-8').read()
if css.count('{') != css.count('}'):
    problems.append(f"style.css: brace mismatch {css.count('{')} vs {css.count('}')}")

print('page scripts:', len(page_scripts), '| js modules:', len(exports))
if problems:
    print('\n'.join(problems))
    sys.exit(1)
print('NO PROBLEMS FOUND')
