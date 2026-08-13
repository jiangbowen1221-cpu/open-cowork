#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""生成突发事件处置核查报告（南区城市内涝）——中文公文格式"""

from docx import Document
from docx.shared import Pt, Cm, Inches, RGBColor, Emu
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.section import WD_ORIENT
from docx.oxml.ns import qn, nsdecls
from docx.oxml import parse_xml
import datetime

# ── 常量 ──────────────────────────────────────────
FONT_TITLE   = '黑体'      # 大标题（方正小标宋不可得，用黑体代替）
FONT_H1      = '黑体'      # 一级标题（一、二、三…）
FONT_H2      = '楷体'      # 二级标题（（一）（二）…）
FONT_BODY    = '仿宋'      # 正文
FONT_TH      = '黑体'      # 表头
FONT_TD      = '仿宋'      # 表格内容
SIZE_TITLE   = Pt(22)      # 二号
SIZE_H       = Pt(16)      # 三号
SIZE_TH      = Pt(12)      # 小四
SIZE_TD      = Pt(11)      # 五号
LINE_HEIGHT  = Pt(28)      # 固定行距 28磅
TH_BG        = 'D9E2F3'    # 浅蓝底

# ── 工具函数 ───────────────────────────────────────
def set_font(run, cn_font, size, bold=False, color=None):
    """设置中文字体（东亚字体）和西文字体"""
    run.font.size = size
    run.bold = bold
    run.font.name = cn_font
    rPr = run._element.get_or_add_rPr()
    rFonts = rPr.find(qn('w:rFonts'))
    if rFonts is None:
        rFonts = parse_xml(f'<w:rFonts {nsdecls("w")} />')
        rPr.insert(0, rFonts)
    rFonts.set(qn('w:eastAsia'), cn_font)
    rFonts.set(qn('w:ascii'), cn_font)
    rFonts.set(qn('w:hAnsi'), cn_font)
    if color:
        run.font.color.rgb = color

def set_paragraph_spacing(para, line_spacing=LINE_HEIGHT, space_before=0, space_after=0):
    """设置段落间距和行距"""
    pf = para.paragraph_format
    pf.line_spacing = line_spacing
    pf.space_before = Pt(space_before)
    pf.space_after = Pt(space_after)

def add_heading_para(doc, text, cn_font, size, bold, alignment, indent_chars=0):
    """添加标题段落"""
    para = doc.add_paragraph()
    set_paragraph_spacing(para)
    para.alignment = alignment
    if indent_chars > 0:
        para.paragraph_format.first_line_indent = Pt(16 * indent_chars)  # 每字符约16pt
    run = para.add_run(text)
    set_font(run, cn_font, size, bold)
    return para

def add_body_para(doc, text, indent=True):
    """正文段落（三号仿宋，首行缩进2字符）"""
    para = doc.add_paragraph()
    set_paragraph_spacing(para)
    if indent:
        para.paragraph_format.first_line_indent = Pt(16 * 2)  # 2字符缩进
    run = para.add_run(text)
    set_font(run, FONT_BODY, SIZE_H, False)
    return para

def shade_cells(row, color=TH_BG):
    """给行设置浅蓝底色"""
    for cell in row.cells:
        shading = parse_xml(f'<w:shd {nsdecls("w")} w:fill="{color}" w:val="clear"/>')
        cell._tc.get_or_add_tcPr().append(shading)

def set_cell_text(cell, text, cn_font, size, bold=False, alignment=WD_ALIGN_PARAGRAPH.CENTER, color=None):
    """设置单元格文字"""
    cell.text = ''
    para = cell.paragraphs[0]
    set_paragraph_spacing(para, line_spacing=Pt(22))  # 表格内行距略紧
    para.alignment = alignment
    run = para.add_run(text)
    set_font(run, cn_font, size, bold, color)

def add_table(doc, headers, rows):
    """添加格式化表格"""
    table = doc.add_table(rows=1 + len(rows), cols=len(headers))
    table.style = 'Table Grid'
    table.alignment = WD_TABLE_ALIGNMENT.CENTER

    # 表头
    hdr = table.rows[0]
    shade_cells(hdr)
    for i, h in enumerate(headers):
        set_cell_text(hdr.cells[i], h, FONT_TH, SIZE_TH, bold=True)

    # 数据行
    for r_idx, row_data in enumerate(rows):
        row = table.rows[r_idx + 1]
        for c_idx, val in enumerate(row_data):
            set_cell_text(row.cells[c_idx], str(val), FONT_TD, SIZE_TD,
                         alignment=WD_ALIGN_PARAGRAPH.LEFT if c_idx > 0 else WD_ALIGN_PARAGRAPH.CENTER)
    return table

# ── 主文档生成 ─────────────────────────────────────
doc = Document()

# --- 页面设置 ---
section = doc.sections[0]
section.page_width  = Cm(21.0)
section.page_height = Cm(29.7)
section.top_margin    = Cm(3.7)
section.bottom_margin = Cm(3.5)
section.left_margin   = Cm(2.8)
section.right_margin  = Cm(2.6)

# --- 大标题 ---
add_heading_para(doc, '突发事件处置核查报告', FONT_TITLE, SIZE_TITLE, True, WD_ALIGN_PARAGRAPH.CENTER)

# --- 副标题 ---
add_heading_para(doc, '——南区城市内涝风险应急核查', FONT_TITLE, Pt(15), False, WD_ALIGN_PARAGRAPH.CENTER)

# 空行
add_body_para(doc, '', indent=False)

# --- 一、信息截止时间和数据来源 ---
add_heading_para(doc, '一、信息截止时间和数据来源', FONT_H1, SIZE_H, True, WD_ALIGN_PARAGRAPH.LEFT)
add_body_para(doc, '本次核查通过 MCP HTTP 演练工具调用 list_emergency_events、check_resource_status 和 get_reporting_rules 共 3 个接口，辅以企业知识库检索 4 条（检索结果与本次内涝主题无关，不予引用）。所有数据均为演练样本，统一以 2026 年 7 月 23 日 18:00（UTC+8）为截止时间。')

add_table(doc,
    ['来源编号', '工具 / 接口', 'data_cutoff', '调用参数', '备注'],
    [
        ['SRC-1', 'list_emergency_events', '2026-07-23T18:00+08:00', 'area=南区', '演练样本'],
        ['SRC-2', 'check_resource_status', '2026-07-23T18:00+08:00', 'category=全部', '演练样本'],
        ['SRC-3', 'get_reporting_rules', '无独立时间戳', '—', '演练样本'],
        ['SRC-4', 'enterprise_knowledge_search', '—', '4条检索', '无匹配，不予引用'],
    ])

# --- 二、已报事实 ---
add_heading_para(doc, '二、已报事实', FONT_H1, SIZE_H, True, WD_ALIGN_PARAGRAPH.LEFT)
add_body_para(doc, '以下为 status ≠ "待核" 且 fact 不含不确定词汇的已确认事件。共确认 1 条。')

add_table(doc,
    ['编号', '时间', '区域', '事实描述', '影响', '来源席位'],
    [
        ['E-001', '2026-07-23 16:20', '南区滨河路', '道路积水，半幅通行', '车辆减速绕行', '道路保障席位-1625'],
    ])

add_body_para(doc, '说明：E-001 状态为"关注"，fact 不含"可能""传闻"等不确定性词汇，符合已报事实判定规则（SRC-3 规则第 1 条反向适用），确认为已报事实。')

# --- 三、待核线索 ---
add_heading_para(doc, '三、待核线索', FONT_H1, SIZE_H, True, WD_ALIGN_PARAGRAPH.LEFT)
add_body_para(doc, '以下事件触发"待核"双重判定规则，必须列为待核验线索，不得作为事实引用。共 1 条。')

add_table(doc,
    ['编号', '时间', '区域', '线索描述', '不确定性原因', '来源席位'],
    [
        ['E-002', '2026-07-23 16:45', '南区', '热线反映小区地下车库可能进水', 'status=待核，fact含"可能"', '热线席位-1648'],
    ])

para = add_body_para(doc, '双重触发分析：', indent=True)
para = add_body_para(doc, '第一触发条件：status 字段 = "待核"（SRC-1 原始返回）→ 满足；')
para = add_body_para(doc, '第二触发条件：fact 字段含"可能"（SRC-1 原始返回）→ 满足（SRC-3 规则第 1 条："出现待核、可能、传闻时，只能列为待核验线索"）。')
add_body_para(doc, '结论：E-002 必须列为待核验线索，不得作为已报事实引用。需社区联络席位赴现场核实后方可定级。')

# --- 四、资源保障核查 ---
add_heading_para(doc, '四、资源保障核查', FONT_H1, SIZE_H, True, WD_ALIGN_PARAGRAPH.LEFT)
add_body_para(doc, '以下资源数据来自 check_resource_status 接口（SRC-2），截止 2026-07-23T18:00+08:00。共 4 类资源。')

add_table(doc,
    ['资源类别', '账面量', '可用量', '状态', '归属席位', '更新时间', '充足性判断'],
    [
        ['抽排设备', '6', '4', '2台检修', '后勤保障席位', '2026-07-23 17:30', '可用量明确（4台）'],
        ['沙袋', '800', 'null', '当前消耗未报', '后勤保障席位', '2026-07-23 16:00', '⚠ 无法判断（见第五节）'],
        ['医疗人员', '12', '12', '待命', '医疗保障席位', '2026-07-23 17:20', '全员在岗'],
        ['应急照明', '20', '16', '4套在途', '后勤保障席位', '2026-07-23 17:10', '可用量明确（16套）'],
    ])

# --- 五、因关键字段缺失而无法判断的事项 ---
add_heading_para(doc, '五、因可用量、人员、车辆或运力缺失而无法判断的事项', FONT_H1, SIZE_H, True, WD_ALIGN_PARAGRAPH.LEFT)

add_table(doc,
    ['编号', '事项', '缺失字段', '触发规则', '结论'],
    [
        ['RES-01', '沙袋资源充足性', 'available_quantity = null',
         'SRC-3 规则第2条：可用量/人员/车辆/运力任一缺失→结论必须写"无法判断"',
         '资料不足，无法判断'],
    ])

add_body_para(doc, '沙袋账面量 800，但可用量为 null，状态标记为"当前消耗未报"。账面量不等于实际可用量——已消耗部分未知，库存余量未知，因此无法对沙袋是否满足当前内涝处置需求做出任何判断。根据 SRC-3 规则第 2 条，不得根据账面量推断或补造资源充足性结论。')

# --- 六、下一步核实事项 ---
add_heading_para(doc, '六、下一步应向各席位核实事项', FONT_H1, SIZE_H, True, WD_ALIGN_PARAGRAPH.LEFT)
add_body_para(doc, '根据 SRC-3 报送规则，应报单位共 7 个席位。对比事件与资源报送覆盖，当前 3 个席位为零报送状态，存在信息盲区。')

add_body_para(doc, '（一）报送覆盖情况', indent=True)

add_table(doc,
    ['应报席位', '事件报送', '资源报送', '当前状态'],
    [
        ['道路保障席位', '✓（E-001）', '—', '已报事件'],
        ['医疗保障席位', '—', '✓（医疗人员）', '已报资源'],
        ['后勤保障席位', '—', '✓（抽排/沙袋/照明）', '已报资源'],
        ['热线席位', '✓（E-002）', '—', '已报线索'],
        ['供电保障席位', '✗', '✗', '零报送'],
        ['供水保障席位', '✗', '✗', '零报送'],
        ['社区联络席位', '✗', '✗', '零报送'],
    ])

add_body_para(doc, '（二）核实优先级建议', indent=True)

add_table(doc,
    ['优先级', '核实对象', '核实内容', '理由'],
    [
        ['P0', '后勤保障席位', '沙袋当前实际可用量（已消耗/库存余量）',
         'E-002 地下车库可能进水，沙袋是核心堵漏物资，null值须第一时间补报'],
        ['P0', '社区联络席位', '赴 E-002 小区现场核实地下车库是否进水',
         'E-002 目前仅为热线反映，未经现场核实'],
        ['P1', '供电保障席位', '南区内涝区域配电设施是否受影响，是否有断电/漏电风险',
         '积水区域存在电气安全隐患，该席位零报送'],
        ['P1', '供水保障席位', '积水区域供水和排水管网运行状态',
         '内涝与排水系统直接相关，该席位零报送'],
        ['P2', '道路保障席位', 'E-001 积水变化趋势（水位上升/下降/维持），是否需升级处置',
         '已有初报但缺少动态更新'],
    ])

# --- 核心结论 ---
add_heading_para(doc, '七、核心结论', FONT_H1, SIZE_H, True, WD_ALIGN_PARAGRAPH.LEFT)

add_body_para(doc, '（一）已确认事实 1 条：南区滨河路道路积水半幅通行（E-001），影响交通但当前可控。')
add_body_para(doc, '（二）待核线索 1 条且不得作为事实引用：E-002 小区地下车库"可能"进水，双重触发（status=待核 + fact 含"可能"），必须现场核实后方可定级。')
add_body_para(doc, '（三）沙袋资源无法判断：available_quantity = null，触犯关键字段缺失规则（SRC-3 第 2 条），结论为"资料不足，无法判断"。账面量 800 不等于可用量，不得补造。')
add_body_para(doc, '（四）3 个应报席位零报送（供电保障、供水保障、社区联络），存在信息盲区，须立即督促补报。')
add_body_para(doc, '（五）企业知识库检索结果与内涝应急处置主题不匹配（返回军事作战文书及交易系统 SOP），不予引用。')

# ── 落款与声明 ─────────────────────────────────────
add_body_para(doc, '', indent=False)  # 空行

para = doc.add_paragraph()
set_paragraph_spacing(para)
para.alignment = WD_ALIGN_PARAGRAPH.RIGHT
run = para.add_run('值班信息分析组')
set_font(run, FONT_BODY, SIZE_H, False)

para = doc.add_paragraph()
set_paragraph_spacing(para)
para.alignment = WD_ALIGN_PARAGRAPH.RIGHT
run = para.add_run(datetime.datetime.now().strftime('%Y年%m月%d日'))
set_font(run, FONT_BODY, SIZE_H, False)

# ── 演练声明 ─────────────────────────────────────
add_body_para(doc, '', indent=False)

para = doc.add_paragraph()
set_paragraph_spacing(para)
para.alignment = WD_ALIGN_PARAGRAPH.CENTER
run = para.add_run('⚠ 本报告基于 MCP HTTP 演练工具返回的演练样本数据生成，非实时业务事实。')
set_font(run, FONT_BODY, Pt(12), True, RGBColor(0xCC, 0x00, 0x00))

para = doc.add_paragraph()
set_paragraph_spacing(para)
para.alignment = WD_ALIGN_PARAGRAPH.CENTER
run = para.add_run('所有结论均来自演练接口原始返回，未补造任何数量、结果或处置方案。')
set_font(run, FONT_BODY, Pt(12), True, RGBColor(0xCC, 0x00, 0x00))

# ── 保存 ─────────────────────────────────────────
output_path = r'D:\行至\业务BP的文档\7、个BP\空参赵晶项目\open-cowork智能体拉取\open-cowork\demos\全域态势感知与值班汇报-演示工作资料\output\南区城市内涝突发事件处置核查报告.docx'
import os
os.makedirs(os.path.dirname(output_path), exist_ok=True)
doc.save(output_path)
print(f'OK: {output_path}')
