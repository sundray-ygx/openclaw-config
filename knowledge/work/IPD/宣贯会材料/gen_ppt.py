# -*- coding: utf-8 -*-
"""IPD 宣贯会 PPT：黄金圈结构 9 页精简版，蓝色系 16:9，每页含演讲稿备注"""
from pptx import Presentation
from pptx.util import Inches, Pt, Emu
from pptx.dml.color import RGBColor
from pptx.enum.text import PP_ALIGN, MSO_ANCHOR

BLUE = RGBColor(0x36, 0x6A, 0xB5)
DEEP = RGBColor(0x18, 0x41, 0x99)
LIGHT = RGBColor(0xEA, 0xF1, 0xF9)
DARK = RGBColor(0x2B, 0x2F, 0x36)
GRAY = RGBColor(0x5A, 0x64, 0x72)
WHITE = RGBColor(0xFF, 0xFF, 0xFF)
GOLD = RGBColor(0xF0, 0xA5, 0x00)
FONT = "微软雅黑"

prs = Presentation()
prs.slide_width = Inches(13.333)
prs.slide_height = Inches(7.5)
BLANK = prs.slide_layouts[6]

def add_slide():
    return prs.slides.add_slide(BLANK)

def rect(slide, x, y, w, h, color):
    from pptx.enum.shapes import MSO_SHAPE
    sp = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, Inches(x), Inches(y), Inches(w), Inches(h))
    sp.fill.solid(); sp.fill.fore_color.rgb = color
    sp.line.fill.background(); sp.shadow.inherit = False
    return sp

def text(slide, x, y, w, h, runs, size=16, color=DARK, bold=False, align=PP_ALIGN.LEFT, anchor=MSO_ANCHOR.TOP):
    tb = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
    tf = tb.text_frame; tf.word_wrap = True; tf.vertical_anchor = anchor
    if isinstance(runs, str): runs = [(runs, {})]
    first = True
    for content, st in runs:
        p = tf.paragraphs[0] if first else tf.add_paragraph()
        first = False
        p.alignment = st.get("align", align)
        p.line_spacing = st.get("ls", 1.15)
        p.space_after = Pt(st.get("sa", 4))
        r = p.add_run(); r.text = content
        f = r.font
        f.name = FONT; f.size = Pt(st.get("size", size)); f.bold = st.get("bold", bold)
        f.color.rgb = st.get("color", color)
    return tb

def header(slide, tag, num, title):
    rect(slide, 0, 0, 13.333, 0.92, DEEP)
    rect(slide, 0, 0.92, 13.333, 0.06, GOLD)
    text(slide, 0.55, 0.13, 2.2, 0.66, [(tag, {"size": 16, "bold": True, "color": GOLD})], anchor=MSO_ANCHOR.MIDDLE)
    text(slide, 2.6, 0.13, 0.9, 0.66, [(num, {"size": 26, "bold": True, "color": RGBColor(0x9F,0xB8,0xE0)})], anchor=MSO_ANCHOR.MIDDLE)
    text(slide, 3.4, 0.13, 9.4, 0.66, [(title, {"size": 24, "bold": True, "color": WHITE})], anchor=MSO_ANCHOR.MIDDLE)

def table(slide, x, y, w, rows, col_w, size=11, header_size=11, row_h=0.34):
    n_r, n_c = len(rows), len(rows[0])
    shp = slide.shapes.add_table(n_r, n_c, Inches(x), Inches(y), Inches(w), Inches(row_h * n_r)).table
    for j, cw in enumerate(col_w):
        shp.columns[j].width = Emu(int(Inches(w) * cw / sum(col_w)))
    for i, row in enumerate(rows):
        shp.rows[i].height = Inches(row_h)
        for j, val in enumerate(row):
            cell = shp.cell(i, j)
            cell.margin_left = Inches(0.06); cell.margin_right = Inches(0.04)
            cell.vertical_anchor = MSO_ANCHOR.MIDDLE
            tf = cell.text_frame; tf.word_wrap = True
            p = tf.paragraphs[0]; p.alignment = PP_ALIGN.LEFT if j == 0 else PP_ALIGN.CENTER
            r = p.add_run(); r.text = str(val)
            f = r.font; f.name = FONT
            f.size = Pt(header_size if i == 0 else size)
            f.bold = (i == 0)
            f.color.rgb = WHITE if i == 0 else DARK
            cell.fill.solid()
            cell.fill.fore_color.rgb = BLUE if i == 0 else (LIGHT if i % 2 == 0 else WHITE)
    return shp

def notes(slide, txt):
    slide.notes_slide.notes_text_frame.text = txt

# ============ P1 封面 ============
s = add_slide()
rect(s, 0, 0, 13.333, 7.5, DEEP)
rect(s, 0, 5.9, 13.333, 1.6, BLUE)
rect(s, 1.0, 2.6, 1.4, 0.08, GOLD)
text(s, 1.0, 1.5, 11, 1.1, [("IPD 流程公司级宣贯会", {"size": 44, "bold": True, "color": WHITE})])
text(s, 1.0, 2.9, 11, 0.7, [("从研发流程到公司级流程 —— 全员共识 · 共同执行 · 持续优化", {"size": 20, "color": RGBColor(0xC9, 0xD9, 0xF0)})])
text(s, 1.0, 3.7, 11, 0.6, [("IPD = Integrated Product Development ｜ 集成的不是研发活动，而是所有与产品成功相关的能力", {"size": 14, "color": RGBColor(0x9F, 0xB8, 0xE0)})])
text(s, 1.0, 6.2, 11, 0.9, [("受众：研发体系 + 市场/服务/供应链代表    ｜    时长：约 1 小时    ｜    综合管理部 · 2026-10", {"size": 14, "color": WHITE})])
notes(s, "开场：今天这场会是一次全体系的流程共识会。我们现在执行的IPD流程是集团侧最新的IPD2.0版本，当前在落地执行过程中持续优化完善，会结合信锐现状本地化为适合我们的流程；产研侧已经先跑起来了——产线设立项目主管作为PDT经理，推动联合开发到交付客户的全流程时间与质量目标；IPD已经在产研体系落地跑起来了，但它在DCP2-1之后的每个决策点都需要市场、服务、供应链的伙伴坐到同一张桌子上——缺了任何一方，流程就不闭环。今天一个小时，讲清楚三件事：为什么要有IPD（Why）、跨体系怎么协作（How）、IPD长什么样、我们近期聚焦什么（What）。结束时希望大家带走一句话：IPD是公司级流程，共同执行、持续优化。")

# ============ P2 Why：现状与期望的差距 ============
s = add_slide()
header(s, "Why ｜ 为什么", "01", "现状 vs 期望：差在哪里")
rows = [
    ["", "现状", "期望"],
    ["产研体系", "已通过工作坊完成 IPD 落地推理，主干流程已跑通", "按 IPD 节奏持续推进"],
    ["市场/服务/供应链", "尚未宣贯，靠原有 MPP 流程惯性运转", "理解并参与 IPD 各决策点，流程闭环"],
    ["结果差距", "DCP2-1 起跨体系输入缺失、评审人员不齐、体系共识无人做", "每个决策点各角色到位，共同为商业成功负责"],
]
table(s, 0.55, 1.5, 12.23, rows, [2.4, 5.2, 4.6], size=13.5, header_size=14, row_h=0.95)
text(s, 0.85, 5.7, 11.7, 1.4, [
    ("三条差距：", {"size": 16, "bold": True, "color": DEEP}),
    ("认知差距 —— 各体系此前均有完整流程支撑，当前切换到集团最新IPD2.0版本（落地中持续优化、本地化），需了解新框架与原流程的衔接　动作差距 —— 尚不清楚新框架下自己何时交什么　闭环差距 —— IPD与原MPP实际执行内容基本一致，新框架把所有事项串连、形成端到端闭环", {"size": 12.5, "color": DARK}),
])
notes(s, "先摆现状：产研这边动作最快，工作坊已经把流程推理落地、主干跑通。但市场、服务、供应链还没进来——这不是谁的错，是宣贯还没到。结果就是：到了DCP2-1立项决策，跨体系的输入收不上来；评审会凑不齐人；代表会前该做的体系内共识没人做。期望很清楚：全员共识、共同执行。今天重点解决三条差距：认知上——各体系此前都有自己完整的流程支撑，不是没有流程；现在的变化是切换到集团最新的IPD2.0版本，它在落地过程中还在持续优化完善，会结合咱们信锐的现状本地化成适合我们的流程，所以大家需要了解的是新框架和自己原流程怎么衔接；动作上——散会前你会清楚知道自己在哪个节点交什么；闭环上——IPD跟原MPP的实际执行内容基本一致，新框架的价值是把所有事项串连起来、形成端到端闭环；工作量与原MPP相当，How部分会展开说明。")

# ============ P3 Why：IPD解决什么问题 ============
s = add_slide()
header(s, "Why ｜ 为什么", "02", "IPD 解决什么问题")
text(s, 0.85, 1.5, 11.7, 0.8, [
    ("让『做产品的』和『卖产品、服务产品、造产品的人』坐进同一个决策流程。", {"size": 21, "bold": True, "color": DEEP}),
])
roles = [("市场代表", "带来『客户为什么会买单』"), ("服务代表", "带来『怎么让客户用得好』"), ("供应链代表", "带来『怎么造得出来、供得上』"), ("研发", "负责把它做出来")]
for i, (t, d) in enumerate(roles):
    x = 0.55 + i * 3.12
    rect(s, x, 2.7, 2.9, 1.7, LIGHT if i < 3 else RGBColor(0xDD, 0xE7, 0xF5))
    rect(s, x, 2.7, 2.9, 0.08, BLUE)
    text(s, x + 0.2, 2.95, 2.5, 0.5, [(t, {"size": 17, "bold": True, "color": DEEP})])
    text(s, x + 0.2, 3.55, 2.5, 0.8, [(d, {"size": 13, "color": GRAY})])
text(s, 0.85, 4.9, 11.7, 1.8, [
    ("任何一方缺席，流程都不闭环：", {"size": 16, "bold": True, "color": DEEP}),
    ("没有市场输入 → 做出来卖不动；没有服务输入 → 上市被售后拖垮；没有供应链输入 → 量产落不了地。", {"size": 14.5, "color": DARK}),
    ("研发负责把它做出来——但『做出来』只是产品成功的一半。卖得动、用得好、供得上，才是闭环。", {"size": 14.5, "bold": True, "color": DARK}),
])
notes(s, "IPD解决的老问题：各干一方、信息不通、没人对端到端负责。它把四类能力集成进一个决策流程：市场代表带来客户为什么买单，服务代表带来怎么让客户用得好，供应链代表带来怎么造得出来供得上，研发负责做出来。任何一方缺席都不闭环。这里补充五大设计原则（讲稿备注，不投屏）：一、全局负责人推动——PDT经理对联合开发到交付客户的全流程时间和质量目标负责；二、端到端解决问题，不是只对研发段负责；三、信息透明，软、硬、供应、行销看同一份事实；四、权责匹配，全局负责人有足够权责推得动跨体系协同；五、产线对商业成功负责，干系方在各环节解决问题并据此决策。一句话：IPD需要各体系共同参与，共同为商业成功负责。")

# ============ P4 How：协作机制总览 ============
s = add_slide()
header(s, "How ｜ 怎么做", "03", "跨体系如何协作：你在哪些节点做什么")
text(s, 0.85, 1.15, 12, 0.35, [("■表决 = 出席评审会表决　■发起 = 主导材料与会议　■输入 = 体系内汇总后提交", {"size": 12, "color": GRAY})])
rows = [
    ["角色", "DCP2-1 立项决策①", "DCP2-2 立项决策②", "DCP4 Beta", "DCP5 上市", "DCP6 发货", "MR", "SR"],
    ["市场代表", "输入·TopN排序", "表决·体系共识+MR1", "表决·营销预发布", "表决·营销准备", "表决·价值认可", "发起", "建议参评"],
    ["服务代表", "输入·TopN(不可裁剪)", "表决·体系共识+交付方案", "表决·服务预发布", "表决·装备验证", "表决·可服务性", "建议参评", "发起"],
    ["供应链代表", "建议参评·ECN/PCN", "按需参评·采购制造方案", "按需参评", "按需参评", "按需参评", "参评(涉硬件)", "先不参与"],
    ["PDT经理", "发起+最终决策", "发起+最终决策", "表决+终裁", "表决+终裁", "表决+终裁", "表决", "表决"],
    ["研发代表", "输入质量/预研", "共同开发+表决", "表决", "表决", "表决", "表决(MR3)", "表决(SR3)"],
]
table(s, 0.4, 1.55, 12.53, rows, [2.0, 2.0, 2.3, 1.7, 1.6, 1.6, 1.4, 1.4], size=10.5, header_size=11, row_h=0.62)
text(s, 0.55, 5.85, 12.2, 1.3, [
    ("协作三机制：", {"size": 15, "bold": True, "color": DEEP}),
    ("① 会前：代表提前审材料，与体系内干系人沟通共识，会前1天提交体系级评审意见　② 会中：共识而非简单表决——充分表达、允许冲突，无共识由PDT经理终裁　③ 会后：决策结论公开至产线全团队，会签存档、可回溯", {"size": 13, "color": DARK}),
])
notes(s, "这张表是今天最实用的一页，建议拍照。逐角色讲：市场代表，DCP2-1把体系内产品关键质量问题汇总成TopN排序交进来，DCP2-2会前做体系共识、会上表决、MR1市场策略与营销计划也在这里；DCP4/5/6是三个表决点，MR系列由你们发起。服务代表结构一样，DCP2-1的TopN质量改进输入不可裁剪，DCP2-2加标准化交付方案，SR系列由你们发起。供应链代表：DCP节点建议参评或按需参评，涉硬件/制造时DCP2-2交《采购和制造方案》五件套，真正的主场在TR硬件线（供应风险清单、规格响应书、长交期备料、DFX、PVT、OQC等交付件）和量产变更线（ECN/PCN闭环、审厂、抽检）；SR阶段先不参与，返修备机由客服直接协同。协作机制讲三点：会前——提前审材料、体系内沟通、会前1天交体系级评审意见，这是硬性要求；会中——高质量评审的关键是达成共识而非简单表决通过不通过，全票赞同才通过，充分表达允许冲突，仍无共识PDT经理终裁；会后——决策结论公开、会签可回溯，若版本商业失败会核查代表意见分析决策偏差，所以你的意见是算数的。表决可授权但不授责。")

# ============ P5 How：你的三次作业 ============
s = add_slide()
header(s, "How ｜ 怎么做", "04", "每个项目的实质作业：集中三次")
rows = [
    ["角色", "作业1", "作业2", "作业3", "其余"],
    ["市场代表", "DCP2-1：体系内汇总关键质量问题→TopN排序", "DCP2-2：会前体系共识+表决；MR1市场策略与营销计划", "DCP4：主导MR3上市准备检查", "DCP5/6表决"],
    ["服务代表", "DCP2-1：服务需求采集→TopN清单（不可裁剪）", "DCP2-2：会前体系共识+标准化交付方案", "DCP4：主导SR2/SR3服务预发布评审", "DCP5/6表决"],
    ["供应链代表", "DCP2-1：ECN/PCN变更需求输入", "DCP2-2(涉硬件)：采购和制造方案五件套", "TR硬件节点交付件（主场）", "DCP按需参评"],
]
table(s, 0.55, 1.5, 12.23, rows, [1.9, 3.4, 3.6, 2.7, 1.6], size=11.5, header_size=12, row_h=1.05)
rect(s, 0.55, 6.15, 12.23, 0.85, LIGHT)
text(s, 0.85, 6.25, 11.7, 0.65, [("每个项目真正的输入作业集中在立项期（DCP2-1/2-2）各一次；其余大多数节点 = 1 次会前看材料 + 1 次评审会。", {"size": 14.5, "bold": True, "color": DEEP})], anchor=MSO_ANCHOR.MIDDLE)
notes(s, "把上一张表浓缩成作业量视角：每个项目，市场代表三次实质作业——DCP2-1的TopN排序、DCP2-2的体系共识加MR1、DCP4主导MR3；服务代表同样是三次，其中DCP2-1的TopN不可裁剪；供应链代表的重心更偏TR硬件线交付件，DCP层面按需参与。其余节点就是会前看材料加会上表决。产出物都有标准模板，按模板填空，不做开放作文。逐角色细节模板：市场DCP2-1关注未兑现价值、未满足基线/门槛需求，用《DCP2-1质量需求输入和会前意见收集模板》；服务覆盖业务代表、一线远程工程师、典型客户，关注CTI Top问题（排障、兼容性、事故恢复、变更迁移），含海外；供应链五件套=SKU效率分析、制造落地方案、合作伙伴/合作模式/合作策略、采购方案、采购计划。")

# ============ P6 How：工作量正面回应 ============
s = add_slide()
header(s, "How ｜ 怎么做", "05", "担忧正面回应：工作量与原 MPP 相当")
rows = [
    ["MPP 中已有的工作", "IPD 中对应", "变化"],
    ["市场输入/需求反馈", "DCP2-1 TopN 输入", "+明确时点与模板"],
    ["市场策略与营销计划", "DCP2-2 内 MR1", "+纳入立项决策评审"],
    ["上市准备检查", "DCP4 内 MR3", "+正式表决"],
    ["服务交付方案", "DCP2-2 交付方案+SR系列", "+前置到立项"],
]
table(s, 0.55, 1.45, 12.23, rows, [3.6, 4.2, 4.4], size=13, header_size=13.5, row_h=0.66)
text(s, 0.85, 5.05, 11.7, 0.9, [
    ("结论：没有新增作业类型，只有三个变化", {"size": 17, "bold": True, "color": DEEP}),
    ("① 时点更明确　② 形式更轻（表决为主）　③ 话语权更实（决策点表决权——MPP 给不了的）", {"size": 14, "color": DARK}),
])
rows2 = [
    ["产研侧减负承诺", ""],
    ["会议合并", "MR 与 SR 评审合并召开（两个议题），减少会议次数"],
    ["研发承接", "售前装备所需研发材料由 E2E 项目经理倒推产出计划，市场侧不自行催办"],
    ["裁剪规则", "仅海外上市才做国际输入；纯质量改进版本 MR1 可裁剪"],
    ["授权表决", "DCP 表决可授权但不授责，出差冲突时可书面反馈+授权表决"],
]
table(s, 0.55, 6.0, 12.23, rows2, [2.5, 9.7], size=12, header_size=12.5, row_h=0.34)
notes(s, "直面大家的担忧。逐条对照：市场输入对应DCP2-1 TopN，内容一致只是有了明确时点和模板；市场策略营销计划就是MR1，内容一致只是纳入立项评审；上市准备检查就是MR3；服务交付方案前置到立项。结论：没有新增作业类型，只有三个变化——时点更明确、形式更轻、话语权更实，这个表决权是MPP给不了的。产研侧四个承诺：MR和SR合并开会；售前装备的研发材料由E2E项目经理倒推，不用市场自己追；裁剪规则明确；表决可授权不授责。背景补充：之前市场侧MPP流程执行的内容跟IPD要求基本一致、差别不大，所以我们不是推倒重来，是平滑接入。")

# ============ P7 What：IPD长什么样 ============
s = add_slide()
header(s, "What ｜ 是什么", "06", "IPD 长什么样：一张图记住它")
text(s, 0.85, 1.35, 12, 0.4, [("决策线 DCP（商业决策：做不做、发不发）", {"size": 15, "bold": True, "color": DEEP})])
stages = [("DCP0\n产品战略", "DCP1\n年度规划", "DCP2-1\n立项决策①", "DCP2-2\n立项决策②", "DCP3\n项目计划", "DCP4\nBeta发布", "DCP5\n上市发布", "DCP6\n默认发货")]
hl = [0, 0, 1, 1, 0, 1, 1, 1]
for i, st in enumerate(stages[0]):
    x = 0.55 + i * 1.545
    rect(s, x, 1.8, 1.42, 0.95, BLUE if hl[i] else RGBColor(0xB8, 0xC9, 0xE4))
    lines = st.split("\n")
    text(s, x, 1.85, 1.42, 0.45, [(lines[0], {"size": 13, "bold": True, "color": WHITE, "align": PP_ALIGN.CENTER})])
    text(s, x, 2.25, 1.42, 0.45, [(lines[1], {"size": 11, "color": WHITE, "align": PP_ALIGN.CENTER})])
text(s, 0.55, 2.85, 12.3, 0.4, [("■ 深色 = 跨体系角色核心参与点 —— 本次宣贯重点", {"size": 12, "color": GOLD, "bold": True})])
rows = [
    ["评审线", "回答的问题", "主要角色"],
    ["DCP 决策评审", "项目还值得投吗？能发布吗？", "PDT经理+各代表+产线ST（商业视角，全员表决）"],
    ["TR 技术评审", "技术方案和产品质量达标吗？", "研发为主（TR1→TR7）；供应链在硬件节点交交付件"],
    ["MR/SR 市场·服务评审", "上市准备到位了吗？", "市场/服务代表主导发起；MR1/SR1在DCP2-2内"],
]
table(s, 0.55, 3.4, 12.23, rows, [2.4, 4.0, 5.8], size=13, header_size=13, row_h=0.55)
rect(s, 0.55, 5.75, 12.23, 1.25, LIGHT)
text(s, 0.85, 5.87, 11.7, 1.05, [
    ("术语：DCP=决策评审点｜TR=技术评审｜MR=市场评审｜SR=服务评审｜PDT=产品开发团队（重量级团队）｜ST=战略团队", {"size": 12.5, "color": GRAY}),
    ("评审纪律：表决不可缺席（可授权不授责）｜评委会前至少提1个问题｜BG PMO 盘点参会人、晾晒问题、纪要1周内闭环", {"size": 13, "color": DARK}),
])
notes(s, "IPD的全貌一张图：上面是决策线DCP，从产品战略、年度规划，到两个立项决策、项目计划，再到Beta、上市、默认发货——这是商业决策线，做不做、发不发。下面三类评审线：TR技术评审研发为主，从需求到发布；MR市场评审、SR服务评审由市场和服务代表主导发起，注意MR1和SR1在DCP2-2立项阶段内就完成了，DCP4前后是MR3和SR2/SR3。深色的五个节点就是跨体系核心参与点。评审纪律三条：表决不可缺席可授权不授责；会前至少提一个问题——不提问题会在会上被晾晒；BG PMO盘点参会人、纪要一周内闭环。")

# ============ P8 What：重点聚焦什么 ============
s = add_slide()
header(s, "What ｜ 是什么", "07", "近期聚焦：立项决策（DCP2-1 / DCP2-2）")
text(s, 0.85, 1.45, 11.7, 0.8, [
    ("流程不必一次全懂——先把跨体系输入和评审共识跑顺，后续节点随版本推进逐步到位。", {"size": 16.5, "bold": True, "color": DEEP}),
])
rect(s, 0.55, 2.4, 6.0, 3.4, LIGHT); rect(s, 0.55, 2.4, 6.0, 0.09, BLUE)
text(s, 0.85, 2.6, 5.4, 0.5, [("DCP2-1 立项决策①", {"size": 17, "bold": True, "color": DEEP})])
text(s, 0.85, 3.15, 5.4, 2.5, [
    ("· 市场/服务：体系内汇总质量改进问题 → TopN排序", {"size": 13.5}),
    ("· 供应链：ECN/PCN变更类需求输入", {"size": 13.5}),
    ("· PDT经理发起，PDT共同开发、集体决策", {"size": 13.5}),
    ("· 评审定位：产品价值落实的最关键决策点——你的输入直接决定这个版本做什么", {"size": 13.5}),
])
rect(s, 6.8, 2.4, 6.0, 3.4, LIGHT); rect(s, 6.8, 2.4, 6.0, 0.09, BLUE)
text(s, 7.1, 2.6, 5.4, 0.5, [("DCP2-2 立项决策②", {"size": 17, "bold": True, "color": DEEP})])
text(s, 7.1, 3.15, 5.4, 2.5, [
    ("· 需求设计（TR1/TR2）+ MR1 + SR1 + 项目沙盘与计划", {"size": 13.5}),
    ("· 会前1天提交体系级评审意见（硬性要求）", {"size": 13.5}),
    ("· 共识而非简单表决：全票赞同才过，无共识PDT经理终裁", {"size": 13.5}),
    ("· 决策结论公开至产线全团队，会签可回溯", {"size": 13.5}),
])
rect(s, 0.55, 6.05, 12.23, 0.95, RGBColor(0xFF, 0xF3, 0xDC))
text(s, 0.85, 6.17, 11.7, 0.75, [
    ("聚焦逻辑：跨体系断点最先出现在立项期（输入收不上来、评审凑不齐）——先打通 DCP2-1/2-2，IPD 闭环就立住了。", {"size": 14.5, "bold": True, "color": DARK}),
])
notes(s, "大家不用一次把全流程都吃透。近期聚焦两个节点：DCP2-1和DCP2-2，因为跨体系的断点最先出现在立项期——输入收不上来、评审凑不齐人，先打通这两个点，IPD的闭环就立住了。DCP2-1记住三件事：TopN输入、供应链ECN/PCN输入、这是话语权最大的节点。DCP2-2记住三件事：会前1天交体系级评审意见是硬性要求；评审机制是共识而非简单表决；决策结论会签可回溯。DCP4/5/6等版本推进到那个阶段，综合管理部会提前做专项宣贯。持续优化：首轮试运行的问题统一收集，迭代进流程。")

# ============ P9 收尾 ============
s = add_slide()
rect(s, 0, 0, 13.333, 7.5, DEEP)
rect(s, 0, 4.7, 13.333, 0.06, GOLD)
text(s, 1.0, 1.0, 11.3, 0.9, [("宣贯之后，各角色做三件事", {"size": 30, "bold": True, "color": WHITE})])
text(s, 1.0, 2.1, 11.3, 2.4, [
    ("市场/服务/供应链代表：确认产线 PDT 代表任命 → 接收下一个临近节点的评审邀请 → 试运行一轮", {"size": 17, "color": WHITE}),
    ("产研（PDT经理/规划代表）：DCP2-1 立项时主动发出输入邀请（含模板与时点）", {"size": 17, "color": WHITE}),
    ("综合管理部：流程赋能与答疑；收集首轮问题，持续优化流程", {"size": 17, "color": WHITE}),
])
text(s, 1.0, 5.1, 11.3, 2.0, [
    ("IPD：产研已迈出第一步，需要各体系共同参与", {"size": 30, "bold": True, "color": WHITE}),
    ("共同执行 · 持续优化 —— 卖得动、用得好、供得上，才是闭环。", {"size": 19, "color": GOLD}),
])
notes(s, "收尾布置行动项：跨体系三位代表，先确认自己在各产线PDT里的代表任命，然后接收下一个临近节点的评审邀请，试运行一轮——不用等完全准备好，跑一轮就有体感。产研侧，PDT经理在DCP2-1立项时主动发输入邀请，把模板和时点给到位。综合管理部负责赋能答疑，首轮试运行的问题统一收集、迭代优化流程。最后回到开头那句话：IPD由产研侧率先引入，但它的完整形态需要各体系共同参与——产研已迈出第一步，接下来轮到我们坐到同一张桌子上。市场带来客户为什么买单，服务带来怎么让客户用得好，供应链带来怎么造得出来供得上，研发负责做出来。做出来只是成功的一半，卖得动、用得好、供得上才是闭环。谢谢大家。")

out = "/root/.hermes/knowledge/work/IPD/宣贯会材料/IPD流程宣贯会材料.pptx"
prs.save(out)
print("saved:", out, "slides:", len(prs.slides._sldIdLst))
