# -*- coding: utf-8 -*-
"""月报 md -> HTML 渲染器 v5：复用9月定版样式（左侧栏+滚动高亮），双版通用"""
import re, html, os

BASE = '/volume1/hermes-data/knowledge/work/OKR/review-10月'
REF = '/volume1/hermes-data/knowledge/work/OKR/review-9月/综合管理部OKR月报-9月-v2.html'

# ---- 从9月定版提取CSS与JS ----
ref = open(REF, encoding='utf-8').read()
css_main = ref.split('</style>')[0].split('<style>', 1)[1]
m = re.search(r'<style>\s*/\* layout with sidebar \*/(.*?)</style>', ref, re.S)
css_side = m.group(1)
m2 = re.search(r'<script>\s*(//.*?)</script>', ref, re.S)
js = m2.group(1)

def inline(t):
    t = html.escape(t)
    t = re.sub(r'\[([^\]]+)\]\(([^)]+)\)', r'<a href="\2" target="_blank">\1</a>', t)
    t = re.sub(r'\*\*([^*]+)\*\*', r'<strong>\1</strong>', t)
    t = re.sub(r'(?<!\*)\*([^*\n]+)\*(?!\*)', r'<em>\1</em>', t)
    t = re.sub(r'`([^`]+)`', r'<code>\1</code>', t)
    return t

def md2html(md):
    lines = md.split('\n')
    out, i, in_code = [], 0, False
    while i < len(lines):
        ln = lines[i]
        if ln.strip().startswith('```'):
            out.append('<pre class="code">' if not in_code else '</pre>')
            in_code = not in_code; i += 1; continue
        if in_code:
            out.append(html.escape(ln)); i += 1; continue
        m = re.match(r'^(#{1,5})\s+(.*)', ln)
        if m:
            lvl = len(m.group(1))
            cls = ' class="kr-title"' if lvl >= 5 else ''
            out.append(f'<h{lvl} id="__PLACEHOLDER__"{cls}>{inline(m.group(2))}</h{lvl}>')
            i += 1; continue
        if ln.strip() == '---':
            out.append('<hr>'); i += 1; continue
        if ln.strip().startswith('>'):
            buf = []
            while i < len(lines) and lines[i].strip().startswith('>'):
                buf.append(inline(lines[i].strip().lstrip('>').strip())); i += 1
            out.append('<blockquote>' + '<br>'.join(buf) + '</blockquote>'); continue
        if re.match(r'^\s*[-*]\s+', ln):
            items = []
            while i < len(lines) and re.match(r'^\s*[-*]\s+', lines[i]):
                items.append('<li>' + inline(re.sub(r'^\s*[-*]\s+', '', lines[i])) + '</li>'); i += 1
            out.append('<ul>' + ''.join(items) + '</ul>'); continue
        if re.match(r'^\s*\d+\.\s+', ln):
            items = []
            while i < len(lines) and re.match(r'^\s*\d+\.\s+', lines[i]):
                items.append('<li>' + inline(re.sub(r'^\s*\d+\.\s+', '', lines[i])) + '</li>'); i += 1
            out.append('<ol>' + ''.join(items) + '</ol>'); continue
        if ln.strip().startswith('|'):
            rows = []
            while i < len(lines) and lines[i].strip().startswith('|'):
                cells = [c.strip() for c in lines[i].strip().strip('|').split('|')]
                if not re.match(r'^:?-{3,}:?$', cells[0] if cells else ''):
                    rows.append(cells)
                i += 1
            if rows:
                t = ['<table>', '<tr>' + ''.join(f'<th>{inline(c)}</th>' for c in rows[0]) + '</tr>']
                for r in rows[1:]:
                    t.append('<tr>' + ''.join(f'<td>{inline(c)}</td>' for c in r) + '</tr>')
                t.append('</table>')
                out.append(''.join(t)); continue
        if ln.strip() == '':
            out.append(''); i += 1; continue
        out.append('<p>' + inline(ln) + '</p>'); i += 1
    return '\n'.join(out)

def build(md_path, subtitle, tag):
    md = open(md_path, encoding='utf-8').read()
    body = md2html(md)
    # 还原 <br>（md源中的<br>被escape了）
    body = body.replace('&lt;br&gt;', '<br>')
    # 锚点编号：按 h1-h5 出现顺序
    sec = [0]
    def assign(mo):
        sec[0] += 1
        return mo.group(1) + f'id="sec-{sec[0]}"' + mo.group(3)
    body = re.sub(r'(<h[1-5] )(id="__PLACEHOLDER__")(>)', lambda mo: mo.group(1) + f'id="sec-{(sec.__setitem__(0, sec[0]+1), sec[0])[1]}"' + mo.group(3), body)
    # 侧栏
    nav = ['<nav id="sidebar"><div class="brand">📋 综合管理部OKR月报<small>2026年10月 · ' + tag + '</small></div>']
    for mo in re.finditer(r'<h([1-5]) id="(sec-\d+)"( class="kr-title")?>(.*?)</h\1>', body):
        lvl, hid, txt = mo.group(1), mo.group(2), re.sub(r'<[^>]+>', '', mo.group(4))
        cls = {('1','2'):'nav-h2'}.get((lvl,), 'nav-h2') if lvl in '12' else ('nav-h3' if lvl == '3' else 'nav-h4')
        nav.append(f'<a href="#{hid}" class="{cls}" data-t="{hid}">{html.escape(txt[:70])}</a>')
    nav.append('</nav>')
    title = '综合管理部OKR月报 - 2026年10月（' + tag + '）'
    doc = f"""<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>{html.escape(title)}</title>
<style>{css_main}</style>
<style>/* layout with sidebar */{css_side}</style>
</head>
<body>
<button id="menu-toggle" onclick="document.getElementById('sidebar').classList.toggle('open')">☰ 目录</button>
{''.join(nav)}
<div id="main">
<div class="container">
{body}
<p><em>文档版本：{tag}</em> <em>编制时间：2026年10月28日</em></p>
</div>
</div>
<script>
{js}
</script>
</body>
</html>"""
    out = md_path[:-3] + '.html'
    open(out, 'w', encoding='utf-8').write(doc)
    n_nav = doc.count('class="nav-')
    print(f'written {len(doc)} | nav items: {n_nav} | title ok: {title in doc} -> {os.path.basename(out)}')

build(f'{BASE}/综合管理部OKR月报-10月.md', '完整版', 'v1.2')
build(f'{BASE}/综合管理部OKR月报-10月-精简版.md', '精简版', 'v1.2')
