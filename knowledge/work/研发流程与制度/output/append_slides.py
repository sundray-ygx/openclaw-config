#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""追加剩余幻灯片内容到 gen_ppt.py"""

content = '''
# ═══════════════════════════════════════════════════════════
# 页 24 — 模块4章节封面
# ═══════════════════════════════════════════════════════════
slide = add_slide()
add_section_header(slide, "4", "红线篇", "质量底线与高压线")

# ═══════════════════════════════════════════════════════════
# 页 25 — 研发红黑事件全景图
# ═══════════════════════════════════════════════════════════
slide = add_slide()
add_page_title(slide, "研发红黑事件判断标准 — 全景图")
add_logo(slide)
add_footer(slide)

add_table(slide,
    left=Cm(1), top=Cm(2.2),
    width=Cm(30), height=Cm(10),
    headers=["阶段", "红线事件", "后果"],
    rows=[
        ["需求/预研", "需求首次评级 C", "🔴 黑事件"],
        ["需求/预研", "预研首次评级 C", "🔴 黑事件"],
        ["设计", "首次评级 B+", "🟡 红事件"],
        ["设计", "首次评级 B- 及以下", "🔴 黑事件（绩效不能A）"],
        ["设计", "设计重大遗漏 / checklist > 10个", "🔴 黑事件"],
        ["设计", "未按设计流程执行", "🔴 黑事件"],
        ["编码/自测", "代码审查 B- 及以下", "🔴 黑事件"],
        ["编码/自测", "违反编码 checklist > 10个", "🔴 黑事件"],
        ["编码/自测", "私自联调 / 自测漏测 / BVT漏测", "🔴 黑事件"],
        ["转集成", "两次转集成失败", "🔴 责任人+PM+TL各黑事件"],
    ],
    font_size=11
)

add_textbox(slide, Cm(1), Cm(13), Cm(30), Cm(0.9),
            "红线速查口诀：", font_size=14, bold=True, color=C_TITLE_BLUE)
add_textbox(slide, Cm(1), Cm(14), Cm(30), Cm(1.5),
            "需求预研别糊弄 | 设计评审要走心 | 代码质量要过关 | 自测BVT不能漏 | 转集成别连跪",
            font_size=13, bold=True, color=C_RED)

# ═══════════════════════════════════════════════════════════
# 页 26 — 典型案例
# ═══════════════════════════════════════════════════════════
slide = add_slide()
add_page_title(slide, "⚠️ 典型案例 — 交换机操作事故")
add_logo(slide)
add_footer(slide)

add_textbox(slide, Cm(1), Cm(2.2), Cm(30), Cm(0.9),
            "事件经过", font_size=14, bold=True, color=C_TITLE_BLUE)
steps = [
    "1. 起因：交换机 MLAG 功能出现异常",
    "2. 第一次失误：技服人员未选择逐台重启，而是两台同时重启 → 集团所有业务中断 10 分钟",
    "3. 第二次失误：研发人员在未经客户同意的情况下，私自修改接口属性 → 业务再次中断 1-2 分钟",
    "4. 根本原因：整个过程未按流程执行，未与主管和客户充分确认",
]
add_bullet_list(slide, Cm(1), Cm(3.2), Cm(30), Cm(4.5), steps, font_size=13)

add_textbox(slide, Cm(1), Cm(8.2), Cm(30), Cm(0.9),
            "处罚结果", font_size=14, bold=True, color=C_TITLE_BLUE)
add_table(slide,
    left=Cm(1), top=Cm(9.2),
    width=Cm(20), height=Cm(3),
    headers=["责任方", "处罚"],
    rows=[
        ["研发体系主管", "1000 元"],
        ["技服体系主管", "1000 元"],
        ["直接主管", "500 元"],
    ],
    font_size=13
)

add_textbox(slide, Cm(1), Cm(12.8), Cm(30), Cm(0.9),
            "三条教训", font_size=14, bold=True, color=C_TITLE_BLUE)
add_bullet_list(slide, Cm(1), Cm(13.8), Cm(30), Cm(3),
    items=[
        "1. 不按流程操作 → 小问题变大事故",
        "2. 修改客户设备必须经过确认 — 通知客户→确认方案→获得授权→执行",
        "3. 恢复方案要选影响最小的方式 — 永远问自己：有没有影响更小的方案？",
    ], font_size=13)

add_textbox(slide, Cm(1), Cm(16.8), Cm(30), Cm(1),
            "💡 流程不是在拖你后腿，流程是在救你。停下来确认5分钟，可能避免10分钟的全集团业务中断。",
            font_size=12, color=C_DARK_GRAY)

# ═══════════════════════════════════════════════════════════
# 页 27 — 红线篇总结
# ═══════════════════════════════════════════════════════════
slide = add_slide()
add_page_title(slide, "红线篇总结")
add_logo(slide)
add_footer(slide)

summary_box = slide.shapes.add_shape(1, Cm(1), Cm(2.5), Cm(30), Cm(4))
rgb_fill(summary_box, C_DEEP_BLUE)
summary_box.line.fill.background()
add_textbox(slide, Cm(1.5), Cm(3), Cm(29), Cm(3),
            "流程不是约束，是保护。\\n红线不是吓人，是底线。",
            font_size=24, bold=True, color=C_WHITE, align=PP_ALIGN.CENTER)

add_bullet_list(slide, Cm(1), Cm(7.5), Cm(30), Cm(5),
    items=[
        "1. 每个阶段都有红线 — 红黑事件制度覆盖从需求到发布的全过程",
        "2. 红线触发有后果 — 黑事件影响绩效，严重者直接影响职业发展",
        "3. 流程保护所有人 — 遵守流程不是浪费时间，是规避风险",
    ], font_size=16)

# ═══════════════════════════════════════════════════════════
# 页 28 — 模块5章节封面
# ═══════════════════════════════════════════════════════════
slide = add_slide()
add_section_header(slide, "5", "安全篇", "信息安全制度")

# ═══════════════════════════════════════════════════════════
# 页 29 — 信息安全三要素 & 文件分级
# ═══════════════════════════════════════════════════════════
slide = add_slide()
add_page_title(slide, "信息安全三要素 & 文件分级")
add_logo(slide)
add_footer(slide)

cia_box = slide.shapes.add_shape(1, Cm(1), Cm(2.2), Cm(30), Cm(1.5))
rgb_fill(cia_box, C_LIGHT_BLUE)
cia_box.line.color.rgb = C_ACCENT_BLUE
add_textbox(slide, Cm(1.3), Cm(2.3), Cm(29.5), Cm(1.3),
            "CIA三角：C私密性（不被未授权访问）+ I完整性（不被未授权篡改）+ A可用性（授权用户正常访问）",
            font_size=13, bold=True, color=C_TITLE_BLUE)

add_textbox(slide, Cm(1), Cm(4.2), Cm(30), Cm(0.8),
            "文件分级分类：", font_size=14, bold=True, color=C_TITLE_BLUE)
add_table(slide,
    left=Cm(1), top=Cm(5.2),
    width=Cm(30), height=Cm(5),
    headers=["级别", "名称", "典型内容", "流通范围"],
    rows=[
        ["A级", "🔴 绝密", "核心算法、国密方案、核心代码", "仅部门少数人"],
        ["B级", "🟠 机密", "源代码、设计文档、需求文档", "部门内部"],
        ["C级", "🟡 秘密", "过程文档、测试文档、流程制度", "研发内部"],
        ["D级", "🟢 内部公开", "可对外展示的信息", "公司内部"],
    ],
    font_size=12
)

add_textbox(slide, Cm(1), Cm(10.8), Cm(30), Cm(0.8),
            "违规处罚：", font_size=14, bold=True, color=C_TITLE_BLUE)
add_table(slide,
    left=Cm(1), top=Cm(11.8),
    width=Cm(30), height=Cm(4),
    headers=["违规等级", "泄露内容", "责任人处罚", "主管处罚"],
    rows=[
        ["1级", "🔴 A级（绝密）", "降薪1000元+可能辞退+追究法律责任", "罚款1000元"],
        ["2级", "🟠 B级（机密）", "降薪1000元+可能辞退", "罚款500元"],
        ["3级", "🟡 C级（秘密）", "罚款200元+可能降薪/辞退", "罚款200元"],
        ["4级", "🟢 D级（内部公开）", "罚款50元", "罚款50元"],
    ],
    font_size=11
)

add_textbox(slide, Cm(1), Cm(16.3), Cm(30), Cm(1),
            "💡 互动提问：一份产品需求文档属于什么级别？答案：B级（机密）。主管连带责任——保护好公司信息也是保护你的主管。",
            font_size=11, color=C_DARK_GRAY)

# ═══════════════════════════════════════════════════════════
# 页 30 — 研发数据安全严禁清单
# ═══════════════════════════════════════════════════════════
slide = add_slide()
add_page_title(slide, "研发数据安全严禁清单（8条）")
add_logo(slide)
add_footer(slide)

add_table(slide,
    left=Cm(1), top=Cm(2.2),
    width=Cm(30), height=Cm(11),
    headers=["#", "严禁事项", "说明"],
    rows=[
        ["①", "绝密/机密数据未加密传送", "内网传输也要加密，U盘拷贝必须加密"],
        ["②", "内部数据外发至公网及外部人员", "QQ/微信/网盘/邮箱/论坛，统统不行"],
        ["③", "私自用个人U盘拷贝内部数据", "只能用公司配发的加密U盘"],
        ["④", "对内部涉密数据拍照", "屏幕拍照=泄露，无例外"],
        ["⑤", "使用个人邮箱办公或备份数据", "工作内容只在公司邮箱/系统"],
        ["⑥", "自带电脑接入公司网络", "公司网络只接公司设备"],
        ["⑦", "设计文档/代码保存到私人设备", "个人电脑、手机、Pad都不行"],
        ["⑧", "绝密机密数据从内网转移至上网VDI", "内网VDI和上网VDI之间有隔离"],
    ],
    font_size=12
)

add_textbox(slide, Cm(1), Cm(14), Cm(30), Cm(1.2),
            "记忆口诀：加密传、不外发、禁私盘、不拍照、不私邮、禁私网、不私存、不跨界",
            font_size=14, bold=True, color=C_TITLE_BLUE)

# ═══════════════════════════════════════════════════════════
# 页 31 — 课程总结
# ═══════════════════════════════════════════════════════════
slide = add_slide()
add_page_title(slide, "课程总结 — 五句话带走")
add_logo(slide)
add_footer(slide)

add_table(slide,
    left=Cm(1), top=Cm(2.2),
    width=Cm(30), height=Cm(8),
    headers=["#", "模块", "核心Takeaway"],
    rows=[
        ["①", "认知篇", "信锐做软硬件一体产品，需要IPD体系保障交付质量"],
        ["②", "全貌篇", "DCP+TR+MR+SR四条线，你在PDT团队中有明确位置"],
        ["③", "执行篇", "需求→设计→编码→测试→发布，每步都有标准和红线"],
        ["④", "红线篇", "质量是生命线，红黑事件是底线，流程是保护不是约束"],
        ["⑤", "安全篇", "信息分级、严禁清单、违规必罚，安全意识要成日常习惯"],
    ],
    font_size=13
)

final_box = slide.shapes.add_shape(1, Cm(1), Cm(11.5), Cm(30), Cm(2.5))
rgb_fill(final_box, C_DEEP_BLUE)
final_box.line.fill.background()
add_textbox(slide, Cm(1.5), Cm(11.7), Cm(29), Cm(2.1),
            "做正确的事，按流程做事，守住质量底线，保护信息安全。",
            font_size=20, bold=True, color=C_WHITE, align=PP_ALIGN.CENTER)

add_textbox(slide, Cm(1), Cm(14.5), Cm(30), Cm(2.5),
            "培训完成确认：\\n✅ 完成课程学习    ✅ 通过安全考试    ✅ 签署信息安全承诺书",
            font_size=14, color=C_TITLE_BLUE)

add_textbox(slide, Cm(1), Cm(16.5), Cm(30), Cm(1),
            "💡 欢迎加入信锐研发团队！记住今天讲的内容，在今后的工作中逐步消化。有问题随时找TL或项目经理。",
            font_size=12, color=C_DARK_GRAY)

# ═══════════════════════════════════════════════════════════
# 保存
# ═══════════════════════════════════════════════════════════
prs.save(OUT_PATH)
print(f"PPT已生成：{OUT_PATH}")
print(f"   共 {len(prs.slides)} 张幻灯片")
'''

with open("D:/code/test/training/output/gen_ppt.py", "a", encoding="utf-8") as f:
    f.write(content)

print("Done appending")
