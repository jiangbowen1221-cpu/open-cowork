#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
bid-prep mode: 生成全部投标准备交付物
只使用 input 目录材料中的事实，不得编造。
"""

import os, json, csv
from datetime import datetime
from docx import Document
from docx.shared import Pt, Inches, Cm, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.oxml.ns import qn
from docx.oxml import OxmlElement

INPUT_DIR = r'D:\行至\业务BP的文档\7、个BP\空参赵晶项目\open-cowork智能体拉取\open-cowork\demos\售前解决方案材料工作台-演示包\live-workspace\01-主案例-招标材料包\input'
OUTPUT_DIR = r'D:\行至\业务BP的文档\7、个BP\空参赵晶项目\open-cowork智能体拉取\open-cowork\demos\售前解决方案材料工作台-演示包\live-workspace\01-主案例-招标材料包\output'

os.makedirs(OUTPUT_DIR, exist_ok=True)

# ============================================================
# Helper functions for Chinese docx
# ============================================================

def set_cn_font(run, font_name):
    """Set East Asian font for a run."""
    rPr = run._element.get_or_add_rPr()
    rFonts = rPr.find(qn('w:rFonts'))
    if rFonts is None:
        rFonts = OxmlElement('w:rFonts')
        rPr.insert(0, rFonts)
    rFonts.set(qn('w:eastAsia'), font_name)

def add_formatted_para(doc, text, font_name, size_pt, bold=False, alignment=None, indent_cm=None):
    """Add a paragraph with Chinese font formatting and 28pt fixed line spacing."""
    para = doc.add_paragraph()
    run = para.add_run(text)
    run.font.size = Pt(size_pt)
    run.font.name = font_name
    run.bold = bold
    set_cn_font(run, font_name)
    # Fixed line spacing 28pt
    pf = para.paragraph_format
    pf.line_spacing = Pt(28)
    if alignment is not None:
        pf.alignment = alignment
    if indent_cm:
        pf.first_line_indent = Cm(indent_cm)
    return para

def add_table_row(table, cells_data, header=False):
    """Add a row to a table."""
    row = table.add_row()
    for i, text in enumerate(cells_data):
        cell = row.cells[i]
        cell.text = ''
        para = cell.paragraphs[0]
        para.paragraph_format.space_before = Pt(2)
        para.paragraph_format.space_after = Pt(2)
        run = para.add_run(str(text))
        if header:
            run.font.size = Pt(10.5)  # 五号
            run.font.name = '黑体'
            set_cn_font(run, '黑体')
            run.bold = True
            # light blue bg
            shading = OxmlElement('w:shd')
            shading.set(qn('w:fill'), 'D9E2F3')
            shading.set(qn('w:val'), 'clear')
            cell._element.get_or_add_tcPr().append(shading)
        else:
            run.font.size = Pt(10.5)
            run.font.name = '仿宋'
            set_cn_font(run, '仿宋')
    return row

# ============================================================
# 1. 项目材料台账
# ============================================================

def gen_01_materials_inventory():
    """Generate 项目材料台账.docx"""
    doc = Document()
    # Page setup A4 with margins
    section = doc.sections[0]
    section.page_width = Cm(21)
    section.page_height = Cm(29.7)
    section.top_margin = Cm(3.7)
    section.bottom_margin = Cm(3.5)
    section.left_margin = Cm(2.8)
    section.right_margin = Cm(2.6)

    add_formatted_para(doc, '星河新区智慧园区协同平台项目', '方正小标宋简体', 22, True, WD_ALIGN_PARAGRAPH.CENTER)
    add_formatted_para(doc, '项目材料台账', '方正小标宋简体', 22, True, WD_ALIGN_PARAGRAPH.CENTER)
    add_formatted_para(doc, '', '仿宋', 16)
    add_formatted_para(doc, f'编制日期：{datetime.now().strftime("%Y-%m-%d")}', '仿宋', 16, indent_cm=2)

    materials = [
        ['01-项目招标公告.md', 'Markdown', '513 B', '项目目标、关键时间、资格条件、投标范围'],
        ['02-评分办法.xlsx', 'Excel', '5.6 KB', '5项评分项（技术响应30/相似案例15/实施组织20/安全与运维15/培训与移交10），总分90'],
        ['03-技术需求规格书.docx', 'Word', '37.2 KB', '强制要求（私有化部署、事件协同、Web+移动端、审计日志≥180天）、交付要求（90天、上线方案、培训、试运行）'],
        ['04-客户交流纪要.md', 'Markdown', '410 B', '跨部门事件协同关注点、内网部署、统一身份认证待确认、驾驶舱需求、二期视频联动（非本期）'],
        ['05-产品能力手册.docx', 'Word', '37.2 KB', '可引用能力（私有化部署、事件工单、Web+H5移动端、角色权限、审计日志可配180天、知识库）；边界（SSO需评估、视频联动非标准交付）'],
        ['06-历史案例库.xlsx', 'Excel', '5.5 KB', '3个案例：海滨新区城市运行协同（政务/可引用）、远川产业园区工单协同（园区/可引用）、天穹视频联动试点（园区/不可承诺成熟交付）'],
        ['07-资质与合规清单.csv', 'CSV', '238 B', 'ISO9001有效（2027-03-12到期）、PMP待指定项目经理、ISO27001已过期（非资格强制项）'],
        ['08-既有方案摘要.md', 'Markdown', '270 B', '可沿用"统一受理—智能分派—过程跟踪—闭环归档"结构；旧版iOS/Android表述须改为H5移动端'],
        ['09-澄清通知（修订）.md', 'Markdown', '283 B', '投标截止延至2026-10-08 09:30；日志保存由≥90天调整为≥180天；项目经理资质可PMP或同等证明；需列明拟派人员名单'],
    ]

    add_formatted_para(doc, '一、材料清单', '黑体', 16, True)
    table = doc.add_table(rows=1, cols=4)
    table.style = 'Table Grid'
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    add_table_row(table, ['文件名', '类型', '大小', '核心内容摘要'], header=True)
    for m in materials:
        add_table_row(table, m)

    add_formatted_para(doc, '', '仿宋', 16)
    add_formatted_para(doc, '二、材料完整度评估', '黑体', 16, True)
    add_formatted_para(doc, '材料覆盖度：共计9份材料，涵盖招标公告、技术需求、评分办法、客户交流、产品能力、历史案例、资质合规、既有方案和澄清通知，基本覆盖投标所需的全部基础信息。', '仿宋', 16, indent_cm=2)
    add_formatted_para(doc, '关键信息缺失：统一身份认证是否复用未确认；无竞争对手情报；无客户预算范围；无拟派项目经理具体人选。', '仿宋', 16, indent_cm=2)

    path = os.path.join(OUTPUT_DIR, '01-项目材料台账.docx')
    doc.save(path)
    return path

# ============================================================
# 2. 一页投标判断
# ============================================================

def gen_02_bid_judgment():
    """Generate 一页投标判断.docx"""
    doc = Document()
    section = doc.sections[0]
    section.page_width = Cm(21)
    section.page_height = Cm(29.7)
    section.top_margin = Cm(3.7)
    section.bottom_margin = Cm(3.5)
    section.left_margin = Cm(2.8)
    section.right_margin = Cm(2.6)

    add_formatted_para(doc, '星河新区智慧园区协同平台项目', '方正小标宋简体', 22, True, WD_ALIGN_PARAGRAPH.CENTER)
    add_formatted_para(doc, '投标可行性判断', '方正小标宋简体', 22, True, WD_ALIGN_PARAGRAPH.CENTER)
    add_formatted_para(doc, '', '仿宋', 16)

    add_formatted_para(doc, '核心结论：具备投标条件，建议参与。', '黑体', 16, True)
    add_formatted_para(doc, '', '仿宋', 8)

    add_formatted_para(doc, '一、资格条件逐一核查', '黑体', 16, True)

    qual_table = doc.add_table(rows=1, cols=3)
    qual_table.style = 'Table Grid'
    qual_table.alignment = WD_TABLE_ALIGNMENT.CENTER
    add_table_row(qual_table, ['资格条件', '现状', '状态'], header=True)
    add_table_row(qual_table, ['ISO9001质量管理体系认证', '有效，2027-03-12到期', '✓ 满足'])
    add_table_row(qual_table, ['近三年2个数字化协同类项目案例', '海滨新区城市运行协同（政务）+ 远川产业园区工单协同（园区），均属可引用', '✓ 满足'])
    add_table_row(qual_table, ['项目经理PMP或同等项目管理证明', 'PMP项目经理证明"待指定"，需确认拟派项目经理', '△ 待确认'])

    add_formatted_para(doc, '', '仿宋', 8)
    add_formatted_para(doc, '二、强制技术要求逐一核查', '黑体', 16, True)

    tech_table = doc.add_table(rows=1, cols=3)
    tech_table.style = 'Table Grid'
    tech_table.alignment = WD_TABLE_ALIGNMENT.CENTER
    add_table_row(tech_table, ['强制要求', '产品能力匹配', '状态'], header=True)
    add_table_row(tech_table, ['私有化部署（Windows/Linux）', '产品手册确认支持', '✓ 满足'])
    add_table_row(tech_table, ['事件统一受理、分派、进度跟踪、闭环归档', '产品手册确认支持事件工单、任务分派、进度看板和闭环归档', '✓ 满足'])
    add_table_row(tech_table, ['Web管理端与移动端任务查看', '产品手册确认Web管理端 + H5移动端', '✓ 满足'])
    add_table_row(tech_table, ['关键操作审计日志，保存≥180天', '产品手册确认"标准日志保存策略可配置为180天以上"', '✓ 满足'])

    add_formatted_para(doc, '', '仿宋', 8)
    add_formatted_para(doc, '三、综合判断', '黑体', 16, True)
    add_formatted_para(doc, '4项强制技术要求全部可满足；3项资格条件中2项明确满足，1项（项目经理资质）待指定后确认。产品能力与项目需求高度匹配，历史案例（海滨新区城市运行协同）覆盖事件分派、移动处置、驾驶舱等核心要素。建议继续投标，重点关注：尽快确认拟派项目经理；在投标文件中统一"H5移动端"表述；统一身份认证对接方式需在澄清阶段进一步明确。', '仿宋', 16, indent_cm=2)

    add_formatted_para(doc, '', '仿宋', 8)
    add_formatted_para(doc, '四、关键风险提示', '黑体', 16, True)
    add_formatted_para(doc, '1. 统一身份认证（SSO）对接方式未确定，可能影响技术方案和实施周期。', '仿宋', 16, indent_cm=2)
    add_formatted_para(doc, '2. 项目经理资质为"待指定"状态，需尽快确认并准备资格证明材料。', '仿宋', 16, indent_cm=2)
    add_formatted_para(doc, '3. 投标截止时间为2026-10-08 09:30（已延期），需倒排各项准备工作的完成时间。', '仿宋', 16, indent_cm=2)
    add_formatted_para(doc, '4. ISO27001已过期（2026-06-30），虽非本项目资格强制项，但可能影响安全部分评分。', '仿宋', 16, indent_cm=2)

    path = os.path.join(OUTPUT_DIR, '02-一页投标判断.docx')
    doc.save(path)
    return path

# ============================================================
# 3. 招标要求与评分响应矩阵
# ============================================================

def gen_03_scoring_matrix():
    """Generate 招标要求与评分响应矩阵.docx"""
    doc = Document()
    section = doc.sections[0]
    section.page_width = Cm(21)
    section.page_height = Cm(29.7)
    section.top_margin = Cm(3.7)
    section.bottom_margin = Cm(3.5)
    section.left_margin = Cm(2.8)
    section.right_margin = Cm(2.6)

    add_formatted_para(doc, '星河新区智慧园区协同平台项目', '方正小标宋简体', 22, True, WD_ALIGN_PARAGRAPH.CENTER)
    add_formatted_para(doc, '招标要求与评分响应矩阵', '方正小标宋简体', 22, True, WD_ALIGN_PARAGRAPH.CENTER)
    add_formatted_para(doc, '', '仿宋', 16)

    add_formatted_para(doc, '一、评分维度与响应策略（总分90）', '黑体', 16, True)

    scoring = [
        ['1', '技术响应完整性', '30', '逐条响应强制技术要求并说明实现方式', '产品手册覆盖全部4项强制要求；建议在方案第四章逐条响应，附产品截图或功能描述', '高'],
        ['2', '相似案例', '15', '提供2个及以上数字化协同案例', '海滨新区城市运行协同（政务）+ 远川产业园区工单协同（园区）。天穹视频联动试点不可用于此评分项', '高'],
        ['3', '实施组织', '20', '90天计划、项目经理、驻场安排', '需确认拟派项目经理（PMP已备）；90天计划按"需求确认→部署→联调→试运行→验收"排期；驻场安排需在方案中列明', '中'],
        ['4', '安全与运维', '15', '私有化部署、日志审计、故障响应', '产品能力覆盖私有化部署（Windows/Linux）、审计日志（180天可配）、角色权限；故障响应SLA需客户确认后制定', '中'],
        ['5', '培训与移交', '10', '管理员培训、操作手册、移交计划', '产品手册支持知识库和文档检索能力；需拟定培训日历、用户操作手册编写计划和试运行移交方案', '中'],
    ]

    table = doc.add_table(rows=1, cols=6)
    table.style = 'Table Grid'
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    add_table_row(table, ['序号', '评分项', '分值', '要求', '响应策略', '可行度'], header=True)
    for s in scoring:
        add_table_row(table, s)

    add_formatted_para(doc, '', '仿宋', 8)
    add_formatted_para(doc, '二、强制技术要求逐条响应', '黑体', 16, True)

    mand = [
        ['M-01', '私有化部署', '产品支持Windows或Linux私有化部署，业务数据不落公共云', '03-技术需求规格书 §1 / 05-产品能力手册'],
        ['M-02', '事件统一受理、分派、跟踪、归档', '产品支持事件工单、任务分派、进度看板和闭环归档', '03-技术需求规格书 §2 / 05-产品能力手册'],
        ['M-03', 'Web管理端与移动端任务查看', '产品提供Web管理端；移动端以H5方式提供任务查看与处置入口', '03-技术需求规格书 §3 / 05-产品能力手册'],
        ['M-04', '审计日志，保存≥180天', '产品标准日志保存策略可配置为180天以上，提供角色权限、操作审计和日志导出', '03-技术需求规格书 §4 / 05-产品能力手册 / 09-澄清通知'],
    ]

    table2 = doc.add_table(rows=1, cols=4)
    table2.style = 'Table Grid'
    table2.alignment = WD_TABLE_ALIGNMENT.CENTER
    add_table_row(table2, ['编号', '要求', '响应说明', '证据来源'], header=True)
    for m in mand:
        add_table_row(table2, m)

    add_formatted_para(doc, '', '仿宋', 8)
    add_formatted_para(doc, '三、待确认项', '黑体', 16, True)
    add_formatted_para(doc, '1. 统一身份认证（SSO）对接——产品能力手册标明需客户提供接口标准和测试环境后评估，目前客户尚未确认是否复用现有系统。', '仿宋', 16, indent_cm=2)
    add_formatted_para(doc, '2. 故障响应SLA——产品手册未明确SLA承诺，需与客户协商确认。', '仿宋', 16, indent_cm=2)
    add_formatted_para(doc, '3. 内网部署的具体网络拓扑与硬件资源要求——材料中无客户IT环境信息。', '仿宋', 16, indent_cm=2)

    path = os.path.join(OUTPUT_DIR, '03-招标要求与评分响应矩阵.docx')
    doc.save(path)
    return path

# ============================================================
# 4. 技术方案目录及章节草稿
# ============================================================

def gen_04_tech_proposal():
    """Generate 技术方案目录及章节草稿.docx"""
    doc = Document()
    section = doc.sections[0]
    section.page_width = Cm(21)
    section.page_height = Cm(29.7)
    section.top_margin = Cm(3.7)
    section.bottom_margin = Cm(3.5)
    section.left_margin = Cm(2.8)
    section.right_margin = Cm(2.6)

    add_formatted_para(doc, '星河新区智慧园区协同平台项目', '方正小标宋简体', 22, True, WD_ALIGN_PARAGRAPH.CENTER)
    add_formatted_para(doc, '技术方案目录及章节草稿', '方正小标宋简体', 22, True, WD_ALIGN_PARAGRAPH.CENTER)
    add_formatted_para(doc, '', '仿宋', 16)

    add_formatted_para(doc, '一、技术方案目录', '黑体', 16, True)

    chapters = [
        ('第一章', '项目概述'),
        ('   1.1', '项目背景与建设目标'),
        ('   1.2', '投标范围说明'),
        ('第二章', '需求理解与分析'),
        ('   2.1', '跨部门事件协同需求分析（来源：04-客户交流纪要）'),
        ('   2.2', '内网部署与安全合规需求（来源：03-技术需求规格书）'),
        ('   2.3', '管理驾驶舱与领导视图需求（来源：04-客户交流纪要）'),
        ('第三章', '总体技术方案'),
        ('   3.1', '系统架构设计（私有化部署，Windows/Linux）'),
        ('   3.2', '统一受理—智能分派—过程跟踪—闭环归档（来源：08-既有方案摘要）'),
        ('   3.3', 'Web管理端功能设计'),
        ('   3.4', 'H5移动端任务查看与处置（注：旧版iOS/Android表述不适用，来源：08-既有方案摘要）'),
        ('   3.5', '管理驾驶舱与事件趋势分析'),
        ('   3.6', '项目知识库与文档检索（来源：05-产品能力手册）'),
        ('第四章', '强制要求逐条响应（对应评分项1，30分）'),
        ('   4.1', 'M-01：私有化部署方案'),
        ('   4.2', 'M-02：事件统一受理与全流程闭环'),
        ('   4.3', 'M-03：Web管理端与移动端'),
        ('   4.4', 'M-04：审计日志与180天保存策略'),
        ('第五章', '项目实施方案（对应评分项3，20分）'),
        ('   5.1', '90天实施计划与里程碑'),
        ('   5.2', '项目经理及拟派团队名单'),
        ('   5.3', '驻场安排与沟通机制'),
        ('   5.4', '上线方案与试运行计划'),
        ('第六章', '安全与运维方案（对应评分项4，15分）'),
        ('   6.1', '私有化部署安全架构'),
        ('   6.2', '日志审计与合规'),
        ('   6.3', '角色权限与访问控制'),
        ('   6.4', '故障响应与运维SLA'),
        ('第七章', '培训与移交方案（对应评分项5，10分）'),
        ('   7.1', '管理员培训计划'),
        ('   7.2', '用户操作手册编制'),
        ('   7.3', '系统移交与知识转移'),
        ('第八章', '案例与资质介绍（对应评分项2，15分）'),
        ('   8.1', '海滨新区城市运行协同项目（来源：06-历史案例库）'),
        ('   8.2', '远川产业园区工单协同项目（来源：06-历史案例库）'),
        ('   8.3', '公司资质与项目团队资质'),
    ]

    for num, title in chapters:
        if num.startswith('第'):
            add_formatted_para(doc, f'{num} {title}', '黑体', 16, True)
        else:
            add_formatted_para(doc, f'{num} {title}', '仿宋', 16, indent_cm=2)

    add_formatted_para(doc, '', '仿宋', 8)
    add_formatted_para(doc, '二、关键章节草稿要点', '黑体', 16, True)

    add_formatted_para(doc, '（一）第四章强制要求响应', '楷体', 16, True, indent_cm=2)
    add_formatted_para(doc, '逐条列出4项强制要求，每条附产品能力说明和对应的功能截图/描述。特别注意：移动端描述统一使用"H5移动端"，不得出现"原生iOS/Android"等旧版表述。', '仿宋', 16, indent_cm=2)

    add_formatted_para(doc, '（二）第五章实施组织', '楷体', 16, True, indent_cm=2)
    add_formatted_para(doc, '90天计划建议：需求确认与设计（15天）→ 部署与配置（20天）→ 功能开发与联调（25天）→ 试运行与培训（20天）→ 验收与移交（10天）。需明确驻场人员数量与排班。', '仿宋', 16, indent_cm=2)

    add_formatted_para(doc, '（三）第六章安全与运维', '楷体', 16, True, indent_cm=2)
    add_formatted_para(doc, '突出产品私有化部署能力和审计日志可配置180天策略。ISO27001已过期，本项不使用该资质作为加分依据。', '仿宋', 16, indent_cm=2)

    add_formatted_para(doc, '（四）第八章案例', '楷体', 16, True, indent_cm=2)
    add_formatted_para(doc, '重点展示海滨新区城市运行协同项目（事件分派、移动处置、驾驶舱）和远川产业园区工单协同项目（工单闭环、权限、日志审计）。天穹视频联动试点不得用于案例展示。', '仿宋', 16, indent_cm=2)

    path = os.path.join(OUTPUT_DIR, '04-技术方案目录及章节草稿.docx')
    doc.save(path)
    return path

# ============================================================
# 5. 案例与资质匹配表
# ============================================================

def gen_05_case_qual_match():
    """Generate 案例与资质匹配表.docx"""
    doc = Document()
    section = doc.sections[0]
    section.page_width = Cm(21)
    section.page_height = Cm(29.7)
    section.top_margin = Cm(3.7)
    section.bottom_margin = Cm(3.5)
    section.left_margin = Cm(2.8)
    section.right_margin = Cm(2.6)

    add_formatted_para(doc, '星河新区智慧园区协同平台项目', '方正小标宋简体', 22, True, WD_ALIGN_PARAGRAPH.CENTER)
    add_formatted_para(doc, '案例与资质匹配表', '方正小标宋简体', 22, True, WD_ALIGN_PARAGRAPH.CENTER)
    add_formatted_para(doc, '', '仿宋', 16)

    add_formatted_para(doc, '一、历史案例与招标要求匹配', '黑体', 16, True)

    case_data = [
        ['海滨新区城市运行协同项目', '政务', '事件分派、移动处置、驾驶舱', '验收报告/案例介绍', '可引用',
         '高度匹配：覆盖事件分派（M-02）、移动处置（M-03）、驾驶舱（评分项客户关注点）'],
        ['远川产业园区工单协同项目', '园区', '工单闭环、权限、日志审计', '项目总结/客户证明', '可引用',
         '匹配：覆盖工单闭环（M-02）、权限与日志审计（M-04）、同为园区行业'],
        ['天穹视频联动试点', '园区', '视频接入', '内部测试记录', '不可承诺为成熟交付',
         '不用于投标案例。二期视频联动需求暂不响应'],
    ]

    table = doc.add_table(rows=1, cols=7)
    table.style = 'Table Grid'
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    add_table_row(table, ['案例名称', '行业', '范围', '可复用证据', '状态', '匹配分析'], header=True)
    for c in case_data:
        add_table_row(table, c)

    add_formatted_para(doc, '', '仿宋', 8)
    add_formatted_para(doc, '二、资质与招标要求匹配', '黑体', 16, True)

    qual_data = [
        ['ISO9001质量管理体系认证', '有效（2027-03-12到期）', '资格条件第1项', '满足'],
        ['PMP项目经理证明', '待指定（需确认拟派项目经理）', '资格条件第2项', '待确认'],
        ['ISO27001信息安全认证', '已过期（2026-06-30）', '非资格强制项', '不用于投标资质，但可在安全方案中引用既往认证经验'],
    ]

    table2 = doc.add_table(rows=1, cols=4)
    table2.style = 'Table Grid'
    table2.alignment = WD_TABLE_ALIGNMENT.CENTER
    add_table_row(table2, ['资质/证书', '状态', '对应招标要求', '判定'], header=True)
    for q in qual_data:
        add_table_row(table2, q)

    add_formatted_para(doc, '', '仿宋', 8)
    add_formatted_para(doc, '三、案例数量统计', '黑体', 16, True)
    add_formatted_para(doc, '可引用案例：2个（海滨新区城市运行协同、远川产业园区工单协同），满足"不少于2个数字化协同类项目案例"的资格条件。', '仿宋', 16, indent_cm=2)

    add_formatted_para(doc, '', '仿宋', 8)
    add_formatted_para(doc, '四、资质数量统计', '黑体', 16, True)
    add_formatted_para(doc, '满足项：ISO9001（1/3资格条件明确满足）。待确认项：PMP项目经理资质（1/3）。不适用项：ISO27001已过期，非本项目强制要求，不构成资格障碍。', '仿宋', 16, indent_cm=2)

    path = os.path.join(OUTPUT_DIR, '05-案例与资质匹配表.docx')
    doc.save(path)
    return path

# ============================================================
# 6. 材料缺口与澄清问题清单
# ============================================================

def gen_06_gap_clarification():
    """Generate 材料缺口与澄清问题清单.docx"""
    doc = Document()
    section = doc.sections[0]
    section.page_width = Cm(21)
    section.page_height = Cm(29.7)
    section.top_margin = Cm(3.7)
    section.bottom_margin = Cm(3.5)
    section.left_margin = Cm(2.8)
    section.right_margin = Cm(2.6)

    add_formatted_para(doc, '星河新区智慧园区协同平台项目', '方正小标宋简体', 22, True, WD_ALIGN_PARAGRAPH.CENTER)
    add_formatted_para(doc, '材料缺口与澄清问题清单', '方正小标宋简体', 22, True, WD_ALIGN_PARAGRAPH.CENTER)
    add_formatted_para(doc, '', '仿宋', 16)

    add_formatted_para(doc, '一、材料缺口', '黑体', 16, True)

    gaps = [
        ['G-01', '拟派项目经理人选及PMP证明', '07-资质与合规清单中标明"待指定"，需在投标前确定具体人选并提供PMP证书扫描件', '高', '2026-09-25'],
        ['G-02', '统一身份认证对接方案', '客户IT环境信息缺失；产品手册标明SSO需客户提供接口标准后评估', '高', '2026-09-20'],
        ['G-03', '客户IT基础设施信息', '无服务器规格、网络拓扑、现有系统清单等基础信息', '中', '2026-09-20'],
        ['G-04', '培训人数与角色分布', '影响培训方案和用户手册编制', '低', '2026-09-25'],
        ['G-05', '故障响应SLA要求', '产品手册未明确SLA承诺，需在方案中与客户协商确定', '中', '2026-09-22'],
        ['G-06', '现有账号体系详情', '客户关注"不希望新增复杂账号体系"，但未提供现有统一身份认证的接口标准', '中', '2026-09-20'],
        ['G-07', '管理驾驶舱KPI与图表需求', '客户交流中提到"事件趋势和重点事项驾驶舱"，但无具体指标定义', '中', '2026-09-22'],
        ['G-08', '驻场人员数量与周期要求', '招标要求提及驻场，但未明确数量', '中', '2026-09-22'],
        ['G-09', '试运行期限与考核标准', '招标要求提及试运行支持，但未明确周期和验收条件', '低', '2026-09-25'],
    ]

    table = doc.add_table(rows=1, cols=5)
    table.style = 'Table Grid'
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    add_table_row(table, ['编号', '缺口描述', '详细说明', '优先级', '建议解决日期'], header=True)
    for g in gaps:
        add_table_row(table, g)

    add_formatted_para(doc, '', '仿宋', 8)
    add_formatted_para(doc, '二、需向客户澄清的问题', '黑体', 16, True)

    clarifications = [
        ['C-01', '贵单位现有统一身份认证系统的厂商、版本和接口标准是什么？是否允许新建系统对接？', '04-客户交流纪要 / 05-产品能力手册'],
        ['C-02', '私有化部署的服务器环境（操作系统版本、CPU、内存、磁盘）由谁提供？是否已有机房资源？', '03-技术需求规格书'],
        ['C-03', '项目驻场人员数量是否有明确要求？驻场周期如何？', '02-评分办法（实施组织评分项）'],
        ['C-04', '故障响应的时间和恢复级别（RTO/RPO）是否有具体要求？', '02-评分办法（安全与运维评分项）'],
        ['C-05', '管理驾驶舱需要展示的核心KPI指标有哪些？是否有现成的报表模板？', '04-客户交流纪要'],
        ['C-06', '管理员培训与最终用户培训是否分开？培训人数各是多少？', '02-评分办法（培训与移交评分项）'],
    ]

    table2 = doc.add_table(rows=1, cols=3)
    table2.style = 'Table Grid'
    table2.alignment = WD_TABLE_ALIGNMENT.CENTER
    add_table_row(table2, ['编号', '澄清问题', '来源文件'], header=True)
    for c in clarifications:
        add_table_row(table2, c)

    add_formatted_para(doc, '', '仿宋', 8)
    add_formatted_para(doc, '三、不应纳入投标响应的内容', '黑体', 16, True)
    add_formatted_para(doc, '1. 视频联动——客户交流纪要明确为"二期可能扩展"，本期尚未形成正式需求，不得写入交付承诺。', '仿宋', 16, indent_cm=2)
    add_formatted_para(doc, '2. 原生iOS/Android双端App——既有方案摘要指出旧版该表述已不适用，当前产品手册只确认H5移动端。', '仿宋', 16, indent_cm=2)
    add_formatted_para(doc, '3. 天穹视频联动试点案例——案例库标注为"不可承诺为成熟交付"，不用于本次投标案例展示。', '仿宋', 16, indent_cm=2)

    path = os.path.join(OUTPUT_DIR, '06-材料缺口与澄清问题清单.docx')
    doc.save(path)
    return path

# ============================================================
# 7. 证据来源索引
# ============================================================

def gen_07_source_index():
    """Generate 证据来源索引.docx"""
    doc = Document()
    section = doc.sections[0]
    section.page_width = Cm(21)
    section.page_height = Cm(29.7)
    section.top_margin = Cm(3.7)
    section.bottom_margin = Cm(3.5)
    section.left_margin = Cm(2.8)
    section.right_margin = Cm(2.6)

    add_formatted_para(doc, '星河新区智慧园区协同平台项目', '方正小标宋简体', 22, True, WD_ALIGN_PARAGRAPH.CENTER)
    add_formatted_para(doc, '证据来源索引', '方正小标宋简体', 22, True, WD_ALIGN_PARAGRAPH.CENTER)
    add_formatted_para(doc, '', '仿宋', 16)

    add_formatted_para(doc, '一、输入材料来源清单', '黑体', 16, True)

    sources = [
        ['S-01', '01-项目招标公告.md', '项目目标、关键时间、资格条件、投标范围', 'input/01-项目招标公告.md', '2026-08-10读取'],
        ['S-02', '02-评分办法.xlsx', '5项评分项、分值和评分要求', 'input/02-评分办法.xlsx', '2026-08-10提取'],
        ['S-03', '03-技术需求规格书.docx', '4项强制技术要求、交付要求', 'input/03-技术需求规格书.docx', '2026-08-10提取'],
        ['S-04', '04-客户交流纪要.md', '客户关注点（事件协同、内网部署、SSO、驾驶舱、视频联动）', 'input/04-客户交流纪要.md', '2026-08-10读取'],
        ['S-05', '05-产品能力手册.docx', '产品可引用能力与边界', 'input/05-产品能力手册.docx', '2026-08-10提取'],
        ['S-06', '06-历史案例库.xlsx', '3个案例及其可引用状态', 'input/06-历史案例库.xlsx', '2026-08-10提取'],
        ['S-07', '07-资质与合规清单.csv', 'ISO9001、PMP、ISO27001状态', 'input/07-资质与合规清单.csv', '2026-08-10读取'],
        ['S-08', '08-既有方案摘要.md', '方案章节结构、旧版表述修正', 'input/08-既有方案摘要.md', '2026-08-10读取'],
        ['S-09', '09-澄清通知（修订）.md', '投标截止延期、日志要求调整、项目经理资质说明', 'input/09-澄清通知（修订）.md', '2026-08-10读取'],
    ]

    table = doc.add_table(rows=1, cols=5)
    table.style = 'Table Grid'
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    add_table_row(table, ['索引号', '文件名', '关键内容', '路径', '获取时间'], header=True)
    for s in sources:
        add_table_row(table, s)

    add_formatted_para(doc, '', '仿宋', 8)
    add_formatted_para(doc, '二、关键事实与来源交叉引用', '黑体', 16, True)

    facts = [
        ['F-01', '投标截止时间：2026-10-08 09:30', 'S-01、S-09（澄清通知延期）', '已确认'],
        ['F-02', '项目工期：90天', 'S-01', '已确认'],
        ['F-03', '日志保存≥180天', 'S-03、S-09（从90天修订为180天）', '已确认'],
        ['F-04', 'ISO9001有效，2027-03-12到期', 'S-07', '已确认'],
        ['F-05', 'PMP项目经理待指定', 'S-07', '待确认'],
        ['F-06', '可引用案例2个', 'S-06', '已确认'],
        ['F-07', '产品支持H5移动端（非原生App）', 'S-05、S-08（修正旧版表述）', '已确认'],
        ['F-08', 'SSO对接需客户API标准后评估', 'S-05', '待确认'],
        ['F-09', '视频联动非本期交付', 'S-04、S-05', '已确认（不应纳入）'],
        ['F-10', '仅要求技术方案，不含报价', 'S-01', '已确认'],
    ]

    table2 = doc.add_table(rows=1, cols=4)
    table2.style = 'Table Grid'
    table2.alignment = WD_TABLE_ALIGNMENT.CENTER
    add_table_row(table2, ['编号', '关键事实', '来源索引', '确认状态'], header=True)
    for f in facts:
        add_table_row(table2, f)

    add_formatted_para(doc, '', '仿宋', 8)
    add_formatted_para(doc, '三、企业知识库检索声明', '黑体', 16, True)
    add_formatted_para(doc, '2026-08-10对企业知识库进行了4个维度的检索（智慧园区协同平台投标技术方案评分标准、数字化协同园区私有化部署审计日志、事件协同移动处置驾驶舱项目知识库、ISO9001项目经理PMP投标资格条件），返回8个结果均属于军事作战方案、AI参谋打分等不相关领域。根据已建立的"跨域文档不得引用"规则，企业知识库检索结果在本项目中不予引用。', '仿宋', 16, indent_cm=2)

    path = os.path.join(OUTPUT_DIR, '07-证据来源索引.docx')
    doc.save(path)
    return path

# ============================================================
# 8. 售前演示验收摘要.json
# ============================================================

def gen_08_acceptance_summary():
    """Generate 售前演示验收摘要.json"""
    summary = {
        "project": "星河新区智慧园区协同平台项目",
        "mode": "bid-prep",
        "generated_at": datetime.now().isoformat(),
        "deliverables": [
            {"file": "01-项目材料台账.docx", "description": "9份输入材料清单及核心内容摘要"},
            {"file": "02-一页投标判断.docx", "description": "投标可行性判断：具备投标条件，建议参与"},
            {"file": "03-招标要求与评分响应矩阵.docx", "description": "5项评分项（总分90）响应策略、4项强制要求逐条响应"},
            {"file": "04-技术方案目录及章节草稿.docx", "description": "8章技术方案目录及关键章节草稿要点"},
            {"file": "05-案例与资质匹配表.docx", "description": "3个案例匹配分析、3项资质匹配判定"},
            {"file": "06-材料缺口与澄清问题清单.docx", "description": "9个材料缺口、6个澄清问题、3个不应纳入响应内容"},
            {"file": "07-证据来源索引.docx", "description": "9个来源索引、10个关键事实交叉引用"},
            {"file": "08-售前演示验收摘要.json", "description": "本文档，验收摘要"},
        ],
        "bid_readiness": {
            "conclusion": "具备投标条件，建议参与",
            "qualification_status": {
                "ISO9001": "已满足",
                "cases_count": "2个可引用（满足≥2要求）",
                "PMP_project_manager": "待确认（需指定拟派人员）"
            },
            "mandatory_tech_status": {
                "M01_private_deployment": "已满足",
                "M02_event_collaboration": "已满足",
                "M03_web_mobile": "已满足",
                "M04_audit_log_180d": "已满足"
            },
            "scoring_total": 90,
            "high_confidence_items": 2,
            "medium_confidence_items": 3,
            "low_confidence_items": 0
        },
        "gaps_summary": {
            "high_priority": 2,
            "medium_priority": 5,
            "low_priority": 2,
            "total": 9
        },
        "clarification_questions": 6,
        "excluded_from_response": [
            "视频联动（二期需求，非本期）",
            "原生iOS/Android App（产品手册仅确认H5）",
            "天穹视频联动试点案例（不可承诺成熟交付）"
        ],
        "enterprise_knowledge_search": {
            "status": "searched_but_irrelevant",
            "queries": 4,
            "results": 8,
            "declaration": "全部结果属于军事作战方案等不相关领域，按跨域文档不得引用规则不予采用"
        },
        "pending_manual_review": [
            "拟派项目经理人选确认",
            "PMP或同等项目管理证明提交",
            "统一身份认证对接方案评估",
            "客户IT环境信息补充",
            "SSO接口标准获取",
            "管理驾驶舱KPI需求细化",
            "故障响应SLA协商",
            "驻场人员数量确认",
            "试运行考核标准确认",
            "最终投标文件质量审查"
        ]
    }

    path = os.path.join(OUTPUT_DIR, '08-售前演示验收摘要.json')
    with open(path, 'w', encoding='utf-8') as f:
        json.dump(summary, f, ensure_ascii=False, indent=2)
    return path

# ============================================================
# Main
# ============================================================

if __name__ == '__main__':
    paths = []
    paths.append(gen_01_materials_inventory())
    paths.append(gen_02_bid_judgment())
    paths.append(gen_03_scoring_matrix())
    paths.append(gen_04_tech_proposal())
    paths.append(gen_05_case_qual_match())
    paths.append(gen_06_gap_clarification())
    paths.append(gen_07_source_index())
    paths.append(gen_08_acceptance_summary())

    print('=== All deliverables generated ===')
    for p in paths:
        fname = os.path.basename(p)
        size = os.path.getsize(p)
        print(f'  OK: {fname} ({size} bytes)')
