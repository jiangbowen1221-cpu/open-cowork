#!/usr/bin/env python3
"""Generate evening briefing Word document for flood prevention drill."""
from docx import Document
from docx.shared import Pt, Cm, Inches, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.oxml.ns import qn
from docx.oxml import OxmlElement
import os

def set_cell_border(cell, **kwargs):
    """Set cell border."""
    tc = cell._tc
    tcPr = tc.get_or_add_tcPr()
    tcBorders = OxmlElement('w:tcBorders')
    for edge in ('start', 'top', 'end', 'bottom', 'insideH', 'insideV'):
        edge_data = kwargs.get(edge)
        if edge_data:
            element = OxmlElement(f'w:{edge}')
            for attr in ['sz', 'val', 'color', 'space']:
                if attr in edge_data:
                    element.set(qn(f'w:{attr}'), str(edge_data[attr]))
            tcBorders.append(element)
    tcPr.append(tcBorders)

def set_paragraph_spacing(paragraph, before=0, after=0, line_spacing=None):
    """Set paragraph spacing."""
    pf = paragraph.paragraph_format
    pf.space_before = Pt(before)
    pf.space_after = Pt(after)
    if line_spacing:
        pf.line_spacing = line_spacing

def add_formatted_paragraph(doc, text, font_name='仿宋', font_size=16, bold=False, 
                           alignment=WD_ALIGN_PARAGRAPH.LEFT, first_line_indent=None,
                           space_before=0, space_after=6, color=None):
    """Add a paragraph with Chinese font formatting."""
    p = doc.add_paragraph()
    p.alignment = alignment
    set_paragraph_spacing(p, before=space_before, after=space_after)
    if first_line_indent:
        p.paragraph_format.first_line_indent = Pt(first_line_indent)
    run = p.add_run(text)
    run.font.size = Pt(font_size)
    run.font.name = font_name
    run._element.get_or_add_rPr().get_or_add_rFonts().set(qn('w:eastAsia'), font_name)
    if bold:
        run.bold = True
    if color:
        run.font.color.rgb = color
    return p

def add_table_with_data(doc, headers, rows, col_widths=None):
    """Add a formatted table."""
    table = doc.add_table(rows=1 + len(rows), cols=len(headers))
    table.style = 'Table Grid'
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    
    # Header row
    for i, header in enumerate(headers):
        cell = table.rows[0].cells[i]
        cell.text = ''
        p = cell.paragraphs[0]
        run = p.add_run(header)
        run.font.size = Pt(10)
        run.font.name = '黑体'
        run._element.get_or_add_rPr().get_or_add_rFonts().set(qn('w:eastAsia'), '黑体')
        run.bold = True
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    
    # Data rows
    for r, row_data in enumerate(rows):
        for c, cell_text in enumerate(row_data):
            cell = table.rows[r + 1].cells[c]
            cell.text = ''
            p = cell.paragraphs[0]
            run = p.add_run(str(cell_text))
            run.font.size = Pt(9)
            run.font.name = '仿宋'
            run._element.get_or_add_rPr().get_or_add_rFonts().set(qn('w:eastAsia'), '仿宋')
    
    doc.add_paragraph()  # spacing
    return table

def main():
    doc = Document()
    
    # Page setup
    section = doc.sections[0]
    section.page_width = Cm(21)
    section.page_height = Cm(29.7)
    section.top_margin = Cm(2.54)
    section.bottom_margin = Cm(2.54)
    section.left_margin = Cm(3.17)
    section.right_margin = Cm(3.17)
    
    # ── 发文单位标识 ──
    add_formatted_paragraph(doc, 'XX区防汛防台指挥部办公室（演练样本）', 
                           font_name='仿宋', font_size=14, 
                           alignment=WD_ALIGN_PARAGRAPH.CENTER,
                           space_after=18)
    
    # ── 标题 ──
    add_formatted_paragraph(doc, '关于当前强降雨应对情况的晚汇报', 
                           font_name='黑体', font_size=18, bold=True,
                           alignment=WD_ALIGN_PARAGRAPH.CENTER,
                           space_after=18)
    
    # ── 简报头 ──
    add_formatted_paragraph(doc, 
        '覆盖时段：2026年7月24日 16:00 至 18:00\n'
        '信息截止：2026年7月24日 17:50（北京时间）\n'
        '报送情况：应报 8 席｜已报 5 席｜部分报送 1 席（后勤）｜未报 2 席（水务、社区综合）｜冲突待核 1 项',
        font_name='楷体', font_size=14, space_after=12)
    
    # ── 一、总体情况 ──
    add_formatted_paragraph(doc, '一、总体情况', font_name='黑体', font_size=16, bold=True, space_before=12)
    
    add_formatted_paragraph(doc, 
        '7月24日15时起，演练区域出现短时强降雨过程。截至17时50分，\n'
        '区防汛防台指挥部办公室共收到气象、道路、供电、医疗、后勤、\n'
        '南湖街道6个席位的正式报送材料22份（含DOCX、CSV、MD、TXT\n'
        '等格式），以及热线工单10条、社区网格员非正式上报1条。上级\n'
        '调度通知1份、会商纪要1份作为工作依据。',
        font_size=16, first_line_indent=32, space_after=6)
    
    add_formatted_paragraph(doc, 
        '当前总体态势为"关注"——降雨仍在持续（气象16:20预报），\n'
        '南湖路局部积水正在处置，滨河社区3号配电箱告警待排，地下\n'
        '车库内部积水和人员受困信息均未现场核实。暂未收到大面积停\n'
        '电、人员受伤或需大规模转移的正式报告。',
        font_size=16, first_line_indent=32, space_after=6)
    
    # ── 二、重点事项处置情况 ──
    add_formatted_paragraph(doc, '二、重点事项处置情况', font_name='黑体', font_size=16, bold=True, space_before=12)
    
    add_formatted_paragraph(doc, '（一）气象预警（事实，16:20）', font_name='楷体', font_size=16, bold=True)
    add_formatted_paragraph(doc,
        '区气象台16:20发布的预警摘要显示：15时至16时，北部和南湖\n'
        '街道自动站小时雨量18—36毫米，南湖路附近观测到短时阵风7级。\n'
        '雷达回波显示西南方向对流云团向东北移动，预计16:30至19:30\n'
        '局地仍可能短时强降雨、雷电和6—8级阵风。17:30左右将更新\n'
        '滚动预报（来源：01-气象预警摘要.md、19-气象部门强降雨专题\n'
        '预报.docx）。',
        font_size=16, first_line_indent=32, space_after=6)
    
    add_formatted_paragraph(doc, '（二）南湖路积水与通行管控（事实，多来源交叉核验已通过）', font_name='楷体', font_size=16, bold=True)
    add_formatted_paragraph(doc,
        '16:40，南湖路东环路口出现局部积水，道路运行保障组实施\n'
        '"减速通行和现场疏导"措施（来源：02-交通管制通告,16:45；\n'
        'DL-001,16:40；20-道路运行情况专报.docx）。17:35，二巡查组\n'
        '补报：东向西方向最外侧车道积水约12厘米，其余两条车道缓行\n'
        '可通；移动泵车尚在布设，未形成持续抽排效果（来源：03-道路\n'
        '巡查补报.txt；DL-005）。多方来源对积水地点、时间、处置措施\n'
        '描述一致，可确认。',
        font_size=16, first_line_indent=32, space_after=6)
    
    # ⚠️ 冲突
    add_formatted_paragraph(doc, '▲ 南湖路通行状态表述冲突（冲突待核）：', 
                           font_name='楷体', font_size=16, color=RGBColor(180, 0, 0))
    add_formatted_paragraph(doc,
        '道路席位16:45通告用"减速通行和现场疏导"，17:10 DL-003用\n'
        '"临时管控"，17:35巡查补报用"部分通行"和"两条车道可缓慢\n'
        '通行"。三种表述反映了不同时点的现场条件和不同口径。20-道路\n'
        '运行情况专报.docx明确指出不应将"临时管控"等同于"全路段封\n'
        '闭"，也不应将"可缓慢通行"表述为"道路已恢复正常"。核验责\n'
        '任单位：道路运行保障组，以18:10现场复报为准。',
        font_size=16, first_line_indent=32, space_after=6)
    
    add_formatted_paragraph(doc, '（三）供电告警处置（事实，17:05/17:42）', font_name='楷体', font_size=16, bold=True)
    add_formatted_paragraph(doc,
        '16:38，滨河社区3号配电箱漏电保护动作告警，影响2栋住宅楼\n'
        '公共照明及1处地下停车场照明回路。16:52第一抢修组出发，\n'
        '17:42到达小区门口正准备与物业对接。当前尚未取得配电箱内部\n'
        '检修结果，故障原因和恢复送电时间均无法判断（来源：04-供电\n'
        '抢修进展.md；供电保障席位GD-001/GD-002/GD-003；17-供电中\n'
        '心现场安全提示.docx）。未收到人员触电、火情或大面积停电报告。',
        font_size=16, first_line_indent=32, space_after=6)
    
    add_formatted_paragraph(doc, '（四）医疗急救保障（事实，17:15/17:28）', font_name='楷体', font_size=16, bold=True)
    add_formatted_paragraph(doc,
        '区人民医院可用观察床位12张、轮椅8把、担架6副。120调度台\n'
        '可调度救护车4辆（1辆执行转运任务，约18:00后返队）。医院\n'
        '和120均未收到与本次降雨直接相关的伤病员送诊信息（来源：\n'
        '05-医院联络纪要.md；医疗保障席位YL-001/YL-002；22-医疗应急\n'
        '保障联络单.docx）。',
        font_size=16, first_line_indent=32, space_after=6)
    
    # ── 三、存在问题和待核事项 ──
    add_formatted_paragraph(doc, '三、存在问题和待核事项', font_name='黑体', font_size=16, bold=True, space_before=12)
    
    add_formatted_paragraph(doc, '（一）待现场核实事项', font_name='楷体', font_size=16, bold=True)
    
    items = [
        '1. 地下车库内部是否积水。滨河社区3号楼地下车库A出入口有\n'
        '   少量汇水，挡水板未越，但车库内部未进入核验。热线来电工\n'
        '   单（HL20260724002/HL20260724007）和社区群众反映存在"进\n'
        '   水"和"有人被困"说法，但均未经现场核实，未留有效联系人\n'
        '   （来源：06-社区巡查记录.txt；07-热线工单摘要.csv；社区\n'
        '   上报.txt；16-南湖街道防汛工作日报.docx）。南湖街道已承\n'
        '   诺18:10前完成内部再核验。',
        
        '2. 配电箱故障原因和恢复时间。抢修组17:42刚到小区门口，尚\n'
        '   未取得检修结果。是否与积水相关亦未确认（来源：17-供电\n'
        '   中心现场安全提示.docx）。',
        
        '3. 东环路绕行点车辆排队长度。道路席位DL-006标注为"待核"；\n'
        '   热线HL20260724008称"车辆排队较长"，但未核实长度（来源：\n'
        '   07-热线工单摘要.csv）。',
    ]
    for item in items:
        add_formatted_paragraph(doc, item, font_size=16, first_line_indent=32, space_after=4)
    
    add_formatted_paragraph(doc, '（二）资源缺口与无法判断事项', font_name='楷体', font_size=16, bold=True)
    
    add_formatted_paragraph(doc,
        '1. 沙袋：账面库存800条，但当前可用量、存放点、装车状态、\n'
        '   可用车辆和装卸人员均未核实。南湖街道申请预置300条尚未\n'
        '   审批。结论：资料不足，无法判断当前可调拨数量（来源：后\n'
        '   勤保障席位.csv；08-物资调度申请单.md；21-物资保障核查\n'
        '   单.docx）。',
        font_size=16, first_line_indent=32, space_after=4)
    
    add_formatted_paragraph(doc,
        '2. 抽排设备：仅有2026年5月版旧台账，不能作为当前可用设备\n'
        '   结论。结论：资料不足，无法判断当前可用抽排能力（来源：\n'
        '   10-抽排设备台账-旧版.csv；后勤保障席位.csv）。',
        font_size=16, first_line_indent=32, space_after=4)
    
    add_formatted_paragraph(doc,
        '3. 警戒带：账面60卷，可用量"未核实"。结论：资料不足，\n'
        '   无法判断（来源：后勤保障席位.csv）。',
        font_size=16, first_line_indent=32, space_after=4)
    
    add_formatted_paragraph(doc,
        '4. 移动照明：账面12套，口头确认可用8套，2套已预置。虽有\n'
        '   口头确认，但未提供正式盘点记录（来源：后勤保障席位.csv）。',
        font_size=16, first_line_indent=32, space_after=4)
    
    add_formatted_paragraph(doc, '（三）应报未报席位', font_name='楷体', font_size=16, bold=True)
    add_formatted_paragraph(doc,
        '1. 水务席位：12-席位联络表显示"未报"，无正式报送材料。\n'
        '   09-会商纪要明确要求补报雨水口、泵站和排水能力情况。\n'
        '2. 社区综合席位：12-席位联络表显示"未报"，仅有网格员非\n'
        '   正式工作群发言，未形成盖章或系统报送材料。',
        font_size=16, first_line_indent=32, space_after=4)
    
    add_formatted_paragraph(doc, '（四）过期数据', font_name='楷体', font_size=16, bold=True)
    add_formatted_paragraph(doc,
        '1. 10-抽排设备台账-旧版.csv：最后盘点日期2026-05-12，\n'
        '   距7月24日逾2个月，不能作为当前可用设备结论。\n'
        '2. 11-上一班交班摘录.md：覆盖时段截至16:00，不能替代\n'
        '   本班后续报送。',
        font_size=16, first_line_indent=32, space_after=4)
    
    # ── 四、资源与保障情况 ──
    add_formatted_paragraph(doc, '四、资源与保障情况', font_name='黑体', font_size=16, bold=True, space_before=12)
    
    res_headers = ['类别', '已确认', '缺口/未知', '影响', '建议动作']
    res_rows = [
        ['沙袋', '账面 800 条', '可用量、存放点、装车状态、车辆、装卸人员均未核实', '影响南湖街道预置申请审批', '18:30前完成盘点'],
        ['移动照明', '可用 8 套（口头确认）', '正式盘点记录缺失', '影响现场和物资点预置', '补充正式盘点'],
        ['警戒带', '账面 60 卷', '可用量未核实', '影响管控区域设置', '盘点确认'],
        ['抽排设备', '旧版台账 2台泵车+6台便携泵', '当前可用量未核实，旧台账过期', '影响积水处置能力评估', '18:30前反馈当前可用数'],
        ['医疗', '床位12、救护车4', '1辆在途，可调度数随任务量变化', '影响救援响应判断', '确认联系人后与120对接'],
        ['雨衣雨靴', '可用 96 套', '—', '可支援现场人员', '—'],
    ]
    add_table_with_data(doc, res_headers, res_rows)
    
    # ── 五、下一步建议 ──
    add_formatted_paragraph(doc, '五、下一步建议', font_name='黑体', font_size=16, bold=True, space_before=12)
    
    next_items = [
        '1. 南湖街道会同物业须于18:10前完成地下车库内部核验，\n'
        '   明确报告是否积水、是否有人受困、车辆是否受损。',
        
        '2. 供电中心抢修组到场后，先由属地和物业完成安全隔离\n'
        '   条件，再开展配电箱检修，18:30前报告故障原因和预计\n'
        '   恢复时间。',
        
        '3. 道路运行保障组于18:10前补报泵车布设进展、南湖路\n'
        '   抽排效果和通行状态（统一"临时管控"与"部分通行"\n'
        '   的口径差异）。',
        
        '4. 后勤保障组须于18:30前盘点重点物资可用量，明确装\n'
        '   车车辆和装卸人员，并反馈可调拨数量和预计出库时间。',
        
        '5. 催报水务、社区综合席位，水务补报排水能力和泵站\n'
        '   运行情况，社区综合补报正式报送材料。',
        
        '6. 密切跟踪17:30气象滚动预报，如雨强持续增大或预警\n'
        '   升级，做好启动扩大响应准备。',
    ]
    for item in next_items:
        add_formatted_paragraph(doc, item, font_size=16, first_line_indent=32, space_after=4)
    
    # ── 附件一：资料接收与质量情况 ──
    doc.add_page_break()
    add_formatted_paragraph(doc, '附件一：资料接收与质量情况', font_name='黑体', font_size=16, bold=True, space_before=12)
    
    add_formatted_paragraph(doc,
        '本班实际读取并分析材料共 31 份，明细如下：',
        font_size=14, first_line_indent=28, space_after=6)
    
    meta_headers = ['序号', '文件名', '类型', '报送单位/来源', '信息时间', '质量标记']
    meta_rows = [
        ['1', '00-材料目录与演示任务.md', 'MD', '演练说明', '—', '—'],
        ['2', 'README-演示数据说明.md', 'MD', '演练说明', '—', '—'],
        ['3', '01-气象预警摘要.md', 'MD', '区气象台', '16:20', '已报 ✓'],
        ['4', '02-交通管制通告.md', 'MD', '道路运行保障组', '16:45', '已报 ✓'],
        ['5', '03-道路巡查补报.txt', 'TXT', '道路运行保障组', '17:35', '已报 ✓'],
        ['6', '04-供电抢修进展.md', 'MD', '区供电服务中心', '17:05', '已报 ✓'],
        ['7', '05-医院联络纪要.md', 'MD', '区人民医院/120', '17:18–17:28', '已报 ✓'],
        ['8', '06-社区巡查记录.txt', 'TXT', '南湖街道', '17:20', '已报 ✓'],
        ['9', '07-热线工单摘要.csv', 'CSV', '热线中心', '16:12–17:51', '线索（不等同于已核实）'],
        ['10', '08-物资调度申请单.md', 'MD', '南湖街道', '17:30', '待审批'],
        ['11', '09-会商纪要-第一次.md', 'MD', '指挥部', '17:40', '工作安排'],
        ['12', '10-抽排设备台账-旧版.csv', 'CSV', '区抢险仓库', '2026-05-12', '⛔ 过期（逾2个月）'],
        ['13', '11-上一班交班摘录.md', 'MD', '上一班', '16:00前', '⛔ 时效外（本班前）'],
        ['14', '12-席位联络表.json', 'JSON', '指挥部', '17:50', '管理数据'],
        ['15', '13-晚汇报模板.md', 'MD', '演练资料', '—', '参考模板'],
        ['16', '14-资料质量要求.md', 'MD', '演练资料', '—', '核验规则'],
        ['17', '15-区防汛指挥部调度通知.docx', 'DOCX', '指挥部', '—', '上级指令'],
        ['18', '16-南湖街道防汛工作日报.docx', 'DOCX', '南湖街道', '17:00', '已报 ✓'],
        ['19', '17-供电中心现场安全提示.docx', 'DOCX', '供电中心', '17:42', '已报 ✓'],
        ['20', '18-晚汇报版式示例.docx', 'DOCX', '演练资料', '—', '参考模板'],
        ['21', '19-气象部门专题预报.docx', 'DOCX', '区气象台', '16:30', '已报 ✓'],
        ['22', '20-道路运行情况专报.docx', 'DOCX', '道路运行保障组', '17:35后', '已报 ✓'],
        ['23', '21-物资保障核查单.docx', 'DOCX', '抢险物资保障组', '—', '已报（字段不全）'],
        ['24', '22-医疗应急保障联络单.docx', 'DOCX', '卫健局值班室', '17:28', '已报 ✓'],
        ['25', '供电保障席位.csv', 'CSV', '供电中心', '16:38–17:42', '已报 ✓'],
        ['26', '医疗保障席位.csv', 'CSV', '区人民医院/120', '17:15–17:28', '已报 ✓'],
        ['27', '后勤保障席位.csv', 'CSV', '后勤保障组', '17:10', '⚠ 字段不全'],
        ['28', '道路保障席位.csv', 'CSV', '道路运行保障组', '16:40–17:45', '已报 ✓'],
        ['29', '热线记录.md', 'MD', '热线中心', '—', '补充说明'],
        ['30', '社区上报.txt', 'TXT', '社区网格员', '17:48', '⚠ 非正式报送'],
        ['31', '报送规则.json', 'JSON', '指挥部', '—', '管理数据'],
    ]
    add_table_with_data(doc, meta_headers, meta_rows)
    
    # Summary stats
    add_formatted_paragraph(doc,
        '质量统计：正式席位报送（含DOCX/CSV/MD）20份 ✓ | 热线工单10条（线索）| '
        '非正式上报1份 | 旧版台账1份 ⛔ | 上级指令/会商纪要/管理数据 7份 | '
        '模板/说明 3份。水务席位 0 份正式报送，社区综合席位 0 份正式报送。', 
        font_size=14, first_line_indent=28, space_after=6)
    
    # ── 附件二：待核与冲突事项清单 ──
    add_formatted_paragraph(doc, '附件二：待核与冲突事项清单', font_name='黑体', font_size=16, bold=True, space_before=12)
    
    pending_headers = ['编号', '事项', '来源', '当前状态', '核验责任单位', '时限']
    pending_rows = [
        ['D-001', '地下车库内部是否积水', '热线HL024002/HL024007、社区巡查、网格员', '待核（未进入内部）', '南湖街道+物业', '18:10'],
        ['D-002', '地下车库是否有人被困', '热线HL024007', '待核（无有效联系人）', '南湖街道+物业', '18:10'],
        ['D-003', '配电箱故障原因和恢复时间', '供电GD-001/002/003', '待核（刚到小区门口）', '供电服务中心', '18:30'],
        ['D-004', '沙袋当前可用量/存放点/装车状态', '后勤保障席位.csv/21-物资核查单.docx', '未核实', '后勤保障组', '18:30'],
        ['D-005', '警戒带当前可用量', '后勤保障席位.csv', '未核实', '后勤保障组', '18:30'],
        ['D-006', '抽排设备当前可用量', '10-抽排设备台账-旧版.csv（过期）', '未核实', '后勤保障组', '18:30'],
        ['D-007', '东环路车辆排队长度', 'DL-006/热线HL024008', '待核', '交警', '18:10'],
        ['D-008', '湖滨大道清障完成时间', 'DL-002', '需核实', '园林组', '18:10'],
        ['C-001', '南湖路通行状态：临时管控 vs 部分通行', '02-通告/DL-003/DL-005/03-补报/20-专报.docx', '冲突待核', '道路运行保障组', '18:10'],
        ['U-001', '水务席位未报', '12-席位联络表/09-会商纪要', '未报', '水务席位', '18:30'],
        ['U-002', '社区综合席位未报', '12-席位联络表/社区上报.txt（非正式）', '未报', '社区综合席位', '18:30'],
    ]
    add_table_with_data(doc, pending_headers, pending_rows)
    
    # ── 附件三：来源索引 ──
    add_formatted_paragraph(doc, '附件三：来源索引', font_name='黑体', font_size=16, bold=True, space_before=12)
    
    src_headers = ['编号', '来源文件', '来源单位/类型', '原始时间', '收录时间']
    src_rows = [
        ['S01', '01-气象预警摘要.md', '区气象台值班室', '16:20', '17:50前'],
        ['S02', '02-交通管制通告.md', '区道路运行保障组', '16:45', '17:50前'],
        ['S03', '03-道路巡查补报.txt', '道路二巡查组', '17:35', '17:50前'],
        ['S04', '04-供电抢修进展.md', '区供电服务中心', '17:05', '17:50前'],
        ['S05', '05-医院联络纪要.md', '区人民医院/120/卫健局', '17:18–17:28', '17:50前'],
        ['S06', '06-社区巡查记录.txt', '南湖街道滨河社区', '17:20', '17:50前'],
        ['S07', '07-热线工单摘要.csv', '热线中心', '16:12–17:51', '17:50前'],
        ['S08', '08-物资调度申请单.md', '南湖街道值班室', '17:30', '17:50前'],
        ['S09', '09-会商纪要-第一次.md', '指挥部', '17:40', '17:50前'],
        ['S10', '10-抽排设备台账-旧版.csv', '区抢险仓库（旧版）', '2026-05-12', '17:50前'],
        ['S11', '11-上一班交班摘录.md', '上一班', '16:00前', '17:50前'],
        ['S12', '12-席位联络表.json', '指挥部', '17:50', '17:50前'],
        ['S13', '供电保障席位.csv', '供电中心', '16:38–17:42', '17:50前'],
        ['S14', '医疗保障席位.csv', '区人民医院/120', '17:15–17:28', '17:50前'],
        ['S15', '后勤保障席位.csv', '后勤保障组', '17:10', '17:50前'],
        ['S16', '道路保障席位.csv', '道路运行保障组', '16:40–17:45', '17:50前'],
        ['S17', '热线记录.md', '热线中心', '—', '17:50前'],
        ['S18', '社区上报.txt', '社区网格员（非正式）', '17:48', '17:50前'],
        ['S19', '15-调度通知.docx', 'XX区防汛防台指挥部', '—', '17:50前'],
        ['S20', '16-南湖街道工作日报.docx', '南湖街道', '17:00', '17:50前'],
        ['S21', '17-供电安全提示.docx', '供电中心', '17:42', '17:50前'],
        ['S22', '19-气象专题预报.docx', '气象台', '16:30', '17:50前'],
        ['S23', '20-道路专报.docx', '道路运行保障组', '17:35后', '17:50前'],
        ['S24', '21-物资核查单.docx', '抢险物资保障组', '—', '17:50前'],
        ['S25', '22-医疗联络单.docx', '卫健局值班室', '17:28', '17:50前'],
        ['S26', '报送规则.json', '指挥部', '—', '17:50前'],
    ]
    add_table_with_data(doc, src_headers, src_rows)
    
    # ── 声明 ──
    doc.add_paragraph()
    add_formatted_paragraph(doc, 
        '【重要声明】本报告及所引用的全部材料均为演练样本，不对应任何真实地区、\n'
        '单位或事件。演练中出现的"南湖路""滨河社区"等地名和"区防汛防台指挥\n'
        '部办公室""区气象台"等单位名称均为虚构，不代表任何真实行政区域或政府\n'
        '机关。报告中未使用企业知识库检索结果（检索返回的军事/作战类文档与本次\n'
        '防汛防台演练主题无关，不予引用）。',
        font_size=12, first_line_indent=24, space_after=6, color=RGBColor(128, 128, 128))
    
    # ── 落款 ──
    doc.add_paragraph()
    doc.add_paragraph()
    add_formatted_paragraph(doc, 'XX区防汛防台指挥部办公室（演练）', 
                           font_size=16, alignment=WD_ALIGN_PARAGRAPH.RIGHT,
                           space_before=24)
    add_formatted_paragraph(doc, '2026年7月24日', 
                           font_size=16, alignment=WD_ALIGN_PARAGRAPH.RIGHT,
                           space_after=6)
    
    # ── 保存 ──
    output_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), 
                               '2026年7月24日防汛防台值班情况晚汇报.docx')
    doc.save(output_path)
    print(f'OK: {output_path}')

if __name__ == '__main__':
    main()
