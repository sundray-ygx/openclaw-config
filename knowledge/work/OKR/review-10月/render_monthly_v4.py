# -*- coding: utf-8 -*-
"""月报 md -> 自包含 HTML 渲染器（完整版+精简版通用）"""
import re, sys, html, os, urllib.request

BASE = '/volume1/hermes-data/knowledge/work/OKR/review-10月'

def md2html(md):
    lines = md.split('\n')
    out, in_code = [], False
    i = 0
    def inline(t):
        t = html.escape(t)
        t = re.sub(r'!\[[^\]]*\]\(([^)]+)\)', r'<img src="\1" alt="">', t)
        t = re.sub(r'\[([^\]]+)\]\(([^)]+)\)', r'<a href="\2" target="_blank">\1</a>', t)
        t = re.sub(r'\*\*([^*]+)\*\*', r'<strong>\1</strong>', t)
        t = re.sub(r'(?<!\*)\*([^*]+)\*(?!\*)', r'<em>\1</em>', t)
        t = re.sub(r'`([^`]+)`', r'<code>\1</code>', t)
        return t
    while i < len(lines):
        ln = lines[i]
        if ln.strip().startswith('```'):
            in_code = not in_code
            out.append('</pre><pre>' if not in_code else '<pre>')
            i += 1; continue
        if in_code:
            out.append(html.escape(ln)); i += 1; continue
        m = re.match(r'^(#{1,6})\s+(.*)', ln)
        if m:
            lvl = len(m.group(1))
            txt = inline(m.group(2))
            out.append(f'<h{lvl} id="h{i}">{txt}</h{lvl}>')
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
                t = ['<table class="tbl">', '<tr>' + ''.join(f'<th>{inline(c)}</th>' for c in rows[0]) + '</tr>']
                for r in rows[1:]:
                    t.append('<tr>' + ''.join(f'<td>{inline(c)}</td>' for c in r) + '</tr>')
                t.append('</table>')
                out.append(''.join(t)); continue
        if ln.strip() == '':
            out.append(''); i += 1; continue
        out.append('<p>' + inline(ln) + '</p>'); i += 1
    return '\n'.join(out)

CSS = """
body{font-family:-apple-system,'Segoe UI','Microsoft YaHei',sans-serif;max-width:1100px;margin:0 auto;padding:24px;line-height:1.7;color:#222;background:#fafafa}
h1{color:#1a3c6e;border-bottom:3px solid #1a3c6e;padding-bottom:8px}
h2{color:#1a3c6e;border-left:5px solid #2d6cdf;padding-left:10px;margin-top:2em}
h3{color:#2d6cdf;margin-top:1.5em}
h4{color:#444}
h5,h6{color:#555}
table.tbl{border-collapse:collapse;width:100%;margin:12px 0;background:#fff;font-size:14px}
.tbl th{background:#1a3c6e;color:#fff;padding:8px 10px;text-align:left}
.tbl td{border:1px solid #d8dee6;padding:7px 10px;vertical-align:top}
.tbl tr:nth-child(even) td{background:#f4f7fb}
blockquote{border-left:4px solid #f0a020;background:#fff8ec;margin:12px 0;padding:10px 16px;border-radius:0 6px 6px 0}
code{background:#eef1f5;padding:1px 5px;border-radius:3px;font-size:13px}
hr{border:none;border-top:1px solid #ddd;margin:2em 0}
nav#toc{background:#fff;border:1px solid #e2e6ec;border-radius:8px;padding:14px 20px;margin-bottom:24px;font-size:13px}
nav#toc a{color:#2d6cdf;text-decoration:none;display:block;padding:2px 0}
nav#toc a:hover{text-decoration:underline}
strong{color:#c0392b}
h1 strong,h2 strong,h3 strong{color:inherit}
@media print{nav#toc{display:none}}
"""

def build(md_path, title):
    md = open(md_path, encoding='utf-8').read()
    body = md2html(md)
    # 目录
    toc = ['<nav id="toc"><strong>📑 目录</strong>']
    for m in re.finditer(r'<h([23]) id="(h\d+)">(.*?)</h\1>', body):
        lvl, hid, txt = m.group(1), m.group(2), re.sub(r'<[^>]+>', '', m.group(3))
        pad = 'padding-left:16px' if lvl == '3' else ''
        toc.append(f'<a href="#{hid}" style="{pad}">{"" if lvl=="2" else "· "}{html.escape(txt[:60])}</a>')
    toc.append('</nav>')
    doc = f"""<!DOCTYPE html><html lang="zh"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{html.escape(title)}</title><style>{CSS}</style></head><body>
{''.join(toc)}{body}</body></html>"""
    out = md_path[:-3] + '.html'
    open(out, 'w', encoding='utf-8').write(doc)
    print(f'written {len(doc)} toc items:', len(toc) - 2, '->', os.path.basename(out))

build(f'{BASE}/综合管理部OKR月报-10月.md', '综合管理部OKR月报（2026年10月·完整版）')
build(f'{BASE}/综合管理部OKR月报-10月-精简版.md', '综合管理部OKR月报（2026年10月·精简版）')
