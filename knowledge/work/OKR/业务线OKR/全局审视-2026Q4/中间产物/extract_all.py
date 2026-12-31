#!/usr/bin/env python3
"""Extract text from OKR files (xlsx/docx/html/pptx/md) -> markdown-ish text."""
import sys, os, re, html

def xlsx_text(path):
    import openpyxl
    wb = openpyxl.load_workbook(path, data_only=True)
    out = []
    for ws in wb.worksheets:
        out.append(f"\n## [Sheet] {ws.title}")
        for row in ws.iter_rows():
            cells = [str(c.value).replace('\n', ' ') if c.value is not None else '' for c in row]
            line = ' | '.join(cells).strip(' |')
            if line:
                out.append(line)
    return '\n'.join(out)

def docx_text(path):
    import docx
    doc = docx.Document(path)
    out = []
    from docx.table import Table
    from docx.text.paragraph import Paragraph
    body = doc.element.body
    for child in body.iterchildren():
        if child.tag.endswith('}p'):
            p = Paragraph(child, doc)
            if p.text.strip():
                st = p.style.name if p.style else ''
                if st.startswith('Heading'):
                    out.append('#' * (int(st[-1]) if st[-1].isdigit() else 2) + ' ' + p.text)
                else:
                    out.append(p.text)
        elif child.tag.endswith('}tbl'):
            t = Table(child, doc)
            for r in t.rows:
                out.append(' | '.join(c.text.replace('\n', ' ') for c in r.cells))
    return '\n'.join(out)

def pptx_text(path):
    from pptx import Presentation
    prs = Presentation(path)
    out = []
    for i, slide in enumerate(prs.slides, 1):
        out.append(f"\n## [Slide {i}]")
        for shape in slide.shapes:
            if shape.has_text_frame:
                for p in shape.text_frame.paragraphs:
                    t = ''.join(r.text for r in p.runs).strip()
                    if t:
                        out.append(t)
            if shape.has_table:
                for r in shape.table.rows:
                    out.append(' | '.join(c.text.replace('\n', ' ') for c in r.cells))
        if slide.has_notes_slide and slide.notes_slide.notes_text_frame:
            n = slide.notes_slide.notes_text_frame.text.strip()
            if n:
                out.append('[备注] ' + n)
    return '\n'.join(out)

def html_text(path):
    raw = open(path, encoding='utf-8', errors='replace').read()
    raw = re.sub(r'<script.*?</script>', '', raw, flags=re.S | re.I)
    raw = re.sub(r'<style.*?</style>', '', raw, flags=re.S | re.I)
    # keep table cell structure
    raw = re.sub(r'</t[dh]>', ' | ', raw, flags=re.I)
    raw = re.sub(r'</tr>', '\n', raw, flags=re.I)
    raw = re.sub(r'<br\s*/?>', '\n', raw, flags=re.I)
    raw = re.sub(r'</(p|div|h[1-6]|li)>', '\n', raw, flags=re.I)
    raw = re.sub(r'<[^>]+>', '', raw)
    raw = html.unescape(raw)
    lines = [l.strip() for l in raw.splitlines()]
    return '\n'.join(l for l in lines if l)

def md_text(path):
    return open(path, encoding='utf-8', errors='replace').read()

EXT = {'.xlsx': xlsx_text, '.docx': docx_text, '.pptx': pptx_text,
       '.html': html_text, '.htm': html_text, '.md': md_text}

def main():
    src, dst = sys.argv[1], sys.argv[2]
    ext = os.path.splitext(src)[1].lower()
    fn = EXT.get(ext)
    if not fn:
        print(f'unsupported: {ext}'); sys.exit(1)
    text = fn(src)
    open(dst, 'w', encoding='utf-8').write(text)
    print(f'OK {dst} ({len(text)} chars)')

if __name__ == '__main__':
    main()
