# -*- coding: utf-8 -*-
"""月报新模板渲染器：NS6820纸感样式 + 编辑层（contenteditable/附件/导出）+ side-nav
双版通用：精简版 + 完整版。渲染自 md 源稿。
"""
import re, html, os

BASE = '/volume1/hermes-data/knowledge/work/OKR/review-11月'
SRC_CSS = '/tmp/ns_css.txt'
SRC_JS = '/tmp/ns_js.txt'

css = open(SRC_CSS, encoding='utf-8').read()
js = open(SRC_JS, encoding='utf-8').read()

# ---- 状态灯胶囊：🟢/🟡/🔴 及 ✅/⚠️ 映射 t-auto/t-mix/t-ai ----
def badge_for(text):
    if '🟢' in text or '✅' in text: return 't-auto'
    if '🔴' in text: return 't-ai'
    if '🟡' in text or '⚠️' in text: return 't-mix'
    return 't-auto'

def inline(t):
    t = html.escape(t)
    t = re.sub(r'\*\*([^*]+)\*\*', r'<strong>\1</strong>', t)
    t = re.sub(r'`([^`]+)`', r'<code>\1</code>', t)
    return t

def md2page(md, tag):
    """把md渲染为 NS6820 风格的 page 内部HTML"""
    lines = md.split('\n')
    out, i = [], 0
    sec_n = 0          # section计数（h2开新section）
    block_n = 0        # block编号
    cur_open = False   # 是否有未闭合的 section
    headings = []      # (level, id, text)

    def close_section():
        nonlocal cur_open
        if cur_open:
            out.append('  </section>')
            cur_open = False

    while i < len(lines):
        ln = lines[i]
        mh = re.match(r'^(#{1,5})\s+(.*)', ln)
        if mh:
            lvl = len(mh.group(1)); txt = inline(mh.group(2))
            if lvl == 1:
                close_section()
                out.append(f'<div class="doc-head"><h1>{txt}</h1></div>')
            elif lvl == 2:
                close_section()
                sec_n += 1; block_n = 0
                out.append(f'<section id="s{sec_n}"><h2>{txt}</h2>')
                cur_open = True
                headings.append((2, f's{sec_n}', re.sub(r'<[^>]+>','',mh.group(2))))
            else:
                block_n += 1
                hid = f's{sec_n}-{block_n}'
                badge = badge_for(mh.group(2))
                out.append(f'<div class="block" id="{hid}"><div class="bh"><div class="no">{block_n}</div><h3>{txt}</h3><span class="tag {badge}">{ {3:"节",4:"项",5:"点"}[lvl] }</span></div><div class="bd">')
                # 内容直到下一个标题/空行边界——简化：后续行进本block直到遇到下一个标题
                i += 1
                body_parts = []
                while i < len(lines) and not re.match(r'^#{1,5}\s', lines[i]):
                    body_parts.append(lines[i]); i += 1
                # 把 body_parts 作为普通markdown渲染（表格/列表/段落）
                out.append(render_md_fragment('\n'.join(body_parts)))
                out.append('</div></div>')
                headings.append((lvl, hid, re.sub(r'<[^>]+>','',mh.group(2))[:60]))
                continue
            i += 1; continue
        if ln.strip() == '---':
            close_section()
            i += 1; continue
        # 非标题行（含 h1 前的元信息、文档结尾内容）
        frag_end = i
        while frag_end < len(lines) and not re.match(r'^#{1,5}\s', lines[frag_end]):
            frag_end += 1
        out.append(render_md_fragment('\n'.join(lines[i:frag_end])))
        i = frag_end
    close_section()
    return '\n'.join(out), headings

def render_md_fragment(text):
    lines = text.split('\n')
    out, i = [], 0
    while i < len(lines):
        ln = lines[i]
        if ln.strip().startswith('>'):
            buf = []
            while i < len(lines) and lines[i].strip().startswith('>'):
                buf.append(inline(lines[i].strip().lstrip('>').strip())); i += 1
            out.append('<div class="lead">' + '<br>'.join(buf) + '</div>'); continue
        if re.match(r'^\s*[-*]\s+', ln):
            items = []
            while i < len(lines) and re.match(r'^\s*[-*]\s+', lines[i]):
                items.append('<li>' + inline(re.sub(r'^\s*[-*]\s+', '', lines[i])) + '</li>'); i += 1
            out.append('<ul class="tight">' + ''.join(items) + '</ul>'); continue
        if re.match(r'^\s*\d+\.\s+', ln):
            items = []
            while i < len(lines) and re.match(r'^\s*\d+\.\s+', lines[i]):
                items.append('<li>' + inline(re.sub(r'^\s*\d+\.\s+', '', lines[i])) + '</li>'); i += 1
            out.append('<ul class="tight">' + ''.join(items) + '</ul>'); continue
        if ln.strip().startswith('|'):
            rows = []
            while i < len(lines) and lines[i].strip().startswith('|'):
                cells = [c.strip() for c in lines[i].strip().strip('|').split('|')]
                if not re.match(r'^:?-{3,}:?$', cells[0] if cells else ''):
                    rows.append(cells)
                i += 1
            if rows:
                t = ['<table><thead><tr>' + ''.join(f'<th>{inline(c)}</th>' for c in rows[0]) + '</tr></thead><tbody>']
                for r in rows[1:]:
                    t.append('<tr>' + ''.join(f'<td>{inline(c)}</td>' for c in r) + '</tr>')
                t.append('</tbody></table>')
                out.append(''.join(t)); continue
        if re.match(r'^\s*-{3,}\s*$', ln):
            out.append('<hr style="border:none;border-top:1px solid var(--line-2);margin:18px 0">'); i += 1; continue
        if ln.strip() == '':
            i += 1; continue
        out.append('<p>' + inline(ln) + '</p>'); i += 1
    return '\n'.join(out)

def build(md_path, title, export_name, storage_key):
    md = open(md_path, encoding='utf-8').read()
    # 去掉md里的文档元信息头部（版本/报告月份等*斜体行）——改由meta条呈现
    body, headings = md2page(md, '')
    # meta 条
    meta_items = [('报告月份', '2026年11月'), ('文档版本', 'v1.2'), ('编制日期', '2026-11-24')]
    meta = '<div class="meta">' + ''.join(f'<span><b>{k}</b>：{v}</span>' for k, v in meta_items) + '</div>'
    # side-nav（三层树形：h2章 / h3=O或小节 / h4=KR；h5举措一览不入导航）
    nav = ['<nav class="side-nav" id="sideNav"><div class="nav-title">月报导航</div>']
    # 预处理：把 headings 切成 [章(h2), [h3, [h4...]]...] 组
    groups = []          # [ (h2id,h2txt, [(h3id,h3txt,[h4...]), ...]) ]
    cur_grp = None
    cur_h3 = None
    def kr_clean(t):
        t = re.sub(r'（对应xls[^）]*）|（权重[^）]*）', '', t)
        return t.strip()
    for lvl, hid, txt in headings:
        if lvl == 2:
            cur_grp = (hid, txt, []); groups.append(cur_grp); cur_h3 = None
        elif lvl == 3:
            cur_h3 = (hid, txt, []); cur_grp[2].append(cur_h3)
        elif lvl == 4:  # 仅h4(KR)入导航；h5(举措一览)排除
            if cur_h3 is not None:
                cur_h3[2].append((hid, txt))
    for g_id, g_txt, h3s in groups:
        nav.append(f'<a class="nav-ch" href="#{g_id}">{html.escape(g_txt[:30])}</a>')
        for h3_id, h3_txt, h4s in h3s:
            if h4s and re.match(r'^O\d', h3_txt):
                # O级分组：可折叠，KR作二级
                nav.append('<div class="nav-group">')
                nav.append(f'<a class="nav-o" href="#{h3_id}"><span>{html.escape(h3_txt[:26])}</span><span class="caret">▾</span></a>')
                nav.append('<div class="nav-kr-wrap">' + ''.join(
                    f'<a class="nav-kr" href="#{h4_id}">{html.escape(kr_clean(h4_t)[:26])}</a>'
                    for h4_id, h4_t in h4s) + '</div>')
                nav.append('</div>')
            else:
                nav.append('<div class="nav-sub">' + f'<a href="#{h3_id}">{html.escape(h3_txt[:26])}</a>' + ''.join(
                    f'<a href="#{h4_id}">{html.escape(h4_t[:26])}</a>' for h4_id, h4_t in h4s) + '</div>')
    nav.append('</nav>')
    nav = ''.join(nav)

    # O级红绿灯总览 SVG（从精简版md提取四域评分）
    okr_map = []
    okr_map = []
    for mo in re.finditer(r'###\s+(O\d[^—\n]*?)\s*—\s*(孙若淮|李进|严国贤|张鹏)\s*｜\s*(🟢|🟡|🔴)', md):
        okr_map.append((mo.group(1).strip(), mo.group(2), mo.group(3)))
    if not okr_map:  # 完整版：从O级红绿灯表提取（行如 | O1 | ... | 🟢 ...）
        lamp_of = {}
        for mo in re.finditer(r'\|\s*\*\*(O\d)\*\*\s*\|[^|]*\|[^|]*\|\s*(🟢|🟡|🔴)', md):
            lamp_of[mo.group(1)] = mo.group(2)
        for mo in re.finditer(r'###\s+(O\d)：([^(\n—]*?)[（\s—]', md):
            oid, name = mo.group(1), mo.group(2)
            owner = {'O1':'孙若淮','O2':'李进','O3':'严国贤','O4':'张鹏'}.get(oid,'')
            okr_map.append((f'{oid} {name.strip()}', owner, lamp_of.get(oid,'🟡')))
    svg_cells, x = [], 20
    colors = {'🟢': ('#e8f5e9', '#2e7d32'), '🟡': ('#fef3c7', '#b45309'), '🔴': ('#fdecea', '#b3261e')}
    for name, owner, lamp in okr_map:
        bg, fg = colors.get(lamp, ('#eef3fa', '#1a4d8f'))
        short = name.split('：')[0].split(':')[0]
        svg_cells.append(
            f'<rect x="{x}" y="18" width="200" height="64" rx="10" fill="{bg}" stroke="{fg}" stroke-opacity=".45"/>'
            f'<text x="{x+100}" y="44" font-size="14" font-weight="700" fill="{fg}" text-anchor="middle">{html.escape(short[:16])}</text>'
            f'<text x="{x+100}" y="66" font-size="11" fill="#536273" text-anchor="middle">{html.escape(owner)} · {lamp}</text>')
        x += 216
    if okr_map:
        total_w = 20 + len(okr_map) * 216
        svg_block = f'''<div class="visual-card"><figcaption>O 级红绿灯总览（2026年11月）</figcaption>
<svg viewBox="0 0 {total_w} 100" role="img" aria-label="O级红绿灯总览"><g font-family="Microsoft YaHei, sans-serif">{''.join(svg_cells)}</g></svg></div>'''
        # 插到第一个 section 开头之后
        body = re.sub(r'(<section id="s1"><h2>.*?</h2>)', r'\1\n' + svg_block, body, count=1)

    # 定制 JS 中的键名
    js2 = js.replace("const STORAGE_KEY = 'ns6820_ai_testplan_2026_09_v1';", f"const STORAGE_KEY = '{storage_key}';")
    js2 = js2.replace("const ATTACH_KEY  = 'ns6820_ai_testplan_2026_09_atts_v1';", f"const ATTACH_KEY  = '{storage_key}_atts';")
    js2 = js2.replace("const DEL_KEY     = 'ns6820_ai_testplan_2026_09_delrows_v1';", f"const DEL_KEY     = '{storage_key}_del';")
    js2 = re.sub(r"const EXPORT_NAME\s*=\s*'[^']*';", f"const EXPORT_NAME = '{export_name}';", js2)

    toolbar_title = html.escape(title)
    doc = f"""<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{html.escape(title)}</title>
<style>{css}</style>
</head>
<body>
<div class="toolbar">
  <span class="tb-title">{toolbar_title}</span>
  <span class="hint">全页文字可直接点击编辑 · 点中任意一行，行尾出现 📎 上传附件、✕ 删除该行 · 改动暂存本机浏览器，需点「保存并导出 HTML」才写入文件</span>
  <button class="primary" onclick="exportHtml()" title="保存当前编辑内容为新文件（Ctrl+S）">保存并导出 HTML</button>
  <button onclick="window.print()">打印 / 存 PDF</button>
  <button onclick="resetAll()">恢复初始内容</button>
</div>
<input type="file" id="fileInput" style="display:none">
{nav}
<div class="page">
{meta}
{body}
<footer>
  {html.escape(title)} · 文档版本 v1.0 · 编制时间 2026-11-24
</footer>
</div>
<div class="saved-flash" id="flash">已自动保存到本机浏览器</div>
<script>
{js2}
</script>
</body>
</html>"""
    out_path = md_path[:-3] + '-新模板.html' if '精简版' in md_path or '月报-11月.' in md_path else md_path[:-3] + '.html'
    if '精简版' in md_path:
        out_path = f'{BASE}/综合管理部OKR月报-11月-新模板+精简版.html'
    elif md_path.endswith('综合管理部OKR月报-11月.md'):
        out_path = f'{BASE}/综合管理部OKR月报-11月-新模板+完整版.html'
    open(out_path, 'w', encoding='utf-8').write(doc)
    print(f'written {len(doc)} -> {os.path.basename(out_path)} | sections: {sum(1 for l,_,_ in headings if l==2)} | blocks: {sum(1 for l,_,_ in headings if l>2)}')

build(f'{BASE}/综合管理部OKR月报-11月-精简版.md', '综合管理部OKR月报 · 2026年11月（精简版）', '综合管理部OKR月报-11月-新模板+精简版.html', 'okr_report_2026_11_brief')
build(f'{BASE}/综合管理部OKR月报-11月.md', '综合管理部OKR月报 · 2026年11月（完整版）', '综合管理部OKR月报-11月-新模板+完整版.html', 'okr_report_2026_11_full')
